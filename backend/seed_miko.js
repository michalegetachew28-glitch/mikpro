/**
 * Seeds a "miko" garage admin account so the user can log in immediately.
 * Phone: 955555555 → stored as 251955555555
 * Password: miko1234
 */
const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');

const p = new PrismaClient();

async function main() {
  const phone = '251955555555';
  const email = 'miko@mikogarage.com';
  const password = 'miko1234';

  // Check if already exists
  const existing = await p.user.findFirst({ where: { OR: [{ phone }, { email }] } });
  if (existing) {
    console.log('User already exists:', existing.name, existing.phone);
    return;
  }

  const hashedPassword = await bcrypt.hash(password, 10);

  // Get or create platform settings
  let settings = await p.platformSettings.findUnique({ where: { id: 'singleton' } });
  if (!settings) {
    settings = await p.platformSettings.create({
      data: {
        id: 'singleton',
        plans: [],
        paymentMethods: [],
        taxRate: 15.0,
        platformFees: 0.0,
        trialDays: 14,
        garageIdCounter: 0
      }
    });
  }

  settings = await p.platformSettings.update({
    where: { id: 'singleton' },
    data: { garageIdCounter: { increment: 1 } }
  });
  const countStr = settings.garageIdCounter.toString().padStart(7, '0');
  const customGarageId = `12-${countStr.slice(0, 4)}-${countStr.slice(4)}`;

  // Create Garage
  const garage = await p.garage.create({
    data: {
      displayId: customGarageId,
      ownerId: email,
      name: 'Miko Garage',
      address: 'Addis Ababa',
      ownerName: 'Miky',
      email,
      phone,
      status: 'active'
    }
  });

  // Create User
  const trialExpiry = new Date();
  trialExpiry.setDate(trialExpiry.getDate() + 14);

  const user = await p.user.create({
    data: {
      ownerId: email,
      name: 'Miky',
      email,
      phone,
      password: hashedPassword,
      role: 'admin',
      garageName: 'Miko Garage',
      address: 'Addis Ababa',
      expiryDate: trialExpiry,
      garageId: garage.id,
      permissions: ['all'],
      status: 'active'
    }
  });

  console.log('✅ Admin account created!');
  console.log('  Name:', user.name);
  console.log('  Phone:', user.phone, '  (login with: 955555555 or 251955555555)');
  console.log('  Email:', user.email);
  console.log('  Password: miko1234');
  console.log('  Garage:', garage.displayId, '-', garage.name);
}

main().catch(console.error).finally(() => p.$disconnect());
