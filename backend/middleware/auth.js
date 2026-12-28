const jwt = require('jsonwebtoken');
const prisma = require('../db');
const { ensureOwnerSecurityTables } = require('../utils/ownerSecurity');

const authenticate = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'No token provided' });
  }
  const token = authHeader.split(' ')[1];
  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }

  // Platform super admin (coder) bypass with session revocation enforcement
  if (decoded.id === 'devroot' || decoded.role === 'coder') {
    if (decoded.sid && prisma.platformOwnerSession) {
      try {
        await ensureOwnerSecurityTables();
        const session = await prisma.platformOwnerSession.findUnique({
          where: { id: decoded.sid },
          select: { id: true, isRevoked: true, expiresAt: true },
        });
        if (!session || session.isRevoked || new Date(session.expiresAt) < new Date()) {
          return res.status(401).json({ error: 'Session has been revoked or expired. Please sign in again.', sessionRevoked: true });
        }
        prisma.platformOwnerSession.update({
          where: { id: decoded.sid },
          data: { lastActiveAt: new Date() },
        }).catch(() => {});
      } catch (err) {
        console.warn('[Auth] Session check warning:', err.message);
      }
    }
    req.user = {
      ...decoded,
      sessionId: decoded.sid || null,
      garageId: req.headers['x-garage-id'] || decoded.garageId || null
    };
    req.garageId = req.user.garageId;
    req.garageRole = 'coder';
    req.garagePermissions = ['all'];
    return next();
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: decoded.id },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        permissions: true,
        status: true,
        garageId: true,
        garageName: true,
        ownerId: true
      }
    });

    if (!user) {
      return res.status(401).json({ error: 'User account not found' });
    }
    if (user.status === 'suspended') {
      return res.status(403).json({ error: 'Account suspended. Please contact your administrator.', suspended: true });
    }
    if (user.status === 'deleted') {
      return res.status(401).json({ error: 'This account no longer exists.' });
    }

    const requestedGarageId = req.headers['x-garage-id'] ? String(req.headers['x-garage-id']).trim() : null;
    const targetGarageId = requestedGarageId || user.garageId || decoded.garageId || null;

    let activeMembership = null;

    if (targetGarageId) {
      activeMembership = await prisma.garageMembership.findUnique({
        where: { userId_garageId: { userId: user.id, garageId: targetGarageId } },
        include: { garage: true }
      });

      // Backward-compatibility: auto-backfill membership if user.garageId matches targetGarageId
      if (!activeMembership && user.garageId === targetGarageId) {
        const garageExists = await prisma.garage.findUnique({ where: { id: targetGarageId } });
        if (garageExists) {
          activeMembership = await prisma.garageMembership.create({
            data: {
              userId: user.id,
              garageId: targetGarageId,
              role: user.role || 'customer',
              permissions: user.permissions || [],
              status: 'active'
            },
            include: { garage: true }
          });
        }
      }

      if (requestedGarageId && (!activeMembership || activeMembership.status !== 'active')) {
        return res.status(403).json({
          error: 'Access denied: you do not have an active membership in the selected garage.'
        });
      }

      if (activeMembership && activeMembership.status !== 'active') {
        activeMembership = null;
      }
    }

    // If no active membership for default garage, fallback to any other active membership
    if (!activeMembership && !requestedGarageId) {
      activeMembership = await prisma.garageMembership.findFirst({
        where: { userId: user.id, status: 'active' },
        include: { garage: true },
        orderBy: { joinedAt: 'asc' }
      });
    }

    if (activeMembership && activeMembership.garage) {
      if (activeMembership.garage.isDeleted || activeMembership.garage.status === 'archived') {
        return res.status(403).json({
          error: 'This garage account has been deleted or archived. Please contact MechPro support.',
          garageDeleted: true
        });
      }
      if (activeMembership.garage.status === 'suspended') {
        return res.status(403).json({
          error: 'This garage account is suspended. Please contact MechPro support.',
          suspended: true
        });
      }
      req.garageId = activeMembership.garageId;
      req.membership = activeMembership;
      req.garageRole = activeMembership.role;
      req.garagePermissions = activeMembership.permissions;
      req.user = {
        ...decoded,
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        garageId: activeMembership.garageId,
        garageName: activeMembership.garage.name,
        ownerId: activeMembership.garage.ownerId,
        role: activeMembership.role,
        permissions: activeMembership.permissions
      };
    } else {
      req.garageId = null;
      req.membership = null;
      req.garageRole = user.role;
      req.garagePermissions = user.permissions;
      req.user = {
        ...decoded,
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        garageId: null,
        garageName: null,
        ownerId: user.ownerId,
        role: user.role,
        permissions: user.permissions
      };
    }

    next();
  } catch (err) {
    console.error('[auth middleware] Error:', err);
    return res.status(500).json({ error: 'Authentication check failed' });
  }
};

const requireRole = (...roles) => (req, res, next) => {
  const effectiveRole = req.garageRole || req.user?.role;
  if (!roles.includes(effectiveRole)) {
    return res.status(403).json({ error: 'Insufficient permissions' });
  }
  next();
};

const requireActiveGarage = (req, res, next) => {
  if (!req.garageId) {
    return res.status(400).json({ error: 'No active garage selected. Please select or join a garage.' });
  }
  next();
};

module.exports = { authenticate, requireRole, requireActiveGarage };
