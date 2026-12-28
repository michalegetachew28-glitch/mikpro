const express = require('express');
const crypto = require('crypto');
const { authenticate, requireRole } = require('../middleware/auth');
const { handleRouteError } = require('../middleware/errorHandler');

const router = express.Router();
const prisma = require('../db');

let tableEnsured = false;
async function ensureExpenseTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "GarageExpense" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "garageId" TEXT NOT NULL,
      "title" TEXT NOT NULL,
      "category" TEXT NOT NULL DEFAULT 'Operations',
      "amount" DOUBLE PRECISION NOT NULL,
      "paymentMethod" TEXT NOT NULL DEFAULT 'Cash',
      "reference" TEXT,
      "notes" TEXT,
      "expenseDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "recordedBy" TEXT,
      "recordedByName" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "GarageExpense_garageId_expenseDate_idx"
    ON "GarageExpense"("garageId", "expenseDate" DESC);
  `);
  tableEnsured = true;
}

router.use(authenticate, requireRole('admin', 'manager', 'cashier', 'coder'));

// GET /api/expenses
router.get('/', async (req, res) => {
  try {
    await ensureExpenseTable();
    const garageId = req.garageId || req.user.garageId;
    if (!garageId) return res.status(400).json({ error: 'No active garage selected.' });

    const rows = await prisma.$queryRawUnsafe(
      `SELECT "id", "garageId", "title", "category", "amount", "paymentMethod", "reference", "notes", "expenseDate", "recordedBy", "recordedByName", "createdAt"
       FROM "GarageExpense"
       WHERE "garageId" = $1
       ORDER BY "expenseDate" DESC, "createdAt" DESC
       LIMIT 500`,
      garageId
    );
    res.json(rows || []);
  } catch (err) {
    handleRouteError(err, 'GET /expenses', res);
  }
});

// POST /api/expenses
router.post('/', async (req, res) => {
  try {
    await ensureExpenseTable();
    const garageId = req.garageId || req.user.garageId;
    if (!garageId) return res.status(400).json({ error: 'No active garage selected.' });

    const { title, category, amount, paymentMethod, reference, notes, expenseDate } = req.body || {};
    const parsedAmount = Number(amount);
    if (!title || !String(title).trim()) {
      return res.status(400).json({ error: 'Expense title is required.' });
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      return res.status(400).json({ error: 'Amount must be greater than 0.' });
    }

    const id = `exp_${crypto.randomUUID()}`;
    const dt = expenseDate ? new Date(expenseDate) : new Date();
    const validDt = Number.isNaN(dt.getTime()) ? new Date() : dt;

    await prisma.$executeRawUnsafe(
      `INSERT INTO "GarageExpense" ("id", "garageId", "title", "category", "amount", "paymentMethod", "reference", "notes", "expenseDate", "recordedBy", "recordedByName")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      id,
      garageId,
      String(title).trim(),
      String(category || 'Operations').trim(),
      parsedAmount,
      String(paymentMethod || 'Cash').trim(),
      reference ? String(reference).trim() : null,
      notes ? String(notes).trim() : null,
      validDt,
      String(req.user.id),
      String(req.user.name || req.user.role || 'Staff')
    );

    const [created] = await prisma.$queryRawUnsafe(
      `SELECT * FROM "GarageExpense" WHERE "id" = $1`,
      id
    );
    res.status(201).json(created);
  } catch (err) {
    handleRouteError(err, 'POST /expenses', res);
  }
});

// DELETE /api/expenses/:id
router.delete('/:id', async (req, res) => {
  try {
    await ensureExpenseTable();
    const garageId = req.garageId || req.user.garageId;
    if (!garageId) return res.status(400).json({ error: 'No active garage selected.' });

    const count = await prisma.$executeRawUnsafe(
      `DELETE FROM "GarageExpense" WHERE "id" = $1 AND "garageId" = $2`,
      req.params.id,
      garageId
    );
    if (!count) return res.status(404).json({ error: 'Expense not found.' });
    res.json({ success: true });
  } catch (err) {
    handleRouteError(err, 'DELETE /expenses/:id', res);
  }
});

module.exports = router;
