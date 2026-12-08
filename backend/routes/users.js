const express = require('express');
const { authenticate } = require('../middleware/auth');
const { handleRouteError } = require('../middleware/errorHandler');
const router = express.Router();
const prisma = require('../db');

/**
 * GET /api/users/garage-contacts
 * Returns all active users (staff + customers) for the same garage.
 * Used by the messaging system to populate the contact list cross-device.
 * Safe: returns no passwords, only public profile fields.
 */
router.get('/garage-contacts', authenticate, async (req, res) => {
  try {
    const isCoder = req.user.role === 'coder';
    let whereClause;

    if (isCoder) {
      whereClause = {
        status: { notIn: ['deleted', 'suspended'] },
        id: { not: req.user.id }
      };
    } else {
      const currentUser = await prisma.user.findUnique({
        where: { id: String(req.user.id) },
        select: { id: true, garageId: true, ownerId: true }
      });

      const scopeFilters = [];
      if (currentUser?.garageId) scopeFilters.push({ garageId: currentUser.garageId });
      if (currentUser?.ownerId) {
        scopeFilters.push({ ownerId: currentUser.ownerId });
        scopeFilters.push({ id: currentUser.ownerId });
      }

      whereClause = {
        ...(scopeFilters.length > 0 ? { OR: scopeFilters } : { garageId: req.user.garageId }),
        status: { notIn: ['deleted', 'suspended'] },
        id: { not: req.user.id },
        role: { not: 'coder' }
      };
    }

    const users = await prisma.user.findMany({
      where: whereClause,
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        status: true,
        address: true,
        garageId: true,
        ownerId: true
      }
    });

    res.json(users);
  } catch (err) {
    handleRouteError(err, 'GET /users/garage-contacts', res);
  }
});

module.exports = router;
