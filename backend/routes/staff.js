const express = require('express');
const bcrypt = require('bcryptjs');
const { authenticate, requireRole } = require('../middleware/auth');
const { handleRouteError } = require('../middleware/errorHandler');
const router = express.Router();
const prisma = require('../db');
const { validateStrongPassword } = require('../utils/passwordPolicy');

const STAFF_ROLES = ['admin', 'mechanic', 'receptionist', 'cashier', 'storekeeper', 'manager', 'inventoryManager'];

// Role-based default permissions
const ROLE_DEFAULTS = {
  admin:            ['all'],
  manager:          ['repairs_view', 'repairs_manage', 'customers_manage', 'vehicles_manage', 'appointments_manage', 'billing_manage', 'inventory_manage', 'staff_manage', 'activity_view'],
  cashier:          ['repairs_view', 'billing_manage', 'customers_manage', 'appointments_manage'],
  mechanic:         ['repairs_view'],
  receptionist:     ['repairs_view', 'customers_manage', 'vehicles_manage', 'appointments_manage'],
  storekeeper:      ['inventory_manage'],
  inventoryManager: ['inventory_manage', 'repairs_view'],
  customer:         ['my_data_view']
};

// GET /api/staff - Get all staff & employees for the active garage
router.get('/', authenticate, async (req, res) => {
  try {
    const garageId = req.garageId || req.user.garageId;
    if (!garageId) {
      return res.status(400).json({ error: 'No active garage selected.' });
    }

    const [memberships, directUsers, staffRecords, employeeRecords] = await Promise.all([
      prisma.garageMembership.findMany({
        where: {
          garageId,
          status: { in: ['active', 'suspended', 'inactive'] },
          role: { in: STAFF_ROLES }
        },
        include: {
          user: {
            select: {
              id: true, name: true, email: true, phone: true,
              address: true, createdAt: true, status: true
            }
          }
        },
        orderBy: { joinedAt: 'asc' }
      }),
      prisma.user.findMany({
        where: {
          garageId,
          role: { in: STAFF_ROLES },
          status: { not: 'deleted' }
        },
        select: {
          id: true, name: true, email: true, phone: true,
          role: true, status: true, address: true, permissions: true, createdAt: true
        }
      }),
      prisma.staff.findMany({
        where: { garageId },
        include: {
          user: {
            select: {
              id: true, name: true, email: true, phone: true,
              address: true, permissions: true, createdAt: true
            }
          }
        }
      }),
      prisma.employee.findMany({
        where: { garageId, isDeleted: false },
        orderBy: { createdAt: 'desc' }
      })
    ]);

    const seenUserIds = new Set();
    const seenPhones = new Set();
    const staffList = [];

    for (const m of memberships) {
      if (!m.user) continue;
      seenUserIds.add(m.user.id);
      if (m.user.phone) seenPhones.add(m.user.phone);
      staffList.push({
        id: m.user.id,
        membershipId: m.id,
        name: m.user.name,
        email: m.user.email,
        phone: m.user.phone,
        role: m.role,
        status: m.status,
        address: m.user.address,
        permissions: m.permissions || [],
        createdAt: m.joinedAt || m.user.createdAt,
        garageId: m.garageId
      });
    }

    for (const u of directUsers) {
      if (seenUserIds.has(u.id)) continue;
      seenUserIds.add(u.id);
      if (u.phone) seenPhones.add(u.phone);
      staffList.push({
        id: u.id,
        name: u.name,
        email: u.email,
        phone: u.phone,
        role: u.role,
        status: u.status,
        address: u.address,
        permissions: u.permissions || [],
        createdAt: u.createdAt,
        garageId
      });
    }

    for (const s of staffRecords) {
      if (s.userId && seenUserIds.has(s.userId)) continue;
      if (s.phone && seenPhones.has(s.phone)) continue;
      if (s.userId) seenUserIds.add(s.userId);
      if (s.phone) seenPhones.add(s.phone);
      staffList.push({
        id: s.userId || s.id,
        staffId: s.id,
        name: s.name,
        email: s.user?.email || null,
        phone: s.phone,
        role: s.role,
        status: s.status || 'active',
        address: s.user?.address || null,
        permissions: s.user?.permissions || [],
        createdAt: s.joinDate || s.user?.createdAt,
        garageId
      });
    }

    for (const emp of employeeRecords) {
      if (emp.userId && seenUserIds.has(emp.userId)) continue;
      if (emp.phone && seenPhones.has(emp.phone)) continue;
      if (emp.userId) seenUserIds.add(emp.userId);
      if (emp.phone) seenPhones.add(emp.phone);
      staffList.push({
        id: emp.userId || emp.id,
        employeeId: emp.id,
        isEmployeeOnly: !emp.userId,
        name: emp.fullName,
        email: emp.email || null,
        phone: emp.phone,
        role: emp.department || 'mechanic',
        status: emp.status || 'active',
        address: null,
        permissions: [],
        createdAt: emp.hireDate || emp.createdAt,
        garageId
      });
    }

    res.json(staffList);
  } catch (err) {
    handleRouteError(err, 'GET /staff', res);
  }
});

// POST /api/staff - Create a new staff User or link an existing User to this garage
router.post('/', authenticate, requireRole('admin', 'manager', 'coder'), async (req, res) => {
  try {
    const garageId = req.garageId || req.user.garageId;
    if (!garageId) {
      return res.status(400).json({ error: 'No active garage selected.' });
    }

    const { name, phone, email, role, address, password } = req.body;
    if (!name || !phone) {
      return res.status(400).json({ error: 'Name and phone are required' });
    }

    const staffRole = role || 'mechanic';
    if (staffRole === 'customer') {
      return res.status(400).json({ error: 'Cannot create a customer account via staff routes' });
    }

    const finalPhone = phone.trim();
    const finalEmail = (email && email.trim() !== '') ? email.trim() : `${finalPhone}@mechpro.staff`;

    const existingUser = await prisma.user.findFirst({
      where: { OR: [{ phone: finalPhone }, { email: finalEmail }] }
    });

    if (!existingUser && !password) {
      return res.status(400).json({ error: 'Password is required for new staff accounts' });
    }
    if (!existingUser && staffRole === 'admin') {
      const pwCheck = validateStrongPassword(password);
      if (!pwCheck.valid) {
        return res.status(400).json({ error: pwCheck.message });
      }
    }

    if (existingUser) {
      const existingMembership = await prisma.garageMembership.findUnique({
        where: { userId_garageId: { userId: existingUser.id, garageId } }
      });
      if (existingMembership && existingMembership.status === 'active' && STAFF_ROLES.includes(existingMembership.role)) {
        return res.status(400).json({ error: 'This user is already an active staff member in this garage.' });
      }
    }

    const hashedPassword = existingUser ? null : await bcrypt.hash(password, 10);
    const permissions = ROLE_DEFAULTS[staffRole] || [];
    const garage = await prisma.garage.findUnique({ where: { id: garageId } });

    const result = await prisma.$transaction(async (tx) => {
      let user = existingUser;
      if (!user) {
        user = await tx.user.create({
          data: {
            ownerId: garage?.ownerId || req.user.ownerId || req.user.id,
            name: name.trim(),
            email: finalEmail,
            phone: finalPhone,
            password: hashedPassword,
            role: staffRole,
            garageName: garage?.name || null,
            address: address ? address.trim() : null,
            status: 'active',
            permissions,
            garageId
          }
        });
      }

      const membership = await tx.garageMembership.upsert({
        where: { userId_garageId: { userId: user.id, garageId } },
        update: {
          role: staffRole,
          permissions,
          status: 'active',
          invitedBy: req.user.id,
          leftAt: null,
          removedAt: null,
          removedBy: null
        },
        create: {
          userId: user.id,
          garageId,
          role: staffRole,
          permissions,
          status: 'active',
          invitedBy: req.user.id
        }
      });

      const existingStaff = await tx.staff.findFirst({
        where: { garageId, userId: user.id }
      });

      const staff = existingStaff
        ? await tx.staff.update({
            where: { id: existingStaff.id },
            data: {
              name: user.name,
              role: staffRole,
              phone: user.phone,
              status: 'active'
            }
          })
        : await tx.staff.create({
            data: {
              userId: user.id,
              garageId,
              name: user.name,
              role: staffRole,
              phone: user.phone,
              status: 'active'
            }
          });

      return {
        id: user.id,
        membershipId: membership.id,
        staffId: staff.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: staffRole,
        status: 'active',
        address: user.address,
        permissions,
        garageId
      };
    });

    res.status(201).json(result);
  } catch (err) {
    handleRouteError(err, 'POST /staff', res);
  }
});

// PUT /api/staff/:id - Update staff member in THIS garage
router.put('/:id', authenticate, requireRole('admin', 'manager', 'coder'), async (req, res) => {
  try {
    const garageId = req.garageId || req.user.garageId;
    const { id } = req.params;
    const { name, phone, email, role, address, password, status, permissions } = req.body;

    if (role === 'customer') {
      return res.status(400).json({ error: 'Cannot change a staff member to customer role' });
    }

    const membership = await prisma.garageMembership.findUnique({
      where: { userId_garageId: { userId: id, garageId } },
      include: { user: true }
    });
    if (!membership) return res.status(404).json({ error: 'Staff member not found in this garage' });

    const targetRole = role || membership.role;
    if (targetRole === 'admin' && password && password.trim() !== '') {
      const pwCheck = validateStrongPassword(password);
      if (!pwCheck.valid) {
        return res.status(400).json({ error: pwCheck.message });
      }
    }

    const finalPhone = phone ? phone.trim() : undefined;
    const finalEmail = (email && email.trim() !== '') ? email.trim() : undefined;

    const result = await prisma.$transaction(async (tx) => {
      const userUpdates = {
        name: name ? name.trim() : undefined,
        phone: finalPhone,
        email: finalEmail,
        address: address ? address.trim() : (address === '' ? null : undefined)
      };

      if (password && password.trim() !== '') {
        userUpdates.password = await bcrypt.hash(password, 10);
      }

      const updatedUser = await tx.user.update({
        where: { id },
        data: userUpdates,
        select: { id: true, name: true, email: true, phone: true, address: true }
      });

      const updatedMembership = await tx.garageMembership.update({
        where: { userId_garageId: { userId: id, garageId } },
        data: {
          role: role || undefined,
          status: status || undefined,
          permissions: permissions || undefined
        }
      });

      await tx.staff.updateMany({
        where: { garageId, userId: id },
        data: {
          name: name ? name.trim() : undefined,
          role: role || undefined,
          phone: finalPhone,
          status: status || undefined
        }
      });

      return {
        ...updatedUser,
        role: updatedMembership.role,
        status: updatedMembership.status,
        permissions: updatedMembership.permissions,
        garageId
      };
    });

    res.json(result);
  } catch (err) {
    handleRouteError(err, 'PUT /staff/:id', res);
  }
});

// DELETE /api/staff/:id - Revoke staff access to THIS garage only (preserve User & historical data)
router.delete('/:id', authenticate, requireRole('admin', 'manager', 'coder'), async (req, res) => {
  try {
    const garageId = req.garageId || req.user.garageId;
    const { id } = req.params;

    const membership = await prisma.garageMembership.findUnique({
      where: { userId_garageId: { userId: id, garageId } }
    });
    if (!membership) return res.status(404).json({ error: 'Staff member not found in this garage' });
    if (id === req.user.id) return res.status(400).json({ error: 'You cannot remove yourself here. Use Leave Garage instead.' });

    await prisma.$transaction(async (tx) => {
      await tx.garageMembership.update({
        where: { id: membership.id },
        data: {
          status: 'removed',
          removedAt: new Date(),
          removedBy: req.user.id
        }
      });

      await tx.staff.updateMany({
        where: { garageId, userId: id },
        data: { status: 'inactive' }
      });

      await tx.employee.updateMany({
        where: { garageId, userId: id },
        data: { status: 'inactive' }
      });

      const targetUser = await tx.user.findUnique({ where: { id }, select: { garageId: true } });
      if (targetUser && targetUser.garageId === garageId) {
        const nextMembership = await tx.garageMembership.findFirst({
          where: { userId: id, status: 'active', garageId: { not: garageId } },
          include: { garage: true },
          orderBy: { joinedAt: 'asc' }
        });

        await tx.user.update({
          where: { id },
          data: {
            garageId: nextMembership?.garageId || null,
            garageName: nextMembership?.garage?.name || null,
            role: nextMembership?.role || membership.role,
            permissions: nextMembership?.permissions || []
          }
        });
      }
    });

    res.json({ success: true, message: 'Staff access revoked for this garage. Historical records preserved.' });
  } catch (err) {
    handleRouteError(err, 'DELETE /staff/:id', res);
  }
});

// PATCH /api/staff/:id/status - Toggle active/suspended status in THIS garage
router.patch('/:id/status', authenticate, requireRole('admin', 'manager', 'coder'), async (req, res) => {
  try {
    const garageId = req.garageId || req.user.garageId;
    const { id } = req.params;
    const { status } = req.body;

    const updated = await prisma.garageMembership.update({
      where: { userId_garageId: { userId: id, garageId } },
      data: { status },
      select: { userId: true, status: true }
    });

    await prisma.staff.updateMany({
      where: { garageId, userId: id },
      data: { status }
    });

    res.json({ id: updated.userId, status: updated.status });
  } catch (err) {
    handleRouteError(err, 'PATCH /staff/:id/status', res);
  }
});

// PATCH /api/staff/:id/permissions - Update permissions in THIS garage
router.patch('/:id/permissions', authenticate, requireRole('admin', 'manager', 'coder'), async (req, res) => {
  try {
    const garageId = req.garageId || req.user.garageId;
    const { id } = req.params;
    const { permissions } = req.body;

    const updated = await prisma.garageMembership.update({
      where: { userId_garageId: { userId: id, garageId } },
      data: { permissions },
      select: { userId: true, permissions: true }
    });

    res.json({ id: updated.userId, permissions: updated.permissions });
  } catch (err) {
    handleRouteError(err, 'PATCH /staff/:id/permissions', res);
  }
});

module.exports = router;
