const express = require('express');
const bcrypt = require('bcryptjs');
const { authenticate } = require('../middleware/auth');
const { handleRouteError } = require('../middleware/errorHandler');

const router = express.Router();
const prisma = require('../db');

// ─── Helper ──────────────────────────────────────────────────────────────────

/**
 * Always resolve active garage context from verified auth middleware.
 */
async function resolveGarageId(req) {
  if (req.garageId) {
    return {
      garageId: req.garageId,
      ownerId: req.user?.ownerId,
      garageName: req.user?.garageName
    };
  }
  const user = await prisma.user.findUnique({
    where: { id: req.user.id },
    select: { garageId: true, ownerId: true, garageName: true }
  });
  return user || null;
}

// ─── Routes ──────────────────────────────────────────────────────────────────

// GET /api/customers
router.get('/', authenticate, async (req, res) => {
  try {
    const userInfo = await resolveGarageId(req);
    if (!userInfo?.garageId) {
      return res.status(400).json({ error: 'No garage linked to your account. Please log out and log back in.' });
    }

    const customers = await prisma.customer.findMany({
      where: { garageId: userInfo.garageId },
      include: { vehicles: true }
    });
    res.json(customers);
  } catch (err) {
    handleRouteError(err, 'GET /customers', res);
  }
});

// POST /api/customers
router.post('/', authenticate, async (req, res) => {
  console.log(`[POST /customers] User: ${req.user.id} | role: ${req.user.role}`);
  try {
    const { name, phone, email, address, password } = req.body;

    // 1. Validate required fields
    if (!name || !name.trim()) return res.status(400).json({ error: 'Customer name is required.' });
    if (!phone || !phone.trim()) return res.status(400).json({ error: 'Customer phone is required.' });

    // 2. Resolve garageId from verified context
    const userInfo = await resolveGarageId(req);
    console.log(`[POST /customers] Resolved garageId: ${userInfo?.garageId}`);

    if (!userInfo?.garageId) {
      return res.status(400).json({
        error: 'Your account has no linked garage. Please log out and log back in to refresh your session.'
      });
    }

    // 3. Verify garage exists
    const garage = await prisma.garage.findUnique({ where: { id: userInfo.garageId } });
    if (!garage) {
      return res.status(400).json({ error: `Garage (${userInfo.garageId}) not found. Contact support.` });
    }

    const finalPhone = phone.trim();
    const finalEmail = (email && email.trim()) ? email.trim() : `${finalPhone}@mechpro.tmp`;

    // 4. Check if customer already exists in THIS garage
    const existingInGarage = await prisma.customer.findFirst({
      where: {
        garageId: userInfo.garageId,
        OR: [
          { phone: finalPhone },
          ...(email && email.trim() ? [{ email: email.trim() }] : [])
        ]
      }
    });
    if (existingInGarage) {
      return res.status(400).json({ error: 'A customer with this phone or email is already registered in this garage.' });
    }

    // 5. Check if a centralized User already exists (from another garage)
    const existingUser = await prisma.user.findFirst({
      where: { OR: [{ phone: finalPhone }, { email: finalEmail }] }
    });

    // 6. Create or link User + Customer + GarageMembership in a single atomic transaction
    const hashedPassword = existingUser ? null : await bcrypt.hash(password || 'cust123', 10);

    const result = await prisma.$transaction(async (tx) => {
      let user = existingUser;
      if (!user) {
        user = await tx.user.create({
          data: {
            ownerId:     userInfo.ownerId || req.user.id,
            name:        name.trim(),
            email:       finalEmail,
            phone:       finalPhone,
            password:    hashedPassword,
            role:        'customer',
            garageName:  garage.name,
            address:     address ? address.trim() : null,
            status:      'active',
            permissions: ['my_data_view'],
            garageId:    userInfo.garageId
          }
        });
      }

      // Ensure active customer membership for this garage
      await tx.garageMembership.upsert({
        where: { userId_garageId: { userId: user.id, garageId: userInfo.garageId } },
        update: {
          status: 'active',
          leftAt: null,
          removedAt: null,
          removedBy: null
        },
        create: {
          userId: user.id,
          garageId: userInfo.garageId,
          role: 'customer',
          permissions: ['my_data_view'],
          status: 'active'
        }
      });

      // Create Customer record for this garage linked to centralized userId
      const customerData = {
        garageId: userInfo.garageId,
        userId:   user.id,
        name:     name.trim(),
        phone:    finalPhone,
        email:    (email && email.trim()) ? email.trim() : null,
        address:  address ? address.trim() : null
      };
      // Preserve legacy id=user.id when creating a brand-new user
      if (!existingUser) {
        customerData.id = user.id;
      }

      const customer = await tx.customer.create({
        data: customerData,
        include: { vehicles: true }
      });

      return customer;
    });

    console.log(`[POST /customers] Created customer: ${result.id} in garage: ${userInfo.garageId}`);
    res.status(201).json(result);

  } catch (err) {
    if (err.code === 'P2002') {
      const field = err.meta?.target?.join(', ') || 'phone or email';
      return res.status(400).json({ error: `A customer with this ${field} already exists.` });
    }
    if (err.code === 'P2003') {
      return res.status(400).json({
        error: 'Database relationship error. Ensure the garage exists and try again.'
      });
    }
    handleRouteError(err, 'POST /customers', res);
  }
});

// PUT /api/customers/:id
router.put('/:id', authenticate, async (req, res) => {
  console.log(`[PUT /customers/${req.params.id}] User: ${req.user.id}`);
  try {
    const { id } = req.params;
    const { name, phone, email, address, password } = req.body;

    const userInfo = await resolveGarageId(req);
    if (!userInfo?.garageId) return res.status(400).json({ error: 'No garage linked. Please log back in.' });

    const existingCustomer = await prisma.customer.findUnique({ where: { id } });
    if (!existingCustomer) return res.status(404).json({ error: 'Customer not found.' });
    if (existingCustomer.garageId !== userInfo.garageId) return res.status(403).json({ error: 'Unauthorized.' });

    const finalPhone = phone ? phone.trim() : undefined;
    const finalEmail = (email && email.trim()) ? email.trim() : (finalPhone ? `${finalPhone}@mechpro.tmp` : undefined);

    const result = await prisma.$transaction(async (tx) => {
      const updatedCustomer = await tx.customer.update({
        where: { id },
        data: {
          name:    name ? name.trim() : undefined,
          phone:   finalPhone,
          email:   (email && email.trim()) ? email.trim() : (email === '' ? null : undefined),
          address: address ? address.trim() : (address === '' ? null : undefined)
        },
        include: { vehicles: true }
      });

      const userUpdates = {
        name:    name ? name.trim() : undefined,
        phone:   finalPhone,
        email:   finalEmail,
        address: address ? address.trim() : (address === '' ? null : undefined)
      };

      if (password && password.trim()) {
        userUpdates.password = await bcrypt.hash(password, 10);
      }

      const targetUserId = existingCustomer.userId || id;
      const userExists = await tx.user.findUnique({ where: { id: targetUserId } });
      if (userExists) {
        await tx.user.update({ where: { id: targetUserId }, data: userUpdates });
      }

      return updatedCustomer;
    });

    res.json(result);
  } catch (err) {
    if (err.code === 'P2002') {
      const field = err.meta?.target?.join(', ') || 'phone or email';
      return res.status(400).json({ error: `A customer with this ${field} already exists.` });
    }
    handleRouteError(err, 'PUT /customers/:id', res);
  }
});

// DELETE /api/customers/:id
router.delete('/:id', authenticate, async (req, res) => {
  try {
    const { id } = req.params;

    const userInfo = await resolveGarageId(req);
    if (!userInfo?.garageId) return res.status(400).json({ error: 'No garage linked. Please log back in.' });

    const existingCustomer = await prisma.customer.findUnique({ where: { id } });
    if (!existingCustomer) return res.status(404).json({ error: 'Customer not found.' });
    if (existingCustomer.garageId !== userInfo.garageId) return res.status(403).json({ error: 'Unauthorized.' });

    await prisma.$transaction(async (tx) => {
      await tx.appointment.deleteMany({ where: { customerId: id, garageId: userInfo.garageId } });
      await tx.vehicle.deleteMany({ where: { customerId: id, garageId: userInfo.garageId } });
      await tx.customer.delete({ where: { id } });

      // Never globally delete the User account — only revoke membership in THIS garage
      const targetUserId = existingCustomer.userId || id;
      await tx.garageMembership.updateMany({
        where: { userId: targetUserId, garageId: userInfo.garageId },
        data: { status: 'removed', removedAt: new Date(), removedBy: req.user.id }
      });
    });

    res.json({ success: true });
  } catch (err) {
    handleRouteError(err, 'DELETE /customers/:id', res);
  }
});

module.exports = router;
