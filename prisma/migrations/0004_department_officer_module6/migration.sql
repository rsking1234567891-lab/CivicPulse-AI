-- Module 6: Department Contact Metadata & DepartmentOfficer Assignment Lifecycle
-- Preserves all existing records and historical assignments; zero automatic data mutations.

-- 1. Add optional Department contact fields
ALTER TABLE "Department"
  ADD COLUMN "contactEmail" TEXT,
  ADD COLUMN "contactPhone" TEXT,
  ADD COLUMN "officeAddress" TEXT;

-- 2. Add DepartmentOfficer lifecycle & history fields (safe non-destructive defaults)
ALTER TABLE "DepartmentOfficer"
  ADD COLUMN "assignedById" TEXT,
  ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "notes" TEXT,
  ADD COLUMN "unassignedAt" TIMESTAMP(3);

-- 3. Preserve historical officer records: upgrade CASCADE FKs to RESTRICT
ALTER TABLE "OfficerProfile" DROP CONSTRAINT "OfficerProfile_userId_fkey";
ALTER TABLE "DepartmentOfficer" DROP CONSTRAINT "DepartmentOfficer_departmentId_fkey";
ALTER TABLE "DepartmentOfficer" DROP CONSTRAINT "DepartmentOfficer_officerProfileId_fkey";

ALTER TABLE "OfficerProfile"
  ADD CONSTRAINT "OfficerProfile_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "DepartmentOfficer"
  ADD CONSTRAINT "DepartmentOfficer_departmentId_fkey"
  FOREIGN KEY ("departmentId") REFERENCES "Department"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "DepartmentOfficer"
  ADD CONSTRAINT "DepartmentOfficer_officerProfileId_fkey"
  FOREIGN KEY ("officerProfileId") REFERENCES "OfficerProfile"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "DepartmentOfficer"
  ADD CONSTRAINT "DepartmentOfficer_assignedById_fkey"
  FOREIGN KEY ("assignedById") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- 4. Drop full-table unique index (blocked historical re-assignments) and old single-column index
DROP INDEX "DepartmentOfficer_departmentId_officerProfileId_key";
DROP INDEX "DepartmentOfficer_officerProfileId_idx";

-- 5. Supporting B-tree indexes
CREATE INDEX "Department_isActive_name_idx"
  ON "Department"("isActive", "name");

CREATE INDEX "DepartmentOfficer_departmentId_isActive_idx"
  ON "DepartmentOfficer"("departmentId", "isActive");

CREATE INDEX "DepartmentOfficer_officerProfileId_isActive_idx"
  ON "DepartmentOfficer"("officerProfileId", "isActive");

CREATE INDEX "DepartmentOfficer_assignedById_idx"
  ON "DepartmentOfficer"("assignedById");

-- 6. PostgreSQL Partial Unique Indexes
-- Guarantees at most one active mapping per (department, officer) and at most one active primary department per officer.
CREATE UNIQUE INDEX "DepartmentOfficer_departmentId_officerProfileId_active_key"
  ON "DepartmentOfficer"("departmentId", "officerProfileId")
  WHERE "isActive" = true;

CREATE UNIQUE INDEX "DepartmentOfficer_officerProfileId_primary_active_key"
  ON "DepartmentOfficer"("officerProfileId")
  WHERE "isActive" = true AND "isPrimary" = true;
