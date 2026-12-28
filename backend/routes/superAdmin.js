const express = require('express');
const { authenticate, requireRole } = require('../middleware/auth');
const { handleRouteError } = require('../middleware/errorHandler');
const { recordAuditLog, createPlatformNotification } = require('../utils/platformControls');

const router = express.Router();
const prisma = require('../db');

// GET /api/super-admin/payment-requests - All pending payment requests
router.get('/payment-requests', authenticate, requireRole('superadmin', 'coder'), async (req, res) => {
  try {
    const requests = await prisma.paymentRequest.findMany({
      include: { admin: { select: { name: true, email: true, phone: true, garageName: true } } },
      orderBy: { createdAt: 'desc' }
    });
    res.json(requests);
  } catch (err) {
    handleRouteError(err, 'GET /super-admin/payment-requests', res);
  }
});

// PATCH /api/super-admin/payment-requests/:id/approve
router.patch('/payment-requests/:id/approve', authenticate, requireRole('superadmin', 'coder'), async (req, res) => {
  try {
    const { id } = req.params;
    const payReq = await prisma.paymentRequest.findUnique({ 
      where: { id },
      include: { admin: true }
    });
    if (!payReq) return res.status(404).json({ error: 'Request not found' });

    // Get plan duration from settings
    const settings = await prisma.platformSettings.findUnique({ where: { id: 'singleton' } });
    const plans = settings?.plans || [];
    const plan = plans.find(p => p.id === payReq.planId);
    const durationDays = plan?.duration || 30;

    // Cumulative stacking: add to existing expiry if still active
    const now = new Date();
    const admin = payReq.admin;
    const currentExpiry = admin.expiryDate ? new Date(admin.expiryDate) : now;
    const baseDate = currentExpiry > now ? currentExpiry : now;
    const newExpiry = new Date(baseDate);
    newExpiry.setDate(newExpiry.getDate() + durationDays);

    // Update payment request and user expiry in a transaction
    const [updatedRequest, updatedAdmin] = await prisma.$transaction([
      prisma.paymentRequest.update({
        where: { id },
        data: { status: 'approved', approvedAt: now }
      }),
      prisma.user.update({
        where: { id: payReq.adminId },
        data: { expiryDate: newExpiry, status: 'active' }
      })
    ]);

    res.json({ request: updatedRequest, updatedAdmin });
  } catch (err) {
    handleRouteError(err, 'PATCH /super-admin/payment-requests/:id/approve', res);
  }
});

// PATCH /api/super-admin/payment-requests/:id/reject
router.patch('/payment-requests/:id/reject', authenticate, requireRole('superadmin', 'coder'), async (req, res) => {
  try {
    const { id } = req.params;
    const { rejectionReason } = req.body;

    const updated = await prisma.paymentRequest.update({
      where: { id },
      data: { status: 'rejected', rejectionReason }
    });
    res.json(updated);
  } catch (err) {
    handleRouteError(err, 'PATCH /super-admin/payment-requests/:id/reject', res);
  }
});

// GET /api/super-admin/users - All admin users
router.get('/users', authenticate, requireRole('superadmin', 'coder'), async (req, res) => {
  try {
    const users = await prisma.user.findMany({
      where: { role: { in: ['admin', 'superadmin'] } },
      select: {
        id: true, name: true, email: true, phone: true,
        role: true, status: true, garageName: true,
        expiryDate: true, createdAt: true
      }
    });
    res.json(users);
  } catch (err) {
    handleRouteError(err, 'GET /super-admin/users', res);
  }
});

// PATCH /api/super-admin/users/:id/suspend
router.patch('/users/:id/suspend', authenticate, requireRole('superadmin', 'coder'), async (req, res) => {
  try {
    const { id } = req.params;
    const user = await prisma.user.update({ where: { id }, data: { status: 'suspended' } });
    const { password: _, ...safe } = user;
    res.json(safe);
  } catch (err) {
    handleRouteError(err, 'PATCH /super-admin/users/:id/suspend', res);
  }
});

// PATCH /api/super-admin/users/:id/reinstate
router.patch('/users/:id/reinstate', authenticate, requireRole('superadmin', 'coder'), async (req, res) => {
  try {
    const { id } = req.params;
    const user = await prisma.user.update({
      where: { id },
      data: { status: 'active' }
    });
    const { password: _, ...safe } = user;
    res.json(safe);
  } catch (err) {
    handleRouteError(err, 'PATCH /super-admin/users/:id/reinstate', res);
  }
});

// PATCH /api/super-admin/users/:id/grant-unlimited
router.patch('/users/:id/grant-unlimited', authenticate, requireRole('superadmin', 'coder'), async (req, res) => {
  try {
    const { id } = req.params;
    const projectExpiry = new Date('2099-12-31');
    const user = await prisma.user.update({ 
      where: { id }, 
      data: { expiryDate: projectExpiry, status: 'active' } 
    });
    const { password: _, ...safe } = user;
    res.json(safe);
  } catch (err) {
    handleRouteError(err, 'PATCH /super-admin/users/:id/grant-unlimited', res);
  }
});

// PATCH /api/super-admin/users/:id/revoke-unlimited
router.patch('/users/:id/revoke-unlimited', authenticate, requireRole('superadmin', 'coder'), async (req, res) => {
  try {
    const { id } = req.params;
    const newExpiry = new Date();
    newExpiry.setDate(newExpiry.getDate() + 30);
    const user = await prisma.user.update({ 
      where: { id }, 
      data: { expiryDate: newExpiry } 
    });
    const { password: _, ...safe } = user;
    res.json(safe);
  } catch (err) {
    handleRouteError(err, 'PATCH /super-admin/users/:id/revoke-unlimited', res);
  }
});

// GET /api/super-admin/clients - All unique garages (including soft-deleted/archived for management)
router.get('/clients', authenticate, requireRole('superadmin', 'coder'), async (req, res) => {
  try {
    const [garages, approvedPayments] = await Promise.all([
      prisma.garage.findMany({
        include: {
          users: {
            select: {
              id: true, name: true, email: true, phone: true,
              role: true, status: true, expiryDate: true, createdAt: true
            }
          },
          _count: {
            select: { users: true, repairs: true, customers: true, vehicles: true, invoices: true }
          }
        },
        orderBy: { createdAt: 'desc' }
      }),
      prisma.paymentRequest.findMany({
        where: { status: 'approved' },
        select: { adminId: true, garageId: true, planId: true }
      })
    ]);
    const paidAdminIds = new Set(approvedPayments.map(p => p.adminId).filter(Boolean));
    const paidGarageIds = new Set(approvedPayments.map(p => p.garageId).filter(Boolean));

    const result = garages.map(g => {
      const adminUser = (g.users || []).find(u => u.role === 'admin') || null;
      const expiry = adminUser?.expiryDate ? new Date(adminUser.expiryDate) : null;
      let subscriptionType = 'trial';
      if (expiry && expiry.getFullYear() > 2090) {
        subscriptionType = 'unlimited';
      } else if ((adminUser && paidAdminIds.has(adminUser.id)) || paidGarageIds.has(g.id)) {
        subscriptionType = 'paid';
      }
      return {
        ...g,
        accounts: g.users || [],
        admin: adminUser?.name || g.ownerName || 'N/A',
        adminUser,
        subscriptionType
      };
    });
    res.json(result);
  } catch (err) {
    handleRouteError(err, 'GET /super-admin/clients', res);
  }
});

// PATCH /api/super-admin/clients/:garageId - Edit garage info
router.patch('/clients/:garageId', authenticate, requireRole('superadmin', 'coder'), async (req, res) => {
  try {
    const { garageId } = req.params;
    const existing = await prisma.garage.findUnique({ where: { id: garageId } });
    if (!existing) return res.status(404).json({ error: 'Garage not found' });

    const { name, address, phone, email, ownerName, description, services } = req.body || {};
    const updateData = {
      ...(name !== undefined && name.trim() ? { name: name.trim() } : {}),
      ...(address !== undefined ? { address } : {}),
      ...(phone !== undefined ? { phone } : {}),
      ...(email !== undefined ? { email } : {}),
      ...(ownerName !== undefined ? { ownerName } : {}),
      ...(description !== undefined ? { description } : {}),
      ...(services !== undefined ? { services } : {})
    };

    const updated = await prisma.garage.update({
      where: { id: garageId },
      data: updateData
    });

    if (updateData.name) {
      await prisma.user.updateMany({
        where: { garageId },
        data: { garageName: updateData.name }
      });
    }

    await recordAuditLog({
      garageId,
      userId: req.user.id,
      action: 'EDIT_GARAGE',
      details: `Updated garage "${updated.name}"`,
      previousValue: { name: existing.name, address: existing.address, phone: existing.phone, email: existing.email },
      newValue: { name: updated.name, address: updated.address, phone: updated.phone, email: updated.email }
    });

    res.json(updated);
  } catch (err) {
    handleRouteError(err, 'PATCH /super-admin/clients/:garageId', res);
  }
});

// PATCH /api/super-admin/clients/:garageId/status - Activate, Suspend, or Archive a garage
router.patch('/clients/:garageId/status', authenticate, requireRole('superadmin', 'coder'), async (req, res) => {
  try {
    const { garageId } = req.params;
    const { status, reason } = req.body || {};
    if (!['active', 'suspended', 'archived'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status. Must be active, suspended, or archived.' });
    }

    const existing = await prisma.garage.findUnique({
      where: { id: garageId },
      include: { users: { where: { role: 'admin' }, select: { id: true } } }
    });
    if (!existing) return res.status(404).json({ error: 'Garage not found' });

    const now = new Date();
    const updated = await prisma.$transaction(async (tx) => {
      const g = await tx.garage.update({
        where: { id: garageId },
        data: {
          status,
          isDeleted: status === 'archived' ? existing.isDeleted : false,
          suspendedAt: status === 'suspended' ? now : null,
          archivedAt: status === 'archived' ? now : null
        }
      });

      // Update users whose primary garage is this garage (and have no other active garage)
      if (status === 'suspended' || status === 'archived') {
        await tx.user.updateMany({
          where: { garageId, role: { not: 'coder' } },
          data: { status: 'suspended' }
        });
      } else if (status === 'active') {
        await tx.user.updateMany({
          where: { garageId, role: { not: 'coder' } },
          data: { status: 'active' }
        });
      }
      return g;
    });

    await recordAuditLog({
      garageId,
      userId: req.user.id,
      action: `GARAGE_STATUS_${status.toUpperCase()}`,
      details: reason || `Changed garage "${existing.name}" status from ${existing.status} to ${status}`,
      previousValue: { status: existing.status },
      newValue: { status }
    });

    for (const adm of existing.users || []) {
      await createPlatformNotification(req.app, {
        recipientId: adm.id,
        garageId,
        type: 'garage',
        title: `Garage ${status === 'active' ? 'Activated' : status === 'suspended' ? 'Suspended' : 'Archived'}`,
        message: reason || `Your garage "${existing.name}" status was updated to ${status}.`
      });
    }

    res.json({ success: true, garage: updated });
  } catch (err) {
    handleRouteError(err, 'PATCH /super-admin/clients/:garageId/status', res);
  }
});

// PATCH /api/super-admin/clients/:garageId/restore - Restore a soft-deleted or archived garage
router.patch('/clients/:garageId/restore', authenticate, requireRole('superadmin', 'coder'), async (req, res) => {
  try {
    const { garageId } = req.params;
    const existing = await prisma.garage.findUnique({
      where: { id: garageId },
      include: { users: { where: { role: 'admin' }, select: { id: true } } }
    });
    if (!existing) return res.status(404).json({ error: 'Garage not found' });

    const restored = await prisma.$transaction(async (tx) => {
      const g = await tx.garage.update({
        where: { id: garageId },
        data: {
          status: 'active',
          isDeleted: false,
          deletedAt: null,
          deletedBy: null,
          archivedAt: null,
          suspendedAt: null
        }
      });

      await tx.garageMembership.updateMany({
        where: { garageId, status: 'removed' },
        data: { status: 'active', removedAt: null, removedBy: null }
      });

      await tx.user.updateMany({
        where: { garageId, role: { not: 'coder' } },
        data: { status: 'active' }
      });

      return g;
    });

    await recordAuditLog({
      garageId,
      userId: req.user.id,
      action: 'RESTORE_GARAGE',
      details: `Restored garage "${existing.name}"`,
      previousValue: { status: existing.status, isDeleted: existing.isDeleted },
      newValue: { status: 'active', isDeleted: false }
    });

    for (const adm of existing.users || []) {
      await createPlatformNotification(req.app, {
        recipientId: adm.id,
        garageId,
        type: 'garage',
        title: 'Garage Restored',
        message: `Your garage "${existing.name}" has been restored and is now active.`
      });
    }

    res.json({ success: true, message: `Garage "${existing.name}" restored successfully.`, garage: restored });
  } catch (err) {
    handleRouteError(err, 'PATCH /super-admin/clients/:garageId/restore', res);
  }
});

// GET /api/super-admin/clients/:garageId/activity - View garage activity history
router.get('/clients/:garageId/activity', authenticate, requireRole('superadmin', 'coder'), async (req, res) => {
  try {
    const { garageId } = req.params;
    const logs = await prisma.activityLog.findMany({
      where: { garageId },
      orderBy: { timestamp: 'desc' },
      take: 100
    });
    res.json(logs);
  } catch (err) {
    handleRouteError(err, 'GET /super-admin/clients/:garageId/activity', res);
  }
});

// GET /api/super-admin/audit-logs - Platform-wide audit logs
router.get('/audit-logs', authenticate, requireRole('superadmin', 'coder'), async (req, res) => {
  try {
    const logs = await prisma.activityLog.findMany({
      orderBy: { timestamp: 'desc' },
      take: 150
    });
    res.json(logs);
  } catch (err) {
    handleRouteError(err, 'GET /super-admin/audit-logs', res);
  }
});

// POST /api/super-admin/broadcast - Send announcement to selected or all active garages
router.post('/broadcast', authenticate, requireRole('superadmin', 'coder'), async (req, res) => {
  try {
    const { title, message, garageIds } = req.body || {};
    if (!message || !String(message).trim()) {
      return res.status(400).json({ error: 'Announcement message is required' });
    }

    const whereGarage = { isDeleted: false, status: 'active' };
    if (Array.isArray(garageIds) && garageIds.length > 0) {
      whereGarage.id = { in: garageIds.map(String) };
    }

    const garages = await prisma.garage.findMany({
      where: whereGarage,
      include: {
        users: {
          where: { role: 'admin' },
          select: { id: true, name: true, role: true, garageId: true, garageName: true }
        }
      }
    });

    let notifiedCount = 0;
    for (const g of garages) {
      for (const adm of g.users || []) {
        await createPlatformNotification(req.app, {
          recipientId: adm.id,
          garageId: g.id,
          type: 'announcement',
          title: title?.trim() || 'MechPro Platform Announcement',
          message: String(message).trim(),
          link: '/support'
        });
        notifiedCount++;
      }
    }

    await recordAuditLog({
      userId: req.user.id,
      action: 'SEND_PLATFORM_ANNOUNCEMENT',
      details: `Sent announcement "${title || 'Announcement'}" to ${garages.length} garage(s) (${notifiedCount} admin recipients)`
    });

    res.json({ success: true, garagesCount: garages.length, notifiedCount });
  } catch (err) {
    handleRouteError(err, 'POST /super-admin/broadcast', res);
  }
});

// GET /api/super-admin/platform-stats - Aggregated stats for overview
router.get('/platform-stats', authenticate, requireRole('superadmin', 'coder'), async (req, res) => {
  try {
    const now = new Date();
    const [
      garageCount,
      repairCount,
      customerCount,
      vehicleCount,
      inventoryCount,
      userCount,
      adminUsers,
      allPaymentRequests,
      unreadMessagesCount,
      openTicketsCount,
      suspendedGaragesCount,
      archivedGaragesCount,
      repairStatusGroups,
      userRoleGroups
    ] = await Promise.all([
      prisma.garage.count(),
      prisma.repair.count(),
      prisma.customer.count(),
      prisma.vehicle.count(),
      prisma.inventory.count(),
      prisma.user.count({ where: { role: { not: 'coder' } } }),
      prisma.user.findMany({
        where: { role: 'admin' },
        select: { id: true, status: true, expiryDate: true, createdAt: true }
      }),
      prisma.paymentRequest.findMany({
        select: { id: true, status: true, amount: true, adminId: true }
      }),
      prisma.supportMessage.count({
        where: {
          isDeleted: false,
          status: { not: 'read' },
          senderRole: { notIn: ['coder', 'superadmin', 'CODER', 'SUPERADMIN'] },
          senderId: { not: 'devroot' }
        }
      }),
      prisma.supportConversation.count({
        where: { status: { in: ['open', 'in_progress', 'waiting_for_garage'] } }
      }),
      prisma.garage.count({ where: { isDeleted: false, status: 'suspended' } }),
      prisma.garage.count({ where: { OR: [{ isDeleted: true }, { status: 'archived' }] } }),
      prisma.repair.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.user.groupBy({
        by: ['role'],
        where: { role: { not: 'coder' } },
        _count: { _all: true }
      })
    ]);

    // --- Client type counts ---
    const stats = {
      totalClients: garageCount,
      active: 0,
      suspended: 0,
      expired: 0,
      trial: 0,
      unlimited: 0
    };

    const pendingAdminIds = new Set(allPaymentRequests.filter(r => r.status === 'pending').map(r => r.adminId));
    const approvedAdminIds = new Set(allPaymentRequests.filter(r => r.status === 'approved').map(r => r.adminId));
    const rejectedAdminIds = new Set(allPaymentRequests.filter(r => r.status === 'rejected').map(r => r.adminId));

    adminUsers.forEach(u => {
      const expiry = u.expiryDate ? new Date(u.expiryDate) : null;

      if (expiry && expiry.getFullYear() > 2090) {
        stats.unlimited++;
        stats.active++;
      } else if (u.status === 'suspended' || (expiry && expiry < now)) {
        stats.suspended++;
        stats.expired++;
      } else {
        stats.active++;
        if (!approvedAdminIds.has(u.id)) {
          stats.trial++;
        }
      }
    });

    // --- Subscription counts ---
    const pendingSubscriptions = allPaymentRequests.filter(r => r.status === 'pending').length;
    const approvedSubscriptions = allPaymentRequests.filter(r => r.status === 'approved').length;

    // --- Revenue ---
    const approvedRevenue = allPaymentRequests
      .filter(r => r.status === 'approved')
      .reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
    const pendingRevenue = allPaymentRequests
      .filter(r => r.status === 'pending')
      .reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
    const totalRevenue = approvedRevenue + pendingRevenue;

    res.json({
      // Core counts
      users: userCount,
      garages: garageCount,
      repairs: repairCount,
      customers: customerCount,
      vehicles: vehicleCount,
      inventory: inventoryCount,
      // Revenue
      totalRevenue,
      approvedRevenue,
      pendingRevenue,
      // Subscription activity
      pendingSubscriptions,
      approvedSubscriptions,
      unreadMessages: unreadMessagesCount,
      openSupportTickets: openTicketsCount,
      suspendedGarages: suspendedGaragesCount,
      archivedGarages: archivedGaragesCount,
      repairStatusBreakdown: repairStatusGroups.map(g => ({
        status: g.status || 'unknown',
        count: g._count?._all || 0
      })),
      userRoleBreakdown: userRoleGroups.map(g => ({
        role: g.role || 'unknown',
        count: g._count?._all || 0
      })),
      // Client type breakdown
      subscriptionStats: {
        totalClients: garageCount,
        active: stats.active,
        suspended: stats.suspended,
        expired: stats.expired,
        trial: stats.trial,
        unlimited: stats.unlimited,
        pending: pendingAdminIds.size,
        rejected: rejectedAdminIds.size
      }
    });
  } catch (err) {
    handleRouteError(err, 'GET /super-admin/platform-stats', res);
  }
});


// DELETE /api/super-admin/clients/:garageId — Soft-delete by default; permanent delete only with ?permanent=true&confirm=PERMANENTLY_DELETE
router.delete('/clients/:garageId', authenticate, requireRole('superadmin', 'coder'), async (req, res) => {
  const { garageId } = req.params;
  const isPermanent = req.query.permanent === 'true' && req.query.confirm === 'PERMANENTLY_DELETE';
  try {
    const garage = await prisma.garage.findUnique({ where: { id: garageId } });
    if (!garage) return res.status(404).json({ error: 'Garage not found' });

    if (!isPermanent) {
      const now = new Date();
      await prisma.$transaction(async (tx) => {
        await tx.garage.update({
          where: { id: garageId },
          data: {
            isDeleted: true,
            status: 'deleted',
            deletedAt: now,
            deletedBy: String(req.user.id)
          }
        });

        // Mark memberships for this garage as removed without touching other garages' memberships
        await tx.garageMembership.updateMany({
          where: { garageId },
          data: { status: 'removed', removedAt: now, removedBy: String(req.user.id) }
        });

        // Suspend users whose only active garage was this garage
        const usersInGarage = await tx.user.findMany({
          where: { garageId, role: { not: 'coder' } },
          select: { id: true }
        });
        for (const u of usersInGarage) {
          const otherActive = await tx.garageMembership.count({
            where: {
              userId: u.id,
              garageId: { not: garageId },
              status: 'active',
              garage: { isDeleted: false, status: 'active' }
            }
          });
          if (otherActive === 0) {
            await tx.user.update({ where: { id: u.id }, data: { status: 'suspended' } });
          }
        }
      });

      await recordAuditLog({
        garageId,
        userId: req.user.id,
        action: 'SOFT_DELETE_GARAGE',
        details: `Soft-deleted garage "${garage.name}" (financial and audit history preserved)`,
        previousValue: { status: garage.status, isDeleted: garage.isDeleted },
        newValue: { status: 'deleted', isDeleted: true }
      });

      return res.json({
        success: true,
        softDeleted: true,
        message: `Garage "${garage.name}" deleted. Financial and audit records preserved.`
      });
    }

    // Permanent deletion (only when explicitly confirmed)
    await prisma.$transaction(async (tx) => {
      const repairs = await tx.repair.findMany({ where: { garageId }, select: { id: true } });
      const repairIds = repairs.map(r => r.id);
      if (repairIds.length > 0) {
        await tx.repairPart.deleteMany({ where: { repairId: { in: repairIds } } });
        await tx.repairStatusHistory.deleteMany({ where: { repairId: { in: repairIds } } });
      }
      await tx.tracker.deleteMany({ where: { garageId } });
      await tx.materialRequest.deleteMany({ where: { garageId } });
      await tx.appointment.deleteMany({ where: { garageId } });
      await tx.invoice.deleteMany({ where: { garageId } });
      await tx.repair.deleteMany({ where: { garageId } });
      await tx.vehicle.deleteMany({ where: { garageId } });
      await tx.customer.deleteMany({ where: { garageId } });
      await tx.inventory.deleteMany({ where: { garageId } });
      await tx.paymentRequest.deleteMany({ where: { garageId } });
      await tx.paymentAccount.deleteMany({ where: { garageId } });
      await tx.garageBillingSettings.deleteMany({ where: { garageId } });

      // HR, attendance & payroll records
      await tx.salaryPayment.deleteMany({ where: { garageId } });
      await tx.salaryCalculation.deleteMany({ where: { garageId } });
      await tx.salaryPeriod.deleteMany({ where: { garageId } });
      await tx.salaryStructure.deleteMany({ where: { garageId } });
      await tx.faceEnrollment.deleteMany({ where: { garageId } });
      await tx.leaveRequest.deleteMany({ where: { garageId } });
      await tx.attendance.deleteMany({ where: { garageId } });
      await tx.attendanceSetting.deleteMany({ where: { garageId } });
      await tx.employee.deleteMany({ where: { garageId } });
      await tx.bonus.deleteMany({ where: { garageId } });
      await tx.staff.deleteMany({ where: { garageId } });
      await tx.attendanceLog.deleteMany({ where: { garageId } });
      await tx.salaryLog.deleteMany({ where: { garageId } });

      // Messaging, support, notifications, logs & memberships
      const garageMsgIds = (await tx.message.findMany({ where: { garageId }, select: { id: true } })).map(m => m.id);
      if (garageMsgIds.length > 0) {
        await tx.messageReadReceipt.deleteMany({ where: { messageId: { in: garageMsgIds } } });
        await tx.message.deleteMany({ where: { id: { in: garageMsgIds } } });
      }
      await tx.supportMessage.deleteMany({ where: { garageId } });
      await tx.supportConversation.deleteMany({ where: { garageId } });
      await tx.platformNotification.deleteMany({ where: { garageId } });
      const memberUserIds = (await tx.garageMembership.findMany({
        where: { garageId },
        select: { userId: true }
      })).map(m => m.userId);
      const primaryUserIds = (await tx.user.findMany({
        where: { garageId, role: { not: 'coder' } },
        select: { id: true }
      })).map(u => u.id);
      const candidateUserIds = Array.from(new Set([...memberUserIds, ...primaryUserIds]));

      await tx.activityLog.deleteMany({ where: { garageId } });
      await tx.garageInvite.deleteMany({ where: { garageId } });
      await tx.garageMembership.deleteMany({ where: { garageId } });

      // Clean up users exclusive to this garage; reassign multi-garage users
      const garageUsers = candidateUserIds.length > 0
        ? await tx.user.findMany({
            where: { id: { in: candidateUserIds }, role: { not: 'coder' } },
            select: { id: true }
          })
        : [];
      for (const u of garageUsers) {
        const otherMembership = await tx.garageMembership.findFirst({
          where: { userId: u.id, garageId: { not: garageId } },
          select: { garageId: true }
        });
        const otherRefs =
          (otherMembership ? 1 : 0) +
          (await tx.customer.count({ where: { userId: u.id, garageId: { not: garageId } } })) +
          (await tx.staff.count({ where: { userId: u.id, garageId: { not: garageId } } })) +
          (await tx.employee.count({ where: { userId: u.id, garageId: { not: garageId } } }));

        if (otherRefs > 0) {
          await tx.user.update({
            where: { id: u.id },
            data: { garageId: otherMembership?.garageId || null }
          });
        } else {
          await tx.paymentRequest.deleteMany({ where: { adminId: u.id } });
          await tx.materialRequest.deleteMany({ where: { userId: u.id } });
          await tx.bonus.deleteMany({ where: { userId: u.id } });
          await tx.staff.deleteMany({ where: { userId: u.id } });
          await tx.employee.deleteMany({ where: { userId: u.id } });
          await tx.customer.deleteMany({ where: { userId: u.id } });
          await tx.repair.updateMany({ where: { mechanicId: u.id }, data: { mechanicId: null } });
          await tx.vehicle.updateMany({ where: { ownerUserId: u.id }, data: { ownerUserId: null } });
          await tx.messageReadReceipt.deleteMany({ where: { userId: u.id } });
          const userMsgIds = (await tx.message.findMany({
            where: { OR: [{ senderId: u.id }, { receiverId: u.id }] },
            select: { id: true }
          })).map(m => m.id);
          if (userMsgIds.length > 0) {
            await tx.messageReadReceipt.deleteMany({ where: { messageId: { in: userMsgIds } } });
            await tx.message.deleteMany({ where: { id: { in: userMsgIds } } });
          }
          await tx.supportMessage.deleteMany({ where: { senderId: u.id } });
          await tx.supportConversation.deleteMany({ where: { userId: u.id } });
          await tx.activityLog.deleteMany({ where: { userId: u.id } });
          await tx.user.delete({ where: { id: u.id } });
        }
      }

      // Detach any remaining users (e.g. coder) referencing this garageId
      await tx.user.updateMany({ where: { garageId }, data: { garageId: null } });

      await tx.garage.delete({ where: { id: garageId } });
    }, { maxWait: 20000, timeout: 60000 });

    res.json({ success: true, message: `Garage "${garage.name}" permanently deleted.` });
  } catch (err) {
    handleRouteError(err, 'DELETE /super-admin/clients/:garageId', res);
  }
});

// DELETE /api/super-admin/platform-purge — Wipe ALL platform data except coder account + platform settings
router.delete('/platform-purge', authenticate, requireRole('superadmin', 'coder'), async (req, res) => {
  try {
    await prisma.$transaction(async (tx) => {
      await tx.repairPart.deleteMany({});
      await tx.repairStatusHistory.deleteMany({});
      await tx.tracker.deleteMany({});
      await tx.materialRequest.deleteMany({});
      await tx.appointment.deleteMany({});
      await tx.invoice.deleteMany({});
      await tx.repair.deleteMany({});
      await tx.vehicle.deleteMany({});
      await tx.customer.deleteMany({});
      await tx.inventory.deleteMany({});
      await tx.paymentRequest.deleteMany({});
      await tx.paymentAccount.deleteMany({});
      await tx.garageBillingSettings.deleteMany({});

      await tx.salaryPayment.deleteMany({});
      await tx.salaryCalculation.deleteMany({});
      await tx.salaryPeriod.deleteMany({});
      await tx.salaryStructure.deleteMany({});
      await tx.faceEnrollment.deleteMany({});
      await tx.leaveRequest.deleteMany({});
      await tx.attendance.deleteMany({});
      await tx.attendanceSetting.deleteMany({});
      await tx.employee.deleteMany({});
      await tx.bonus.deleteMany({});
      await tx.staff.deleteMany({});
      await tx.attendanceLog.deleteMany({});
      await tx.salaryLog.deleteMany({});

      await tx.messageReadReceipt.deleteMany({});
      await tx.message.deleteMany({});
      await tx.messageMediaChunk.deleteMany({});
      await tx.messageMedia.deleteMany({});
      await tx.supportMessage.deleteMany({});
      await tx.supportConversation.deleteMany({});
      await tx.platformNotification.deleteMany({});
      await tx.activityLog.deleteMany({});
      await tx.garageInvite.deleteMany({});
      await tx.garageMembership.deleteMany({});

      await tx.user.deleteMany({ where: { role: { not: 'coder' } } });
      await tx.garage.deleteMany({});
    }, { maxWait: 20000, timeout: 60000 });

    res.json({ success: true, message: 'Platform purged. All client data has been permanently deleted. Coder account and platform settings preserved.' });
  } catch (err) {
    handleRouteError(err, 'DELETE /super-admin/platform-purge', res);
  }
});

module.exports = router;
