const express = require('express');
const { authenticate, requireRole } = require('../middleware/auth');
const { handleRouteError } = require('../middleware/errorHandler');
const {
  invalidatePlatformSettingsCache,
  recordAuditLog,
  createPlatformNotification
} = require('../utils/platformControls');
const router = express.Router();
const prisma = require('../db');

const DEFAULT_SETTINGS = {
  plans: [
    { id: 'monthly', name: '1-Month Plan', price: 1500, duration: 30, status: 'active' },
    { id: '3month', name: '3-Month Plan', price: 4000, duration: 90, status: 'active' },
    { id: '6month', name: '6-Month Plan', price: 7500, duration: 180, status: 'active' },
    { id: 'yearly', name: '1-Year Plan', price: 14000, duration: 365, status: 'active' }
  ],
  paymentMethods: [],
  taxRate: 15.0,
  platformFees: 0.0,
  trialDays: 7,
  maintenanceMode: false,
  maintenanceMessage: 'MechPro is currently undergoing scheduled maintenance. Please check back shortly.',
  maintenanceEta: '',
  registrationOpen: true,
  registrationClosedMessage: 'Garage registration is temporarily closed. Please try again later.'
};

// GET /api/settings
router.get('/', async (req, res) => {
  try {
    let settings = await prisma.platformSettings.findUnique({ where: { id: 'singleton' } });
    if (!settings) {
      settings = await prisma.platformSettings.create({
        data: { 
          id: 'singleton', 
          plans: DEFAULT_SETTINGS.plans, 
          paymentMethods: DEFAULT_SETTINGS.paymentMethods,
          taxRate: DEFAULT_SETTINGS.taxRate,
          platformFees: DEFAULT_SETTINGS.platformFees,
          trialDays: DEFAULT_SETTINGS.trialDays
        }
      });
    }
    res.json(settings);
  } catch (err) { handleRouteError(err, 'GET /settings', res); }
});

// PATCH /api/settings - Super Admin only
router.patch('/', authenticate, requireRole('superadmin', 'coder'), async (req, res) => {
  try {
    const { id, ...data } = req.body;
    const settings = await prisma.platformSettings.upsert({
      where: { id: 'singleton' },
      update: { ...data, updatedBy: req.user.name || req.user.id },
      create: { id: 'singleton', ...DEFAULT_SETTINGS, ...data, updatedBy: req.user.name || req.user.id }
    });
    invalidatePlatformSettingsCache(settings);
    res.json(settings);
  } catch (err) { handleRouteError(err, 'PATCH /settings', res); }
});

// PATCH /api/settings/platform-controls - Independent Maintenance Mode & Garage Registration toggles
router.patch('/platform-controls', authenticate, requireRole('superadmin', 'coder'), async (req, res) => {
  try {
    const existing = await prisma.platformSettings.findUnique({ where: { id: 'singleton' } });
    const prevSnapshot = {
      maintenanceMode: Boolean(existing?.maintenanceMode),
      maintenanceMessage: existing?.maintenanceMessage || DEFAULT_SETTINGS.maintenanceMessage,
      maintenanceEta: existing?.maintenanceEta || '',
      registrationOpen: existing?.registrationOpen !== false,
      registrationClosedMessage: existing?.registrationClosedMessage || DEFAULT_SETTINGS.registrationClosedMessage
    };

    const {
      maintenanceMode,
      maintenanceMessage,
      maintenanceEta,
      registrationOpen,
      registrationClosedMessage
    } = req.body || {};

    const updateData = {
      updatedBy: req.user.name || req.user.email || req.user.id
    };

    if (typeof maintenanceMode === 'boolean') updateData.maintenanceMode = maintenanceMode;
    if (maintenanceMessage !== undefined) updateData.maintenanceMessage = String(maintenanceMessage || '');
    if (maintenanceEta !== undefined) updateData.maintenanceEta = String(maintenanceEta || '');
    if (typeof registrationOpen === 'boolean') updateData.registrationOpen = registrationOpen;
    if (registrationClosedMessage !== undefined) {
      updateData.registrationClosedMessage = String(
        registrationClosedMessage || DEFAULT_SETTINGS.registrationClosedMessage
      );
    }

    const updated = await prisma.platformSettings.upsert({
      where: { id: 'singleton' },
      update: updateData,
      create: {
        id: 'singleton',
        plans: DEFAULT_SETTINGS.plans,
        paymentMethods: DEFAULT_SETTINGS.paymentMethods,
        taxRate: DEFAULT_SETTINGS.taxRate,
        platformFees: DEFAULT_SETTINGS.platformFees,
        trialDays: DEFAULT_SETTINGS.trialDays,
        ...updateData
      }
    });

    invalidatePlatformSettingsCache(updated);

    const nextSnapshot = {
      maintenanceMode: Boolean(updated.maintenanceMode),
      maintenanceMessage: updated.maintenanceMessage || '',
      maintenanceEta: updated.maintenanceEta || '',
      registrationOpen: updated.registrationOpen !== false,
      registrationClosedMessage: updated.registrationClosedMessage || DEFAULT_SETTINGS.registrationClosedMessage
    };

    await recordAuditLog({
      userId: req.user.id,
      action: 'UPDATE_PLATFORM_CONTROLS',
      details: `Maintenance: ${nextSnapshot.maintenanceMode ? 'ON' : 'OFF'} | Registration: ${nextSnapshot.registrationOpen ? 'OPEN' : 'CLOSED'}`,
      previousValue: prevSnapshot,
      newValue: nextSnapshot,
      result: 'success'
    });

    // Notify connected clients in real time when maintenance state changes
    const broadcastAll = req.app.get('broadcastAll');
    if (typeof broadcastAll === 'function') {
      broadcastAll({
        type: 'platform_controls_updated',
        maintenanceMode: nextSnapshot.maintenanceMode,
        maintenanceMessage: nextSnapshot.maintenanceMessage,
        maintenanceEta: nextSnapshot.maintenanceEta,
        registrationOpen: nextSnapshot.registrationOpen,
        registrationClosedMessage: nextSnapshot.registrationClosedMessage
      });
    }

    if (typeof maintenanceMode === 'boolean' && maintenanceMode !== prevSnapshot.maintenanceMode) {
      await createPlatformNotification(req.app, {
        recipientId: 'devroot',
        recipientRole: 'coder',
        type: 'maintenance',
        title: maintenanceMode ? 'Maintenance Mode Enabled' : 'Maintenance Mode Disabled',
        message: maintenanceMode
          ? `Platform maintenance enabled by ${updateData.updatedBy}.`
          : `Platform maintenance disabled by ${updateData.updatedBy}. Normal access restored.`
      });
    }

    res.json(updated);
  } catch (err) {
    handleRouteError(err, 'PATCH /settings/platform-controls', res);
  }
});

// GET /api/settings/garage - Get garage profile for authenticated admin
router.get('/garage', authenticate, async (req, res) => {
  try {
    if (!req.user.garageId) return res.status(400).json({ error: 'No garage associated with this account' });
    const garage = await prisma.garage.findUnique({
      where: { id: req.user.garageId },
      select: {
        id: true, name: true, address: true, phone: true, email: true,
        ownerName: true, logoUrl: true, description: true, services: true, status: true
      }
    });
    if (!garage) return res.status(404).json({ error: 'Garage not found' });
    res.json(garage);
  } catch (err) {
    handleRouteError(err, 'GET /settings/garage', res);
  }
});

// PATCH /api/settings/garage - Admin updates their garage profile
router.patch('/garage', authenticate, requireRole('admin', 'coder'), async (req, res) => {
  try {
    if (!req.user.garageId) return res.status(400).json({ error: 'No garage associated with this account' });
    const { name, address, phone, logoUrl, description, services } = req.body;
    const updated = await prisma.garage.update({
      where: { id: req.user.garageId },
      data: {
        ...(name && { name }),
        ...(address !== undefined && { address }),
        ...(phone !== undefined && { phone }),
        ...(logoUrl !== undefined && { logoUrl }),
        ...(description !== undefined && { description }),
        ...(services !== undefined && { services })
      }
    });
    if (name) {
      await prisma.user.updateMany({
        where: { garageId: req.user.garageId },
        data: { garageName: name }
      });
    }
    res.json(updated);
  } catch (err) {
    handleRouteError(err, 'PATCH /settings/garage', res);
  }
});

// GET /api/settings/billing - Retrieve per-garage taxRate & currency settings
router.get('/billing', authenticate, async (req, res) => {
  try {
    const garageId = req.user.garageId;
    if (!garageId) return res.status(400).json({ error: 'No garage associated with account' });

    let settings = await prisma.garageBillingSettings.findUnique({
      where: { garageId }
    });

    if (!settings) {
      settings = await prisma.garageBillingSettings.create({
        data: {
          garageId,
          taxRate: 15.0,
          currency: 'ETB'
        }
      });
    }

    res.json({
      taxRate: settings.taxRate,
      currency: settings.currency
    });
  } catch (err) {
    handleRouteError(err, 'GET /settings/billing', res);
  }
});

// PATCH /api/settings/billing - Update per-garage taxRate & currency settings
router.patch('/billing', authenticate, requireRole('admin', 'coder'), async (req, res) => {
  try {
    const garageId = req.user.garageId;
    if (!garageId) return res.status(400).json({ error: 'No garage associated with account' });

    const { taxRate, currency } = req.body;
    const finalCurrency = currency || 'ETB';

    const settings = await prisma.garageBillingSettings.upsert({
      where: { garageId },
      update: {
        ...(taxRate !== undefined && { taxRate: parseFloat(taxRate) }),
        currency: finalCurrency
      },
      create: {
        garageId,
        taxRate: taxRate !== undefined ? parseFloat(taxRate) : 15.0,
        currency: finalCurrency
      }
    });

    res.json({
      taxRate: settings.taxRate,
      currency: settings.currency
    });
  } catch (err) {
    handleRouteError(err, 'PATCH /settings/billing', res);
  }
});

module.exports = router;
