/**
 * /api/messages — Persistent message storage and retrieval for MechPro.
 *
 * All messages are stored in PostgreSQL via Prisma.
 * Real-time delivery is handled by the WebSocket server in websocket.js.
 *
 * Routes:
 *   GET    /api/messages/conversations          – list all conversations for the current user
 *   GET    /api/messages/:contactId             – get paginated message history with a contact
 *   POST   /api/messages                        – send (persist) a new message
 *   PATCH  /api/messages/:id/status             – update delivery status (delivered/read)
 *   DELETE /api/messages/:id                    – soft-delete a message (own messages only)
 *   POST   /api/messages/upload                 – upload a voice/image/video file, returns a URL
 *   PATCH  /api/messages/mark-read/:contactId   – mark all messages from contactId as read
 */

const express = require('express');
const router = express.Router();
const prisma = require('../db');
const { authenticate } = require('../middleware/auth');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

// ── File Upload Setup (local storage, served as static) ──────────────────────
const uploadDir = path.join(__dirname, '..', 'uploads', 'messages');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    const unique = `${Date.now()}_${Math.random().toString(36).substr(2, 8)}${ext}`;
    cb(null, unique);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 }, // 50 MB
  fileFilter: (req, file, cb) => {
    const allowedMime = /audio|video|image|pdf|msword|officedocument|text\/plain|octet-stream/;
    const allowedExt = /\.(webm|ogg|mp3|wav|m4a|mp4|mov|avi|jpg|jpeg|png|gif|webp|pdf|doc|docx|txt)$/i;
    if (allowedMime.test(file.mimetype || '') || allowedExt.test(file.originalname || '')) {
      return cb(null, true);
    }
    cb(new Error('Unsupported file type'));
  }
});

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Check that the calling user is authorised to participate in a conversation
 * with `contactId`. Both users must exist and (for garage users) must belong
 * to the same garage or one must be a coder/super-admin.
 */
async function authorizeConversation(currentUser, contactId) {
  if (String(currentUser.id) === String(contactId)) {
    throw Object.assign(new Error('Cannot message yourself'), { status: 400 });
  }

  const contact = await prisma.user.findUnique({ where: { id: String(contactId) } });
  if (!contact || contact.status === 'suspended') {
    throw Object.assign(new Error('Recipient not found or suspended'), { status: 404 });
  }

  // Coder has platform-wide access
  if (currentUser.role === 'coder' || contact.role === 'coder') return contact;

  // Both must share the same garageId or owner relationship (admin↔staff)
  const sameGarage =
    (currentUser.garageId && contact.garageId && String(currentUser.garageId) === String(contact.garageId)) ||
    (currentUser.ownerId && contact.ownerId && String(currentUser.ownerId) === String(contact.ownerId)) ||
    (contact.ownerId && String(currentUser.id) === String(contact.ownerId)) ||
    (currentUser.ownerId && String(contact.id) === String(currentUser.ownerId));

  if (!sameGarage) {
    throw Object.assign(new Error('You are not authorised to message this user'), { status: 403 });
  }

  return contact;
}

// ── GET /api/messages/conversations ──────────────────────────────────────────
router.get('/conversations', authenticate, async (req, res) => {
  try {
    const userId = req.user.id;

    // Find the last message per unique conversation partner
    const sent = await prisma.message.findMany({
      where: { senderId: userId, isDeleted: false },
      orderBy: { createdAt: 'desc' },
      select: { id: true, senderId: true, recipientId: true, text: true, type: true, status: true, createdAt: true }
    });
    const received = await prisma.message.findMany({
      where: { recipientId: userId, isDeleted: false },
      orderBy: { createdAt: 'desc' },
      select: { id: true, senderId: true, recipientId: true, text: true, type: true, status: true, createdAt: true }
    });

    // Build conversation map: contactId → last message
    const convMap = new Map();
    [...sent, ...received].forEach(m => {
      const contactId = m.senderId === userId ? m.recipientId : m.senderId;
      const existing = convMap.get(contactId);
      if (!existing || new Date(m.createdAt) > new Date(existing.createdAt)) {
        convMap.set(contactId, m);
      }
    });

    // Count unread per contact
    const unreadCounts = await prisma.message.groupBy({
      by: ['senderId'],
      where: { recipientId: userId, status: { not: 'read' }, isDeleted: false },
      _count: { id: true }
    });
    const unreadMap = {};
    unreadCounts.forEach(r => { unreadMap[r.senderId] = r._count.id; });

    const conversations = Array.from(convMap.entries()).map(([contactId, lastMessage]) => ({
      contactId,
      lastMessage,
      unreadCount: unreadMap[contactId] || 0
    }));

    res.json({ conversations });
  } catch (err) {
    console.error('[Messages] GET /conversations error:', err);
    res.status(err.status || 500).json({ error: err.message || 'Server error' });
  }
});

// ── GET /api/messages/:contactId ─────────────────────────────────────────────
router.get('/:contactId', authenticate, async (req, res) => {
  try {
    const userId = req.user.id;
    const { contactId } = req.params;
    const page = parseInt(req.query.page) || 1;
    const limit = Math.min(parseInt(req.query.limit) || 50, 100);
    const skip = (page - 1) * limit;

    await authorizeConversation(req.user, contactId);

    const [messages, total] = await Promise.all([
      prisma.message.findMany({
        where: {
          isDeleted: false,
          OR: [
            { senderId: userId, recipientId: contactId },
            { senderId: contactId, recipientId: userId }
          ]
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: {
          sender: { select: { id: true, name: true, role: true } }
        }
      }),
      prisma.message.count({
        where: {
          isDeleted: false,
          OR: [
            { senderId: userId, recipientId: contactId },
            { senderId: contactId, recipientId: userId }
          ]
        }
      })
    ]);

    // Mark received messages as delivered (if they weren't yet) and notify sender
    const undelivered = await prisma.message.findMany({
      where: {
        senderId: contactId,
        recipientId: userId,
        status: 'sent',
        isDeleted: false
      },
      select: { id: true }
    });

    if (undelivered.length > 0) {
      await prisma.message.updateMany({
        where: {
          id: { in: undelivered.map(m => m.id) }
        },
        data: { status: 'delivered', deliveredAt: new Date() }
      });

      const broadcastMsg = req.app.get('sendToUser');
      if (typeof broadcastMsg === 'function') {
        broadcastMsg(contactId, {
          type: 'messages_delivered',
          byUserId: userId,
          messageIds: undelivered.map(m => m.id)
        });
      }
    }

    res.json({
      messages: messages.reverse(), // chronological order
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) }
    });
  } catch (err) {
    console.error('[Messages] GET /:contactId error:', err);
    res.status(err.status || 500).json({ error: err.message || 'Server error' });
  }
});

// ── POST /api/messages ───────────────────────────────────────────────────────
router.post('/', authenticate, async (req, res) => {
  try {
    const senderId = req.user.id;
    const {
      id,            // optional client-generated idempotency key
      recipientId,
      text,
      type = 'text',
      fileName,
      fileUrl,
      fileSize,
      mimeType,
      duration,
      thumbnail,
      waveform,
      replyToId,
      metadata      // extra call metadata
    } = req.body;

    if (!recipientId) return res.status(400).json({ error: 'recipientId is required' });
    if (type === 'text' && (!text || !text.trim())) {
      return res.status(400).json({ error: 'Message text is required' });
    }

    await authorizeConversation(req.user, recipientId);

    // Idempotency: if client sent an id and it already exists, return it
    if (id) {
      const existing = await prisma.message.findUnique({ where: { id } });
      if (existing) return res.json({ message: existing, duplicate: true });
    }

    const safeWaveform = Array.isArray(waveform)
      ? waveform.map(v => Math.max(0, Math.round(Number(v) || 0)))
      : [];
    const safeDuration = duration != null && !isNaN(Number(duration))
      ? Math.max(0, Math.round(Number(duration)))
      : null;
    const safeFileSize = fileSize != null && !isNaN(Number(fileSize))
      ? Math.max(0, Math.round(Number(fileSize)))
      : null;

    const message = await prisma.message.create({
      data: {
        id: id || undefined,
        senderId,
        recipientId,
        garageId: req.user.garageId || null,
        type,
        text: text ? text.trim() : null,
        fileUrl: fileUrl || null,
        fileName: fileName || null,
        fileSize: safeFileSize,
        mimeType: mimeType || null,
        duration: safeDuration,
        thumbnail: thumbnail || null,
        waveform: safeWaveform,
        replyToId: replyToId || null,
        metadata: metadata || null,
        status: 'sent'
      },
      include: {
        sender: { select: { id: true, name: true, role: true } }
      }
    });

    // Push real-time delivery via WebSocket (the websocket module exposes sendToUser)
    const broadcastMsg = req.app.get('sendToUser');
    if (typeof broadcastMsg === 'function') {
      broadcastMsg(recipientId, {
        type: 'new_message',
        message
      });
      // Notify sender's other devices too
      broadcastMsg(senderId, {
        type: 'message_sent',
        message
      });
    }

    res.status(201).json({ message });
  } catch (err) {
    console.error('[Messages] POST / error:', err);
    res.status(err.status || 500).json({ error: err.message || 'Server error' });
  }
});

// ── PATCH /api/messages/:id/status ──────────────────────────────────────────
router.patch('/:id/status', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    const userId = req.user.id;

    if (!['delivered', 'read', 'failed'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status' });
    }

    const message = await prisma.message.findUnique({ where: { id } });
    if (!message) return res.status(404).json({ error: 'Message not found' });

    // Only the recipient can mark delivered/read; only the sender can mark failed
    if (status === 'failed' && message.senderId !== userId) {
      return res.status(403).json({ error: 'Only the sender can mark a message as failed' });
    }
    if ((status === 'delivered' || status === 'read') && message.recipientId !== userId) {
      return res.status(403).json({ error: 'Only the recipient can mark delivery/read' });
    }

    const updated = await prisma.message.update({
      where: { id },
      data: {
        status,
        ...(status === 'delivered' ? { deliveredAt: new Date() } : {}),
        ...(status === 'read' ? { readAt: new Date() } : {})
      }
    });

    // Notify sender of the status change
    const broadcastMsg = req.app.get('sendToUser');
    if (typeof broadcastMsg === 'function') {
      broadcastMsg(message.senderId, {
        type: 'message_status_update',
        messageId: id,
        status,
        updatedAt: updated.updatedAt
      });
    }

    res.json({ message: updated });
  } catch (err) {
    console.error('[Messages] PATCH /:id/status error:', err);
    res.status(500).json({ error: err.message || 'Server error' });
  }
});

// ── PATCH /api/messages/mark-read/:contactId ─────────────────────────────────
router.patch('/mark-read/:contactId', authenticate, async (req, res) => {
  try {
    const userId = req.user.id;
    const { contactId } = req.params;

    const result = await prisma.message.updateMany({
      where: {
        senderId: contactId,
        recipientId: userId,
        status: { not: 'read' },
        isDeleted: false
      },
      data: { status: 'read', readAt: new Date() }
    });

    // Notify the sender that their messages have been read
    const broadcastMsg = req.app.get('sendToUser');
    if (typeof broadcastMsg === 'function' && result.count > 0) {
      broadcastMsg(contactId, {
        type: 'messages_read',
        byUserId: userId,
        count: result.count
      });
    }

    res.json({ updated: result.count });
  } catch (err) {
    console.error('[Messages] PATCH /mark-read error:', err);
    res.status(500).json({ error: err.message || 'Server error' });
  }
});

// ── DELETE /api/messages/:id ─────────────────────────────────────────────────
router.delete('/:id', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;

    const message = await prisma.message.findUnique({ where: { id } });
    if (!message) return res.status(404).json({ error: 'Message not found' });

    // Only the sender or an admin can delete
    if (message.senderId !== userId && !['admin', 'coder', 'manager'].includes(req.user.role)) {
      return res.status(403).json({ error: 'You can only delete your own messages' });
    }

    await prisma.message.update({
      where: { id },
      data: { isDeleted: true, deletedAt: new Date(), text: null }
    });

    // Notify the other party
    const otherId = message.senderId === userId ? message.recipientId : message.senderId;
    const broadcastMsg = req.app.get('sendToUser');
    if (typeof broadcastMsg === 'function') {
      broadcastMsg(otherId, { type: 'message_deleted', messageId: id });
    }

    res.json({ success: true });
  } catch (err) {
    console.error('[Messages] DELETE /:id error:', err);
    res.status(500).json({ error: err.message || 'Server error' });
  }
});

// ── POST /api/messages/upload ────────────────────────────────────────────────
// Upload an audio/image/video file and get back a persistent URL.
router.post('/upload', authenticate, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

    // Build a URL the frontend can reference.
    // The backend serves /uploads as static (registered in index.js).
    const fileUrl = `/uploads/messages/${req.file.filename}`;
    res.json({
      fileUrl,
      fileName: req.file.originalname,
      fileSize: req.file.size,
      mimeType: req.file.mimetype
    });
  } catch (err) {
    console.error('[Messages] POST /upload error:', err);
    res.status(500).json({ error: err.message || 'Upload failed' });
  }
});

module.exports = router;
