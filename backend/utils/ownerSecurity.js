const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const prisma = require('../db');

const DEFAULT_CODER_EMAIL = 'coder@garage.com';
const DEFAULT_CODER_PHONE = '251987360873';
const DEFAULT_CODER_PASS = '987360873';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

let tablesEnsured = false;

async function ensureOwnerSecurityTables() {
  if (tablesEnsured) return;
  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "PlatformOwnerAccount" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "name" TEXT NOT NULL DEFAULT 'System Developer',
        "email" TEXT NOT NULL UNIQUE,
        "phone" TEXT NOT NULL UNIQUE,
        "title" TEXT NOT NULL DEFAULT 'Platform Owner',
        "bio" TEXT,
        "avatarUrl" TEXT,
        "passwordHash" TEXT NOT NULL,
        "passwordChangedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "emailVerified" BOOLEAN NOT NULL DEFAULT false,
        "twoFactorEnabled" BOOLEAN NOT NULL DEFAULT false,
        "twoFactorMethod" TEXT NOT NULL DEFAULT 'totp',
        "twoFactorSecret" TEXT,
        "twoFactorPendingSecret" TEXT,
        "securityQuestions" JSONB,
        "failedLoginAttempts" INTEGER NOT NULL DEFAULT 0,
        "lockedUntil" TIMESTAMP(3),
        "maxLoginAttempts" INTEGER NOT NULL DEFAULT 5,
        "lockoutDurationMinutes" INTEGER NOT NULL DEFAULT 15,
        "suspiciousLoginAlertEnabled" BOOLEAN NOT NULL DEFAULT true,
        "require2FAForSensitiveActions" BOOLEAN NOT NULL DEFAULT false,
        "sessionTimeoutMinutes" INTEGER NOT NULL DEFAULT 10080,
        "language" TEXT NOT NULL DEFAULT 'en',
        "appearance" TEXT NOT NULL DEFAULT 'midnight',
        "notificationPreferences" JSONB,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "PlatformOwnerSession" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "ownerId" TEXT NOT NULL DEFAULT 'devroot',
        "deviceName" TEXT,
        "browser" TEXT,
        "os" TEXT,
        "ipAddress" TEXT,
        "location" TEXT,
        "userAgent" TEXT,
        "isRevoked" BOOLEAN NOT NULL DEFAULT false,
        "revokedAt" TIMESTAMP(3),
        "lastActiveAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "expiresAt" TIMESTAMP(3) NOT NULL,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "PlatformOwnerSession_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "PlatformOwnerAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE
      );
    `);
    await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "PlatformOwnerSession_ownerId_isRevoked_idx" ON "PlatformOwnerSession"("ownerId", "isRevoked");`);

    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "PlatformOwnerLoginLog" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "ownerId" TEXT NOT NULL DEFAULT 'devroot',
        "status" TEXT NOT NULL,
        "reason" TEXT,
        "ipAddress" TEXT,
        "location" TEXT,
        "deviceName" TEXT,
        "browser" TEXT,
        "os" TEXT,
        "userAgent" TEXT,
        "isSuspicious" BOOLEAN NOT NULL DEFAULT false,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "PlatformOwnerLoginLog_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "PlatformOwnerAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE
      );
    `);
    await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "PlatformOwnerLoginLog_ownerId_createdAt_idx" ON "PlatformOwnerLoginLog"("ownerId", "createdAt");`);

    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "PlatformOwnerOtp" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "ownerId" TEXT NOT NULL DEFAULT 'devroot',
        "purpose" TEXT NOT NULL,
        "codeHash" TEXT NOT NULL,
        "target" TEXT,
        "attempts" INTEGER NOT NULL DEFAULT 0,
        "usedAt" TIMESTAMP(3),
        "expiresAt" TIMESTAMP(3) NOT NULL,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "PlatformOwnerOtp_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "PlatformOwnerAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE
      );
    `);
    await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "PlatformOwnerOtp_ownerId_purpose_expiresAt_idx" ON "PlatformOwnerOtp"("ownerId", "purpose", "expiresAt");`);
    tablesEnsured = true;
  } catch (err) {
    console.warn('[OwnerSecurity] ensureOwnerSecurityTables warning:', err.message);
  }
}

async function ensurePlatformOwnerAccount() {
  await ensureOwnerSecurityTables();
  let owner = await prisma.platformOwnerAccount.findUnique({ where: { id: 'devroot' } });
  if (!owner) {
    const passwordHash = await bcrypt.hash(DEFAULT_CODER_PASS, 10);
    owner = await prisma.platformOwnerAccount.create({
      data: {
        id: 'devroot',
        name: 'System Developer',
        email: DEFAULT_CODER_EMAIL,
        phone: DEFAULT_CODER_PHONE,
        title: 'Platform Owner',
        bio: 'MechPro Ethiopia SaaS Platform Administrator',
        passwordHash,
        notificationPreferences: {
          emailAlerts: true,
          suspiciousLoginAlerts: true,
          newGarageAlerts: true,
          paymentAlerts: true,
          supportTicketAlerts: true,
        },
      },
    });
  }
  return owner;
}

function parseClientMeta(req) {
  const ua = String(req.headers['user-agent'] || 'Unknown');
  const forwarded = req.headers['x-forwarded-for'];
  const rawIp = Array.isArray(forwarded)
    ? forwarded[0]
    : (typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : req.ip || req.socket?.remoteAddress || 'Unknown');
  const ipAddress = rawIp.replace(/^::ffff:/, '');

  let browser = 'Unknown Browser';
  if (/Edg\//i.test(ua)) browser = 'Microsoft Edge';
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = 'Google Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Mozilla Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome/i.test(ua)) browser = 'Safari';
  else if (/curl|Postman|insomnia/i.test(ua)) browser = 'API Client';

  let os = 'Unknown OS';
  if (/Windows NT/i.test(ua)) os = 'Windows';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Mac OS X/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  const isMobile = /Mobile|Android|iPhone|iPad/i.test(ua);
  const deviceName = `${browser} on ${os}${isMobile ? ' (Mobile)' : ''}`;

  const country = req.headers['cf-ipcountry'] || req.headers['x-vercel-ip-country'] || '';
  const city = req.headers['x-vercel-ip-city'] || '';
  let location = 'Unknown Location';
  if (ipAddress === '127.0.0.1' || ipAddress === '::1' || ipAddress.startsWith('192.168.') || ipAddress.startsWith('10.')) {
    location = 'Local / Private Network';
  } else if (city && country) {
    location = `${decodeURIComponent(String(city))}, ${country}`;
  } else if (country) {
    location = String(country);
  }

  return { ipAddress, userAgent: ua, browser, os, deviceName, location };
}

function base32Encode(buffer) {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function base32Decode(str) {
  const clean = String(str || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function generateTotpSecret() {
  return base32Encode(crypto.randomBytes(20));
}

function buildOtpAuthUrl(email, secret) {
  const label = encodeURIComponent(`MechPro:${email || DEFAULT_CODER_EMAIL}`);
  const issuer = encodeURIComponent('MechPro Platform');
  return `otpauth://totp/${label}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
}

function generateTotpAt(secret, counter) {
  const key = base32Decode(secret);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 1000000).padStart(6, '0');
}

function verifyTotpCode(secret, token) {
  const clean = String(token || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(clean) || !secret) return false;
  const nowCounter = Math.floor(Date.now() / 1000 / 30);
  for (let delta = -1; delta <= 1; delta++) {
    if (generateTotpAt(secret, nowCounter + delta) === clean) {
      return true;
    }
  }
  return false;
}

function maskEmail(email) {
  if (!email || !email.includes('@')) return '***';
  const [local, domain] = email.split('@');
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}${'*'.repeat(Math.max(2, local.length - visible.length))}@${domain}`;
}

async function createHashedOtp(ownerId, purpose, target, ttlMinutes = 10) {
  const code = String(crypto.randomInt(100000, 1000000));
  const codeHash = await bcrypt.hash(code, 8);
  const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);

  await prisma.platformOwnerOtp.updateMany({
    where: { ownerId, purpose, usedAt: null },
    data: { usedAt: new Date() },
  });

  const record = await prisma.platformOwnerOtp.create({
    data: {
      ownerId,
      purpose,
      codeHash,
      target: target || null,
      expiresAt,
    },
  });

  console.info(`[OwnerSecurity] OTP generated for ${purpose} -> ${maskEmail(target)}`);
  return { id: record.id, code, expiresAt, maskedTarget: maskEmail(target) };
}

async function verifyHashedOtp(ownerId, purpose, code) {
  const clean = String(code || '').trim();
  if (!/^\d{6}$/.test(clean)) return { valid: false, reason: 'Invalid 6-digit code format' };

  const record = await prisma.platformOwnerOtp.findFirst({
    where: { ownerId, purpose, usedAt: null },
    orderBy: { createdAt: 'desc' },
  });

  if (!record) return { valid: false, reason: 'No active verification code found. Please request a new code.' };
  if (new Date(record.expiresAt) < new Date()) {
    await prisma.platformOwnerOtp.update({ where: { id: record.id }, data: { usedAt: new Date() } });
    return { valid: false, reason: 'Verification code has expired.' };
  }
  if (record.attempts >= 5) {
    await prisma.platformOwnerOtp.update({ where: { id: record.id }, data: { usedAt: new Date() } });
    return { valid: false, reason: 'Too many invalid attempts. Please request a new code.' };
  }

  const match = await bcrypt.compare(clean, record.codeHash);
  if (!match) {
    await prisma.platformOwnerOtp.update({
      where: { id: record.id },
      data: { attempts: { increment: 1 } },
    });
    return { valid: false, reason: 'Incorrect verification code.' };
  }

  await prisma.platformOwnerOtp.update({
    where: { id: record.id },
    data: { usedAt: new Date() },
  });
  return { valid: true };
}

async function isSuspiciousLogin(ownerId, ipAddress, browser, os) {
  const recentSuccess = await prisma.platformOwnerLoginLog.findFirst({
    where: { ownerId, status: 'success', ipAddress, browser, os },
    orderBy: { createdAt: 'desc' },
  });
  if (recentSuccess) return false;
  const anySuccess = await prisma.platformOwnerLoginLog.count({
    where: { ownerId, status: 'success' },
  });
  return anySuccess > 0;
}

module.exports = {
  ensureOwnerSecurityTables,
  ensurePlatformOwnerAccount,
  parseClientMeta,
  generateTotpSecret,
  buildOtpAuthUrl,
  verifyTotpCode,
  maskEmail,
  createHashedOtp,
  verifyHashedOtp,
  isSuspiciousLogin,
};
