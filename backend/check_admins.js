const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();

async function main() {
  // List all users (not just admins) with safe fields
  const users = await p.user.findMany({
    select: { name: true, phone: true, email: true, role: true, status: true }
  });
  console.log('=== ALL USERS IN DB ===');
  console.log(JSON.stringify(users, null, 2));
}

main().catch(console.error).finally(() => p.$disconnect());
