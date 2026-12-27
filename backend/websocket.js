const WebSocket = require('ws');
const jwt = require('jsonwebtoken');
const prisma = require('./db');

const STAFF_ROLES = ['admin', 'manager', 'coder', 'receptionist', 'cashier', 'storekeeper', 'inventorymanager'];

module.exports = function(server) {
  const wss = new WebSocket.Server({ noServer: true });

  // trackerId -> Set<ws>  (for per-tracker updates)
  const rooms = new Map();

  // garageId -> Set<ws>  (admins/managers listening to ALL garage events)
  const garageRooms = new Map();

  // userId -> Set<ws>  (indexed by user ID for direct user-to-user call signaling)
  const userSockets = new Map();

  // userId -> activeCallInfo  (Enforce single active call per user)
  const activeCalls = new Map();

  // ── Helpers ───────────────────────────────────────────────────────────────
  function sendToUser(userId, msgPayload) {
    if (!userId) return false;
    const targetKey = String(userId);
    const msg = JSON.stringify(msgPayload);
    let sent = false;

    if (userSockets.has(targetKey)) {
      userSockets.get(targetKey).forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
          client.send(msg);
          sent = true;
        }
      });
    }
    return sent;
  }

  function sendToRole(roles, msgPayload, excludeUserId = null) {
    const roleSet = new Set((Array.isArray(roles) ? roles : [roles]).map(r => String(r).toLowerCase()));
    const msg = JSON.stringify(msgPayload);
    let sent = false;

    wss.clients.forEach(client => {
      if (client.readyState !== WebSocket.OPEN || !client.user) return;
      if (excludeUserId && String(client.user.id) === String(excludeUserId)) return;
      const uRole = String(client.user.role || '').toLowerCase();
      if (roleSet.has(uRole) || (roleSet.has('coder') && String(client.user.id) === 'devroot')) {
        client.send(msg);
        sent = true;
      }
    });
    return sent;
  }

  function broadcast(trackerId, msgPayload) {
    const msg = JSON.stringify(msgPayload);

    // 1. Notify tracker-room subscribers
    if (rooms.has(trackerId)) {
      rooms.get(trackerId).forEach(client => {
        if (client.readyState === WebSocket.OPEN) client.send(msg);
      });
    }

    // 2. Also notify ALL admin/manager garage subscribers
    const tracker = msgPayload.tracker;
    if (tracker && tracker.garageId && garageRooms.has(tracker.garageId)) {
      garageRooms.get(tracker.garageId).forEach(client => {
        // Don't double-send to clients already in the tracker room
        const alreadyInRoom = rooms.has(trackerId) && rooms.get(trackerId).has(client);
        if (!alreadyInRoom && client.readyState === WebSocket.OPEN) {
          client.send(msg);
        }
      });
    }

    // 3. Notify assigned mechanic and customer directly (e.g. when newly assigned before joining tracker room)
    if (tracker) {
      [tracker.mechanicId, tracker.customerId].forEach(uid => {
        if (!uid) return;
        const sockets = userSockets.get(String(uid));
        if (!sockets) return;
        sockets.forEach(client => {
          const alreadyInRoom = rooms.has(trackerId) && rooms.get(trackerId).has(client);
          const alreadyInGarage = tracker.garageId && garageRooms.has(tracker.garageId) && garageRooms.get(tracker.garageId).has(client);
          if (!alreadyInRoom && !alreadyInGarage && client.readyState === WebSocket.OPEN) {
            client.send(msg);
          }
        });
      });
    }
  }

  function broadcastNewTracker(tracker) {
    const msg = JSON.stringify({ type: 'new_tracker', tracker });
    if (tracker.garageId && garageRooms.has(tracker.garageId)) {
      garageRooms.get(tracker.garageId).forEach(client => {
        if (client.readyState === WebSocket.OPEN) client.send(msg);
      });
    }
    // Coder sees everything
    wss.clients.forEach(client => {
      if (client.user?.role?.toLowerCase() === 'coder' && client.readyState === WebSocket.OPEN) {
        client.send(msg);
      }
    });
  }

  function joinGarageRoom(ws, garageId) {
    if (!garageId) return;
    if (!garageRooms.has(garageId)) garageRooms.set(garageId, new Set());
    garageRooms.get(garageId).add(ws);
    ws.garageId = garageId;
    console.log(`[WS Garage Room] ${ws.user.name} subscribed to garage ${garageId}`);
  }

  function leaveGarageRoom(ws) {
    if (ws.garageId && garageRooms.has(ws.garageId)) {
      garageRooms.get(ws.garageId).delete(ws);
      if (garageRooms.get(ws.garageId).size === 0) garageRooms.delete(ws.garageId);
    }
  }

  function addUserSocket(ws, userId) {
    if (!userId) return;
    const key = String(userId);
    if (!userSockets.has(key)) userSockets.set(key, new Set());
    userSockets.get(key).add(ws);
  }

  function removeUserSocket(ws, userId) {
    if (!userId) return;
    const key = String(userId);
    if (userSockets.has(key)) {
      userSockets.get(key).delete(ws);
      if (userSockets.get(key).size === 0) userSockets.delete(key);
    }
  }

  // ── Heartbeat (keep mobile/proxy connections alive & prune dead sockets) ─
  const heartbeatInterval = setInterval(() => {
    wss.clients.forEach((ws) => {
      if (ws.isAlive === false) {
        return ws.terminate();
      }
      ws.isAlive = false;
      try { ws.ping(); } catch (e) { /* ignore */ }
    });
  }, 25000);

  wss.on('close', () => {
    clearInterval(heartbeatInterval);
  });

  // ── Connection handler ────────────────────────────────────────────────────
  wss.on('connection', (ws, req, user) => {
    console.log(`[WS] Connected: ${user.name} (${user.role}) - ID: ${user.id}`);
    ws.user = user;
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    addUserSocket(ws, user.id);

    // Auto-subscribe admins/managers to their garage room so they receive all updates
    const role = user.role?.toLowerCase();
    if (STAFF_ROLES.includes(role) && user.garageId) {
      joinGarageRoom(ws, user.garageId);
    }
    if (role === 'coder') {
      ws.isCoder = true;
    }

    ws.send(JSON.stringify({
      type: 'connection_established',
      user: { id: user.id, role: user.role, name: user.name }
    }));

    ws.on('message', async (message) => {
      ws.isAlive = true;
      try {
        const payload = JSON.parse(message);
        const { type } = payload;

        if (type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong', timestamp: Date.now() }));
          return;
        }

        // ── Real-Time Call Signaling Handlers ────────────────────────────
        if (type === 'call_invite') {
          const { id, to, callType, callId, fromName, fromPic } = payload;
          const targetKey = String(to);
          const callerKey = String(user.id);

          // Prune stale 'calling' sessions older than 65 seconds
          const existingTargetCall = activeCalls.get(targetKey);
          if (existingTargetCall && existingTargetCall.state === 'calling' && (Date.now() - existingTargetCall.createdAt > 65000)) {
            activeCalls.delete(existingTargetCall.callerId);
            activeCalls.delete(existingTargetCall.receiverId);
          }

          // Check if target is busy in another active call
          if (activeCalls.has(targetKey)) {
            console.log(`[WS Call] Target ${targetKey} is busy. Rejecting call from ${callerKey}`);
            ws.send(JSON.stringify({
              id: `rej_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
              type: 'call_reject',
              from: to,
              to: user.id,
              callId,
              reason: 'busy',
              signalType: 'CALL_REJECTED'
            }));
            return;
          }

          // Register call session
          const session = { callId, callerId: callerKey, receiverId: targetKey, callType, state: 'calling', createdAt: Date.now() };
          activeCalls.set(callerKey, session);
          activeCalls.set(targetKey, session);

          console.log(`[WS Call] Invite from ${callerKey} to ${targetKey} (${callType})`);
          const delivered = sendToUser(targetKey, {
            id: id || callId || `inv_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
            type: 'call_invite',
            signalType: 'CALL_INITIATED',
            callId,
            callType,
            from: user.id,
            fromName: fromName || user.name,
            fromPic: fromPic || user.profilePic || user.image,
            to,
            timestamp: Date.now()
          });
          if (!delivered) {
            ws.send(JSON.stringify({
              id: `off_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
              type: 'call_user_offline',
              callId,
              to: user.id,
              from: to,
              timestamp: Date.now()
            }));
          }
        }

        else if (type === 'call_delivered') {
          const { id, to, callId } = payload;
          sendToUser(to, {
            id: id || `del_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
            type: 'call_delivered',
            signalType: 'CALL_DELIVERED',
            callId,
            from: user.id,
            to,
            timestamp: Date.now()
          });
        }

        else if (type === 'call_ringing') {
          const { id, to, callId } = payload;
          sendToUser(to, {
            id: id || `ring_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
            type: 'call_ringing',
            signalType: 'CALL_RINGING',
            callId,
            from: user.id,
            to,
            timestamp: Date.now()
          });
        }

        else if (type === 'call_accept') {
          const { id, to, callId } = payload;
          const targetKey = String(to);
          const callerKey = String(user.id);

          if (activeCalls.has(callerKey)) activeCalls.get(callerKey).state = 'connected';
          if (activeCalls.has(targetKey)) activeCalls.get(targetKey).state = 'connected';

          console.log(`[WS Call] Accepted call ${callId} between ${callerKey} and ${targetKey}`);
          sendToUser(to, {
            id: id || `acc_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
            type: 'call_accept',
            signalType: 'CALL_ACCEPTED',
            callId,
            from: user.id,
            to,
            timestamp: Date.now()
          });
        }

        else if (type === 'call_reject' || type === 'call_decline') {
          const { id, to, callId, reason } = payload;
          const targetKey = String(to);
          const callerKey = String(user.id);

          activeCalls.delete(callerKey);
          activeCalls.delete(targetKey);

          console.log(`[WS Call] Rejected call ${callId} by ${callerKey}`);
          sendToUser(to, {
            id: id || `rej_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
            type: 'call_reject',
            signalType: 'CALL_REJECTED',
            callId,
            reason: reason || 'declined',
            from: user.id,
            to,
            timestamp: Date.now()
          });
        }

        else if (type === 'call_end' || type === 'call_cancel' || type === 'call_timeout') {
          const { id, to, callId, reason } = payload;
          const targetKey = String(to);
          const callerKey = String(user.id);

          activeCalls.delete(callerKey);
          activeCalls.delete(targetKey);

          const signalType = type === 'call_cancel' ? 'CALL_CANCELLED' :
                             (type === 'call_timeout' ? 'CALL_MISSED' : 'CALL_ENDED');

          console.log(`[WS Call] Ended call ${callId} by ${callerKey} (${signalType})`);
          sendToUser(to, {
            id: id || `end_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
            type: 'call_end',
            signalType,
            callId,
            reason: reason || 'ended',
            from: user.id,
            to,
            timestamp: Date.now()
          });
        }

        // ── WebRTC Signaling Relay (Offer, Answer, ICE, MediaState) ──────
        else if (type === 'call_webrtc_offer' || type === 'WEBRTC_OFFER') {
          const { id, to, sdp, callId } = payload;
          sendToUser(to, {
            id: id || `offer_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
            type: 'call_webrtc_offer',
            signalType: 'WEBRTC_OFFER',
            callId,
            sdp,
            from: user.id,
            to,
            timestamp: Date.now()
          });
        }

        else if (type === 'call_webrtc_answer' || type === 'WEBRTC_ANSWER') {
          const { id, to, sdp, callId } = payload;
          sendToUser(to, {
            id: id || `ans_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
            type: 'call_webrtc_answer',
            signalType: 'WEBRTC_ANSWER',
            callId,
            sdp,
            from: user.id,
            to,
            timestamp: Date.now()
          });
        }

        else if (type === 'call_webrtc_ice' || type === 'WEBRTC_ICE') {
          const { id, to, candidate, callId } = payload;
          sendToUser(to, {
            id: id || `ice_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
            type: 'call_webrtc_ice',
            signalType: 'WEBRTC_ICE',
            callId,
            candidate,
            from: user.id,
            to,
            timestamp: Date.now()
          });
        }

        else if (type === 'call_webrtc_media_state' || type === 'WEBRTC_MEDIA_STATE') {
          const { id, to, mediaStates, callId } = payload;
          sendToUser(to, {
            id: id || `ms_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
            type: 'call_webrtc_media_state',
            signalType: 'WEBRTC_MEDIA_STATE',
            callId,
            mediaStates,
            from: user.id,
            to,
            timestamp: Date.now()
          });
        }

        // ── Fast WebSocket Direct Message Send + Persist ─────────────────
        else if (type === 'send_message') {
          const { id, recipientId, text, messageType = 'text', replyToId, metadata } = payload;
          if (!recipientId || (messageType === 'text' && (!text || !String(text).trim()))) {
            ws.send(JSON.stringify({ type: 'message_send_error', clientId: id, error: 'Invalid message payload' }));
            return;
          }

          const targetId = String(recipientId);
          if (targetId === String(user.id)) {
            ws.send(JSON.stringify({ type: 'message_send_error', clientId: id, error: 'Cannot message yourself' }));
            return;
          }

          const contact = await prisma.user.findUnique({ where: { id: targetId } });
          if (!contact || contact.status === 'suspended') {
            ws.send(JSON.stringify({ type: 'message_send_error', clientId: id, error: 'Recipient not found or suspended' }));
            return;
          }

          const isCoder = user.role === 'coder' || contact.role === 'coder';
          const sameGarage = isCoder ||
            (user.garageId && contact.garageId && String(user.garageId) === String(contact.garageId)) ||
            (user.ownerId && contact.ownerId && String(user.ownerId) === String(contact.ownerId)) ||
            (contact.ownerId && String(user.id) === String(contact.ownerId)) ||
            (user.ownerId && String(contact.id) === String(user.ownerId));

          if (!sameGarage) {
            ws.send(JSON.stringify({ type: 'message_send_error', clientId: id, error: 'Unauthorized' }));
            return;
          }

          let savedMsg = id ? await prisma.message.findUnique({
            where: { id },
            include: { sender: { select: { id: true, name: true, role: true } } }
          }) : null;

          if (!savedMsg) {
            savedMsg = await prisma.message.create({
              data: {
                id: id || undefined,
                senderId: user.id,
                recipientId: targetId,
                garageId: user.garageId || null,
                type: messageType,
                text: text ? String(text).trim() : null,
                replyToId: replyToId || null,
                metadata: metadata || null,
                status: 'sent'
              },
              include: {
                sender: { select: { id: true, name: true, role: true } }
              }
            });
          }

          // Acknowledge to sender immediately
          ws.send(JSON.stringify({
            type: 'message_sent_ack',
            clientId: id || savedMsg.id,
            message: savedMsg
          }));

          // Push to recipient in real time
          sendToUser(targetId, {
            type: 'new_message',
            message: savedMsg
          });

          // Sync sender's other tabs/devices
          if (userSockets.has(String(user.id))) {
            userSockets.get(String(user.id)).forEach(client => {
              if (client !== ws && client.readyState === WebSocket.OPEN) {
                client.send(JSON.stringify({ type: 'message_sent', message: savedMsg }));
              }
            });
          }
        }

        // ── Direct Message delivery & read receipts ──────────────────────
        else if (type === 'message_delivered') {
          const { to, messageId } = payload;
          if (messageId) {
            prisma.message.updateMany({
              where: { id: messageId, recipientId: user.id, status: 'sent' },
              data: { status: 'delivered', deliveredAt: new Date() }
            }).catch(() => {});
          }
          sendToUser(to, {
            type: 'message_status_update',
            messageId,
            status: 'delivered',
            from: user.id,
            timestamp: Date.now()
          });
        }

        else if (type === 'messages_read') {
          const { to, byUserId, count } = payload;
          let updatedCount = count;
          if (to) {
            try {
              const res = await prisma.message.updateMany({
                where: {
                  senderId: String(to),
                  recipientId: user.id,
                  status: { not: 'read' },
                  isDeleted: false
                },
                data: { status: 'read', readAt: new Date() }
              });
              updatedCount = res.count;
            } catch (e) { /* ignore */ }
          }
          sendToUser(to, {
            type: 'messages_read',
            byUserId: byUserId || user.id,
            count: updatedCount,
            from: user.id,
            timestamp: Date.now()
          });
        }

        else if (type === 'typing_start' || type === 'typing_stop') {
          const { to } = payload;
          sendToUser(to, {
            type,
            from: user.id,
            fromName: user.name,
            timestamp: Date.now()
          });
        }

        // ── Support Messaging real-time delivery & typing ────────────────
        else if (type === 'support_message_delivered') {
          const { conversationId, messageId, senderId } = payload;
          if (messageId) {
            const now = new Date();
            prisma.supportMessage.updateMany({
              where: { id: String(messageId), status: 'sent', senderId: { not: String(user.id) } },
              data: { status: 'delivered', deliveredAt: now }
            }).catch(() => {});

            const statusPayload = {
              type: 'support_message_status',
              conversationId,
              messageId,
              status: 'delivered',
              deliveredAt: now.toISOString()
            };
            if (senderId) {
              sendToUser(senderId, statusPayload);
            }
          }
        }

        else if (type === 'support_typing_start' || type === 'support_typing_stop') {
          const { conversationId, toUserId } = payload;
          const isAdmin = String(user.id) === 'devroot' || ['coder', 'superadmin'].includes(String(user.role || '').toLowerCase());
          const typingPayload = {
            type,
            conversationId,
            from: user.id,
            fromName: user.name,
            timestamp: Date.now()
          };
          if (isAdmin && toUserId) {
            sendToUser(toUserId, typingPayload);
          } else if (!isAdmin) {
            sendToRole(['coder', 'superadmin'], typingPayload);
          }
        }

        // ── Subscribe to a specific tracker ─────────────────────────────
        else if (type === 'subscribe_tracker') {
          const { trackerId } = payload;
          if (!trackerId) return;

          const tracker = await prisma.tracker.findUnique({ where: { id: trackerId } });
          if (!tracker) {
            ws.send(JSON.stringify({ type: 'error', message: 'Tracker not found' }));
            return;
          }

          const userRole = user.role.toLowerCase();
          let allowed = STAFF_ROLES.includes(userRole)
            || (userRole === 'mechanic' && String(tracker.mechanicId) === String(user.id))
            || (userRole === 'customer' && String(tracker.customerId) === String(user.id));

          if (!allowed) {
            ws.send(JSON.stringify({ type: 'error', message: 'Unauthorized' }));
            return;
          }

          if (!rooms.has(trackerId)) rooms.set(trackerId, new Set());
          rooms.get(trackerId).add(ws);
          ws.subscribedTrackers = ws.subscribedTrackers || new Set();
          ws.subscribedTrackers.add(trackerId);

          ws.send(JSON.stringify({ type: 'subscribed', trackerId }));
          ws.send(JSON.stringify({ type: 'tracker_update', tracker }));
        }

        // ── Customer sends live GPS location ─────────────────────────────
        else if (type === 'location_update') {
          const { trackerId, lat, lng, speed, heading } = payload;
          if (!trackerId || lat == null || lng == null) return;

          const userRole = user.role.toLowerCase();
          if (!['customer', 'coder'].includes(userRole)) {
            ws.send(JSON.stringify({ type: 'error', message: 'Only customers can update live location' }));
            return;
          }

          const updated = await prisma.tracker.update({
            where: { id: trackerId },
            data: {
              customerLat: parseFloat(lat),
              customerLng: parseFloat(lng),
              speed: parseFloat(speed || 0),
              heading: parseFloat(heading || 0),
              timestamp: new Date()
            }
          });

          broadcast(trackerId, { type: 'tracker_update', tracker: updated });
        }

        // ── Mechanic sends live GPS location ──────────────────────────────
        else if (type === 'mechanic_location_update') {
          const { trackerId, lat, lng } = payload;
          if (!trackerId || lat == null || lng == null) return;

          const userRole = user.role.toLowerCase();
          if (!['mechanic', 'coder'].includes(userRole)) {
            ws.send(JSON.stringify({ type: 'error', message: 'Only mechanics can update mechanic location' }));
            return;
          }

          const updated = await prisma.tracker.update({
            where: { id: trackerId },
            data: {
              mechanicLat: parseFloat(lat),
              mechanicLng: parseFloat(lng),
              timestamp: new Date()
            }
          });

          broadcast(trackerId, { type: 'tracker_update', tracker: updated });
        }
      } catch (err) {
        console.error('[WS Message Error]', err);
        ws.send(JSON.stringify({ type: 'error', message: 'Server error' }));
      }
    });

    ws.on('close', () => {
      console.log(`[WS] Disconnected: ${user.name} (${user.id})`);
      removeUserSocket(ws, user.id);
      leaveGarageRoom(ws);

      // Clean up active calls only if the user has no remaining open sockets
      const userKey = String(user.id);
      const remainingSockets = userSockets.get(userKey)?.size || 0;
      if (remainingSockets === 0 && activeCalls.has(userKey)) {
        const session = activeCalls.get(userKey);
        activeCalls.delete(userKey);
        const peerId = session.callerId === userKey ? session.receiverId : session.callerId;
        activeCalls.delete(peerId);

        sendToUser(peerId, {
          type: 'call_end',
          signalType: 'CALL_ENDED',
          callId: session.callId,
          reason: 'disconnected',
          from: user.id,
          to: peerId,
          timestamp: Date.now()
        });
      }

      if (ws.subscribedTrackers) {
        ws.subscribedTrackers.forEach(trackerId => {
          if (rooms.has(trackerId)) {
            rooms.get(trackerId).delete(ws);
            if (rooms.get(trackerId).size === 0) rooms.delete(trackerId);
          }
        });
      }
    });
  });

  // ── JWT upgrade ───────────────────────────────────────────────────────────
  server.on('upgrade', (request, socket, head) => {
    try {
      const urlParams = new URL(request.url, `http://${request.headers.host || 'localhost'}`);
      const token = urlParams.searchParams.get('token');

      if (!token) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      jwt.verify(token, process.env.JWT_SECRET, async (err, decoded) => {
        if (err || !decoded) {
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          socket.destroy();
          return;
        }

        try {
          let user = null;
          if (decoded.id === 'devroot' || decoded.role === 'coder') {
            user = await prisma.user.findUnique({ where: { id: decoded.id } }).catch(() => null);
            if (!user) {
              user = {
                id: decoded.id || 'devroot',
                name: 'System Developer',
                role: 'coder',
                garageId: null,
                garageName: 'MECHPRO CORE SYSTEM',
                status: 'active'
              };
            }
          } else {
            user = await prisma.user.findUnique({ where: { id: decoded.id } });
          }

          if (!user) {
            socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
            socket.destroy();
            return;
          }
          wss.handleUpgrade(request, socket, head, (ws) => {
            wss.emit('connection', ws, request, user);
          });
        } catch (e) {
          socket.write('HTTP/1.1 500 Internal Server Error\r\n\r\n');
          socket.destroy();
        }
      });
    } catch (e) {
      console.error('[WS Upgrade Error]', e);
      socket.write('HTTP/1.1 500 Internal Server Error\r\n\r\n');
      socket.destroy();
    }
  });

  // ── Public API for REST routes ────────────────────────────────────────────
  server.broadcastTrackerUpdate = (trackerId, tracker) => {
    broadcast(trackerId, { type: 'tracker_update', tracker });
  };

  server.broadcastNewTracker = (tracker) => {
    broadcastNewTracker(tracker);
  };

  // Expose sendToUser & sendToRole so REST routes (e.g. messages.js, support.js) can push to specific users/roles
  server.sendToUser = sendToUser;
  server.sendToRole = sendToRole;
  server.broadcastAll = (msgPayload) => {
    const msg = JSON.stringify(msgPayload);
    wss.clients.forEach((client) => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(msg);
      }
    });
  };
  server.sendToRole = sendToRole;
};

