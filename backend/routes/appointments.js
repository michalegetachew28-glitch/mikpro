const express = require('express');
const { authenticate } = require('../middleware/auth');
const { handleRouteError } = require('../middleware/errorHandler');
const router = express.Router();
const prisma = require('../db');

const ALLOWED_STATUSES = new Set([
  'scheduled',
  'requested',
  'arrived',
  'rescheduled',
  'completed',
  'cancelled',
  'rejected'
]);

async function resolveGarageId(req) {
  if (req.garageId) return req.garageId;
  const user = await prisma.user.findUnique({
    where: { id: req.user.id },
    select: { garageId: true, role: true }
  });
  return user?.garageId || null;
}

function parseAppointmentDate(rawDate, rawTime) {
  if (!rawDate) return null;
  const str = String(rawDate).trim();
  // If YYYY-MM-DD, combine with time if available so Date is valid ISO-8601
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const safeTime = rawTime && /^\d{2}:\d{2}/.test(String(rawTime).trim())
      ? String(rawTime).trim().slice(0, 5)
      : '09:00';
    const d = new Date(`${str}T${safeTime}:00`);
    return isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(str);
  return isNaN(d.getTime()) ? null : d;
}

// GET /api/appointments
router.get('/', authenticate, async (req, res) => {
  try {
    const garageId = await resolveGarageId(req);
    if (!garageId) {
      return res.status(400).json({ error: 'Your account has no linked garage. Please log out and log back in.' });
    }

    const where = { garageId };
    if (req.user.role === 'customer') {
      where.customer = {
        OR: [{ id: req.user.id }, { userId: req.user.id }]
      };
    }

    const appts = await prisma.appointment.findMany({
      where,
      include: { vehicle: true, customer: true },
      orderBy: { date: 'asc' }
    });
    res.json(appts);
  } catch (err) {
    handleRouteError(err, 'GET /appointments', res);
  }
});

// POST /api/appointments
router.post('/', authenticate, async (req, res) => {
  try {
    const garageId = await resolveGarageId(req);
    if (!garageId) {
      return res.status(400).json({ error: 'Your account has no linked garage. Please log out and log back in.' });
    }

    const { vehicleId, customerId, date, time, type, reason, status } = req.body;

    if (!vehicleId || !String(vehicleId).trim()) {
      return res.status(400).json({ error: 'Please select a vehicle for the appointment.' });
    }

    const vehicle = await prisma.vehicle.findUnique({
      where: { id: String(vehicleId).trim() },
      include: { customer: true }
    });
    if (!vehicle || vehicle.garageId !== garageId) {
      return res.status(400).json({ error: 'Selected vehicle was not found in this garage.' });
    }

    const isCustomer = req.user.role === 'customer';
    let finalCustomerId = (customerId && String(customerId).trim()) || vehicle.customerId;
    if (isCustomer) {
      const myCustomer = await prisma.customer.findFirst({
        where: { garageId, OR: [{ userId: req.user.id }, { id: req.user.id }] }
      });
      finalCustomerId = myCustomer?.id || req.user.id;
      const ownsVehicle =
        String(vehicle.customerId) === String(finalCustomerId) ||
        String(vehicle.ownerUserId) === String(req.user.id) ||
        String(vehicle.customer?.userId) === String(req.user.id);
      if (!ownsVehicle) {
        return res.status(403).json({ error: 'You can only book appointments for your own registered vehicles.' });
      }
    }

    const customer = await prisma.customer.findUnique({
      where: { id: finalCustomerId }
    });
    if (!customer || customer.garageId !== garageId) {
      return res.status(400).json({ error: 'Selected customer was not found in this garage.' });
    }

    const resolvedTime = (time && String(time).trim()) ||
      (typeof date === 'string' && date.includes('T') ? date.split('T')[1].slice(0, 5) : '');
    if (!resolvedTime) {
      return res.status(400).json({ error: 'Appointment time is required.' });
    }

    const parsedDate = parseAppointmentDate(date, resolvedTime);
    if (!parsedDate) {
      return res.status(400).json({ error: 'Valid appointment date is required.' });
    }

    const finalType = (reason !== undefined ? reason : type);
    const cleanedType = finalType !== undefined && finalType !== null ? String(finalType).trim() : null;

    const requestedStatus = status && ALLOWED_STATUSES.has(status) ? status : 'scheduled';
    const finalStatus = isCustomer ? 'requested' : requestedStatus;

    const appt = await prisma.appointment.create({
      data: {
        garageId,
        vehicleId: vehicle.id,
        customerId: customer.id,
        date: parsedDate,
        time: resolvedTime,
        type: cleanedType || null,
        status: finalStatus
      },
      include: { vehicle: true, customer: true }
    });

    res.status(201).json(appt);
  } catch (err) {
    handleRouteError(err, 'POST /appointments', res);
  }
});

// PUT /api/appointments/:id
router.put('/:id', authenticate, async (req, res) => {
  try {
    const garageId = await resolveGarageId(req);
    if (!garageId) {
      return res.status(400).json({ error: 'Your account has no linked garage. Please log out and log back in.' });
    }

    const existing = await prisma.appointment.findUnique({ where: { id: req.params.id } });
    if (!existing) {
      return res.status(404).json({ error: 'Appointment not found.' });
    }
    if (existing.garageId !== garageId) {
      return res.status(403).json({ error: 'Unauthorized.' });
    }
    if (req.user.role === 'customer' && String(existing.customerId) !== String(req.user.id)) {
      return res.status(403).json({ error: 'Unauthorized.' });
    }

    const { vehicleId, customerId, date, time, type, reason, status } = req.body;
    const updateData = {};

    if (vehicleId !== undefined) {
      const vehicle = await prisma.vehicle.findUnique({ where: { id: String(vehicleId).trim() } });
      if (!vehicle || vehicle.garageId !== garageId) {
        return res.status(400).json({ error: 'Selected vehicle was not found in this garage.' });
      }
      if (req.user.role === 'customer' && String(vehicle.customerId) !== String(req.user.id)) {
        return res.status(403).json({ error: 'Unauthorized vehicle selection.' });
      }
      updateData.vehicleId = vehicle.id;
    }

    if (customerId !== undefined && req.user.role !== 'customer') {
      const customer = await prisma.customer.findUnique({ where: { id: String(customerId).trim() } });
      if (!customer || customer.garageId !== garageId) {
        return res.status(400).json({ error: 'Selected customer was not found in this garage.' });
      }
      updateData.customerId = customer.id;
    }

    if (time !== undefined) {
      const trimmedTime = String(time).trim();
      if (!trimmedTime) {
        return res.status(400).json({ error: 'Appointment time cannot be empty.' });
      }
      updateData.time = trimmedTime;
    }

    if (date !== undefined) {
      const parsedDate = parseAppointmentDate(date, updateData.time || existing.time);
      if (!parsedDate) {
        return res.status(400).json({ error: 'Invalid appointment date.' });
      }
      updateData.date = parsedDate;
    }

    if (reason !== undefined || type !== undefined) {
      const rawReason = reason !== undefined ? reason : type;
      updateData.type = rawReason !== null && rawReason !== undefined ? String(rawReason).trim() || null : null;
    }

    if (status !== undefined) {
      if (!ALLOWED_STATUSES.has(status)) {
        return res.status(400).json({ error: 'Invalid appointment status.' });
      }
      updateData.status = status;
    }

    const appt = await prisma.appointment.update({
      where: { id: req.params.id },
      data: updateData,
      include: { vehicle: true, customer: true }
    });

    res.json(appt);
  } catch (err) {
    handleRouteError(err, 'PUT /appointments/:id', res);
  }
});

// DELETE /api/appointments/:id
router.delete('/:id', authenticate, async (req, res) => {
  try {
    const garageId = await resolveGarageId(req);
    if (!garageId) {
      return res.status(400).json({ error: 'Your account has no linked garage. Please log out and log back in.' });
    }

    const existing = await prisma.appointment.findUnique({ where: { id: req.params.id } });
    if (!existing) {
      return res.status(404).json({ error: 'Appointment not found.' });
    }
    if (existing.garageId !== garageId) {
      return res.status(403).json({ error: 'Unauthorized.' });
    }
    if (req.user.role === 'customer' && String(existing.customerId) !== String(req.user.id)) {
      return res.status(403).json({ error: 'Unauthorized.' });
    }

    await prisma.appointment.delete({ where: { id: req.params.id } });
    res.json({ success: true });
  } catch (err) {
    handleRouteError(err, 'DELETE /appointments/:id', res);
  }
});

module.exports = router;
