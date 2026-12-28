const express = require('express');
const bcrypt = require('bcryptjs');
const router = express.Router();
const prisma = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { handleRouteError } = require('../middleware/errorHandler');
const { validateStrongPassword } = require('../utils/passwordPolicy');
const {
  ensurePlatformOwnerAccount,
  generateTotpSecret,
  buildOtpAuthUrl,
  verifyTotpCode,
  createHashedOtp,
  verifyHashedOtp,
} = require('../utils/ownerSecurity');

router.use(authenticate, requireRole('coder', 'superadmin'));

async function requireReauth(owner, currentPassword) {
  if (!currentPassword) {
    return { ok: false, status: 400, error: 'Current password is required to authorize this change.' };
  }
  const match = await bcrypt.compare(String(currentPassword), owner.passwordHash);
  if (!match) {
    return { ok: false, status: 401, error: 'Current password is incorrect.' };
  }
  return { ok: true };
}

function sanitizeOverview(owner) {
  const questions = Array.isArray(owner.securityQuestions)
    ? owner.securityQuestions.map(q => ({ id: q.id, question: q.question }))
    : [];
  return {
    profile: {
      id: owner.id,
      name: owner.name,
      email: owner.email,
      phone: owner.phone,
      title: owner.title,
      bio: owner.bio || '',
      avatarUrl: owner.avatarUrl || '',
      emailVerified: Boolean(owner.emailVerified),
      passwordChangedAt: owner.passwordChangedAt,
    },
    security: {
      twoFactorEnabled: Boolean(owner.twoFactorEnabled),
      twoFactorMethod: owner.twoFactorMethod || 'totp',
      hasPendingTotp: Boolean(owner.twoFactorPendingSecret),
      securityQuestions: questions,
      securityQuestionsCount: questions.length,
    },
    loginProtection: {
      maxLoginAttempts: owner.maxLoginAttempts ?? 5,
      lockoutDurationMinutes: owner.lockoutDurationMinutes ?? 15,
      suspiciousLoginAlertEnabled: Boolean(owner.suspiciousLoginAlertEnabled),
      require2FAForSensitiveActions: Boolean(owner.require2FAForSensitiveActions),
      sessionTimeoutMinutes: owner.sessionTimeoutMinutes ?? 10080,
      failedLoginAttempts: owner.failedLoginAttempts ?? 0,
      lockedUntil: owner.lockedUntil,
    },
    preferences: {
      language: owner.language || 'en',
      appearance: owner.appearance || 'midnight',
      notificationPreferences: owner.notificationPreferences || {
        emailAlerts: true,
        suspiciousLoginAlerts: true,
        newGarageAlerts: true,
        paymentAlerts: true,
        supportTicketAlerts: true,
      },
    },
  };
}

// GET /api/super-admin/security/overview
router.get('/overview', async (req, res) => {
  try {
    const owner = await ensurePlatformOwnerAccount();
    res.json(sanitizeOverview(owner));
  } catch (err) {
    handleRouteError(err, 'GET /super-admin/security/overview', res);
  }
});

// PUT /api/super-admin/security/profile
router.put('/profile', async (req, res) => {
  try {
    const owner = await ensurePlatformOwnerAccount();
    const { name, email, phone, title, bio, avatarUrl, currentPassword } = req.body;

    if (!name || !String(name).trim()) {
      return res.status(400).json({ error: 'Name is required.' });
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email).trim())) {
      return res.status(400).json({ error: 'A valid email address is required.' });
    }
    if (!phone || String(phone).trim().length < 7) {
      return res.status(400).json({ error: 'A valid phone number is required.' });
    }

    const nextEmail = String(email).trim().toLowerCase();
    const nextPhone = String(phone).trim();
    const sensitiveChange = nextEmail !== owner.email.toLowerCase() || nextPhone !== owner.phone;

    if (sensitiveChange) {
      const auth = await requireReauth(owner, currentPassword);
      if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
    }

    const updated = await prisma.platformOwnerAccount.update({
      where: { id: owner.id },
      data: {
        name: String(name).trim(),
        email: nextEmail,
        phone: nextPhone,
        title: title !== undefined ? String(title).trim() : owner.title,
        bio: bio !== undefined ? String(bio).trim() : owner.bio,
        avatarUrl: avatarUrl !== undefined ? String(avatarUrl).trim() : owner.avatarUrl,
        ...(nextEmail !== owner.email.toLowerCase() ? { emailVerified: false } : {}),
      },
    });

    await prisma.activityLog.create({
      data: {
        userId: String(req.user.id),
        action: 'OWNER_PROFILE_UPDATE',
        details: `Updated Platform Owner profile (${updated.name}, ${updated.email})`,
        result: 'success',
      },
    }).catch(() => {});

    res.json({ success: true, ...sanitizeOverview(updated) });
  } catch (err) {
    handleRouteError(err, 'PUT /super-admin/security/profile', res);
  }
});

// POST /api/super-admin/security/change-password
router.post('/change-password', async (req, res) => {
  try {
    const owner = await ensurePlatformOwnerAccount();
    const { currentPassword, newPassword, confirmPassword, twoFactorCode, revokeOtherSessions } = req.body;

    const auth = await requireReauth(owner, currentPassword);
    if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

    if (newPassword !== confirmPassword) {
      return res.status(400).json({ error: 'New password and confirmation do not match.' });
    }
    if (newPassword === currentPassword) {
      return res.status(400).json({ error: 'New password must be different from your current password.' });
    }

    const strength = validateStrongPassword(newPassword);
    if (!strength.valid) {
      return res.status(400).json({ error: strength.message });
    }

    if (owner.require2FAForSensitiveActions && owner.twoFactorEnabled) {
      if (owner.twoFactorMethod === 'totp' && !verifyTotpCode(owner.twoFactorSecret, twoFactorCode)) {
        return res.status(401).json({ error: 'Valid 2FA code is required to change your password.' });
      }
      if (owner.twoFactorMethod === 'email_otp') {
        const otpCheck = await verifyHashedOtp(owner.id, 'sensitive_action', twoFactorCode);
        if (!otpCheck.valid) return res.status(401).json({ error: otpCheck.reason });
      }
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await prisma.platformOwnerAccount.update({
      where: { id: owner.id },
      data: { passwordHash, passwordChangedAt: new Date() },
    });

    if (revokeOtherSessions) {
      await prisma.platformOwnerSession.updateMany({
        where: {
          ownerId: owner.id,
          isRevoked: false,
          ...(req.user.sessionId ? { id: { not: req.user.sessionId } } : {}),
        },
        data: { isRevoked: true, revokedAt: new Date() },
      });
    }

    await prisma.activityLog.create({
      data: {
        userId: String(req.user.id),
        action: 'OWNER_PASSWORD_CHANGED',
        details: 'Platform Owner changed account password',
        result: 'success',
      },
    }).catch(() => {});

    res.json({ success: true, message: 'Password updated successfully.' });
  } catch (err) {
    handleRouteError(err, 'POST /super-admin/security/change-password', res);
  }
});

// PUT /api/super-admin/security/security-questions
router.put('/security-questions', async (req, res) => {
  try {
    const owner = await ensurePlatformOwnerAccount();
    const { currentPassword, questions } = req.body;

    const auth = await requireReauth(owner, currentPassword);
    if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

    if (!Array.isArray(questions) || questions.length < 2) {
      return res.status(400).json({ error: 'Please provide at least 2 security questions and answers.' });
    }

    const hashedQuestions = [];
    for (let i = 0; i < questions.length; i++) {
      const q = String(questions[i]?.question || '').trim();
      const a = String(questions[i]?.answer || '').trim().toLowerCase();
      if (!q || a.length < 2) {
        return res.status(400).json({ error: `Security question #${i + 1} requires a question and an answer (min 2 chars).` });
      }
      const answerHash = await bcrypt.hash(a, 10);
      hashedQuestions.push({ id: `sq_${i + 1}`, question: q, answerHash });
    }

    const updated = await prisma.platformOwnerAccount.update({
      where: { id: owner.id },
      data: { securityQuestions: hashedQuestions },
    });

    await prisma.activityLog.create({
      data: {
        userId: String(req.user.id),
        action: 'OWNER_SECURITY_QUESTIONS_UPDATED',
        details: `Configured ${hashedQuestions.length} security questions`,
        result: 'success',
      },
    }).catch(() => {});

    res.json({ success: true, ...sanitizeOverview(updated) });
  } catch (err) {
    handleRouteError(err, 'PUT /super-admin/security/security-questions', res);
  }
});

// POST /api/super-admin/security/email-otp/send
router.post('/email-otp/send', async (req, res) => {
  try {
    const owner = await ensurePlatformOwnerAccount();
    const purpose = req.body?.purpose || 'verify_email';
    const otp = await createHashedOtp(owner.id, purpose, owner.email, 10);
    res.json({
      success: true,
      maskedTarget: otp.maskedTarget,
      ...(process.env.NODE_ENV !== 'production' ? { devOtpPreview: otp.code } : {}),
    });
  } catch (err) {
    handleRouteError(err, 'POST /super-admin/security/email-otp/send', res);
  }
});

// POST /api/super-admin/security/email-otp/verify
router.post('/email-otp/verify', async (req, res) => {
  try {
    const owner = await ensurePlatformOwnerAccount();
    const { code } = req.body;
    const check = await verifyHashedOtp(owner.id, 'verify_email', code);
    if (!check.valid) return res.status(400).json({ error: check.reason });

    const updated = await prisma.platformOwnerAccount.update({
      where: { id: owner.id },
      data: { emailVerified: true },
    });
    res.json({ success: true, ...sanitizeOverview(updated) });
  } catch (err) {
    handleRouteError(err, 'POST /super-admin/security/email-otp/verify', res);
  }
});

// POST /api/super-admin/security/2fa/setup
router.post('/2fa/setup', async (req, res) => {
  try {
    const owner = await ensurePlatformOwnerAccount();
    const { currentPassword, method = 'totp' } = req.body;

    const auth = await requireReauth(owner, currentPassword);
    if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

    if (method === 'email_otp') {
      const otp = await createHashedOtp(owner.id, 'setup_2fa', owner.email, 10);
      return res.json({
        success: true,
        method: 'email_otp',
        maskedTarget: otp.maskedTarget,
        ...(process.env.NODE_ENV !== 'production' ? { devOtpPreview: otp.code } : {}),
      });
    }

    const secret = generateTotpSecret();
    await prisma.platformOwnerAccount.update({
      where: { id: owner.id },
      data: { twoFactorPendingSecret: secret },
    });

    res.json({
      success: true,
      method: 'totp',
      secret,
      otpauthUrl: buildOtpAuthUrl(owner.email, secret),
    });
  } catch (err) {
    handleRouteError(err, 'POST /super-admin/security/2fa/setup', res);
  }
});

// POST /api/super-admin/security/2fa/verify-setup
router.post('/2fa/verify-setup', async (req, res) => {
  try {
    const owner = await ensurePlatformOwnerAccount();
    const { method = 'totp', code } = req.body;

    if (method === 'email_otp') {
      const check = await verifyHashedOtp(owner.id, 'setup_2fa', code);
      if (!check.valid) return res.status(400).json({ error: check.reason });

      const updated = await prisma.platformOwnerAccount.update({
        where: { id: owner.id },
        data: { twoFactorEnabled: true, twoFactorMethod: 'email_otp', emailVerified: true },
      });
      return res.json({ success: true, ...sanitizeOverview(updated) });
    }

    if (!owner.twoFactorPendingSecret) {
      return res.status(400).json({ error: 'No pending 2FA setup found. Start setup again.' });
    }
    if (!verifyTotpCode(owner.twoFactorPendingSecret, code)) {
      return res.status(400).json({ error: 'Invalid 6-digit authenticator code.' });
    }

    const updated = await prisma.platformOwnerAccount.update({
      where: { id: owner.id },
      data: {
        twoFactorEnabled: true,
        twoFactorMethod: 'totp',
        twoFactorSecret: owner.twoFactorPendingSecret,
        twoFactorPendingSecret: null,
      },
    });

    await prisma.activityLog.create({
      data: {
        userId: String(req.user.id),
        action: 'OWNER_2FA_ENABLED',
        details: 'Enabled TOTP Two-Factor Authentication',
        result: 'success',
      },
    }).catch(() => {});

    res.json({ success: true, ...sanitizeOverview(updated) });
  } catch (err) {
    handleRouteError(err, 'POST /super-admin/security/2fa/verify-setup', res);
  }
});

// POST /api/super-admin/security/2fa/disable
router.post('/2fa/disable', async (req, res) => {
  try {
    const owner = await ensurePlatformOwnerAccount();
    const { currentPassword, code } = req.body;

    const auth = await requireReauth(owner, currentPassword);
    if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

    if (owner.twoFactorEnabled && owner.twoFactorMethod === 'totp') {
      if (!verifyTotpCode(owner.twoFactorSecret, code)) {
        return res.status(401).json({ error: 'Valid 6-digit authenticator code is required to disable 2FA.' });
      }
    }

    const updated = await prisma.platformOwnerAccount.update({
      where: { id: owner.id },
      data: {
        twoFactorEnabled: false,
        twoFactorSecret: null,
        twoFactorPendingSecret: null,
      },
    });

    await prisma.activityLog.create({
      data: {
        userId: String(req.user.id),
        action: 'OWNER_2FA_DISABLED',
        details: 'Disabled Two-Factor Authentication',
        result: 'success',
      },
    }).catch(() => {});

    res.json({ success: true, ...sanitizeOverview(updated) });
  } catch (err) {
    handleRouteError(err, 'POST /super-admin/security/2fa/disable', res);
  }
});

// GET /api/super-admin/security/sessions
router.get('/sessions', async (req, res) => {
  try {
    const owner = await ensurePlatformOwnerAccount();
    const [sessions, loginLogs] = await Promise.all([
      prisma.platformOwnerSession.findMany({
        where: { ownerId: owner.id, isRevoked: false, expiresAt: { gt: new Date() } },
        orderBy: { lastActiveAt: 'desc' },
      }),
      prisma.platformOwnerLoginLog.findMany({
        where: { ownerId: owner.id },
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
    ]);

    res.json({
      sessions: sessions.map(s => ({
        ...s,
        isCurrent: Boolean(req.user.sessionId && s.id === req.user.sessionId),
      })),
      loginLogs,
    });
  } catch (err) {
    handleRouteError(err, 'GET /super-admin/security/sessions', res);
  }
});

// DELETE /api/super-admin/security/sessions/:sessionId
router.delete('/sessions/:sessionId', async (req, res) => {
  try {
    const { sessionId } = req.params;
    const owner = await ensurePlatformOwnerAccount();
    await prisma.platformOwnerSession.updateMany({
      where: { id: sessionId, ownerId: owner.id },
      data: { isRevoked: true, revokedAt: new Date() },
    });
    res.json({ success: true });
  } catch (err) {
    handleRouteError(err, 'DELETE /super-admin/security/sessions/:sessionId', res);
  }
});

// POST /api/super-admin/security/sessions/revoke-others
router.post('/sessions/revoke-others', async (req, res) => {
  try {
    const owner = await ensurePlatformOwnerAccount();
    const { currentPassword } = req.body;
    const auth = await requireReauth(owner, currentPassword);
    if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

    const result = await prisma.platformOwnerSession.updateMany({
      where: {
        ownerId: owner.id,
        isRevoked: false,
        ...(req.user.sessionId ? { id: { not: req.user.sessionId } } : {}),
      },
      data: { isRevoked: true, revokedAt: new Date() },
    });

    await prisma.activityLog.create({
      data: {
        userId: String(req.user.id),
        action: 'OWNER_REVOKE_OTHER_SESSIONS',
        details: `Revoked ${result.count} other active session(s)`,
        result: 'success',
      },
    }).catch(() => {});

    res.json({ success: true, revokedCount: result.count });
  } catch (err) {
    handleRouteError(err, 'POST /super-admin/security/sessions/revoke-others', res);
  }
});

// PUT /api/super-admin/security/preferences
router.put('/preferences', async (req, res) => {
  try {
    const owner = await ensurePlatformOwnerAccount();
    const {
      language,
      appearance,
      notificationPreferences,
      maxLoginAttempts,
      lockoutDurationMinutes,
      suspiciousLoginAlertEnabled,
      require2FAForSensitiveActions,
      sessionTimeoutMinutes,
      currentPassword,
    } = req.body;

    const changingProtection =
      maxLoginAttempts !== undefined ||
      lockoutDurationMinutes !== undefined ||
      suspiciousLoginAlertEnabled !== undefined ||
      require2FAForSensitiveActions !== undefined ||
      sessionTimeoutMinutes !== undefined;

    if (changingProtection) {
      const auth = await requireReauth(owner, currentPassword);
      if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
    }

    const updated = await prisma.platformOwnerAccount.update({
      where: { id: owner.id },
      data: {
        ...(language ? { language: String(language) } : {}),
        ...(appearance ? { appearance: String(appearance) } : {}),
        ...(notificationPreferences && typeof notificationPreferences === 'object'
          ? { notificationPreferences }
          : {}),
        ...(maxLoginAttempts !== undefined
          ? { maxLoginAttempts: Math.min(20, Math.max(3, Number(maxLoginAttempts))) }
          : {}),
        ...(lockoutDurationMinutes !== undefined
          ? { lockoutDurationMinutes: Math.min(1440, Math.max(1, Number(lockoutDurationMinutes))) }
          : {}),
        ...(suspiciousLoginAlertEnabled !== undefined
          ? { suspiciousLoginAlertEnabled: Boolean(suspiciousLoginAlertEnabled) }
          : {}),
        ...(require2FAForSensitiveActions !== undefined
          ? { require2FAForSensitiveActions: Boolean(require2FAForSensitiveActions) }
          : {}),
        ...(sessionTimeoutMinutes !== undefined
          ? { sessionTimeoutMinutes: Math.min(43200, Math.max(15, Number(sessionTimeoutMinutes))) }
          : {}),
      },
    });

    res.json({ success: true, ...sanitizeOverview(updated) });
  } catch (err) {
    handleRouteError(err, 'PUT /super-admin/security/preferences', res);
  }
});

module.exports = router;
