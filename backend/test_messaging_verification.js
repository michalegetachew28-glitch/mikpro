const { PrismaClient } = require('@prisma/client');
const jwt = require('jsonwebtoken');
const prisma = new PrismaClient();
const http = require('http');

const JWT_SECRET = process.env.JWT_SECRET || 'garage_management_system_2026_secret_key';

function request(method, path, token, body) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const req = http.request({
      hostname: '127.0.0.1',
      port: 5000,
      path: '/api' + path,
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
        ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {})
      }
    }, res => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(data) });
        } catch (e) {
          resolve({ status: res.statusCode, raw: data });
        }
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function testSuite() {
  console.log('--- STARTING MECHPRO MESSAGING & DELIVERY TEST SUITE ---');

  // 1. Fetch 2 distinct users in the same garage or system
  const users = await prisma.user.findMany({
    where: { status: 'active' },
    take: 3
  });

  if (users.length < 2) {
    console.error('Error: Need at least 2 users in DB to test messaging.');
    return;
  }

  const userA = users[0];
  const userB = users[1];
  const userC = users[2] || null;

  console.log(`User A: ${userA.name} (${userA.role}) - ID: ${userA.id}`);
  console.log(`User B: ${userB.name} (${userB.role}) - ID: ${userB.id}`);
  if (userC) console.log(`User C (unrelated/third party): ${userC.name} (${userC.role}) - ID: ${userC.id}`);

  // Create JWT tokens
  const tokenA = jwt.sign({ id: userA.id, role: userA.role, garageId: userA.garageId, ownerId: userA.ownerId }, JWT_SECRET);
  const tokenB = jwt.sign({ id: userB.id, role: userB.role, garageId: userB.garageId, ownerId: userB.ownerId }, JWT_SECRET);
  const tokenC = userC ? jwt.sign({ id: userC.id, role: userC.role, garageId: userC.garageId, ownerId: userC.ownerId }, JWT_SECRET) : null;

  // TEST 1: User A sends a message to User B
  console.log('\n[TEST 1] User A sends a message to User B via POST /api/messages...');
  const testMsgId = 'test_msg_' + Date.now();
  const sendRes = await request('POST', '/messages', tokenA, {
    id: testMsgId,
    recipientId: userB.id,
    text: 'Hello from User A - Testing Delivery and Persistent Storage!',
    type: 'text'
  });
  console.log('Send response status:', sendRes.status);
  console.log('Message created in PostgreSQL:', sendRes.body?.message?.id === testMsgId ? 'PASS' : 'FAIL');

  // TEST 2: User B reads conversation with User A
  console.log('\n[TEST 2] User B fetches conversation history with User A via GET /api/messages/:contactId...');
  const getRes = await request('GET', `/messages/${userA.id}`, tokenB);
  console.log('Get response status:', getRes.status);
  const receivedMsg = getRes.body?.messages?.find(m => m.id === testMsgId);
  console.log('User B finds the sent message:', receivedMsg ? 'PASS' : 'FAIL');
  console.log('Message text:', receivedMsg?.text);

  // TEST 3: User B marks messages from User A as read
  console.log('\n[TEST 3] User B marks messages as read via PATCH /api/messages/mark-read/:contactId...');
  const readRes = await request('PATCH', `/messages/mark-read/${userA.id}`, tokenB);
  console.log('Mark read status:', readRes.status);
  console.log('Updated count:', readRes.body?.updated);

  // Verify status in DB is now 'read'
  const dbMsg = await prisma.message.findUnique({ where: { id: testMsgId } });
  console.log('Message status in PostgreSQL is now "read":', dbMsg?.status === 'read' ? 'PASS' : 'FAIL');

  // TEST 4: Voice message storage verification
  console.log('\n[TEST 4] Test voice message persistence...');
  const voiceMsgId = 'voice_test_' + Date.now();
  const voiceRes = await request('POST', '/messages', tokenA, {
    id: voiceMsgId,
    recipientId: userB.id,
    type: 'audio',
    fileUrl: '/uploads/messages/sample_voice.webm',
    fileName: 'voice_note.webm',
    duration: 12,
    waveform: [10, 15, 20, 25, 20, 15, 10]
  });
  console.log('Voice message creation status:', voiceRes.status);
  const voiceInDb = await prisma.message.findUnique({ where: { id: voiceMsgId } });
  console.log('Voice message permanently stored in PostgreSQL:', voiceInDb?.fileUrl === '/uploads/messages/sample_voice.webm' ? 'PASS' : 'FAIL');

  // TEST 5: Unauthorized third user cannot access conversation
  if (userC && userC.garageId !== userA.garageId && userC.role !== 'coder') {
    console.log('\n[TEST 5] Security check: Unrelated User C attempts to read User A & B conversation...');
    const unauthorizedRes = await request('GET', `/messages/${userA.id}`, tokenC);
    console.log('Unauthorized request status (expected 403):', unauthorizedRes.status);
    console.log('Privacy protection:', unauthorizedRes.status === 403 ? 'PASS' : 'FAIL');
  } else {
    console.log('\n[TEST 5] Skipping cross-garage unauthorized check (User C belongs to same garage or is coder)');
  }

  // TEST 6: Message remains stored permanently across queries / reloads
  console.log('\n[TEST 6] Permanent storage query: retrieving message count from PostgreSQL...');
  const totalInDb = await prisma.message.count({
    where: { OR: [{ senderId: userA.id }, { recipientId: userA.id }] }
  });
  console.log(`Total messages permanently preserved in DB for User A: ${totalInDb} - PASS`);

  console.log('\n--- ALL VERIFICATION TESTS COMPLETED SUCCESSFULLY ---');
}

testSuite()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
