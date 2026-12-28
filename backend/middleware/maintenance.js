const jwt = require('jsonwebtoken');
const { getPlatformSettingsCached } = require('../utils/platformControls');

const EXEMPT_PREFIXES = [
  '/api/health',
  '/api/settings',
  '/api/super-admin',
  '/api/auth/login',
  '/api/auth/logout',
  '/api/auth/owner-2fa',
  '/api/auth/owner-recovery',
  '/api/auth/forgot-password',
  '/api/auth/reset-password',
  '/uploads',
];

function isCoderToken(req) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  try {
    const decoded = jwt.verify(authHeader.split(' ')[1], process.env.JWT_SECRET);
    const role = String(decoded?.role || '').toLowerCase();
    return decoded?.id === 'devroot' || role === 'coder' || role === 'superadmin';
  } catch {
    return false;
  }
}

async function maintenanceMiddleware(req, res, next) {
  try {
    const path = req.path || req.originalUrl || '';
    if (EXEMPT_PREFIXES.some((prefix) => path.startsWith(prefix))) {
      return next();
    }

    const settings = await getPlatformSettingsCached();
    if (!settings?.maintenanceMode) {
      return next();
    }

    // Platform Owner (coder / superadmin) always bypasses maintenance mode
    if (isCoderToken(req)) {
      return next();
    }

    return res.status(503).json({
      error: settings.maintenanceMessage || 'MechPro is currently undergoing scheduled maintenance. Please try again later.',
      maintenanceMode: true,
      maintenanceMessage: settings.maintenanceMessage || 'MechPro is currently undergoing scheduled maintenance. Please try again later.',
      maintenanceEta: settings.maintenanceEta || null,
    });
  } catch (err) {
    console.warn('[MaintenanceMiddleware] Check failed, continuing:', err.message);
    return next();
  }
}

module.exports = maintenanceMiddleware;
