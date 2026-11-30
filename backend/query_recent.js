const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
async function run() {
  const msgs = await prisma.message.findMany({ take: 5, orderBy: { createdAt: 'desc' } });
  console.log('MSGS:', JSON.stringify(msgs, null, 2));
}
run().finally(() => prisma.$disconnect());
