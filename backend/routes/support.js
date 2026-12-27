/**
 * /api/support — Persistent Support Messaging System for Mech Pro.
 *
 * Allows garage owners & employees to contact the Platform Owner (Super Admin).
 * Only Super Admin (coder / superadmin) can access all support conversations.
 * Garage users can only access their own support conversations.
 * Messages are preserved permanently in PostgreSQL unless explicitly deleted by authorized users.
 */

const express = require('express');
const router = express.Router();
const prisma = require('../db');
const { authenticate } = require('../middleware/auth');

const { createPlatformNotification } = require('../utils/platformControls');

const SUPER_ADMIN_ROLES = ['coder', 'superadmin'];
const GARAGE_SUPPORT_ROLES = [
  'admin',
  'manager',
  'mechanic',
  'receptionist',
  'cashier',
  'storekeeper',
  'inventorymanager'
];
const VALID_STATUSES = ['open', 'in_progress', 'waiting_for_garage', 'resolved', 'closed'];
const VALID_PRIORITIES = ['low', 'normal', 'high', 'urgent'];
const VALID_MSG_TYPES = ['text', 'image', 'file', 'audio'];

function isSuperAdmin(user) {
  if (!user) return false;
  if (String(user.id) === 'devroot') return true;
  return SUPER_ADMIN_ROLES.includes(String(user.role || '').toLowerCase());
}

function isGarageSupportUser(user) {
  if (!user) return false;
  return GARAGE_SUPPORT_ROLES.includes(String(user.role || '').toLowerCase());
}

function isSenderSuperAdmin(senderRole, senderId) {
  return String(senderId) === 'devroot' || SUPER_ADMIN_ROLES.includes(String(senderRole || '').toLowerCase());
}

/**
 * Resolve the user's garage name cleanly if not already on req.user.
 */
async function resolveUserGarageInfo(user) {
  let garageId = user.garageId ? String(user.garageId) : null;
  let garageName = user.garageName || null;

  if (garageId && !garageName) {
    const garage = await prisma.garage.findUnique({
      where: { id: garageId },
      select: { name: true }
    });
    if (garage?.name) garageName = garage.name;
  }

  if (!garageName && user.ownerId) {
    const owner = await prisma.user.findFirst({
      where: { id: String(user.ownerId) },
      select: { garageId: true, garageName: true }
    });
    if (owner) {
      garageId = garageId || owner.garageId || null;
      garageName = owner.garageName || null;
    }
  }

  return { garageId, garageName: garageName || 'Mech Pro Garage' };
}

/**
 * GET /api/support/unread-count
 * Returns total unread support messages for the current user.
 */
router.get('/unread-count', authenticate, async (req, res) => {
  try {
    if (isSuperAdmin(req.user)) {
      const count = await prisma.supportMessage.count({
        where: {
          isDeleted: false,
          status: { not: 'read' },
          senderRole: { notIn: ['coder', 'superadmin', 'CODER', 'SUPERADMIN'] },
          senderId: { not: 'devroot' }
        }
      });
      return res.json({ unreadCount: count });
    }

    if (!isGarageSupportUser(req.user)) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const userConvs = await prisma.supportConversation.findMany({
      where: { userId: String(req.user.id) },
      select: { id: true }
    });
    const convIds = userConvs.map(c => c.id);
    if (convIds.length === 0) return res.json({ unreadCount: 0 });

    const count = await prisma.supportMessage.count({
      where: {
        conversationId: { in: convIds },
        isDeleted: false,
        status: { not: 'read' },
        OR: [
          { senderId: 'devroot' },
          { senderRole: { in: ['coder', 'superadmin', 'CODER', 'SUPERADMIN'] } }
        ]
      }
    });

    res.json({ unreadCount: count });
  } catch (err) {
    console.error('[Support] GET /unread-count error:', err);
    res.status(500).json({ error: 'Failed to load unread count' });
  }
});

/**
 * GET /api/support/conversations
 * - Super Admin: sees all support conversations (supports ?status=&search=)
 * - Garage user: sees only their own support conversations
 */
router.get('/conversations', authenticate, async (req, res) => {
  try {
    const superAdmin = isSuperAdmin(req.user);
    if (!superAdmin && !isGarageSupportUser(req.user)) {
      return res.status(403).json({ error: 'You do not have access to Support Center' });
    }

    const { status, search, archived, priority } = req.query;
    const where = {};

    if (!superAdmin) {
      where.userId = String(req.user.id);
    }

    if (archived === 'true') {
      where.isArchived = true;
    } else if (archived === 'false') {
      where.isArchived = false;
    }

    if (priority && priority !== 'all' && VALID_PRIORITIES.includes(String(priority))) {
      where.priority = String(priority);
    }

    if (status && status !== 'all' && VALID_STATUSES.includes(String(status))) {
      where.status = String(status);
    }

    if (search && String(search).trim()) {
      const q = String(search).trim();
      where.OR = [
        { userName: { contains: q, mode: 'insensitive' } },
        { garageName: { contains: q, mode: 'insensitive' } },
        { userRole: { contains: q, mode: 'insensitive' } },
        { subject: { contains: q, mode: 'insensitive' } },
        { lastMessageText: { contains: q, mode: 'insensitive' } }
      ];
    }

    const conversations = await prisma.supportConversation.findMany({
      where,
      orderBy: [
        { lastMessageAt: { sort: 'desc', nulls: 'last' } },
        { updatedAt: 'desc' }
      ]
    });

    const convIds = conversations.map(c => c.id);
    const unreadMap = {};

    if (convIds.length > 0) {
      const unreadGroups = await prisma.supportMessage.groupBy({
        by: ['conversationId'],
        where: {
          conversationId: { in: convIds },
          isDeleted: false,
          status: { not: 'read' },
          ...(superAdmin
            ? {
                senderRole: { notIn: ['coder', 'superadmin', 'CODER', 'SUPERADMIN'] },
                senderId: { not: 'devroot' }
              }
            : {
                OR: [
                  { senderId: 'devroot' },
                  { senderRole: { in: ['coder', 'superadmin', 'CODER', 'SUPERADMIN'] } }
                ]
              })
        },
        _count: { id: true }
      });

      unreadGroups.forEach(g => {
        unreadMap[g.conversationId] = g._count.id;
      });
    }

    const enriched = conversations.map(c => ({
      ...c,
      unreadCount: unreadMap[c.id] || 0
    }));

    res.json({ conversations: enriched });
  } catch (err) {
    console.error('[Support] GET /conversations error:', err);
    res.status(500).json({ error: 'Failed to load support conversations' });
  }
});

/**
 * POST /api/support/conversations
 * Create or retrieve a support conversation.
 * - Garage users: gets their latest active conversation (or creates a new one if forceNew=true or none exists).
 * - Super Admin: can initiate a conversation with a specific `userId`.
 */
router.post('/conversations', authenticate, async (req, res) => {
  try {
    const superAdmin = isSuperAdmin(req.user);
    if (!superAdmin && !isGarageSupportUser(req.user)) {
      return res.status(403).json({ error: 'You do not have access to Support Center' });
    }

    const { subject, category, priority, forceNew, userId: targetUserId } = req.body || {};

    let ownerUser;
    if (superAdmin && targetUserId) {
      ownerUser = await prisma.user.findUnique({
        where: { id: String(targetUserId) },
        select: { id: true, name: true, role: true, garageId: true, garageName: true, ownerId: true }
      });
      if (!ownerUser) {
        return res.status(404).json({ error: 'Target user not found' });
      }
    } else if (!superAdmin) {
      ownerUser = req.user;
    } else {
      return res.status(400).json({ error: 'userId is required when Super Admin creates a conversation' });
    }

    if (!forceNew) {
      const existing = await prisma.supportConversation.findFirst({
        where: {
          userId: String(ownerUser.id),
          status: { in: ['open', 'in_progress'] }
        },
        orderBy: { updatedAt: 'desc' }
      });

      if (existing) {
        return res.json({ conversation: { ...existing, unreadCount: 0 }, created: false });
      }
    }

    const { garageId, garageName } = await resolveUserGarageInfo(ownerUser);

    const conversation = await prisma.supportConversation.create({
      data: {
        userId: String(ownerUser.id),
        userName: ownerUser.name || 'Garage User',
        userRole: String(ownerUser.role || 'admin').toLowerCase(),
        garageId,
        garageName,
        subject: subject && String(subject).trim() ? String(subject).trim() : 'Platform Support',
        category: category ? String(category).trim() : 'general',
        priority: VALID_PRIORITIES.includes(String(priority)) ? String(priority) : 'normal',
        status: 'open'
      }
    });

    // Notify Super Admins in real time when a new conversation is opened
    const sendToRole = req.app.get('sendToRole');
    if (typeof sendToRole === 'function') {
      sendToRole(['coder', 'superadmin'], {
        type: 'support_conversation_created',
        conversation: { ...conversation, unreadCount: 0 }
      });
    }

    res.status(201).json({ conversation: { ...conversation, unreadCount: 0 }, created: true });
  } catch (err) {
    console.error('[Support] POST /conversations error:', err);
    res.status(500).json({ error: 'Failed to create support conversation' });
  }
});

/**
 * GET /api/support/conversations/:id/messages
 * Returns paginated message history for a support conversation.
 */
router.get('/conversations/:id/messages', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const superAdmin = isSuperAdmin(req.user);

    const conversation = await prisma.supportConversation.findUnique({ where: { id } });
    if (!conversation) {
      return res.status(404).json({ error: 'Conversation not found' });
    }

    if (!superAdmin && String(conversation.userId) !== String(req.user.id)) {
      return res.status(403).json({ error: 'You are not authorized to view this conversation' });
    }

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 100));
    const skip = (page - 1) * limit;

    const [messages, total] = await Promise.all([
      prisma.supportMessage.findMany({
        where: { conversationId: id, isDeleted: false },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit
      }),
      prisma.supportMessage.count({
        where: { conversationId: id, isDeleted: false }
      })
    ]);

    // Mark incoming messages from the other party as delivered if they are still 'sent'
    const undelivered = await prisma.supportMessage.findMany({
      where: {
        conversationId: id,
        isDeleted: false,
        status: 'sent',
        ...(superAdmin
          ? {
              senderRole: { notIn: ['coder', 'superadmin', 'CODER', 'SUPERADMIN'] },
              senderId: { not: 'devroot' }
            }
          : {
              OR: [
                { senderId: 'devroot' },
                { senderRole: { in: ['coder', 'superadmin', 'CODER', 'SUPERADMIN'] } }
              ]
            })
      },
      select: { id: true, senderId: true }
    });

    if (undelivered.length > 0) {
      const now = new Date();
      await prisma.supportMessage.updateMany({
        where: { id: { in: undelivered.map(m => m.id) } },
        data: { status: 'delivered', deliveredAt: now }
      });

      const sendToUser = req.app.get('sendToUser');
      const sendToRole = req.app.get('sendToRole');
      const payload = {
        type: 'support_messages_delivered',
        conversationId: id,
        messageIds: undelivered.map(m => m.id),
        deliveredAt: now.toISOString()
      };
      if (superAdmin && typeof sendToUser === 'function') {
        sendToUser(conversation.userId, payload);
      } else if (!superAdmin && typeof sendToRole === 'function') {
        sendToRole(['coder', 'superadmin'], payload);
      }
    }

    res.json({
      conversation,
      messages: messages.reverse(),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) }
    });
  } catch (err) {
    console.error('[Support] GET /conversations/:id/messages error:', err);
    res.status(500).json({ error: 'Failed to load messages' });
  }
});

/**
 * POST /api/support/conversations/:id/messages
 * Send a text, image, document, or voice message in a support conversation.
 */
router.post('/conversations/:id/messages', authenticate, async (req, res) => {
  try {
    const { id: conversationId } = req.params;
    const superAdmin = isSuperAdmin(req.user);

    const conversation = await prisma.supportConversation.findUnique({ where: { id: conversationId } });
    if (!conversation) {
      return res.status(404).json({ error: 'Conversation not found' });
    }

    if (!superAdmin && (!isGarageSupportUser(req.user) || String(conversation.userId) !== String(req.user.id))) {
      return res.status(403).json({ error: 'You are not authorized to post in this conversation' });
    }

    const {
      id, // optional client idempotency key
      type = 'text',
      text,
      fileUrl,
      fileName,
      fileSize,
      mimeType,
      duration,
      waveform
    } = req.body || {};

    const cleanType = VALID_MSG_TYPES.includes(String(type)) ? String(type) : 'text';

    if (cleanType === 'text' && (!text || !String(text).trim())) {
      return res.status(400).json({ error: 'Message text is required' });
    }
    if (cleanType !== 'text' && !fileUrl) {
      return res.status(400).json({ error: 'Attachment fileUrl is required' });
    }
    if (fileUrl && String(fileUrl).startsWith('blob:')) {
      return res.status(400).json({ error: 'Temporary blob URLs cannot be saved' });
    }

    if (id) {
      const existing = await prisma.supportMessage.findUnique({ where: { id: String(id) } });
      if (existing) {
        return res.json({ message: existing, conversation, duplicate: true });
      }
    }

    let senderGarageId = conversation.garageId;
    let senderGarageName = conversation.garageName;
    if (!superAdmin) {
      const info = await resolveUserGarageInfo(req.user);
      senderGarageId = info.garageId || senderGarageId;
      senderGarageName = info.garageName || senderGarageName;
    } else {
      senderGarageName = 'MECHPRO SUPPORT';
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

    const now = new Date();
    const previewText = cleanType === 'text'
      ? String(text).trim()
      : (cleanType === 'image' ? '📷 Image' : cleanType === 'audio' ? '🎤 Voice message' : `📎 ${fileName || 'Document'}`);

    // If a garage user replies to a resolved conversation, automatically reopen it
    const nextStatus = (!superAdmin && conversation.status === 'resolved')
      ? 'open'
      : conversation.status;

    const [message, updatedConv] = await prisma.$transaction([
      prisma.supportMessage.create({
        data: {
          id: id ? String(id) : undefined,
          conversationId,
          senderId: String(req.user.id),
          senderName: req.user.name || (superAdmin ? 'Platform Owner' : 'Garage User'),
          senderRole: String(req.user.role || (superAdmin ? 'coder' : 'admin')).toLowerCase(),
          garageId: senderGarageId,
          garageName: senderGarageName,
          type: cleanType,
          text: text ? String(text).trim() : null,
          fileUrl: fileUrl || null,
          fileName: fileName || null,
          fileSize: safeFileSize,
          mimeType: mimeType || null,
          duration: safeDuration,
          waveform: safeWaveform,
          status: 'sent'
        }
      }),
      prisma.supportConversation.update({
        where: { id: conversationId },
        data: {
          status: nextStatus,
          lastMessageText: previewText,
          lastMessageType: cleanType,
          lastMessageAt: now,
          lastSenderId: String(req.user.id)
        }
      })
    ]);

    const sendToUser = req.app.get('sendToUser');
    const sendToRole = req.app.get('sendToRole');

    const wsEvent = {
      type: 'support_new_message',
      conversationId,
      conversation: updatedConv,
      message
    };

    let deliveredViaWs = false;
    if (superAdmin) {
      if (typeof sendToUser === 'function') {
        deliveredViaWs = sendToUser(conversation.userId, wsEvent);
      }
      if (typeof sendToRole === 'function') {
        sendToRole(['coder', 'superadmin'], wsEvent, req.user.id);
      }
    } else {
      if (typeof sendToRole === 'function') {
        deliveredViaWs = sendToRole(['coder', 'superadmin'], wsEvent);
      }
      if (typeof sendToUser === 'function') {
        sendToUser(req.user.id, wsEvent);
      }
    }

    let finalMessage = message;
    if (deliveredViaWs) {
      const deliveredAt = new Date();
      finalMessage = await prisma.supportMessage.update({
        where: { id: message.id },
        data: { status: 'delivered', deliveredAt }
      });

      const statusPayload = {
        type: 'support_message_status',
        conversationId,
        messageId: message.id,
        status: 'delivered',
        deliveredAt: deliveredAt.toISOString()
      };
      if (superAdmin && typeof sendToRole === 'function') {
        sendToRole(['coder', 'superadmin'], statusPayload);
      } else if (!superAdmin && typeof sendToUser === 'function') {
        sendToUser(req.user.id, statusPayload);
      }
    }

    res.status(201).json({ message: finalMessage, conversation: updatedConv });

    // Persist centralized notification for the recipient
    if (superAdmin) {
      await createPlatformNotification(req.app, {
        recipientId: conversation.userId,
        garageId: conversation.garageId,
        type: 'support',
        title: `Reply from MechPro Support`,
        message: previewText,
        link: '/support'
      });
    } else {
      await createPlatformNotification(req.app, {
        recipientId: 'devroot',
        recipientRole: 'coder',
        garageId: senderGarageId,
        type: 'support',
        title: `New Support Message (${senderGarageName})`,
        message: previewText,
        link: '/coder-portal'
      });
    }
  } catch (err) {
    console.error('[Support] POST /conversations/:id/messages error:', err);
    res.status(500).json({ error: 'Failed to send support message' });
  }
});

/**
 * PATCH /api/support/conversations/:id/status
 * Super Admin only: update conversation status, priority, or archive state.
 */
router.patch('/conversations/:id/status', authenticate, async (req, res) => {
  try {
    if (!isSuperAdmin(req.user)) {
      return res.status(403).json({ error: 'Only Platform Owner / Super Admin can update conversation status' });
    }

    const { id } = req.params;
    const { status, priority, isArchived } = req.body || {};
    if (status !== undefined && !VALID_STATUSES.includes(String(status))) {
      return res.status(400).json({ error: 'Invalid status.' });
    }
    if (priority !== undefined && !VALID_PRIORITIES.includes(String(priority))) {
      return res.status(400).json({ error: 'Invalid priority.' });
    }

    const existing = await prisma.supportConversation.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'Conversation not found' });
    }

    const updateData = {};
    if (status !== undefined) updateData.status = String(status);
    if (priority !== undefined) updateData.priority = String(priority);
    if (typeof isArchived === 'boolean') updateData.isArchived = isArchived;

    const updated = await prisma.supportConversation.update({
      where: { id },
      data: updateData
    });

    const sendToUser = req.app.get('sendToUser');
    const sendToRole = req.app.get('sendToRole');
    const payload = {
      type: 'support_status_updated',
      conversationId: id,
      status: updated.status,
      conversation: updated
    };

    if (typeof sendToUser === 'function') {
      sendToUser(updated.userId, payload);
    }
    if (typeof sendToRole === 'function') {
      sendToRole(['coder', 'superadmin'], payload);
    }

    res.json({ conversation: updated });
  } catch (err) {
    console.error('[Support] PATCH /conversations/:id/status error:', err);
    res.status(500).json({ error: 'Failed to update conversation status' });
  }
});

/**
 * PATCH /api/support/conversations/:id/read
 * Marks all incoming messages in this conversation as read.
 */
router.patch('/conversations/:id/read', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const superAdmin = isSuperAdmin(req.user);

    const conversation = await prisma.supportConversation.findUnique({ where: { id } });
    if (!conversation) {
      return res.status(404).json({ error: 'Conversation not found' });
    }

    if (!superAdmin && String(conversation.userId) !== String(req.user.id)) {
      return res.status(403).json({ error: 'You are not authorized to access this conversation' });
    }

    const now = new Date();
    const result = await prisma.supportMessage.updateMany({
      where: {
        conversationId: id,
        isDeleted: false,
        status: { not: 'read' },
        ...(superAdmin
          ? {
              senderRole: { notIn: ['coder', 'superadmin', 'CODER', 'SUPERADMIN'] },
              senderId: { not: 'devroot' }
            }
          : {
              OR: [
                { senderId: 'devroot' },
                { senderRole: { in: ['coder', 'superadmin', 'CODER', 'SUPERADMIN'] } }
              ]
            })
      },
      data: { status: 'read', readAt: now }
    });

    if (result.count > 0) {
      const sendToUser = req.app.get('sendToUser');
      const sendToRole = req.app.get('sendToRole');
      const payload = {
        type: 'support_messages_read',
        conversationId: id,
        readBy: String(req.user.id),
        readAt: now.toISOString(),
        count: result.count
      };
      if (superAdmin && typeof sendToUser === 'function') {
        sendToUser(conversation.userId, payload);
      } else if (!superAdmin && typeof sendToRole === 'function') {
        sendToRole(['coder', 'superadmin'], payload);
      }
    }

    res.json({ success: true, count: result.count });
  } catch (err) {
    console.error('[Support] PATCH /conversations/:id/read error:', err);
    res.status(500).json({ error: 'Failed to mark messages as read' });
  }
});

/**
 * DELETE /api/support/messages/:messageId
 * Soft-deletes a support message. Only the sender or Super Admin can delete.
 */
router.delete('/messages/:messageId', authenticate, async (req, res) => {
  try {
    const { messageId } = req.params;
    const superAdmin = isSuperAdmin(req.user);

    const msg = await prisma.supportMessage.findUnique({
      where: { id: messageId },
      include: { conversation: true }
    });

    if (!msg || msg.isDeleted) {
      return res.status(404).json({ error: 'Message not found' });
    }

    if (!superAdmin && String(msg.senderId) !== String(req.user.id)) {
      return res.status(403).json({ error: 'You can only delete your own messages' });
    }

    await prisma.supportMessage.update({
      where: { id: messageId },
      data: {
        isDeleted: true,
        deletedAt: new Date(),
        deletedBy: String(req.user.id)
      }
    });

    const sendToUser = req.app.get('sendToUser');
    const sendToRole = req.app.get('sendToRole');
    const payload = {
      type: 'support_message_deleted',
      conversationId: msg.conversationId,
      messageId
    };
    if (typeof sendToUser === 'function') {
      sendToUser(msg.conversation.userId, payload);
    }
    if (typeof sendToRole === 'function') {
      sendToRole(['coder', 'superadmin'], payload);
    }

    res.json({ success: true });
  } catch (err) {
    console.error('[Support] DELETE /messages/:messageId error:', err);
    res.status(500).json({ error: 'Failed to delete message' });
  }
});

module.exports = router;

