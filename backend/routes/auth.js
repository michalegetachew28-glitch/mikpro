const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const router = express.Router();
const prisma = require('../db');
const { handleRouteError } = require('../middleware/errorHandler');
const { validateStrongPassword } = require('../utils/passwordPolicy');
const { getPlatformSettingsCached } = require('../utils/platformControls');
const {
  ensurePlatformOwnerAccount,
  parseClientMeta,
  verifyTotpCode,
  maskEmail,
  createHashedOtp,
  verifyHashedOtp,
  isSuspiciousLogin,
} = require('../utils/ownerSecurity');

async function resolveSubscriptionType(userId, role, expiryDate) {
  if (role !== 'admin') return null;
  const exp = expiryDate ? new Date(expiryDate) : null;
  if (exp && exp.getFullYear() > 2090) return 'unlimited';
  const approved = await prisma.paymentRequest.findFirst({
    where: { adminId: userId, status: 'approved' },
    orderBy: { approvedAt: 'desc' },
    select: { planId: true }
  });
  if (approved) return approved.planId || 'monthly';
  return 'trial';
}

// POST /api/auth/register
router.post('/register', async (req, res) => {
  try {
    const { name, email, phone, password, role, garageName, address, garageId } = req.body;

    if (!name || !phone || !password) {
      return res.status(400).json({ error: 'Name, phone and password are required' });
    }

    const isNewGarageSignup = role === 'admin' || !role;
    if (isNewGarageSignup) {
      let isCoderOnboarding = false;
      const authHeader = req.headers.authorization;
      if (authHeader && authHeader.startsWith('Bearer ')) {
        try {
          const dec = jwt.verify(authHeader.split(' ')[1], process.env.JWT_SECRET);
          const r = String(dec?.role || '').toLowerCase();
          isCoderOnboarding = dec?.id === 'devroot' || r === 'coder' || r === 'superadmin';
        } catch {
          isCoderOnboarding = false;
        }
      }

      if (!isCoderOnboarding) {
        const settings = await getPlatformSettingsCached();
        if (settings && settings.registrationOpen === false) {
          return res.status(403).json({
            error: settings.registrationClosedMessage || 'Garage registration is temporarily closed. Please try again later.',
            registrationClosed: true
          });
        }
      }
    }

    if (role === 'admin' || !role) {
      if (!address || !String(address).trim()) {
        return res.status(400).json({ error: 'Garage address is required' });
      }
      const pwCheck = validateStrongPassword(password);
      if (!pwCheck.valid) {
        return res.status(400).json({ error: pwCheck.message });
      }
    }

    const finalEmail = email ? email.trim() : `user_${phone}@temp.com`;

    const existing = await prisma.user.findFirst({
      where: {
        OR: [
          ...(email && email.trim() ? [{ email: email.trim() }] : []),
          { email: finalEmail },
          { phone }
        ]
      }
    });

    const userInclude = {
      garage: {
        select: { id: true, displayId: true, name: true, address: true, phone: true, logoUrl: true, status: true }
      },
      garageMemberships: {
        where: { status: { in: ['active', 'pending', 'invited'] } },
        include: {
          garage: {
            select: { id: true, displayId: true, name: true, address: true, phone: true, logoUrl: true, status: true }
          }
        },
        orderBy: { joinedAt: 'asc' }
      }
    };

    // ── Multi-Garage Linking: Existing User joining or registering another garage ──
    if (existing) {
      if (existing.status === 'suspended') {
        return res.status(403).json({ error: 'Account suspended. Please contact your administrator.', suspended: true });
      }
      const passwordMatches = await bcrypt.compare(password, existing.password);
      if (!passwordMatches) {
        return res.status(409).json({
          error: 'An account with this email or phone already exists. Please sign in or enter your existing password to link this garage.'
        });
      }

      const requestedRole = role || 'admin';

      if (requestedRole === 'admin') {
        const linkedUser = await prisma.$transaction(async (tx) => {
          let settings = await tx.platformSettings.findUnique({ where: { id: 'singleton' } });
          if (!settings) {
            settings = await tx.platformSettings.create({
              data: { id: 'singleton', plans: [], paymentMethods: [], taxRate: 15.0, platformFees: 0.0, trialDays: 7, garageIdCounter: 0 }
            });
          }
          settings = await tx.platformSettings.update({
            where: { id: 'singleton' },
            data: { garageIdCounter: { increment: 1 } }
          });
          const countStr = settings.garageIdCounter.toString().padStart(7, '0');
          const customGarageId = `12-${countStr.slice(0, 4)}-${countStr.slice(4)}`;

          const newGarage = await tx.garage.create({
            data: {
              displayId: customGarageId,
              ownerId: existing.email,
              ownerUserId: existing.id,
              name: garageName || `${existing.name}'s Garage`,
              address: address ? String(address).trim() : '',
              ownerName: existing.name,
              email: existing.email,
              phone: existing.phone,
              status: 'active'
            }
          });

          await tx.garageMembership.create({
            data: {
              userId: existing.id,
              garageId: newGarage.id,
              role: 'admin',
              permissions: ['all'],
              status: 'active'
            }
          });

          return tx.user.update({
            where: { id: existing.id },
            data: {
              garageId: newGarage.id,
              garageName: newGarage.name,
              role: 'admin',
              permissions: ['all'],
              ownerId: newGarage.ownerId
            },
            include: userInclude
          });
        }, { maxWait: 15000, timeout: 30000 });

        const token = jwt.sign(
          { id: linkedUser.id, role: linkedUser.role, garageId: linkedUser.garageId },
          process.env.JWT_SECRET,
          { expiresIn: '7d' }
        );
        const { password: _, garageMemberships, ...rest } = linkedUser;
        return res.status(201).json({
          user: { ...rest, memberships: garageMemberships || [] },
          token
        });
      }

      // Customer or Employee linking to an existing garage
      if (!garageId) {
        return res.status(400).json({ error: 'Selected garage is required for standard users' });
      }
      const selectedGarage = await prisma.garage.findUnique({ where: { id: garageId } });
      if (!selectedGarage) {
        return res.status(404).json({ error: 'Selected garage does not exist' });
      }
      if (selectedGarage.status !== 'active') {
        return res.status(400).json({ error: 'Selected garage is currently inactive' });
      }

      const existingMembership = await prisma.garageMembership.findUnique({
        where: { userId_garageId: { userId: existing.id, garageId: selectedGarage.id } }
      });
      if (existingMembership && existingMembership.status === 'active') {
        return res.status(409).json({ error: `You are already registered with ${selectedGarage.name}. Please sign in.` });
      }

      const isCustomer = requestedRole === 'customer';
      const perms = isCustomer ? ['my_data_view'] : [];
      const membershipStatus = isCustomer ? 'active' : 'pending';

      const linkedUser = await prisma.$transaction(async (tx) => {
        await tx.garageMembership.upsert({
          where: { userId_garageId: { userId: existing.id, garageId: selectedGarage.id } },
          update: {
            role: requestedRole,
            permissions: perms,
            status: membershipStatus,
            leftAt: null,
            removedAt: null,
            removedBy: null
          },
          create: {
            userId: existing.id,
            garageId: selectedGarage.id,
            role: requestedRole,
            permissions: perms,
            status: membershipStatus
          }
        });

        if (isCustomer) {
          const existingCust = await tx.customer.findFirst({
            where: {
              garageId: selectedGarage.id,
              OR: [{ userId: existing.id }, { phone: existing.phone }]
            }
          });
          if (existingCust) {
            if (!existingCust.userId) {
              await tx.customer.update({ where: { id: existingCust.id }, data: { userId: existing.id } });
            }
          } else {
            await tx.customer.create({
              data: {
                garageId: selectedGarage.id,
                userId: existing.id,
                name: name || existing.name,
                phone: existing.phone,
                email: existing.email,
                address: address || existing.address || ''
              }
            });
          }

          return tx.user.update({
            where: { id: existing.id },
            data: {
              garageId: selectedGarage.id,
              garageName: selectedGarage.name,
              role: 'customer',
              permissions: perms,
              ownerId: selectedGarage.ownerId
            },
            include: userInclude
          });
        }

        return tx.user.findUnique({
          where: { id: existing.id },
          include: userInclude
        });
      }, { maxWait: 15000, timeout: 30000 });

      const token = jwt.sign(
        { id: linkedUser.id, role: linkedUser.role, garageId: linkedUser.garageId },
        process.env.JWT_SECRET,
        { expiresIn: '7d' }
      );
      const { password: _, garageMemberships, ...rest } = linkedUser;
      return res.status(201).json({
        user: { ...rest, memberships: garageMemberships || [] },
        token,
        pending: !isCustomer
      });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    let settings = await prisma.platformSettings.findUnique({ where: { id: "singleton" } });
    if (!settings) {
      settings = await prisma.platformSettings.create({
        data: {
          id: "singleton",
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
          garageIdCounter: 0
        }
      });
    }

    const trialDays = settings.trialDays || 7;
    const trialExpiry = new Date();
    trialExpiry.setDate(trialExpiry.getDate() + trialDays);

    let finalGarageId = null;
    let finalGarageName = garageName || '';
    let finalOwnerId = finalEmail;

    if (role === 'admin' || !role) {
      settings = await prisma.platformSettings.update({
        where: { id: "singleton" },
        data: { garageIdCounter: { increment: 1 } }
      });
      const countStr = settings.garageIdCounter.toString().padStart(7, '0');
      const customGarageId = `12-${countStr.slice(0, 4)}-${countStr.slice(4)}`;

      const garage = await prisma.garage.create({
        data: {
          displayId: customGarageId,
          ownerId: finalEmail,
          name: garageName || `${name}'s Garage`,
          address: address ? String(address).trim() : '',
          ownerName: name,
          email: finalEmail,
          phone,
          status: 'active'
        }
      });
      finalGarageId = garage.id;
      finalGarageName = garage.name;
    } else {
      if (!garageId) {
        return res.status(400).json({ error: 'Selected garage is required for standard users' });
      }
      const selectedGarage = await prisma.garage.findUnique({
        where: { id: garageId }
      });
      if (!selectedGarage) {
        return res.status(404).json({ error: 'Selected garage does not exist' });
      }
      if (selectedGarage.status !== 'active') {
        return res.status(400).json({ error: 'Selected garage is currently inactive' });
      }
      finalGarageId = selectedGarage.id;
      finalGarageName = selectedGarage.name;
      finalOwnerId = selectedGarage.ownerId;
    }

    const userData = {
      ownerId: finalOwnerId,
      name,
      email: finalEmail,
      phone,
      password: hashedPassword,
      role: role || 'admin',
      garageName: finalGarageName,
      address: address || '',
      expiryDate: trialExpiry,
      garageId: finalGarageId,
      permissions: (role === 'admin' || !role) ? ['all'] : (role === 'customer' ? ['my_data_view'] : [])
    };

    const effectiveRole = role || 'admin';
    const effectivePermissions = effectiveRole === 'admin'
      ? ['all']
      : (effectiveRole === 'customer' ? ['my_data_view'] : []);

    const user = await prisma.$transaction(async (tx) => {
      const u = await tx.user.create({
        data: userData
      });

      if (effectiveRole === 'admin' && finalGarageId) {
        await tx.garage.update({
          where: { id: finalGarageId },
          data: { ownerUserId: u.id }
        });
      }

      if (finalGarageId) {
        await tx.garageMembership.create({
          data: {
            userId: u.id,
            garageId: finalGarageId,
            role: effectiveRole,
            permissions: effectivePermissions,
            status: 'active'
          }
        });
      }

      if (effectiveRole === 'customer' && finalGarageId) {
        await tx.customer.create({
          data: {
            id: u.id,
            userId: u.id,
            garageId: finalGarageId,
            name,
            phone,
            email: finalEmail,
            address: address || ''
          }
        });
      }

      return tx.user.findUnique({
        where: { id: u.id },
        include: userInclude
      });
    }, { maxWait: 15000, timeout: 30000 });

    const token = jwt.sign(
      { id: user.id, role: user.role, garageId: user.garageId },
      process.env.JWT_SECRET,
      { expiresIn: '7d' }
    );

    const { password: _, garageMemberships, ...rest } = user;
    const subscriptionType = (role === 'admin' || !role) ? 'trial' : null;
    res.status(201).json({
      user: { ...rest, subscriptionType, memberships: garageMemberships || [] },
      token
    });

  } catch (err) {
    // Prisma unique constraint violation (e.g. duplicate email or phone)
    if (err.code === 'P2002') {
      const field = err.meta?.target?.join(', ') || 'email or phone';
      return res.status(409).json({ error: `A user with this ${field} already exists.` });
    }
    handleRouteError(err, 'POST /auth/register', res);
  }
});

// POST /api/auth/login
async function issueOwnerSessionAndToken(owner, req) {
  const meta = parseClientMeta(req);
  const suspicious = owner.suspiciousLoginAlertEnabled
    ? await isSuspiciousLogin(owner.id, meta.ipAddress, meta.browser, meta.os)
    : false;

  const ttlMs = Math.max(15, Number(owner.sessionTimeoutMinutes || 10080)) * 60 * 1000;
  const expiresAt = new Date(Date.now() + ttlMs);

  const session = await prisma.platformOwnerSession.create({
    data: {
      ownerId: owner.id,
      deviceName: meta.deviceName,
      browser: meta.browser,
      os: meta.os,
      ipAddress: meta.ipAddress,
      location: meta.location,
      userAgent: meta.userAgent,
      expiresAt,
    },
  });

  await prisma.platformOwnerLoginLog.create({
    data: {
      ownerId: owner.id,
      status: 'success',
      reason: suspicious ? 'New device or IP address detected' : 'Password verified',
      ipAddress: meta.ipAddress,
      location: meta.location,
      deviceName: meta.deviceName,
      browser: meta.browser,
      os: meta.os,
      userAgent: meta.userAgent,
      isSuspicious: suspicious,
    },
  });

  if (suspicious) {
    await prisma.platformNotification.create({
      data: {
        recipientId: 'devroot',
        recipientRole: 'coder',
        type: 'security',
        title: 'Suspicious Platform Owner Sign-In',
        message: `New sign-in from ${meta.deviceName} (${meta.ipAddress} • ${meta.location}). If this wasn't you, revoke the session immediately.`,
        link: 'security',
      },
    }).catch(() => {});
  }

  const coderUser = {
    id: owner.id,
    ownerId: 'system',
    name: owner.name,
    email: owner.email,
    phone: owner.phone,
    title: owner.title,
    bio: owner.bio,
    avatarUrl: owner.avatarUrl,
    role: 'coder',
    garageName: 'MECHPRO CORE SYSTEM',
    status: 'active',
    permissions: ['all'],
    garageId: null,
    expiryDate: null,
    language: owner.language,
    appearance: owner.appearance,
    sessionId: session.id,
    createdAt: owner.createdAt,
  };

  const token = jwt.sign(
    { id: coderUser.id, role: coderUser.role, garageId: null, sid: session.id },
    process.env.JWT_SECRET,
    { expiresIn: Math.floor(ttlMs / 1000) }
  );

  return { user: coderUser, token };
}

router.post('/login', async (req, res) => {
  try {
    const { emailOrPhone, password } = req.body;
    if (!emailOrPhone || !password) {
      return res.status(400).json({ error: 'Email/Phone and password are required' });
    }

    // ── Platform Owner (Coder) Authentication (DB-backed with lockout, 2FA, session tracking) ──
    if (!prisma.platformOwnerAccount) {
      const CODER_PHONE = '251987360873';
      const CODER_PASSWORD = '987360873';
      const CODER_EMAIL = 'coder@garage.com';
      const norm = String(emailOrPhone).trim();
      const isCoderAttempt =
        (norm === CODER_PHONE || norm === '987360873' || norm.toLowerCase() === CODER_EMAIL) &&
        password === CODER_PASSWORD;
      if (isCoderAttempt) {
        const coderUser = {
          id: 'devroot',
          ownerId: 'system',
          name: 'System Developer',
          email: CODER_EMAIL,
          phone: CODER_PHONE,
          role: 'coder',
          garageName: 'MECHPRO CORE SYSTEM',
          status: 'active',
          permissions: ['all'],
          garageId: null,
          expiryDate: null,
          createdAt: new Date().toISOString(),
        };
        const token = jwt.sign(
          { id: coderUser.id, role: coderUser.role, garageId: null },
          process.env.JWT_SECRET,
          { expiresIn: '7d' }
        );
        return res.json({ user: coderUser, token });
      }
    } else {
    const owner = await ensurePlatformOwnerAccount();
    const normalizedInput = String(emailOrPhone).trim();
    const ownerShortPhone = owner.phone.startsWith('251') ? owner.phone.slice(3) : owner.phone;
    const isOwnerIdentifier =
      normalizedInput.toLowerCase() === owner.email.toLowerCase() ||
      normalizedInput === owner.phone ||
      normalizedInput === ownerShortPhone;

    if (isOwnerIdentifier) {
      const meta = parseClientMeta(req);
      if (owner.lockedUntil && new Date(owner.lockedUntil) > new Date()) {
        const minsLeft = Math.max(1, Math.ceil((new Date(owner.lockedUntil).getTime() - Date.now()) / 60000));
        await prisma.platformOwnerLoginLog.create({
          data: {
            ownerId: owner.id,
            status: 'locked',
            reason: `Account locked (${minsLeft}m remaining)`,
            ipAddress: meta.ipAddress,
            location: meta.location,
            deviceName: meta.deviceName,
            browser: meta.browser,
            os: meta.os,
            userAgent: meta.userAgent,
            isSuspicious: true,
          },
        }).catch(() => {});
        return res.status(429).json({
          error: `Too many failed login attempts. Account locked for ${minsLeft} minute(s).`,
          lockedUntil: owner.lockedUntil,
        });
      }

      const validOwnerPass = await bcrypt.compare(password, owner.passwordHash);
      if (!validOwnerPass) {
        const nextAttempts = (owner.failedLoginAttempts || 0) + 1;
        const maxAttempts = Math.max(3, Number(owner.maxLoginAttempts || 5));
        const shouldLock = nextAttempts >= maxAttempts;
        const lockMins = Math.max(1, Number(owner.lockoutDurationMinutes || 15));
        const lockedUntil = shouldLock ? new Date(Date.now() + lockMins * 60 * 1000) : null;

        await prisma.platformOwnerAccount.update({
          where: { id: owner.id },
          data: {
            failedLoginAttempts: shouldLock ? 0 : nextAttempts,
            lockedUntil,
          },
        });

        await prisma.platformOwnerLoginLog.create({
          data: {
            ownerId: owner.id,
            status: shouldLock ? 'locked' : 'failed',
            reason: shouldLock ? `Locked after ${maxAttempts} failed attempts` : `Invalid password (${nextAttempts}/${maxAttempts})`,
            ipAddress: meta.ipAddress,
            location: meta.location,
            deviceName: meta.deviceName,
            browser: meta.browser,
            os: meta.os,
            userAgent: meta.userAgent,
            isSuspicious: nextAttempts >= 3,
          },
        }).catch(() => {});

        if (shouldLock && owner.suspiciousLoginAlertEnabled) {
          await prisma.platformNotification.create({
            data: {
              recipientId: 'devroot',
              recipientRole: 'coder',
              type: 'security',
              title: 'Platform Owner Account Temporarily Locked',
              message: `${maxAttempts} consecutive failed sign-in attempts from ${meta.ipAddress} (${meta.deviceName}).`,
              link: 'security',
            },
          }).catch(() => {});
        }

        return res.status(shouldLock ? 429 : 401).json({
          error: shouldLock
            ? `Too many failed login attempts. Account locked for ${lockMins} minute(s).`
            : 'Invalid credentials',
        });
      }

      // Valid password: reset failure counters
      if (owner.failedLoginAttempts > 0 || owner.lockedUntil) {
        await prisma.platformOwnerAccount.update({
          where: { id: owner.id },
          data: { failedLoginAttempts: 0, lockedUntil: null },
        });
      }

      if (owner.twoFactorEnabled) {
        const challengeToken = jwt.sign(
          { id: owner.id, purpose: 'owner_2fa' },
          process.env.JWT_SECRET,
          { expiresIn: '10m' }
        );
        let devOtpPreview;
        if (owner.twoFactorMethod === 'email_otp') {
          const otp = await createHashedOtp(owner.id, 'login_2fa', owner.email, 10);
          if (process.env.NODE_ENV !== 'production') devOtpPreview = otp.code;
        }
        return res.json({
          requires2FA: true,
          method: owner.twoFactorMethod || 'totp',
          challengeToken,
          maskedTarget: maskEmail(owner.email),
          ...(devOtpPreview ? { devOtpPreview } : {}),
        });
      }

      const payload = await issueOwnerSessionAndToken(owner, req);
      return res.json(payload);
    }
    }
    // ──────────────────────────────────────────────────────────────────────────

    const user = await prisma.user.findFirst({
      where: { OR: [{ email: emailOrPhone }, { phone: emailOrPhone }] },
      include: {
        garage: {
          select: { id: true, displayId: true, name: true, address: true, phone: true, logoUrl: true, status: true, isDeleted: true }
        },
        garageMemberships: {
          where: { status: { in: ['active', 'pending', 'invited'] } },
          include: {
            garage: {
              select: { id: true, ownerId: true, displayId: true, name: true, address: true, phone: true, logoUrl: true, status: true, isDeleted: true }
            }
          },
          orderBy: { joinedAt: 'asc' }
        }
      }
    });

    if (!user) return res.status(401).json({ error: 'Invalid credentials' });

    // Check suspension BEFORE password verification to give a clear, accurate error
    if (user.status === 'suspended') {
      return res.status(403).json({ error: 'Account suspended. Please contact your administrator.', suspended: true });
    }
    if (user.status === 'deleted') {
      return res.status(401).json({ error: 'This account no longer exists.' });
    }

    const valid = await bcrypt.compare(password, user.password);
    if (!valid) return res.status(401).json({ error: 'Invalid credentials' });

    // During Maintenance Mode, block all normal users from signing in; only Platform Owner (coder/superadmin) can sign in
    const loginRole = String(user.role || '').toLowerCase();
    if (loginRole !== 'coder' && loginRole !== 'superadmin') {
      const platSettings = await getPlatformSettingsCached();
      if (platSettings?.maintenanceMode) {
        return res.status(503).json({
          error: platSettings.maintenanceMessage || 'MechPro is currently undergoing scheduled maintenance. Please try again later.',
          maintenanceMode: true,
          maintenanceMessage: platSettings.maintenanceMessage || 'MechPro is currently undergoing scheduled maintenance. Please try again later.',
          maintenanceEta: platSettings.maintenanceEta || null,
        });
      }
    }

    // Ensure backward-compatible GarageMembership exists if user has legacy garageId
    let memberships = user.garageMemberships || [];
    if (user.garageId && memberships.length === 0) {
      const created = await prisma.garageMembership.upsert({
        where: { userId_garageId: { userId: user.id, garageId: user.garageId } },
        update: {},
        create: {
          userId: user.id,
          garageId: user.garageId,
          role: user.role || 'customer',
          permissions: user.permissions || [],
          status: 'active'
        },
        include: {
          garage: {
            select: { id: true, displayId: true, name: true, address: true, phone: true, logoUrl: true, status: true }
          }
        }
      });
      memberships = [created];
    }

    // Check if user's garages are deleted/archived/suspended
    const nonDeletedMemberships = memberships.filter(
      (m) => m.status === 'active' && m.garage && !m.garage.isDeleted && m.garage.status !== 'archived'
    );
    const activeUsableMemberships = nonDeletedMemberships.filter((m) => m.garage.status !== 'suspended');

    if (nonDeletedMemberships.length === 0 && user.garage && (user.garage.isDeleted || user.garage.status === 'archived')) {
      return res.status(403).json({
        error: 'This garage account has been deleted or archived. Please contact MechPro support.',
        garageDeleted: true
      });
    }
    if (activeUsableMemberships.length === 0 && nonDeletedMemberships.length > 0) {
      return res.status(403).json({
        error: 'Your garage account is currently suspended. Please contact MechPro support.',
        suspended: true
      });
    }

    const activeMemberships = activeUsableMemberships.length > 0 ? activeUsableMemberships : memberships.filter(m => m.status === 'active');
    const currentMembership =
      activeMemberships.find(m => m.garageId === user.garageId) ||
      activeMemberships[0] ||
      null;

    const activeGarageId = currentMembership?.garageId || null;
    const activeRole = currentMembership?.role || user.role;
    const activePermissions = currentMembership?.permissions || user.permissions;
    const activeGarageName = currentMembership?.garage?.name || user.garageName;

    const token = jwt.sign(
      { id: user.id, role: activeRole, garageId: activeGarageId },
      process.env.JWT_SECRET,
      { expiresIn: '7d' }
    );

    const { password: _, garageMemberships: _gm, ...rest } = user;
    const subscriptionType = await resolveSubscriptionType(user.id, activeRole, user.expiryDate);
    res.json({
      user: {
        ...rest,
        garageId: activeGarageId,
        role: activeRole,
        permissions: activePermissions,
        garageName: activeGarageName,
        subscriptionType,
        garage: currentMembership?.garage || user.garage,
        memberships
      },
      token
    });

  } catch (err) {
    handleRouteError(err, 'POST /auth/login', res);
  }
});

// GET /api/auth/me - Get current user
router.get('/me', require('../middleware/auth').authenticate, async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: {
        id: true, name: true, email: true, phone: true,
        role: true, status: true, garageName: true,
        address: true, expiryDate: true, garageId: true,
        ownerId: true, permissions: true, createdAt: true,
        garage: { select: { id: true, displayId: true, name: true, address: true, phone: true, logoUrl: true, status: true } },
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
    if (!user) return res.status(404).json({ error: 'User not found' });
    // Reject suspended users trying to restore session
    if (user.status === 'suspended') {
      return res.status(403).json({ error: 'Account suspended.', suspended: true });
    }

    const activeMembership = req.membership || user.garageMemberships?.find(m => m.status === 'active' && m.garageId === req.garageId) || null;
    const effectiveRole = activeMembership ? activeMembership.role : user.role;
    const subscriptionType = await resolveSubscriptionType(user.id, effectiveRole, user.expiryDate);
    const { garageMemberships, ...rest } = user;
    res.json({
      ...rest,
      garageId: activeMembership ? activeMembership.garageId : (req.garageId ?? user.garageId),
      role: effectiveRole,
      permissions: activeMembership ? activeMembership.permissions : user.permissions,
      garageName: activeMembership?.garage?.name || user.garageName,
      ownerId: activeMembership?.garage?.ownerId || user.ownerId,
      subscriptionType,
      garage: activeMembership?.garage || user.garage,
      memberships: garageMemberships || []
    });
  } catch (err) {
    handleRouteError(err, 'GET /auth/me', res);
  }
});

// GET /api/auth/garages - Public: list only officially registered active garages
router.get('/garages', async (req, res) => {
  try {
    const garages = await prisma.garage.findMany({
      where: {
        status: 'active',
        isDeleted: false,
        displayId: { not: null },
        name: { not: '' }
      },
      select: {
        id: true,
        displayId: true,
        name: true,
        address: true,
        phone: true,
        email: true,
        ownerName: true,
        logoUrl: true,
        description: true,
        services: true,
        createdAt: true
      },
      orderBy: { createdAt: 'asc' }
    });
    res.json(garages);
  } catch (err) {
    handleRouteError(err, 'GET /auth/garages', res);
  }
});

// POST /api/auth/owner-2fa/verify — Complete Platform Owner 2FA challenge
router.post('/owner-2fa/verify', async (req, res) => {
  try {
    const { challengeToken, code } = req.body;
    if (!challengeToken || !code) {
      return res.status(400).json({ error: 'Challenge token and 6-digit code are required' });
    }
    let decoded;
    try {
      decoded = jwt.verify(challengeToken, process.env.JWT_SECRET);
    } catch {
      return res.status(401).json({ error: '2FA challenge expired. Please sign in again.' });
    }
    if (decoded.purpose !== 'owner_2fa' || decoded.id !== 'devroot') {
      return res.status(401).json({ error: 'Invalid 2FA challenge.' });
    }

    const owner = await ensurePlatformOwnerAccount();
    let verified = false;
    let failReason = 'Invalid verification code';

    if (owner.twoFactorMethod === 'email_otp') {
      const check = await verifyHashedOtp(owner.id, 'login_2fa', code);
      verified = check.valid;
      if (!verified) failReason = check.reason || failReason;
    } else {
      verified = verifyTotpCode(owner.twoFactorSecret, code);
    }

    if (!verified) {
      const meta = parseClientMeta(req);
      await prisma.platformOwnerLoginLog.create({
        data: {
          ownerId: owner.id,
          status: 'failed',
          reason: `2FA failed: ${failReason}`,
          ipAddress: meta.ipAddress,
          location: meta.location,
          deviceName: meta.deviceName,
          browser: meta.browser,
          os: meta.os,
          userAgent: meta.userAgent,
          isSuspicious: true,
        },
      }).catch(() => {});
      return res.status(401).json({ error: failReason });
    }

    const payload = await issueOwnerSessionAndToken(owner, req);
    res.json(payload);
  } catch (err) {
    handleRouteError(err, 'POST /auth/owner-2fa/verify', res);
  }
});

// POST /api/auth/owner-2fa/resend — Resend email OTP for 2FA challenge
router.post('/owner-2fa/resend', async (req, res) => {
  try {
    const { challengeToken } = req.body;
    let decoded;
    try {
      decoded = jwt.verify(challengeToken, process.env.JWT_SECRET);
    } catch {
      return res.status(401).json({ error: '2FA challenge expired. Please sign in again.' });
    }
    if (decoded.purpose !== 'owner_2fa' || decoded.id !== 'devroot') {
      return res.status(401).json({ error: 'Invalid 2FA challenge.' });
    }
    const owner = await ensurePlatformOwnerAccount();
    const otp = await createHashedOtp(owner.id, 'login_2fa', owner.email, 10);
    res.json({
      success: true,
      maskedTarget: otp.maskedTarget,
      ...(process.env.NODE_ENV !== 'production' ? { devOtpPreview: otp.code } : {}),
    });
  } catch (err) {
    handleRouteError(err, 'POST /auth/owner-2fa/resend', res);
  }
});

// POST /api/auth/owner-recovery/init — Check Platform Owner recovery methods
router.post('/owner-recovery/init', async (req, res) => {
  try {
    const { emailOrPhone } = req.body;
    if (!emailOrPhone) return res.status(400).json({ error: 'Email or phone is required' });

    const owner = await ensurePlatformOwnerAccount();
    const normalized = String(emailOrPhone).trim();
    const shortPhone = owner.phone.startsWith('251') ? owner.phone.slice(3) : owner.phone;
    const matches =
      normalized.toLowerCase() === owner.email.toLowerCase() ||
      normalized === owner.phone ||
      normalized === shortPhone;

    if (!matches) {
      return res.status(404).json({ error: 'No Platform Owner account matches that email or phone.' });
    }

    const questions = Array.isArray(owner.securityQuestions)
      ? owner.securityQuestions.map(q => ({ id: q.id, question: q.question }))
      : [];

    res.json({
      found: true,
      maskedEmail: maskEmail(owner.email),
      hasEmailOtp: true,
      hasSecurityQuestions: questions.length > 0,
      securityQuestions: questions,
    });
  } catch (err) {
    handleRouteError(err, 'POST /auth/owner-recovery/init', res);
  }
});

// POST /api/auth/owner-recovery/send-otp — Send password recovery OTP
router.post('/owner-recovery/send-otp', async (req, res) => {
  try {
    const { emailOrPhone } = req.body;
    const owner = await ensurePlatformOwnerAccount();
    const normalized = String(emailOrPhone || '').trim();
    const shortPhone = owner.phone.startsWith('251') ? owner.phone.slice(3) : owner.phone;
    const matches =
      normalized.toLowerCase() === owner.email.toLowerCase() ||
      normalized === owner.phone ||
      normalized === shortPhone;

    if (!matches) {
      return res.status(404).json({ error: 'No Platform Owner account matches that email or phone.' });
    }

    const otp = await createHashedOtp(owner.id, 'password_recovery', owner.email, 10);
    res.json({
      success: true,
      maskedTarget: otp.maskedTarget,
      ...(process.env.NODE_ENV !== 'production' ? { devOtpPreview: otp.code } : {}),
    });
  } catch (err) {
    handleRouteError(err, 'POST /auth/owner-recovery/send-otp', res);
  }
});

// POST /api/auth/owner-recovery/reset — Reset Platform Owner password using OTP or Security Questions
router.post('/owner-recovery/reset', async (req, res) => {
  try {
    const { emailOrPhone, method, otpCode, answers, newPassword } = req.body;
    if (!emailOrPhone || !newPassword) {
      return res.status(400).json({ error: 'Account identifier and new password are required' });
    }

    const strength = validateStrongPassword(newPassword);
    if (!strength.valid) {
      return res.status(400).json({ error: strength.message });
    }

    const owner = await ensurePlatformOwnerAccount();
    const normalized = String(emailOrPhone).trim();
    const shortPhone = owner.phone.startsWith('251') ? owner.phone.slice(3) : owner.phone;
    const matches =
      normalized.toLowerCase() === owner.email.toLowerCase() ||
      normalized === owner.phone ||
      normalized === shortPhone;

    if (!matches) {
      return res.status(404).json({ error: 'No Platform Owner account matches that email or phone.' });
    }

    if (method === 'security_questions') {
      const stored = Array.isArray(owner.securityQuestions) ? owner.securityQuestions : [];
      if (stored.length === 0) {
        return res.status(400).json({ error: 'Security questions are not configured for this account.' });
      }
      const provided = answers && typeof answers === 'object' ? answers : {};
      for (const q of stored) {
        const ans = String(provided[q.id] || '').trim().toLowerCase();
        if (!ans || !(await bcrypt.compare(ans, q.answerHash))) {
          return res.status(401).json({ error: 'One or more security question answers are incorrect.' });
        }
      }
    } else {
      const check = await verifyHashedOtp(owner.id, 'password_recovery', otpCode);
      if (!check.valid) {
        return res.status(401).json({ error: check.reason || 'Invalid or expired recovery code.' });
      }
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await prisma.$transaction(async (tx) => {
      await tx.platformOwnerAccount.update({
        where: { id: owner.id },
        data: {
          passwordHash,
          passwordChangedAt: new Date(),
          failedLoginAttempts: 0,
          lockedUntil: null,
        },
      });
      await tx.platformOwnerSession.updateMany({
        where: { ownerId: owner.id, isRevoked: false },
        data: { isRevoked: true, revokedAt: new Date() },
      });
      const meta = parseClientMeta(req);
      await tx.platformOwnerLoginLog.create({
        data: {
          ownerId: owner.id,
          status: 'recovered',
          reason: `Password recovered via ${method === 'security_questions' ? 'Security Questions' : 'Email OTP'}`,
          ipAddress: meta.ipAddress,
          location: meta.location,
          deviceName: meta.deviceName,
          browser: meta.browser,
          os: meta.os,
          userAgent: meta.userAgent,
          isSuspicious: false,
        },
      });
    });

    res.json({ success: true, message: 'Password reset successfully. All previous sessions have been signed out.' });
  } catch (err) {
    handleRouteError(err, 'POST /auth/owner-recovery/reset', res);
  }
});

module.exports = router;
