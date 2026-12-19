const express = require('express');
const { authenticate } = require('../middleware/auth');
const { handleRouteError } = require('../middleware/errorHandler');
const router = express.Router();
const prisma = require('../db');

/**
 * GET /api/users/garage-contacts
 * Returns all active users (staff + customers) for the active garage via GarageMembership.
 */
router.get('/garage-contacts', authenticate, async (req, res) => {
  try {
    const isCoder = req.user.role === 'coder';

    if (isCoder) {
      const users = await prisma.user.findMany({
        where: {
          status: { notIn: ['deleted', 'suspended'] },
          id: { not: req.user.id }
        },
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
      return res.json(users);
    }

    const garageId = req.garageId || req.user.garageId;
    if (!garageId) {
      return res.json([]);
    }

    const memberships = await prisma.garageMembership.findMany({
      where: {
        garageId,
        status: 'active',
        userId: { not: req.user.id },
        user: {
          status: { notIn: ['deleted', 'suspended'] },
          role: { not: 'coder' }
        }
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            address: true,
            ownerId: true
          }
        }
      }
    });

    const contacts = memberships.map(m => ({
      id: m.user.id,
      name: m.user.name,
      email: m.user.email,
      phone: m.user.phone,
      role: m.role,
      status: m.status,
      address: m.user.address,
      garageId: m.garageId,
      ownerId: m.user.ownerId
    }));

    res.json(contacts);
  } catch (err) {
    handleRouteError(err, 'GET /users/garage-contacts', res);
  }
});

module.exports = router;
