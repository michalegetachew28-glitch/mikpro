const express = require('express');
const { authenticate } = require('../middleware/auth');
const { handleRouteError } = require('../middleware/errorHandler');
const router = express.Router();
const prisma = require('../db');

function parseTime(timeStr, defaultHour, defaultMin) {
  if (!timeStr) return { hour: defaultHour, minute: defaultMin };
  const parts = timeStr.split(':').map(Number);
  return {
    hour: isNaN(parts[0]) ? defaultHour : parts[0],
    minute: isNaN(parts[1]) ? defaultMin : parts[1]
  };
}

function calcDistanceMeters(lat1, lon1, lat2, lon2) {
  if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return null;
  const R = 6371000; // Earth radius in meters
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

function calcAttendanceStats(checkIn, checkOut, settings = null) {
  if (!checkIn) return { workingHours: 0, lateMinutes: 0, earlyLeaveMinutes: 0, overtimeHours: 0 };
  const cin = new Date(checkIn);

  const startCfg = parseTime(settings?.workStartTime, 8, 0);
  const endCfg = parseTime(settings?.workEndTime, 17, 0);
  const graceMins = settings?.gracePeriodMinutes != null ? settings.gracePeriodMinutes : 15;

  const workStart = new Date(cin);
  workStart.setHours(startCfg.hour, startCfg.minute, 0, 0);

  const workEnd = new Date(cin);
  workEnd.setHours(endCfg.hour, endCfg.minute, 0, 0);

  const diffFromStartMinutes = Math.floor((cin - workStart) / 60000);
  const lateMinutes = diffFromStartMinutes > graceMins ? diffFromStartMinutes : 0;

  let workingHours = 0, earlyLeaveMinutes = 0, overtimeHours = 0;
  if (checkOut) {
    const cout = new Date(checkOut);
    workingHours = Math.max(0, (cout - cin) / 3600000);
    earlyLeaveMinutes = Math.max(0, Math.floor((workEnd - cout) / 60000));
    overtimeHours = Math.max(0, (cout - workEnd) / 3600000);
  }
  return {
    workingHours: parseFloat(workingHours.toFixed(2)),
    lateMinutes,
    earlyLeaveMinutes,
    overtimeHours: parseFloat(overtimeHours.toFixed(2))
  };
}

/**
 * Resolve the effective garageId for the authenticated request.
 * Handles cases where JWT lacks garageId or user needs DB/ownerId fallback.
 */
async function resolveGarageId(req) {
  if (req.user?.garageId) return req.user.garageId;
  if (!req.user?.id || req.user.id === 'devroot') return null;

  const user = await prisma.user.findUnique({
    where: { id: req.user.id },
    select: { id: true, garageId: true, email: true, ownerId: true }
  });
  if (!user) return null;
  if (user.garageId) return user.garageId;

  const garage = await prisma.garage.findFirst({
    where: {
      OR: [
        { ownerId: user.email },
        { ownerId: user.ownerId },
        { email: user.email }
      ]
    },
    select: { id: true }
  });
  if (garage) {
    await prisma.user.update({
      where: { id: user.id },
      data: { garageId: garage.id }
    }).catch(() => {});
    return garage.id;
  }
  return null;
}

// ─────────────────────────────────────────────────────────────
// 1. ATTENDANCE & GEOFENCE SETTINGS
// ─────────────────────────────────────────────────────────────

// GET /api/attendances/settings
router.get('/settings', authenticate, async (req, res) => {
  try {
    const gId = await resolveGarageId(req);
    if (!gId) {
      return res.status(400).json({ error: 'No garage associated with this account.' });
    }
    const [setting, garage] = await Promise.all([
      prisma.attendanceSetting.findUnique({ where: { garageId: gId } }),
      prisma.garage.findUnique({ where: { id: gId } })
    ]);

    const hasSavedCoords = setting?.latitude != null || garage?.latitude != null;
    const result = {
      id: setting?.id || null,
      garageId: gId,
      garageName: garage?.name || '',
      hasSavedLocation: hasSavedCoords,
      latitude: setting?.latitude != null ? setting.latitude : (garage?.latitude != null ? garage.latitude : 9.0227),
      longitude: setting?.longitude != null ? setting.longitude : (garage?.longitude != null ? garage.longitude : 38.7469),
      address: setting?.address || garage?.address || '',
      geofenceRadius: setting?.geofenceRadius != null ? setting.geofenceRadius : (garage?.geofenceRadius || 100),
      geofenceEnabled: setting ? setting.geofenceEnabled : true,
      workStartTime: setting?.workStartTime || '08:00',
      workEndTime: setting?.workEndTime || '17:00',
      gracePeriodMinutes: setting?.gracePeriodMinutes != null ? setting.gracePeriodMinutes : 15,
      halfDayHours: setting?.halfDayHours != null ? setting.halfDayHours : 4.5,
      fullDayHours: setting?.fullDayHours != null ? setting.fullDayHours : 9.0,
      requireFaceVerification: setting ? setting.requireFaceVerification : true,
      requireLiveness: setting ? setting.requireLiveness : true,
      requireGps: setting ? setting.requireGps : true,
      allowSelfRegistration: setting ? setting.allowSelfRegistration : false
    };

    res.json(result);
  } catch (err) {
    handleRouteError(err, 'GET /attendances/settings', res);
  }
});

// PATCH /api/attendances/settings
router.patch('/settings', authenticate, async (req, res) => {
  try {
    const gId = await resolveGarageId(req);
    if (!gId) {
      return res.status(400).json({ error: 'No garage associated with this account.' });
    }
    const {
      latitude,
      longitude,
      address,
      geofenceRadius,
      geofenceEnabled,
      workStartTime,
      workEndTime,
      gracePeriodMinutes,
      requireFaceVerification,
      requireLiveness,
      requireGps,
      allowSelfRegistration
    } = req.body;

    const parsedLat = latitude != null && latitude !== '' ? parseFloat(latitude) : undefined;
    const parsedLng = longitude != null && longitude !== '' ? parseFloat(longitude) : undefined;
    const parsedRadius = geofenceRadius != null && geofenceRadius !== '' ? parseFloat(geofenceRadius) : undefined;
    const parsedGrace = gracePeriodMinutes != null && gracePeriodMinutes !== '' ? parseInt(gracePeriodMinutes, 10) : undefined;

    const latVal = parsedLat !== undefined && Number.isFinite(parsedLat) ? parsedLat : undefined;
    const lngVal = parsedLng !== undefined && Number.isFinite(parsedLng) ? parsedLng : undefined;
    const radiusVal = parsedRadius !== undefined && Number.isFinite(parsedRadius) && parsedRadius > 0 ? parsedRadius : undefined;
    const graceVal = parsedGrace !== undefined && Number.isFinite(parsedGrace) && parsedGrace >= 0 ? parsedGrace : undefined;

    const [updatedSetting, updatedGarage] = await prisma.$transaction(async (tx) => {
      const setting = await tx.attendanceSetting.upsert({
        where: { garageId: gId },
        create: {
          garageId: gId,
          latitude: latVal ?? null,
          longitude: lngVal ?? null,
          address: address || null,
          geofenceRadius: radiusVal ?? 100,
          geofenceEnabled: geofenceEnabled !== false,
          workStartTime: workStartTime || '08:00',
          workEndTime: workEndTime || '17:00',
          gracePeriodMinutes: graceVal ?? 15,
          requireFaceVerification: requireFaceVerification !== false,
          requireLiveness: requireLiveness !== false,
          requireGps: requireGps !== false,
          allowSelfRegistration: Boolean(allowSelfRegistration),
          updatedBy: req.user.id
        },
        update: {
          ...(latVal !== undefined && { latitude: latVal }),
          ...(lngVal !== undefined && { longitude: lngVal }),
          ...(address !== undefined && { address }),
          ...(radiusVal !== undefined && { geofenceRadius: radiusVal }),
          ...(geofenceEnabled !== undefined && { geofenceEnabled: Boolean(geofenceEnabled) }),
          ...(workStartTime && { workStartTime }),
          ...(workEndTime && { workEndTime }),
          ...(graceVal !== undefined && { gracePeriodMinutes: graceVal }),
          ...(requireFaceVerification !== undefined && { requireFaceVerification: Boolean(requireFaceVerification) }),
          ...(requireLiveness !== undefined && { requireLiveness: Boolean(requireLiveness) }),
          ...(requireGps !== undefined && { requireGps: Boolean(requireGps) }),
          ...(allowSelfRegistration !== undefined && { allowSelfRegistration: Boolean(allowSelfRegistration) }),
          updatedBy: req.user.id
        }
      });

      const garageUpdateData = {};
      if (latVal !== undefined) garageUpdateData.latitude = latVal;
      if (lngVal !== undefined) garageUpdateData.longitude = lngVal;
      if (radiusVal !== undefined) garageUpdateData.geofenceRadius = radiusVal;
      if (address !== undefined && address !== '') garageUpdateData.address = address;

      let garage = null;
      if (Object.keys(garageUpdateData).length > 0) {
        garage = await tx.garage.update({
          where: { id: gId },
          data: garageUpdateData
        });
      } else {
        garage = await tx.garage.findUnique({ where: { id: gId } });
      }
      return [setting, garage];
    });

    res.json({
      ...updatedSetting,
      garageName: updatedGarage?.name || '',
      hasSavedLocation: updatedSetting?.latitude != null || updatedGarage?.latitude != null
    });
  } catch (err) {
    handleRouteError(err, 'PATCH /attendances/settings', res);
  }
});

// ─────────────────────────────────────────────────────────────
// 2. LIVE DASHBOARD & MAP DATA
// ─────────────────────────────────────────────────────────────

// GET /api/attendances/admin/live?date=YYYY-MM-DD
router.get('/admin/live', authenticate, async (req, res) => {
  try {
    const gId = await resolveGarageId(req);
    if (!gId) return res.status(400).json({ error: 'No garage assigned to your account.' });
    const base = req.query.date ? new Date(req.query.date) : new Date();
    base.setHours(0, 0, 0, 0);
    const next = new Date(base);
    next.setDate(base.getDate() + 1);

    const [employees, attendances, settings] = await Promise.all([
      prisma.employee.findMany({
        where: { garageId: gId, isDeleted: false, status: 'active' },
        include: {
          faceEnrollment: {
            select: { id: true, photoUrl: true, status: true }
          }
        },
        orderBy: { fullName: 'asc' }
      }),
      prisma.attendance.findMany({
        where: {
          garageId: gId,
          isDeleted: false,
          attendanceDate: { gte: base, lt: next }
        }
      }),
      prisma.attendanceSetting.findUnique({ where: { garageId: gId } })
    ]);

    const attMap = new Map();
    attendances.forEach(a => attMap.set(a.employeeId, a));

    let presentCount = 0;
    let lateCount = 0;
    let workingCount = 0;
    let clockedOutCount = 0;
    let pendingReviewCount = 0;

    const mappedEmployees = employees.map(emp => {
      const a = attMap.get(emp.id) || null;
      const isPresent = a?.status === 'Present';
      const isWorking = Boolean(a?.checkIn && !a?.checkOut);
      const isLate = Boolean(a?.lateMinutes > 0);
      const isPending = a?.verificationStatus === 'pending_review';

      if (isPresent) presentCount++;
      if (isWorking) workingCount++;
      if (a?.checkOut) clockedOutCount++;
      if (isLate) lateCount++;
      if (isPending) pendingReviewCount++;

      return {
        employee: {
          id: emp.id,
          fullName: emp.fullName,
          employeeNumber: emp.employeeNumber,
          department: emp.department || 'Staff',
          facePhoto: emp.faceEnrollment?.photoUrl || null,
          faceEnrolled: Boolean(emp.faceEnrollment && emp.faceEnrollment.status === 'active'),
          faceStatus: emp.faceEnrollment?.status || 'none',
          faceEnrolledAt: emp.faceEnrollment?.enrolledAt || null
        },
        attendance: a,
        status: a ? a.status : 'Absent',
        isWorking,
        isLate,
        isPendingReview: isPending
      };
    });

    const total = employees.length;
    const absent = Math.max(0, total - presentCount);

    const stats = {
      total,
      present: presentCount,
      absent,
      late: lateCount,
      currentlyWorking: workingCount,
      clockedOut: clockedOutCount,
      pendingReviews: pendingReviewCount
    };

    res.json({
      stats,
      employees: mappedEmployees,
      settings: settings || {}
    });
  } catch (err) {
    handleRouteError(err, 'GET /attendances/admin/live', res);
  }
});

// GET /api/attendances/map-data?date=YYYY-MM-DD
router.get('/map-data', authenticate, async (req, res) => {
  try {
    const gId = await resolveGarageId(req);
    if (!gId) return res.status(400).json({ error: 'No garage assigned to your account.' });
    const base = req.query.date ? new Date(req.query.date) : new Date();
    base.setHours(0, 0, 0, 0);
    const next = new Date(base);
    next.setDate(base.getDate() + 1);

    const [settings, garage, records] = await Promise.all([
      prisma.attendanceSetting.findUnique({ where: { garageId: gId } }),
      prisma.garage.findUnique({ where: { id: gId } }),
      prisma.attendance.findMany({
        where: {
          garageId: gId,
          isDeleted: false,
          attendanceDate: { gte: base, lt: next },
          OR: [
            { clockInLat: { not: null } },
            { clockOutLat: { not: null } }
          ]
        },
        include: {
          employee: {
            select: { fullName: true, employeeNumber: true, department: true }
          }
        }
      })
    ]);

    const garageLat = settings?.latitude != null ? settings.latitude : (garage?.latitude != null ? garage.latitude : 9.0227);
    const garageLng = settings?.longitude != null ? settings.longitude : (garage?.longitude != null ? garage.longitude : 38.7469);
    const geofenceRadius = settings?.geofenceRadius != null ? settings.geofenceRadius : (garage?.geofenceRadius || 100);

    const points = [];

    records.forEach(rec => {
      if (rec.clockInLat != null && rec.clockInLng != null) {
        points.push({
          id: `${rec.id}-in`,
          attendanceId: rec.id,
          type: 'clockIn',
          employeeId: rec.employeeId,
          employeeName: rec.employee?.fullName || 'Employee',
          employeeNumber: rec.employee?.employeeNumber || '',
          latitude: rec.clockInLat,
          longitude: rec.clockInLng,
          accuracy: rec.clockInAccuracy,
          distance: rec.clockInDistance,
          timestamp: rec.checkIn,
          status: rec.clockInGeofenceStatus || 'inside',
          faceVerified: rec.clockInFaceVerified,
          verificationStatus: rec.verificationStatus
        });
      }

      if (rec.clockOutLat != null && rec.clockOutLng != null) {
        points.push({
          id: `${rec.id}-out`,
          attendanceId: rec.id,
          type: 'clockOut',
          employeeId: rec.employeeId,
          employeeName: rec.employee?.fullName || 'Employee',
          employeeNumber: rec.employee?.employeeNumber || '',
          latitude: rec.clockOutLat,
          longitude: rec.clockOutLng,
          accuracy: rec.clockOutAccuracy,
          distance: rec.clockOutDistance,
          timestamp: rec.checkOut,
          status: rec.clockOutGeofenceStatus || 'inside',
          faceVerified: rec.clockOutFaceVerified,
          verificationStatus: rec.verificationStatus
        });
      }
    });

    res.json({
      garage: {
        name: garage?.name || 'Garage HQ',
        latitude: garageLat,
        longitude: garageLng,
        geofenceRadius,
        address: settings?.address || garage?.address || ''
      },
      points,
      totalRecords: records.length
    });
  } catch (err) {
    handleRouteError(err, 'GET /attendances/map-data', res);
  }
});

// ─────────────────────────────────────────────────────────────
// 3. STAFF ATTENDANCE PORTAL (TODAY STATUS, CLOCK-IN/OUT)
// ─────────────────────────────────────────────────────────────

// GET /api/attendances/today-status?employeeId=...
router.get('/today-status', authenticate, async (req, res) => {
  try {
    const gId = await resolveGarageId(req);
    if (!gId) {
      return res.status(400).json({ error: 'No garage assigned to your account.' });
    }
    let employeeId = req.query.employeeId;

    const [settings, garage, foundEmp] = await Promise.all([
      prisma.attendanceSetting.findUnique({ where: { garageId: gId } }),
      prisma.garage.findUnique({ where: { id: gId } }),
      employeeId
        ? prisma.employee.findFirst({
            where: { id: employeeId, garageId: gId, isDeleted: false },
            include: { faceEnrollment: true }
          })
        : prisma.employee.findFirst({
            where: { userId: req.user.id, garageId: gId, isDeleted: false },
            include: { faceEnrollment: true }
          })
    ]);

    let employee = foundEmp;
    if (!employee && employeeId) {
      employee = await prisma.employee.findFirst({
        where: { userId: req.user.id, garageId: gId, isDeleted: false },
        include: { faceEnrollment: true }
      });
    }

    // Auto-create or find from User if admin or staff logging in
    if (!employee) {
      const user = await prisma.user.findUnique({ where: { id: req.user.id } });
      if (user) {
        const count = await prisma.employee.count({ where: { garageId: gId } });
        const suffix = gId.slice(-4).toUpperCase();
        let employeeNumber = `EMP-${suffix}-${String(count + 1).padStart(4, '0')}`;
        const existingNum = await prisma.employee.findUnique({ where: { employeeNumber } });
        if (existingNum) {
          employeeNumber = `EMP-${suffix}-${Date.now().toString().slice(-5)}`;
        }
        employee = await prisma.employee.create({
          data: {
            garageId: gId,
            employeeNumber,
            fullName: user.name,
            phone: user.phone || '0000000000',
            email: user.email,
            department: user.role || 'Staff',
            hireDate: user.createdAt,
            employmentType: 'Full-time',
            userId: user.id
          },
          include: { faceEnrollment: true }
        });
      }
    }

    if (!employee) {
      return res.status(404).json({ error: 'Employee record not found for your account' });
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(today.getDate() + 1);

    const [todayRecord, history] = await Promise.all([
      prisma.attendance.findFirst({
        where: {
          employeeId: employee.id,
          garageId: gId,
          isDeleted: false,
          attendanceDate: { gte: today, lt: tomorrow }
        }
      }),
      prisma.attendance.findMany({
        where: { employeeId: employee.id, garageId: gId, isDeleted: false },
        orderBy: { attendanceDate: 'desc' },
        take: 10
      })
    ]);

    const effectiveSettings = {
      latitude: settings?.latitude != null ? settings.latitude : (garage?.latitude != null ? garage.latitude : 9.0227),
      longitude: settings?.longitude != null ? settings.longitude : (garage?.longitude != null ? garage.longitude : 38.7469),
      geofenceRadius: settings?.geofenceRadius != null ? settings.geofenceRadius : (garage?.geofenceRadius || 100),
      geofenceEnabled: settings ? settings.geofenceEnabled : true,
      workStartTime: settings?.workStartTime || '08:00',
      workEndTime: settings?.workEndTime || '17:00',
      gracePeriodMinutes: settings?.gracePeriodMinutes != null ? settings.gracePeriodMinutes : 15,
      requireFaceVerification: settings ? settings.requireFaceVerification : true,
      requireLiveness: settings ? settings.requireLiveness : true,
      requireGps: settings ? settings.requireGps : true,
      allowSelfRegistration: settings ? settings.allowSelfRegistration : false
    };

    res.json({
      employee: {
        id: employee.id,
        fullName: employee.fullName,
        employeeNumber: employee.employeeNumber,
        department: employee.department,
        roleId: employee.roleId,
        facePhoto: employee.faceEnrollment?.photoUrl || null,
        faceEnrolled: Boolean(employee.faceEnrollment && employee.faceEnrollment.status === 'active'),
        faceStatus: employee.faceEnrollment?.status || 'none'
      },
      todayRecord,
      garageSettings: effectiveSettings,
      history
    });
  } catch (err) {
    handleRouteError(err, 'GET /attendances/today-status', res);
  }
});

// POST /api/attendances/clock-in
router.post('/clock-in', authenticate, async (req, res) => {
  try {
    const gId = req.user.garageId;
    const { employeeId, latitude, longitude, accuracy, faceDescriptor, livePhoto, livenessVerified } = req.body;

    if (!employeeId) {
      return res.status(400).json({ error: 'employeeId is required for clock-in' });
    }

    const employee = await prisma.employee.findFirst({
      where: { id: employeeId, garageId: gId, isDeleted: false }
    });
    if (!employee) {
      return res.status(404).json({ error: 'Employee record not found in your garage' });
    }

    const [settings, garage] = await Promise.all([
      prisma.attendanceSetting.findUnique({ where: { garageId: gId } }),
      prisma.garage.findUnique({ where: { id: gId } })
    ]);

    const garageLat = settings?.latitude != null ? settings.latitude : garage?.latitude;
    const garageLng = settings?.longitude != null ? settings.longitude : garage?.longitude;
    const geofenceRadius = settings?.geofenceRadius != null ? settings.geofenceRadius : (garage?.geofenceRadius || 100);
    const geofenceEnabled = settings ? settings.geofenceEnabled : true;

    let distance = null;
    let isInside = true;
    if (latitude != null && longitude != null && garageLat != null && garageLng != null) {
      distance = calcDistanceMeters(latitude, longitude, garageLat, garageLng);
      isInside = distance <= geofenceRadius;
    }

    const clockInGeofenceStatus = (geofenceEnabled && !isInside) ? 'outside' : 'inside';
    const verificationStatus = (geofenceEnabled && !isInside) ? 'pending_review' : 'verified';
    const flagReason = (geofenceEnabled && !isInside) ? `Clocked in ${distance}m away (max radius: ${geofenceRadius}m)` : null;

    const now = new Date();
    const today = new Date(now);
    today.setHours(0, 0, 0, 0);

    const stats = calcAttendanceStats(now, null, settings);

    const attendance = await prisma.attendance.upsert({
      where: { employeeId_attendanceDate: { employeeId, attendanceDate: today } },
      create: {
        garageId: gId,
        employeeId,
        attendanceDate: today,
        checkIn: now,
        clockInLat: latitude != null ? parseFloat(latitude) : null,
        clockInLng: longitude != null ? parseFloat(longitude) : null,
        clockInAccuracy: accuracy != null ? parseFloat(accuracy) : null,
        clockInDistance: distance,
        clockInFaceVerified: Boolean(faceDescriptor),
        clockInLivenessVerified: Boolean(livenessVerified),
        clockInPhoto: livePhoto || null,
        clockInGeofenceStatus,
        verificationStatus,
        flagReason,
        status: 'Present',
        lateMinutes: stats.lateMinutes,
        approvedBy: req.user.id
      },
      update: {
        checkIn: now,
        clockInLat: latitude != null ? parseFloat(latitude) : null,
        clockInLng: longitude != null ? parseFloat(longitude) : null,
        clockInAccuracy: accuracy != null ? parseFloat(accuracy) : null,
        clockInDistance: distance,
        clockInFaceVerified: Boolean(faceDescriptor),
        clockInLivenessVerified: Boolean(livenessVerified),
        clockInPhoto: livePhoto || null,
        clockInGeofenceStatus,
        verificationStatus,
        flagReason,
        status: 'Present',
        lateMinutes: stats.lateMinutes
      }
    });

    res.json({
      success: true,
      message: clockInGeofenceStatus === 'outside'
        ? `Clock-in recorded (${distance}m away) — flagged for manager review.`
        : 'Clocked in successfully!',
      attendance
    });
  } catch (err) {
    handleRouteError(err, 'POST /attendances/clock-in', res);
  }
});

// POST /api/attendances/clock-out
router.post('/clock-out', authenticate, async (req, res) => {
  try {
    const gId = req.user.garageId;
    const { employeeId, latitude, longitude, accuracy, faceDescriptor, livePhoto, livenessVerified } = req.body;

    if (!employeeId) {
      return res.status(400).json({ error: 'employeeId is required for clock-out' });
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(today.getDate() + 1);

    const existing = await prisma.attendance.findFirst({
      where: {
        employeeId,
        garageId: gId,
        isDeleted: false,
        attendanceDate: { gte: today, lt: tomorrow }
      }
    });

    if (!existing || !existing.checkIn) {
      return res.status(400).json({ error: 'No active clock-in found for today. Please clock in first.' });
    }

    const [settings, garage] = await Promise.all([
      prisma.attendanceSetting.findUnique({ where: { garageId: gId } }),
      prisma.garage.findUnique({ where: { id: gId } })
    ]);

    const garageLat = settings?.latitude != null ? settings.latitude : garage?.latitude;
    const garageLng = settings?.longitude != null ? settings.longitude : garage?.longitude;
    const geofenceRadius = settings?.geofenceRadius != null ? settings.geofenceRadius : (garage?.geofenceRadius || 100);

    let distance = null;
    let isInside = true;
    if (latitude != null && longitude != null && garageLat != null && garageLng != null) {
      distance = calcDistanceMeters(latitude, longitude, garageLat, garageLng);
      isInside = distance <= geofenceRadius;
    }

    const now = new Date();
    const stats = calcAttendanceStats(existing.checkIn, now, settings);

    const updated = await prisma.attendance.update({
      where: { id: existing.id },
      data: {
        checkOut: now,
        clockOutLat: latitude != null ? parseFloat(latitude) : null,
        clockOutLng: longitude != null ? parseFloat(longitude) : null,
        clockOutAccuracy: accuracy != null ? parseFloat(accuracy) : null,
        clockOutDistance: distance,
        clockOutFaceVerified: Boolean(faceDescriptor),
        clockOutLivenessVerified: Boolean(livenessVerified),
        clockOutPhoto: livePhoto || null,
        clockOutGeofenceStatus: isInside ? 'inside' : 'outside',
        ...stats
      }
    });

    res.json({
      success: true,
      message: `Clocked out successfully! Total working hours: ${stats.workingHours} hrs`,
      attendance: updated
    });
  } catch (err) {
    handleRouteError(err, 'POST /attendances/clock-out', res);
  }
});

// ─────────────────────────────────────────────────────────────
// 4. FACE BIOMETRIC REGISTRATION & LOOKUP
// ─────────────────────────────────────────────────────────────

// POST /api/attendances/face/enroll
router.post('/face/enroll', authenticate, async (req, res) => {
  try {
    const gId = await resolveGarageId(req);
    if (!gId) return res.status(400).json({ error: 'No garage assigned to your account.' });
    const { employeeId, descriptor, photo, photoUrl, reason } = req.body;
    const resolvedPhoto = photo || photoUrl || null;

    if (!employeeId || !descriptor) {
      return res.status(400).json({ error: 'employeeId and biometric face descriptor required' });
    }

    const employee = await prisma.employee.findFirst({
      where: { id: employeeId, garageId: gId, isDeleted: false }
    });
    if (!employee) {
      return res.status(404).json({ error: 'Employee not found' });
    }

    const role = (req.user?.role || '').toLowerCase();
    const isAdmin = ['admin', 'coder', 'superadmin'].includes(role);
    const nextStatus = isAdmin ? 'active' : 'pending_approval';

    const enrollment = await prisma.faceEnrollment.upsert({
      where: { employeeId },
      create: {
        garageId: gId,
        employeeId,
        descriptor,
        photoUrl: resolvedPhoto,
        enrolledBy: req.user.id,
        reEnrollReason: reason || null,
        status: nextStatus
      },
      update: {
        descriptor,
        photoUrl: resolvedPhoto || undefined,
        enrolledBy: req.user.id,
        reEnrollReason: reason || undefined,
        status: nextStatus,
        updatedAt: new Date()
      }
    });

    res.json({
      success: true,
      status: nextStatus,
      message: isAdmin
        ? `Face enrolled and activated for ${employee.fullName}!`
        : `Face submitted for ${employee.fullName}. Pending admin review & approval.`,
      enrollment
    });
  } catch (err) {
    handleRouteError(err, 'POST /attendances/face/enroll', res);
  }
});

// GET /api/attendances/face/pending
router.get('/face/pending', authenticate, async (req, res) => {
  try {
    const gId = await resolveGarageId(req);
    if (!gId) return res.status(400).json({ error: 'No garage assigned to your account.' });
    const pending = await prisma.faceEnrollment.findMany({
      where: { garageId: gId, status: 'pending_approval' },
      include: {
        employee: {
          select: { id: true, fullName: true, employeeNumber: true, department: true, roleId: true }
        }
      },
      orderBy: { updatedAt: 'desc' }
    });
    res.json(pending);
  } catch (err) {
    handleRouteError(err, 'GET /attendances/face/pending', res);
  }
});

// PUT /api/attendances/face/:employeeId/approve
router.put('/face/:employeeId/approve', authenticate, async (req, res) => {
  try {
    const role = (req.user?.role || '').toLowerCase();
    if (!['admin', 'coder', 'superadmin'].includes(role)) {
      return res.status(403).json({ error: 'Only administrators can approve or reject face registrations.' });
    }
    const gId = await resolveGarageId(req);
    if (!gId) return res.status(400).json({ error: 'No garage assigned to your account.' });

    const { employeeId } = req.params;
    const { action, reason } = req.body; // 'approve' | 'reject'
    const nextStatus = action === 'reject' ? 'rejected' : 'active';

    const existing = await prisma.faceEnrollment.findFirst({
      where: { employeeId, garageId: gId },
      include: { employee: { select: { fullName: true } } }
    });
    if (!existing) {
      return res.status(404).json({ error: 'Face registration not found.' });
    }

    const updated = await prisma.faceEnrollment.update({
      where: { id: existing.id },
      data: {
        status: nextStatus,
        reEnrollReason: action === 'reject' ? (reason || 'Rejected by administrator') : null,
        updatedAt: new Date()
      }
    });

    res.json({
      success: true,
      message: action === 'reject'
        ? `Face registration rejected for ${existing.employee?.fullName || 'employee'}.`
        : `Face registration approved for ${existing.employee?.fullName || 'employee'}!`,
      enrollment: updated
    });
  } catch (err) {
    handleRouteError(err, 'PUT /attendances/face/:employeeId/approve', res);
  }
});

// GET /api/attendances/face/status/:employeeId
router.get('/face/status/:employeeId', authenticate, async (req, res) => {
  try {
    const gId = await resolveGarageId(req);
    const { employeeId } = req.params;

    const enrollment = await prisma.faceEnrollment.findFirst({
      where: { employeeId, garageId: gId }
    });

    res.json({
      enrolled: Boolean(enrollment && enrollment.status === 'active'),
      pendingApproval: Boolean(enrollment && enrollment.status === 'pending_approval'),
      status: enrollment ? enrollment.status : 'none',
      photoUrl: enrollment ? enrollment.photoUrl : null,
      enrolledAt: enrollment ? enrollment.enrolledAt : null
    });
  } catch (err) {
    handleRouteError(err, 'GET /attendances/face/status', res);
  }
});

// GET /api/attendances/face/descriptor/:employeeId
router.get('/face/descriptor/:employeeId', authenticate, async (req, res) => {
  try {
    const gId = req.user.garageId;
    const { employeeId } = req.params;

    const enrollment = await prisma.faceEnrollment.findFirst({
      where: { employeeId, garageId: gId, status: 'active' }
    });

    if (!enrollment) {
      return res.status(404).json({ enrolled: false, message: 'Face descriptor not enrolled' });
    }

    res.json({
      enrolled: true,
      descriptor: enrollment.descriptor
    });
  } catch (err) {
    handleRouteError(err, 'GET /attendances/face/descriptor', res);
  }
});

// DELETE /api/attendances/face/:employeeId
router.delete('/face/:employeeId', authenticate, async (req, res) => {
  try {
    const gId = req.user.garageId;
    const { employeeId } = req.params;

    await prisma.faceEnrollment.deleteMany({
      where: { employeeId, garageId: gId }
    });

    res.json({ success: true, message: 'Face biometric enrollment removed' });
  } catch (err) {
    handleRouteError(err, 'DELETE /attendances/face', res);
  }
});

// ─────────────────────────────────────────────────────────────
// 5. REVIEW & ADJUSTMENT (AUDIT-COMPLIANT)
// ─────────────────────────────────────────────────────────────

// PUT /api/attendances/:id/review
router.put('/:id/review', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const { status, notes } = req.body; // 'verified' | 'rejected'

    const existing = await prisma.attendance.findFirst({
      where: { id, garageId: req.user.garageId, isDeleted: false }
    });
    if (!existing) return res.status(404).json({ error: 'Record not found' });

    const updateData = {
      verificationStatus: status,
      reviewedBy: req.user.id,
      reviewedAt: new Date(),
      reviewNotes: notes || null
    };

    if (status === 'rejected') {
      updateData.status = 'Absent';
    } else if (status === 'verified' && existing.status === 'Absent') {
      updateData.status = 'Present';
    }

    const updated = await prisma.attendance.update({
      where: { id },
      data: updateData
    });

    res.json(updated);
  } catch (err) {
    handleRouteError(err, 'PUT /attendances/:id/review', res);
  }
});

// PUT /api/attendances/:id/adjust
router.put('/:id/adjust', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const { checkIn, checkOut, status, reason, remarks } = req.body;

    if (!reason || reason.trim().length < 3) {
      return res.status(400).json({ error: 'Mandatory reason (min 3 characters) required for adjustment audit trail' });
    }

    const existing = await prisma.attendance.findFirst({
      where: { id, garageId: req.user.garageId, isDeleted: false }
    });
    if (!existing) return res.status(404).json({ error: 'Record not found' });

    const settings = await prisma.attendanceSetting.findUnique({ where: { garageId: req.user.garageId } });

    const newCheckIn = checkIn ? new Date(checkIn) : existing.checkIn;
    const newCheckOut = checkOut ? new Date(checkOut) : existing.checkOut;
    const stats = calcAttendanceStats(newCheckIn, newCheckOut, settings);

    // Create Audit Log
    await prisma.attendanceLog.create({
      data: {
        attendanceId: id,
        oldValue: {
          checkIn: existing.checkIn,
          checkOut: existing.checkOut,
          status: existing.status,
          remarks: existing.remarks
        },
        newValue: {
          checkIn: newCheckIn,
          checkOut: newCheckOut,
          status: status || existing.status,
          remarks: remarks !== undefined ? remarks : existing.remarks
        },
        updatedBy: req.user.id,
        reason: reason.trim()
      }
    });

    const updated = await prisma.attendance.update({
      where: { id },
      data: {
        checkIn: newCheckIn,
        checkOut: newCheckOut,
        status: status || existing.status,
        remarks: remarks !== undefined ? remarks : existing.remarks,
        verificationStatus: 'verified',
        ...stats
      }
    });

    res.json(updated);
  } catch (err) {
    handleRouteError(err, 'PUT /attendances/:id/adjust', res);
  }
});

// ─────────────────────────────────────────────────────────────
// 6. GENERAL ATTENDANCE RECORDS & REPORTING
// ─────────────────────────────────────────────────────────────

// GET /api/attendances?employeeId=&date=&startDate=&endDate=&month=&year=&status=&department=&search=&checkType=
router.get('/', authenticate, async (req, res) => {
  try {
    const gId = await resolveGarageId(req);
    if (!gId) return res.status(400).json({ error: 'No garage associated with this account.' });

    const {
      employeeId,
      date,
      startDate,
      endDate,
      month,
      year,
      status,
      department,
      search,
      checkType
    } = req.query;

    const where = { garageId: gId, isDeleted: false };
    const role = (req.user?.role || '').toLowerCase();
    const isPrivileged = ['admin', 'manager', 'hr', 'coder'].includes(role);

    if (!isPrivileged) {
      const ownEmp = await prisma.employee.findFirst({
        where: { garageId: gId, userId: req.user.id, isDeleted: false },
        select: { id: true }
      });
      if (!ownEmp) return res.json([]);
      where.employeeId = ownEmp.id;
    } else if (employeeId) {
      where.employeeId = employeeId;
    }

    if (status) {
      if (status === 'Late') {
        where.OR = [{ status: 'Late' }, { lateMinutes: { gt: 0 } }];
      } else if (status === 'On Leave' || status === 'Leave') {
        where.status = { in: ['Leave', 'On Leave'] };
      } else {
        where.status = status;
      }
    }

    if (checkType === 'hasCheckIn') {
      where.checkIn = { not: null };
    } else if (checkType === 'hasCheckOut') {
      where.checkOut = { not: null };
    } else if (checkType === 'missingCheckOut') {
      where.checkIn = { not: null };
      where.checkOut = null;
    }

    if (date) {
      const d = new Date(date);
      d.setHours(0, 0, 0, 0);
      const next = new Date(d);
      next.setDate(d.getDate() + 1);
      where.attendanceDate = { gte: d, lt: next };
    } else if (startDate || endDate) {
      const range = {};
      if (startDate) {
        const s = new Date(startDate);
        s.setHours(0, 0, 0, 0);
        range.gte = s;
      }
      if (endDate) {
        const e = new Date(endDate);
        e.setHours(23, 59, 59, 999);
        range.lte = e;
      }
      where.attendanceDate = range;
    } else if (month && year) {
      const start = new Date(parseInt(year, 10), parseInt(month, 10) - 1, 1);
      const end = new Date(parseInt(year, 10), parseInt(month, 10), 1);
      where.attendanceDate = { gte: start, lt: end };
    }

    const employeeWhere = {};
    if (department) employeeWhere.department = department;
    if (search && search.trim()) {
      const q = search.trim();
      employeeWhere.OR = [
        { fullName: { contains: q, mode: 'insensitive' } },
        { employeeNumber: { contains: q, mode: 'insensitive' } }
      ];
    }
    if (Object.keys(employeeWhere).length > 0) {
      where.employee = employeeWhere;
    }

    const records = await prisma.attendance.findMany({
      where,
      include: {
        employee: {
          select: {
            id: true,
            fullName: true,
            employeeNumber: true,
            roleId: true,
            department: true
          }
        }
      },
      orderBy: { attendanceDate: 'desc' }
    });
    res.json(records);
  } catch (err) {
    handleRouteError(err, 'GET /attendances', res);
  }
});

// GET /api/attendances/today-summary?date=YYYY-MM-DD
router.get('/today-summary', authenticate, async (req, res) => {
  try {
    const base = req.query.date ? new Date(req.query.date) : new Date();
    base.setHours(0, 0, 0, 0);
    const next = new Date(base);
    next.setDate(base.getDate() + 1);
    const gId = req.user.garageId;
    const dateFilter = { gte: base, lt: next };

    const [todayRecords, totalEmployees] = await Promise.all([
      prisma.attendance.findMany({
        where: { garageId: gId, isDeleted: false, attendanceDate: dateFilter },
        select: { status: true, lateMinutes: true }
      }),
      prisma.employee.count({ where: { garageId: gId, isDeleted: false, status: 'active' } })
    ]);

    let present = 0, absent = 0, late = 0, onLeave = 0, excused = 0;
    todayRecords.forEach(r => {
      if (r.status === 'Present') {
        present++;
        if (r.lateMinutes > 0) late++;
      } else if (r.status === 'Absent') {
        absent++;
      } else if (r.status === 'Leave') {
        onLeave++;
      } else if (r.status === 'Excused') {
        excused++;
      }
    });

    res.json({
      total: totalEmployees,
      present,
      absent,
      late,
      onLeave,
      excused,
      attendanceRate: totalEmployees > 0 ? ((present / totalEmployees) * 100).toFixed(1) : 0
    });
  } catch (err) {
    handleRouteError(err, 'GET /attendances/today-summary', res);
  }
});

// GET /api/attendances/trend?days=30
router.get('/trend', authenticate, async (req, res) => {
  try {
    const days = parseInt(req.query.days, 10) || 30;
    const gId = req.user.garageId;

    const startDate = new Date();
    startDate.setHours(0, 0, 0, 0);
    startDate.setDate(startDate.getDate() - (days - 1));

    // Single query instead of 120 sequential database round trips
    const attendances = await prisma.attendance.findMany({
      where: {
        garageId: gId,
        isDeleted: false,
        attendanceDate: { gte: startDate }
      },
      select: {
        attendanceDate: true,
        status: true,
        lateMinutes: true
      }
    });

    const countsByDate = new Map();
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - i);
      const dateStr = d.toISOString().split('T')[0];
      countsByDate.set(dateStr, { date: dateStr, present: 0, absent: 0, late: 0, excused: 0 });
    }

    attendances.forEach(att => {
      const dateStr = att.attendanceDate.toISOString().split('T')[0];
      const entry = countsByDate.get(dateStr);
      if (entry) {
        if (att.status === 'Present') {
          entry.present++;
          if (att.lateMinutes > 0) entry.late++;
        } else if (att.status === 'Absent') {
          entry.absent++;
        } else if (att.status === 'Excused') {
          entry.excused++;
        }
      }
    });

    res.json(Array.from(countsByDate.values()));
  } catch (err) {
    handleRouteError(err, 'GET /attendances/trend', res);
  }
});

// POST /api/attendances (single record)
router.post('/', authenticate, async (req, res) => {
  try {
    let { employeeId, attendanceDate, checkIn, checkOut, status, remarks } = req.body;
    if (!employeeId || !attendanceDate || !status) {
      return res.status(400).json({ error: 'employeeId, attendanceDate and status required' });
    }

    if (typeof employeeId === 'string' && employeeId.startsWith('staff_')) {
      const userId = employeeId.replace('staff_', '');
      let emp = await prisma.employee.findFirst({ where: { garageId: req.user.garageId, userId, isDeleted: false } });
      if (!emp) {
        const user = await prisma.user.findUnique({ where: { id: userId } });
        if (!user) return res.status(404).json({ error: 'Staff member not found' });
        const count = await prisma.employee.count({ where: { garageId: req.user.garageId } });
        const employeeNumber = `EMP-${req.user.garageId.slice(-4).toUpperCase()}-${String(count + 1).padStart(4, '0')}`;
        emp = await prisma.employee.create({
          data: {
            garageId: req.user.garageId,
            employeeNumber,
            fullName: user.name,
            phone: user.phone || '0000000000',
            email: user.email,
            department: user.role || 'Staff',
            hireDate: user.createdAt,
            employmentType: 'Full-time',
            userId: user.id
          }
        });
      }
      employeeId = emp.id;
    }

    const emp = await prisma.employee.findFirst({ where: { id: employeeId, garageId: req.user.garageId, isDeleted: false } });
    if (!emp) return res.status(404).json({ error: 'Employee not found in your garage' });

    const d = new Date(attendanceDate);
    d.setHours(0, 0, 0, 0);
    const stats = calcAttendanceStats(checkIn, checkOut);

    const record = await prisma.attendance.upsert({
      where: { employeeId_attendanceDate: { employeeId, attendanceDate: d } },
      create: {
        garageId: req.user.garageId,
        employeeId,
        attendanceDate: d,
        checkIn: checkIn ? new Date(checkIn) : null,
        checkOut: checkOut ? new Date(checkOut) : null,
        ...stats,
        status,
        remarks: remarks || null,
        approvedBy: req.user.id
      },
      update: {
        checkIn: checkIn ? new Date(checkIn) : null,
        checkOut: checkOut ? new Date(checkOut) : null,
        ...stats,
        status,
        remarks: remarks !== undefined ? remarks : undefined
      }
    });
    res.status(201).json(record);
  } catch (err) {
    handleRouteError(err, 'POST /attendances', res);
  }
});

// POST /api/attendances/bulk
router.post('/bulk', authenticate, async (req, res) => {
  try {
    const { records } = req.body;
    if (!Array.isArray(records) || records.length === 0) {
      return res.status(400).json({ error: 'records array required' });
    }

    const results = { created: 0, failed: [] };
    for (const r of records) {
      try {
        const d = new Date(r.attendanceDate);
        d.setHours(0, 0, 0, 0);
        const stats = calcAttendanceStats(r.checkIn, r.checkOut);
        await prisma.attendance.upsert({
          where: { employeeId_attendanceDate: { employeeId: r.employeeId, attendanceDate: d } },
          create: {
            garageId: req.user.garageId,
            employeeId: r.employeeId,
            attendanceDate: d,
            checkIn: r.checkIn ? new Date(r.checkIn) : null,
            checkOut: r.checkOut ? new Date(r.checkOut) : null,
            ...stats,
            status: r.status,
            remarks: r.remarks || null,
            approvedBy: req.user.id
          },
          update: {
            status: r.status,
            checkIn: r.checkIn ? new Date(r.checkIn) : null,
            checkOut: r.checkOut ? new Date(r.checkOut) : null,
            ...stats,
            remarks: r.remarks || null
          }
        });
        results.created++;
      } catch (e) {
        results.failed.push({ employeeId: r.employeeId, error: e.message });
      }
    }
    res.json(results);
  } catch (err) {
    handleRouteError(err, 'POST /attendances/bulk', res);
  }
});

// PUT /api/attendances/:id
router.put('/:id', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await prisma.attendance.findFirst({ where: { id, garageId: req.user.garageId, isDeleted: false } });
    if (!existing) return res.status(404).json({ error: 'Record not found' });

    const { checkIn, checkOut, status, remarks, reason } = req.body;
    const stats = calcAttendanceStats(checkIn || existing.checkIn, checkOut || existing.checkOut);

    await prisma.attendanceLog.create({
      data: { attendanceId: id, oldValue: existing, newValue: req.body, updatedBy: req.user.id, reason: reason || null }
    });

    const updated = await prisma.attendance.update({
      where: { id },
      data: {
        checkIn: checkIn ? new Date(checkIn) : existing.checkIn,
        checkOut: checkOut ? new Date(checkOut) : existing.checkOut,
        ...stats,
        status: status || existing.status,
        remarks: remarks !== undefined ? remarks : existing.remarks
      }
    });
    res.json(updated);
  } catch (err) {
    handleRouteError(err, 'PUT /attendances/:id', res);
  }
});

// DELETE /api/attendances/:id (soft delete)
router.delete('/:id', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await prisma.attendance.findFirst({ where: { id, garageId: req.user.garageId } });
    if (!existing) return res.status(404).json({ error: 'Record not found' });
    await prisma.attendance.update({ where: { id }, data: { isDeleted: true, deletedAt: new Date() } });
    res.json({ success: true });
  } catch (err) {
    handleRouteError(err, 'DELETE /attendances/:id', res);
  }
});

module.exports = router;
