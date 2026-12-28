const express = require('express');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const router = express.Router();
const prisma = require('../db');
const { authenticate } = require('../middleware/auth');
const { handleRouteError } = require('../middleware/errorHandler');

const DEFAULT_ROLE_PERMISSIONS = {
  admin: ['all'],
  manager: ['customers_view', 'customers_edit', 'vehicles_view', 'vehicles_edit', 'repairs_view', 'repairs_edit', 'appointments_view', 'appointments_edit', 'inventory_view', 'staff_view', 'billing_view'],
  mechanic: ['repairs_view', 'repairs_edit', 'vehicles_view', 'inventory_view'],
  receptionist: ['customers_view', 'customers_edit', 'vehicles_view', 'vehicles_edit', 'appointments_view', 'appointments_edit', 'repairs_view'],
  cashier: ['billing_view', 'billing_edit', 'customers_view', 'vehicles_view', 'repairs_view'],
  storekeeper: ['inventory_view', 'inventory_edit', 'material_requests_view', 'material_requests_edit'],
  inventoryManager: ['inventory_view', 'inventory_edit', 'material_requests_view', 'material_requests_edit'],
  customer: ['my_data_view']
};

const EMPLOYEE_ROLES = ['manager', 'mechanic', 'receptionist', 'cashier', 'storekeeper', 'inventoryManager'];

function generateInviteCode() {
  return 'MECH-' + crypto.randomBytes(3).toString('hex').toUpperCase();
}

async function buildUserSessionPayload(userId, activeGarageId = null) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      role: true,
      status: true,
      garageName: true,
      address: true,
      expiryDate: true,
      garageId: true,
      ownerId: true,
      permissions: true,
      createdAt: true,
      garage: {
        select: { id: true, displayId: true, name: true, address: true, phone: true, logoUrl: true, status: true }
      },
      garageMemberships: {
        where: { status: { in: ['active', 'pending', 'invited'] } },
        include: {
          garage: {
            select: { id: true, ownerId: true, displayId: true, name: true, address: true, phone: true, logoUrl: true, status: true }
          }
        },
        orderBy: { joinedAt: 'asc' }
      }
    }
  });

  if (!user) return null;
  const activeMemberships = (user.garageMemberships || []).filter(m => m.status === 'active');
  const current =
    (activeGarageId && activeMemberships.find(m => m.garageId === activeGarageId)) ||
    activeMemberships.find(m => m.garageId === user.garageId) ||
    activeMemberships[0] ||
    null;

  const resolvedGarageId = current?.garageId || null;
  const resolvedRole = current?.role || user.role;
  const resolvedPermissions = current?.permissions || user.permissions;
  const resolvedGarageName = current?.garage?.name || (resolvedGarageId ? user.garageName : null);
  const resolvedOwnerId = current?.garage?.ownerId || user.ownerId;

  const token = jwt.sign(
    { id: user.id, role: resolvedRole, garageId: resolvedGarageId },
    process.env.JWT_SECRET,
    { expiresIn: '7d' }
  );

  const { garageMemberships, ...rest } = user;
  return {
    user: {
      ...rest,
      garageId: resolvedGarageId,
      role: resolvedRole,
      permissions: resolvedPermissions,
      garageName: resolvedGarageName,
      ownerId: resolvedOwnerId,
      garage: current?.garage || null,
      memberships: garageMemberships || []
    },
    token
  };
}

// GET /api/garages/my - List all memberships and pending invites for current user
router.get('/my', authenticate, async (req, res) => {
  try {
    if (req.user.role === 'coder') {
      const allGarages = await prisma.garage.findMany({
        where: { isDeleted: false, status: { notIn: ['deleted', 'archived'] } },
        select: { id: true, displayId: true, name: true, address: true, phone: true, logoUrl: true, status: true },
        orderBy: { createdAt: 'asc' }
      });
      return res.json({
        memberships: allGarages.map(g => ({
          id: `coder_${g.id}`,
          garageId: g.id,
          role: 'coder',
          permissions: ['all'],
          status: 'active',
          garage: g
        })),
        invites: []
      });
    }

    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: { id: true, email: true, phone: true }
    });
    if (!user) return res.status(404).json({ error: 'User not found' });

    const memberships = await prisma.garageMembership.findMany({
      where: {
        userId: user.id,
        status: { in: ['active', 'pending', 'invited'] }
      },
      include: {
        garage: {
          select: { id: true, displayId: true, name: true, address: true, phone: true, email: true, logoUrl: true, status: true }
        }
      },
      orderBy: { joinedAt: 'asc' }
    });

    const inviteFilters = [];
    if (user.email && !user.email.endsWith('@temp.com') && !user.email.endsWith('@mechpro.tmp')) {
      inviteFilters.push({ email: user.email });
    }
    if (user.phone) {
      inviteFilters.push({ phone: user.phone });
    }

    const invites = inviteFilters.length > 0
      ? await prisma.garageInvite.findMany({
          where: {
            status: 'pending',
            OR: inviteFilters,
            AND: [
              { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }
            ]
          },
          include: {
            garage: {
              select: { id: true, displayId: true, name: true, address: true, phone: true, logoUrl: true }
            }
          },
          orderBy: { createdAt: 'desc' }
        })
      : [];

    res.json({ memberships, invites });
  } catch (err) {
    handleRouteError(err, 'GET /garages/my', res);
  }
});

// POST /api/garages/switch - Switch active garage
router.post('/switch', authenticate, async (req, res) => {
  try {
    const { garageId } = req.body;
    if (!garageId) {
      return res.status(400).json({ error: 'garageId is required' });
    }

    const membership = await prisma.garageMembership.findUnique({
      where: { userId_garageId: { userId: req.user.id, garageId } },
      include: { garage: true }
    });

    if (!membership || membership.status !== 'active') {
      return res.status(403).json({ error: 'You do not have an active membership in this garage.' });
    }
    if (!membership.garage || membership.garage.status === 'deleted') {
      return res.status(404).json({ error: 'Garage is no longer available.' });
    }

    await prisma.user.update({
      where: { id: req.user.id },
      data: {
        garageId: membership.garageId,
        garageName: membership.garage.name,
        role: membership.role,
        permissions: membership.permissions,
        ownerId: membership.garage.ownerId
      }
    });

    const session = await buildUserSessionPayload(req.user.id, membership.garageId);
    res.json({ ...session, membership });
  } catch (err) {
    handleRouteError(err, 'POST /garages/switch', res);
  }
});

// POST /api/garages/register - Register a new garage for the logged-in user
router.post('/register', authenticate, async (req, res) => {
  try {
    const { name, address, phone, email, description, services } = req.body;
    if (!name || !String(name).trim()) {
      return res.status(400).json({ error: 'Garage name is required' });
    }
    if (!address || !String(address).trim()) {
      return res.status(400).json({ error: 'Garage address is required' });
    }

    const user = await prisma.user.findUnique({ where: { id: req.user.id } });
    if (!user) return res.status(404).json({ error: 'User not found' });

    const result = await prisma.$transaction(async (tx) => {
      let settings = await tx.platformSettings.findUnique({ where: { id: 'singleton' } });
      if (!settings) {
        settings = await tx.platformSettings.create({
          data: {
            id: 'singleton',
            plans: [],
            paymentMethods: [],
            taxRate: 15.0,
            platformFees: 0.0,
            trialDays: 7,
            garageIdCounter: 0
          }
        });
      }

      const updatedSettings = await tx.platformSettings.update({
        where: { id: 'singleton' },
        data: { garageIdCounter: { increment: 1 } }
      });
      const countStr = updatedSettings.garageIdCounter.toString().padStart(7, '0');
      const displayId = `12-${countStr.slice(0, 4)}-${countStr.slice(4)}`;

      const garage = await tx.garage.create({
        data: {
          displayId,
          ownerId: user.email,
          ownerUserId: user.id,
          name: String(name).trim(),
          address: String(address).trim(),
          phone: phone ? String(phone).trim() : user.phone,
          email: email ? String(email).trim() : user.email,
          ownerName: user.name,
          description: description ? String(description).trim() : null,
          services: services ? String(services).trim() : null,
          status: 'active'
        }
      });

      const membership = await tx.garageMembership.create({
        data: {
          userId: user.id,
          garageId: garage.id,
          role: 'admin',
          permissions: ['all'],
          status: 'active'
        },
        include: { garage: true }
      });

      await tx.user.update({
        where: { id: user.id },
        data: {
          garageId: garage.id,
          garageName: garage.name,
          role: 'admin',
          permissions: ['all'],
          ownerId: garage.ownerId
        }
      });

      return { garage, membership };
    });

    const session = await buildUserSessionPayload(user.id, result.garage.id);
    res.status(201).json({ ...result, ...session });
  } catch (err) {
    handleRouteError(err, 'POST /garages/register', res);
  }
});

// POST /api/garages/join - Join a garage (as customer, employee request, or via inviteCode)
router.post('/join', authenticate, async (req, res) => {
  try {
    const { garageId, displayId, role, inviteCode } = req.body;
    const user = await prisma.user.findUnique({ where: { id: req.user.id } });
    if (!user) return res.status(404).json({ error: 'User not found' });

    // 1. Join via invite code
    if (inviteCode && String(inviteCode).trim()) {
      const code = String(inviteCode).trim().toUpperCase();
      const invite = await prisma.garageInvite.findUnique({
        where: { code },
        include: { garage: true }
      });

      if (!invite || invite.status !== 'pending') {
        return res.status(404).json({ error: 'Invalid or already used invitation code.' });
      }
      if (invite.expiresAt && invite.expiresAt < new Date()) {
        return res.status(400).json({ error: 'This invitation code has expired.' });
      }
      if (invite.email && invite.email.toLowerCase() !== user.email.toLowerCase()) {
        return res.status(403).json({ error: 'This invitation was issued for a different email address.' });
      }
      if (invite.phone && invite.phone !== user.phone) {
        return res.status(403).json({ error: 'This invitation was issued for a different phone number.' });
      }

      const targetPerms = invite.permissions?.length
        ? invite.permissions
        : (DEFAULT_ROLE_PERMISSIONS[invite.role] || []);

      const result = await prisma.$transaction(async (tx) => {
        const membership = await tx.garageMembership.upsert({
          where: { userId_garageId: { userId: user.id, garageId: invite.garageId } },
          update: {
            role: invite.role,
            permissions: targetPerms,
            status: 'active',
            invitedBy: invite.invitedBy,
            leftAt: null,
            removedAt: null,
            removedBy: null
          },
          create: {
            userId: user.id,
            garageId: invite.garageId,
            role: invite.role,
            permissions: targetPerms,
            status: 'active',
            invitedBy: invite.invitedBy
          },
          include: { garage: true }
        });

        await tx.garageInvite.update({
          where: { id: invite.id },
          data: { status: 'accepted' }
        });

        if (EMPLOYEE_ROLES.includes(invite.role)) {
          await tx.staff.upsert({
            where: { garageId_userId: { garageId: invite.garageId, userId: user.id } },
            update: { role: invite.role, status: 'active', name: user.name, phone: user.phone },
            create: {
              garageId: invite.garageId,
              userId: user.id,
              name: user.name,
              role: invite.role,
              phone: user.phone,
              status: 'active'
            }
          });
        }

        await tx.user.update({
          where: { id: user.id },
          data: {
            garageId: invite.garageId,
            garageName: invite.garage.name,
            role: invite.role,
            permissions: targetPerms,
            ownerId: invite.garage.ownerId
          }
        });

        return membership;
      });

      const session = await buildUserSessionPayload(user.id, invite.garageId);
      return res.json({ membership: result, ...session, message: `Joined ${invite.garage.name} as ${invite.role}` });
    }

    // 2. Join by garageId or displayId
    let garage = null;
    if (garageId) {
      garage = await prisma.garage.findUnique({ where: { id: garageId } });
    } else if (displayId) {
      garage = await prisma.garage.findUnique({ where: { displayId: String(displayId).trim() } });
    }
    if (!garage) {
      return res.status(404).json({ error: 'Selected garage not found.' });
    }
    if (garage.status !== 'active') {
      return res.status(400).json({ error: 'Selected garage is currently inactive.' });
    }

    const requestedRole = role && EMPLOYEE_ROLES.includes(role) ? role : 'customer';
    const existingMembership = await prisma.garageMembership.findUnique({
      where: { userId_garageId: { userId: user.id, garageId: garage.id } }
    });

    if (existingMembership && existingMembership.status === 'active') {
      return res.status(400).json({ error: `You are already an active member of ${garage.name}.` });
    }

    if (requestedRole === 'customer') {
      const perms = DEFAULT_ROLE_PERMISSIONS.customer;
      const result = await prisma.$transaction(async (tx) => {
        const membership = await tx.garageMembership.upsert({
          where: { userId_garageId: { userId: user.id, garageId: garage.id } },
          update: {
            role: 'customer',
            permissions: perms,
            status: 'active',
            leftAt: null,
            removedAt: null,
            removedBy: null
          },
          create: {
            userId: user.id,
            garageId: garage.id,
            role: 'customer',
            permissions: perms,
            status: 'active'
          },
          include: { garage: true }
        });

        // Ensure Customer record exists for this garage without duplicating User
        const existingCustomer = await tx.customer.findFirst({
          where: {
            garageId: garage.id,
            OR: [{ userId: user.id }, { phone: user.phone }]
          }
        });
        if (existingCustomer) {
          if (!existingCustomer.userId) {
            await tx.customer.update({
              where: { id: existingCustomer.id },
              data: { userId: user.id }
            });
          }
        } else {
          await tx.customer.create({
            data: {
              garageId: garage.id,
              userId: user.id,
              name: user.name,
              phone: user.phone,
              email: user.email,
              address: user.address || null
            }
          });
        }

        await tx.user.update({
          where: { id: user.id },
          data: {
            garageId: garage.id,
            garageName: garage.name,
            role: 'customer',
            permissions: perms,
            ownerId: garage.ownerId
          }
        });

        return membership;
      });

      const session = await buildUserSessionPayload(user.id, garage.id);
      return res.status(201).json({ membership: result, ...session, message: `Joined ${garage.name} as customer.` });
    } else {
      // Employee join request -> pending admin approval
      const perms = DEFAULT_ROLE_PERMISSIONS[requestedRole] || [];
      const membership = await prisma.garageMembership.upsert({
        where: { userId_garageId: { userId: user.id, garageId: garage.id } },
        update: {
          role: requestedRole,
          permissions: perms,
          status: 'pending',
          leftAt: null,
          removedAt: null,
          removedBy: null
        },
        create: {
          userId: user.id,
          garageId: garage.id,
          role: requestedRole,
          permissions: perms,
          status: 'pending'
        },
        include: { garage: true }
      });

      const session = await buildUserSessionPayload(user.id, req.garageId);
      return res.status(201).json({
        membership,
        ...session,
        pending: true,
        message: `Join request sent to ${garage.name}. Waiting for garage admin approval.`
      });
    }
  } catch (err) {
    handleRouteError(err, 'POST /garages/join', res);
  }
});

// POST /api/garages/:garageId/leave - Leave a garage without deleting user or historical data
router.post('/:garageId/leave', authenticate, async (req, res) => {
  try {
    const { garageId } = req.params;
    const membership = await prisma.garageMembership.findUnique({
      where: { userId_garageId: { userId: req.user.id, garageId } }
    });

    if (!membership || membership.status !== 'active') {
      return res.status(404).json({ error: 'Active membership not found for this garage.' });
    }

    if (membership.role === 'admin') {
      const otherAdmins = await prisma.garageMembership.count({
        where: { garageId, role: 'admin', status: 'active', userId: { not: req.user.id } }
      });
      if (otherAdmins === 0) {
        return res.status(400).json({
          error: 'You are the only active admin of this garage. Assign another admin before leaving.'
        });
      }
    }

    await prisma.$transaction(async (tx) => {
      await tx.garageMembership.update({
        where: { id: membership.id },
        data: { status: 'left', leftAt: new Date() }
      });

      await tx.staff.updateMany({
        where: { garageId, userId: req.user.id },
        data: { status: 'inactive' }
      });

      await tx.employee.updateMany({
        where: { garageId, userId: req.user.id },
        data: { status: 'inactive' }
      });

      // Switch user's default garage if they left their current active garage
      const nextMembership = await tx.garageMembership.findFirst({
        where: { userId: req.user.id, status: 'active', garageId: { not: garageId } },
        include: { garage: true },
        orderBy: { joinedAt: 'asc' }
      });

      await tx.user.update({
        where: { id: req.user.id },
        data: {
          garageId: nextMembership?.garageId || null,
          garageName: nextMembership?.garage?.name || null,
          role: nextMembership?.role || membership.role,
          permissions: nextMembership?.permissions || [],
          ownerId: nextMembership?.garage?.ownerId || req.user.ownerId || ''
        }
      });
    });

    const session = await buildUserSessionPayload(req.user.id);
    res.json({ message: 'Successfully left the garage.', ...session });
  } catch (err) {
    handleRouteError(err, 'POST /garages/:garageId/leave', res);
  }
});

// POST /api/garages/invites/:inviteId/respond - Accept or decline an invite
router.post('/invites/:inviteId/respond', authenticate, async (req, res) => {
  try {
    const { inviteId } = req.params;
    const { action } = req.body; // 'accept' | 'decline'

    const user = await prisma.user.findUnique({ where: { id: req.user.id } });
    if (!user) return res.status(404).json({ error: 'User not found' });

    const invite = await prisma.garageInvite.findUnique({
      where: { id: inviteId },
      include: { garage: true }
    });
    if (!invite || invite.status !== 'pending') {
      return res.status(404).json({ error: 'Invitation not found or no longer pending.' });
    }

    const emailMatch = invite.email && invite.email.toLowerCase() === user.email.toLowerCase();
    const phoneMatch = invite.phone && invite.phone === user.phone;
    if (!emailMatch && !phoneMatch) {
      return res.status(403).json({ error: 'This invitation does not belong to your account.' });
    }

    if (action === 'decline') {
      await prisma.garageInvite.update({
        where: { id: invite.id },
        data: { status: 'revoked' }
      });
      await prisma.garageMembership.updateMany({
        where: { userId: user.id, garageId: invite.garageId, status: 'invited' },
        data: { status: 'left', leftAt: new Date() }
      });
      const session = await buildUserSessionPayload(user.id, req.garageId);
      return res.json({ message: 'Invitation declined.', ...session });
    }

    const targetPerms = invite.permissions?.length
      ? invite.permissions
      : (DEFAULT_ROLE_PERMISSIONS[invite.role] || []);

    await prisma.$transaction(async (tx) => {
      await tx.garageMembership.upsert({
        where: { userId_garageId: { userId: user.id, garageId: invite.garageId } },
        update: {
          role: invite.role,
          permissions: targetPerms,
          status: 'active',
          invitedBy: invite.invitedBy,
          leftAt: null,
          removedAt: null,
          removedBy: null
        },
        create: {
          userId: user.id,
          garageId: invite.garageId,
          role: invite.role,
          permissions: targetPerms,
          status: 'active',
          invitedBy: invite.invitedBy
        }
      });

      await tx.garageInvite.update({
        where: { id: invite.id },
        data: { status: 'accepted' }
      });

      if (EMPLOYEE_ROLES.includes(invite.role)) {
        await tx.staff.upsert({
          where: { garageId_userId: { garageId: invite.garageId, userId: user.id } },
          update: { role: invite.role, status: 'active', name: user.name, phone: user.phone },
          create: {
            garageId: invite.garageId,
            userId: user.id,
            name: user.name,
            role: invite.role,
            phone: user.phone,
            status: 'active'
          }
        });
      }

      await tx.user.update({
        where: { id: user.id },
        data: {
          garageId: invite.garageId,
          garageName: invite.garage.name,
          role: invite.role,
          permissions: targetPerms,
          ownerId: invite.garage.ownerId
        }
      });
    });

    const session = await buildUserSessionPayload(user.id, invite.garageId);
    res.json({ message: `Joined ${invite.garage.name} as ${invite.role}.`, ...session });
  } catch (err) {
    handleRouteError(err, 'POST /garages/invites/:inviteId/respond', res);
  }
});

// GET /api/garages/:garageId/requests - Admin/Manager: view pending join requests and active invites
router.get('/:garageId/requests', authenticate, async (req, res) => {
  try {
    const { garageId } = req.params;
    if (req.user.role !== 'coder') {
      const adminMembership = await prisma.garageMembership.findUnique({
        where: { userId_garageId: { userId: req.user.id, garageId } }
      });
      if (!adminMembership || adminMembership.status !== 'active' || !['admin', 'manager'].includes(adminMembership.role)) {
        return res.status(403).json({ error: 'Only garage admins or managers can view join requests.' });
      }
    }

    const pendingRequests = await prisma.garageMembership.findMany({
      where: { garageId, status: { in: ['pending', 'invited'] } },
      include: {
        user: { select: { id: true, name: true, email: true, phone: true } }
      },
      orderBy: { joinedAt: 'desc' }
    });

    const invites = await prisma.garageInvite.findMany({
      where: { garageId, status: 'pending' },
      orderBy: { createdAt: 'desc' }
    });

    res.json({ pendingRequests, invites });
  } catch (err) {
    handleRouteError(err, 'GET /garages/:garageId/requests', res);
  }
});

// POST /api/garages/:garageId/invites - Admin/Manager: create an employee invite
router.post('/:garageId/invites', authenticate, async (req, res) => {
  try {
    const { garageId } = req.params;
    const { email, phone, role, permissions } = req.body;

    if (req.user.role !== 'coder') {
      const adminMembership = await prisma.garageMembership.findUnique({
        where: { userId_garageId: { userId: req.user.id, garageId } }
      });
      if (!adminMembership || adminMembership.status !== 'active' || !['admin', 'manager'].includes(adminMembership.role)) {
        return res.status(403).json({ error: 'Only garage admins or managers can send invitations.' });
      }
    }

    const targetRole = role || 'mechanic';
    const targetPerms = Array.isArray(permissions) && permissions.length > 0
      ? permissions
      : (DEFAULT_ROLE_PERMISSIONS[targetRole] || []);

    const code = generateInviteCode();
    const expiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000); // 14 days

    const invite = await prisma.garageInvite.create({
      data: {
        garageId,
        email: email ? String(email).trim() : null,
        phone: phone ? String(phone).trim() : null,
        role: targetRole,
        permissions: targetPerms,
        code,
        invitedBy: req.user.id,
        status: 'pending',
        expiresAt
      }
    });

    res.status(201).json(invite);
  } catch (err) {
    handleRouteError(err, 'POST /garages/:garageId/invites', res);
  }
});

// PATCH /api/garages/:garageId/requests/:membershipId - Approve or reject join request
router.patch('/:garageId/requests/:membershipId', authenticate, async (req, res) => {
  try {
    const { garageId, membershipId } = req.params;
    const { action, role, permissions } = req.body; // 'approve' | 'reject'

    if (req.user.role !== 'coder') {
      const adminMembership = await prisma.garageMembership.findUnique({
        where: { userId_garageId: { userId: req.user.id, garageId } }
      });
      if (!adminMembership || adminMembership.status !== 'active' || !['admin', 'manager'].includes(adminMembership.role)) {
        return res.status(403).json({ error: 'Only garage admins or managers can manage join requests.' });
      }
    }

    const membership = await prisma.garageMembership.findUnique({
      where: { id: membershipId },
      include: { user: true }
    });
    if (!membership || membership.garageId !== garageId) {
      return res.status(404).json({ error: 'Join request not found.' });
    }

    if (action === 'reject') {
      const updated = await prisma.garageMembership.update({
        where: { id: membershipId },
        data: { status: 'removed', removedAt: new Date(), removedBy: req.user.id }
      });
      return res.json({ message: 'Join request rejected.', membership: updated });
    }

    const finalRole = role || membership.role;
    const finalPerms = Array.isArray(permissions) && permissions.length > 0
      ? permissions
      : (DEFAULT_ROLE_PERMISSIONS[finalRole] || membership.permissions);

    const updated = await prisma.$transaction(async (tx) => {
      const m = await tx.garageMembership.update({
        where: { id: membershipId },
        data: {
          status: 'active',
          role: finalRole,
          permissions: finalPerms,
          invitedBy: req.user.id,
          removedAt: null,
          removedBy: null
        }
      });

      if (EMPLOYEE_ROLES.includes(finalRole)) {
        await tx.staff.upsert({
          where: { garageId_userId: { garageId, userId: membership.userId } },
          update: { role: finalRole, status: 'active', name: membership.user.name, phone: membership.user.phone },
          create: {
            garageId,
            userId: membership.userId,
            name: membership.user.name,
            role: finalRole,
            phone: membership.user.phone,
            status: 'active'
          }
        });
      }

      return m;
    });

    res.json({ message: 'Join request approved.', membership: updated });
  } catch (err) {
    handleRouteError(err, 'PATCH /garages/:garageId/requests/:membershipId', res);
  }
});

// DELETE /api/garages/:garageId/members/:userId - Remove a member from THIS garage only
router.delete('/:garageId/members/:userId', authenticate, async (req, res) => {
  try {
    const { garageId, userId } = req.params;

    if (req.user.role !== 'coder') {
      const adminMembership = await prisma.garageMembership.findUnique({
        where: { userId_garageId: { userId: req.user.id, garageId } }
      });
      if (!adminMembership || adminMembership.status !== 'active' || !['admin', 'manager'].includes(adminMembership.role)) {
        return res.status(403).json({ error: 'Only garage admins or managers can remove members.' });
      }
    }

    const targetMembership = await prisma.garageMembership.findUnique({
      where: { userId_garageId: { userId, garageId } }
    });
    if (!targetMembership) {
      return res.status(404).json({ error: 'Member not found in this garage.' });
    }

    await prisma.$transaction(async (tx) => {
      await tx.garageMembership.update({
        where: { id: targetMembership.id },
        data: {
          status: 'removed',
          removedAt: new Date(),
          removedBy: req.user.id
        }
      });

      await tx.staff.updateMany({
        where: { garageId, userId },
        data: { status: 'inactive' }
      });

      await tx.employee.updateMany({
        where: { garageId, userId },
        data: { status: 'inactive' }
      });

      // If the removed user's active garage was this garage, switch them to another active one (or null)
      const targetUser = await tx.user.findUnique({ where: { id: userId }, select: { garageId: true } });
      if (targetUser && targetUser.garageId === garageId) {
        const nextMembership = await tx.garageMembership.findFirst({
          where: { userId, status: 'active', garageId: { not: garageId } },
          include: { garage: true },
          orderBy: { joinedAt: 'asc' }
        });

        await tx.user.update({
          where: { id: userId },
          data: {
            garageId: nextMembership?.garageId || null,
            garageName: nextMembership?.garage?.name || null,
            role: nextMembership?.role || targetMembership.role,
            permissions: nextMembership?.permissions || []
          }
        });
      }
    });

    res.json({ message: 'Member access revoked for this garage. User account and historical records preserved.' });
  } catch (err) {
    handleRouteError(err, 'DELETE /garages/:garageId/members/:userId', res);
  }
});

module.exports = router;
