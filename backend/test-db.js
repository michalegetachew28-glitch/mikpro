const fs = require('fs');
require('dotenv').config();
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
p.$connect()
  .then(() => {
    console.log('OK');
    fs.writeFileSync('err.txt', 'OK');
  })
  .catch(e => {
    console.error(e);
    fs.writeFileSync('err.txt', e.stack || e.message || String(e));
  })
  .finally(() => p.$disconnect());
