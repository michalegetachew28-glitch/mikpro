const express = require('express');
const prisma = require('../db');
const { authenticate } = require('../middleware/auth');
const { handleRouteError } = require('../middleware/errorHandler');

const router = express.Router();

function isSuperAdmin(user) {
  const role = String(user?.role || '').toLowerCase();
  return String(user?.id) === 'devroot' || role === 'coder' || role === 'superadmin';
}

function buildWhere(user) {
  if (isSuperAdmin(user)) {
    return {
      OR: [
        { recipientId: 'devroot' },
        { recipientId: String(user.id) },
        { recipientRole: { in: ['coder', 'superadmin'] } },
      ],
    };
  }
  return { recipientId: String(user.id) };
}

// GET /api/notifications
router.get('/', authenticate, async (req, res) => {
  try {
    const where = buildWhere(req.user);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 40));

    const [notifications, unreadCount] = await Promise.all([
      prisma.platformNotification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: limit,
      }),
      prisma.platformNotification.count({
        where: { ...where, isRead: false },
      }),
    ]);

    res.json({ notifications, unreadCount });
  } catch (err) {
    handleRouteError(err, 'GET /notifications', res);
  }
});

// PATCH /api/notifications/read-all
router.patch('/read-all', authenticate, async (req, res) => {
  try {
    const where = { ...buildWhere(req.user), isRead: false };
    const result = await prisma.platformNotification.updateMany({
      where,
      data: { isRead: true, readAt: new Date() },
    });
    res.json({ success: true, count: result.count });
  } catch (err) {
    handleRouteError(err, 'PATCH /notifications/read-all', res);
  }
});

// PATCH /api/notifications/:id/read
router.patch('/:id/read', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await prisma.platformNotification.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ error: 'Notification not found' });

    const allowed =
      isSuperAdmin(req.user)
        ? existing.recipientId === 'devroot' || existing.recipientId === String(req.user.id) || ['coder', 'superadmin'].includes(existing.recipientRole)
        : existing.recipientId === String(req.user.id);

    if (!allowed) return res.status(403).json({ error: 'Access denied' });

    const updated = await prisma.platformNotification.update({
      where: { id },
      data: { isRead: true, readAt: new Date() },
    });
    res.json(updated);
  } catch (err) {
    handleRouteError(err, 'PATCH /notifications/:id/read', res);
  }
});

// DELETE /api/notifications/:id
router.delete('/:id', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await prisma.platformNotification.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ error: 'Notification not found' });

    const allowed =
      isSuperAdmin(req.user)
        ? existing.recipientId === 'devroot' || existing.recipientId === String(req.user.id) || ['coder', 'superadmin'].includes(existing.recipientRole)
        : existing.recipientId === String(req.user.id);

    if (!allowed) return res.status(403).json({ error: 'Access denied' });

    await prisma.platformNotification.delete({ where: { id } });
    res.json({ success: true });
  } catch (err) {
    handleRouteError(err, 'DELETE /notifications/:id', res);
  }
});

module.exports = router;
