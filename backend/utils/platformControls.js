const prisma = require('../db');

const CACHE_TTL_MS = 5000;
let cachedSettings = null;
let cachedAt = 0;

async function getPlatformSettingsCached(force = false) {
  const now = Date.now();
  if (!force && cachedSettings && now - cachedAt < CACHE_TTL_MS) {
    return cachedSettings;
  }
  const settings = await prisma.platformSettings.findUnique({ where: { id: 'singleton' } });
  if (settings) {
    cachedSettings = settings;
    cachedAt = now;
  }
  return settings;
}

function invalidatePlatformSettingsCache(nextSettings = null) {
  if (nextSettings) {
    cachedSettings = nextSettings;
    cachedAt = Date.now();
  } else {
    cachedSettings = null;
    cachedAt = 0;
  }
}

async function recordAuditLog({
  garageId = null,
  userId,
  action,
  details = null,
  previousValue = null,
  newValue = null,
  result = 'success',
}) {
  try {
    return await prisma.activityLog.create({
      data: {
        garageId: garageId ? String(garageId) : null,
        userId: String(userId || 'system'),
        action: String(action),
        details: details ? String(details) : null,
        previousValue: previousValue ?? undefined,
        newValue: newValue ?? undefined,
        result: String(result || 'success'),
      },
    });
  } catch (err) {
    console.warn('[AuditLog] Failed to write audit log:', err.message);
    return null;
  }
}

async function createPlatformNotification(app, {
  recipientId,
  recipientRole = null,
  garageId = null,
  type = 'info',
  title,
  message,
  link = null,
}) {
  try {
    const notif = await prisma.platformNotification.create({
      data: {
        recipientId: String(recipientId),
        recipientRole: recipientRole ? String(recipientRole) : null,
        garageId: garageId ? String(garageId) : null,
        type: String(type),
        title: String(title),
        message: String(message),
        link: link ? String(link) : null,
      },
    });

    const sendToUser = app?.get?.('sendToUser');
    const sendToRole = app?.get?.('sendToRole');
    const payload = { type: 'platform_notification', notification: notif };

    if (recipientId === 'devroot' || recipientRole === 'coder' || recipientRole === 'superadmin') {
      if (typeof sendToRole === 'function') sendToRole(['coder', 'superadmin'], payload);
    } else if (typeof sendToUser === 'function') {
      sendToUser(String(recipientId), payload);
    }
    return notif;
  } catch (err) {
    console.warn('[Notification] Failed to create notification:', err.message);
    return null;
  }
}

module.exports = {
  getPlatformSettingsCached,
  invalidatePlatformSettingsCache,
  recordAuditLog,
  createPlatformNotification,
};
