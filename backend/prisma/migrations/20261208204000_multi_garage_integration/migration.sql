-- Multi-Garage User Integration Migration
-- Preserves all existing users, garages, customers, vehicles, staff, employees, repairs, and invoices.

-- 1. Drop global unique constraints that prevented multi-garage usage
DROP INDEX IF EXISTS "Garage_ownerId_key";
DROP INDEX IF EXISTS "Vehicle_plateNumber_key";
DROP INDEX IF EXISTS "Staff_userId_key";
DROP INDEX IF EXISTS "Employee_employeeNumber_key";
DROP INDEX IF EXISTS "Employee_userId_key";

-- 2. Alter existing tables
ALTER TABLE "Garage" ADD COLUMN IF NOT EXISTS "ownerUserId" TEXT;

ALTER TABLE "Customer" ADD COLUMN IF NOT EXISTS "userId" TEXT;

ALTER TABLE "Vehicle" ADD COLUMN IF NOT EXISTS "ownerUserId" TEXT;
ALTER TABLE "Vehicle" ADD COLUMN IF NOT EXISTS "verifiedOwnership" BOOLEAN NOT NULL DEFAULT false;

-- 3. Create GarageMembership table
CREATE TABLE IF NOT EXISTS "GarageMembership" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "garageId" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'customer',
    "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" TEXT NOT NULL DEFAULT 'active',
    "invitedBy" TEXT,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leftAt" TIMESTAMP(3),
    "removedAt" TIMESTAMP(3),
    "removedBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GarageMembership_pkey" PRIMARY KEY ("id")
);

-- 4. Create GarageInvite table
CREATE TABLE IF NOT EXISTS "GarageInvite" (
    "id" TEXT NOT NULL,
    "garageId" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "role" TEXT NOT NULL DEFAULT 'mechanic',
    "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "code" TEXT NOT NULL,
    "invitedBy" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GarageInvite_pkey" PRIMARY KEY ("id")
);

-- 5. Create indexes and per-garage unique constraints
CREATE INDEX IF NOT EXISTS "Garage_ownerId_idx" ON "Garage"("ownerId");
CREATE INDEX IF NOT EXISTS "Garage_ownerUserId_idx" ON "Garage"("ownerUserId");

CREATE UNIQUE INDEX IF NOT EXISTS "GarageMembership_userId_garageId_key" ON "GarageMembership"("userId", "garageId");
CREATE INDEX IF NOT EXISTS "GarageMembership_userId_idx" ON "GarageMembership"("userId");
CREATE INDEX IF NOT EXISTS "GarageMembership_garageId_idx" ON "GarageMembership"("garageId");

CREATE UNIQUE INDEX IF NOT EXISTS "GarageInvite_code_key" ON "GarageInvite"("code");
CREATE INDEX IF NOT EXISTS "GarageInvite_garageId_idx" ON "GarageInvite"("garageId");
CREATE INDEX IF NOT EXISTS "GarageInvite_code_idx" ON "GarageInvite"("code");

CREATE UNIQUE INDEX IF NOT EXISTS "Customer_garageId_userId_key" ON "Customer"("garageId", "userId");
CREATE INDEX IF NOT EXISTS "Customer_userId_idx" ON "Customer"("userId");
CREATE INDEX IF NOT EXISTS "Customer_garageId_idx" ON "Customer"("garageId");

CREATE UNIQUE INDEX IF NOT EXISTS "Vehicle_garageId_plateNumber_key" ON "Vehicle"("garageId", "plateNumber");
CREATE INDEX IF NOT EXISTS "Vehicle_plateNumber_idx" ON "Vehicle"("plateNumber");
CREATE INDEX IF NOT EXISTS "Vehicle_ownerUserId_idx" ON "Vehicle"("ownerUserId");

CREATE UNIQUE INDEX IF NOT EXISTS "Staff_garageId_userId_key" ON "Staff"("garageId", "userId");
CREATE INDEX IF NOT EXISTS "Staff_userId_idx" ON "Staff"("userId");

CREATE UNIQUE INDEX IF NOT EXISTS "Employee_garageId_employeeNumber_key" ON "Employee"("garageId", "employeeNumber");
CREATE UNIQUE INDEX IF NOT EXISTS "Employee_garageId_userId_key" ON "Employee"("garageId", "userId");
CREATE INDEX IF NOT EXISTS "Employee_userId_idx" ON "Employee"("userId");

-- 6. Add foreign keys
DO $$ BEGIN
  ALTER TABLE "GarageMembership" ADD CONSTRAINT "GarageMembership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "GarageMembership" ADD CONSTRAINT "GarageMembership_garageId_fkey" FOREIGN KEY ("garageId") REFERENCES "Garage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "GarageInvite" ADD CONSTRAINT "GarageInvite_garageId_fkey" FOREIGN KEY ("garageId") REFERENCES "Garage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "Customer" ADD CONSTRAINT "Customer_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "Vehicle" ADD CONSTRAINT "Vehicle_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 7. Backfill existing data safely
-- Link Garage.ownerUserId to User.id
UPDATE "Garage" g
SET "ownerUserId" = u."id"
FROM "User" u
WHERE g."ownerUserId" IS NULL AND (u."email" = g."ownerId" OR u."id" = g."ownerId");

-- Link Customer.userId where Customer.id matches User.id
UPDATE "Customer" c
SET "userId" = u."id"
FROM "User" u
WHERE c."userId" IS NULL AND c."id" = u."id";

-- Link Vehicle.ownerUserId from Customer.userId
UPDATE "Vehicle" v
SET "ownerUserId" = c."userId",
    "verifiedOwnership" = CASE WHEN c."userId" IS NOT NULL THEN true ELSE false END
FROM "Customer" c
WHERE v."customerId" = c."id" AND v."ownerUserId" IS NULL AND c."userId" IS NOT NULL;

-- Backfill GarageMembership for all existing Users with a garageId
INSERT INTO "GarageMembership" ("id", "userId", "garageId", "role", "permissions", "status", "joinedAt", "updatedAt")
SELECT
  'gm_' || substr(md5(u."id" || ':' || u."garageId"), 1, 20),
  u."id",
  u."garageId",
  u."role",
  u."permissions",
  CASE WHEN u."status" = 'deleted' THEN 'removed' ELSE COALESCE(u."status", 'active') END,
  u."createdAt",
  CURRENT_TIMESTAMP
FROM "User" u
INNER JOIN "Garage" g ON g."id" = u."garageId"
WHERE u."garageId" IS NOT NULL
ON CONFLICT ("userId", "garageId") DO NOTHING;
