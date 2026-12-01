-- CreateEnum
CREATE TYPE "OrgCapacityScope" AS ENUM ('DIRECT', 'SUBTREE');

-- CreateEnum
CREATE TYPE "OrgLeadershipKind" AS ENUM ('PRIMARY', 'DEPUTY', 'ACTING');

-- CreateEnum
CREATE TYPE "OrgLeadershipSelection" AS ENUM ('PRIMARY_HOLDER', 'ANY_ONE');

-- CreateEnum
CREATE TYPE "VirtualOrgType" AS ENUM ('PROJECT', 'COMMITTEE', 'OTHER');

-- CreateEnum
CREATE TYPE "OrganizationChangeStatus" AS ENUM ('DRAFT', 'PENDING', 'PUBLISHED', 'REJECTED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "OrganizationChangeKind" AS ENUM ('ORG', 'POSITION', 'ORG_CAPACITY');

-- AlterTable
ALTER TABLE "JobVersion" ADD COLUMN     "categoryId" UUID,
ADD COLUMN     "familyId" UUID,
ADD COLUMN     "sequenceId" UUID;

-- AlterTable
ALTER TABLE "PositionVersion" ADD COLUMN     "costCenterId" UUID,
ADD COLUMN     "gradeId" UUID;

-- CreateTable
CREATE TABLE "OrgUnitVersion" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "orgUnitId" UUID NOT NULL,
    "parentOrgUnitId" UUID,
    "name" TEXT NOT NULL,
    "type" "OrgUnitType" NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "costCenterId" UUID,
    "validFrom" TIMESTAMPTZ(3) NOT NULL,
    "validTo" TIMESTAMPTZ(3),
    "recordedFrom" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recordedTo" TIMESTAMPTZ(3),
    "reason" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "OrgUnitVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrgCapacity" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "orgUnitId" UUID NOT NULL,
    "scope" "OrgCapacityScope" NOT NULL,
    "approvedHc" INTEGER NOT NULL,
    "approvedFte" DECIMAL(10,3) NOT NULL,
    "validFrom" TIMESTAMPTZ(3) NOT NULL,
    "validTo" TIMESTAMPTZ(3),
    "recordedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reason" TEXT NOT NULL,

    CONSTRAINT "OrgCapacity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmployeeStatusPeriod" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "status" "EmployeeStatus" NOT NULL,
    "validFrom" TIMESTAMPTZ(3) NOT NULL,
    "validTo" TIMESTAMPTZ(3),
    "recordedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reason" TEXT NOT NULL,

    CONSTRAINT "EmployeeStatusPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrgLeadershipBinding" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "orgUnitId" UUID NOT NULL,
    "positionId" UUID NOT NULL,
    "kind" "OrgLeadershipKind" NOT NULL,
    "validFrom" TIMESTAMPTZ(3) NOT NULL,
    "validTo" TIMESTAMPTZ(3),
    "cancelledAt" TIMESTAMPTZ(3),
    "reason" TEXT NOT NULL,
    "selection" "OrgLeadershipSelection" NOT NULL DEFAULT 'PRIMARY_HOLDER',

    CONSTRAINT "OrgLeadershipBinding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrganizationMigrationIssue" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "resourceId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "details" JSONB NOT NULL,
    "resolvedAt" TIMESTAMPTZ(3),

    CONSTRAINT "OrganizationMigrationIssue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobFamily" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "JobFamily_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobCategory" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "familyId" UUID NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "JobCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CareerSequence" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "CareerSequence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Grade" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "rank" INTEGER NOT NULL,
    "sequenceId" UUID,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Grade_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobDescription" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "JobDescription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JDVersion" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "jdId" UUID NOT NULL,
    "versionNo" INTEGER NOT NULL,
    "content" JSONB NOT NULL,
    "publishedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JDVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PositionJDAssignment" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "positionId" UUID NOT NULL,
    "jdVersionId" UUID NOT NULL,
    "validFrom" TIMESTAMPTZ(3) NOT NULL,
    "validTo" TIMESTAMPTZ(3),
    "cancelledAt" TIMESTAMPTZ(3),
    "reason" TEXT NOT NULL,

    CONSTRAINT "PositionJDAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VirtualOrg" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "VirtualOrgType" NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "VirtualOrg_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VirtualOrgMembership" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "virtualOrgId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "memberRole" TEXT NOT NULL,
    "validFrom" TIMESTAMPTZ(3) NOT NULL,
    "validTo" TIMESTAMPTZ(3),
    "cancelledAt" TIMESTAMPTZ(3),
    "reason" TEXT NOT NULL,

    CONSTRAINT "VirtualOrgMembership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrganizationChange" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "requestedById" UUID NOT NULL,
    "reviewerId" UUID,
    "status" "OrganizationChangeStatus" NOT NULL DEFAULT 'DRAFT',
    "kind" "OrganizationChangeKind" NOT NULL,
    "payload" JSONB NOT NULL,
    "effectiveAt" TIMESTAMPTZ(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "publishedAt" TIMESTAMPTZ(3),
    "decisionNote" TEXT,

    CONSTRAINT "OrganizationChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrganizationEvent" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "changeId" UUID,
    "type" TEXT NOT NULL,
    "resourceId" UUID NOT NULL,
    "effectiveAt" TIMESTAMPTZ(3) NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrganizationEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalaryBand" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "gradeId" UUID NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "minAmount" DECIMAL(14,2) NOT NULL,
    "maxAmount" DECIMAL(14,2) NOT NULL,
    "validFrom" TIMESTAMPTZ(3) NOT NULL,
    "validTo" TIMESTAMPTZ(3),
    "reason" TEXT NOT NULL,

    CONSTRAINT "SalaryBand_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrgUnitVersion_tenantId_orgUnitId_validFrom_idx" ON "OrgUnitVersion"("tenantId", "orgUnitId", "validFrom");

-- CreateIndex
CREATE UNIQUE INDEX "OrgUnitVersion_tenantId_id_key" ON "OrgUnitVersion"("tenantId", "id");

-- CreateIndex
CREATE INDEX "OrgCapacity_tenantId_orgUnitId_validFrom_idx" ON "OrgCapacity"("tenantId", "orgUnitId", "validFrom");

-- CreateIndex
CREATE UNIQUE INDEX "OrgCapacity_tenantId_id_key" ON "OrgCapacity"("tenantId", "id");

-- CreateIndex
CREATE INDEX "EmployeeStatusPeriod_tenantId_employeeId_validFrom_idx" ON "EmployeeStatusPeriod"("tenantId", "employeeId", "validFrom");

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeStatusPeriod_tenantId_id_key" ON "EmployeeStatusPeriod"("tenantId", "id");

-- CreateIndex
CREATE INDEX "OrgLeadershipBinding_tenantId_orgUnitId_validFrom_idx" ON "OrgLeadershipBinding"("tenantId", "orgUnitId", "validFrom");

-- CreateIndex
CREATE UNIQUE INDEX "OrgLeadershipBinding_tenantId_id_key" ON "OrgLeadershipBinding"("tenantId", "id");

-- CreateIndex
CREATE INDEX "OrganizationMigrationIssue_tenantId_resolvedAt_idx" ON "OrganizationMigrationIssue"("tenantId", "resolvedAt");

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationMigrationIssue_tenantId_id_key" ON "OrganizationMigrationIssue"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "JobFamily_tenantId_id_key" ON "JobFamily"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "JobFamily_tenantId_code_key" ON "JobFamily"("tenantId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "JobCategory_tenantId_id_key" ON "JobCategory"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "JobCategory_tenantId_code_key" ON "JobCategory"("tenantId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "CareerSequence_tenantId_id_key" ON "CareerSequence"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CareerSequence_tenantId_code_key" ON "CareerSequence"("tenantId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "Grade_tenantId_id_key" ON "Grade"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Grade_tenantId_code_key" ON "Grade"("tenantId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "JobDescription_tenantId_id_key" ON "JobDescription"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "JobDescription_tenantId_code_key" ON "JobDescription"("tenantId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "JDVersion_tenantId_id_key" ON "JDVersion"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "JDVersion_tenantId_jdId_versionNo_key" ON "JDVersion"("tenantId", "jdId", "versionNo");

-- CreateIndex
CREATE INDEX "PositionJDAssignment_tenantId_positionId_validFrom_idx" ON "PositionJDAssignment"("tenantId", "positionId", "validFrom");

-- CreateIndex
CREATE UNIQUE INDEX "PositionJDAssignment_tenantId_id_key" ON "PositionJDAssignment"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "VirtualOrg_tenantId_id_key" ON "VirtualOrg"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "VirtualOrg_tenantId_code_key" ON "VirtualOrg"("tenantId", "code");

-- CreateIndex
CREATE INDEX "VirtualOrgMembership_tenantId_employeeId_validFrom_idx" ON "VirtualOrgMembership"("tenantId", "employeeId", "validFrom");

-- CreateIndex
CREATE UNIQUE INDEX "VirtualOrgMembership_tenantId_id_key" ON "VirtualOrgMembership"("tenantId", "id");

-- CreateIndex
CREATE INDEX "OrganizationChange_tenantId_status_effectiveAt_idx" ON "OrganizationChange"("tenantId", "status", "effectiveAt");

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationChange_tenantId_id_key" ON "OrganizationChange"("tenantId", "id");

-- CreateIndex
CREATE INDEX "OrganizationEvent_tenantId_resourceId_effectiveAt_idx" ON "OrganizationEvent"("tenantId", "resourceId", "effectiveAt");

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationEvent_tenantId_id_key" ON "OrganizationEvent"("tenantId", "id");

-- CreateIndex
CREATE INDEX "SalaryBand_tenantId_gradeId_validFrom_idx" ON "SalaryBand"("tenantId", "gradeId", "validFrom");

-- CreateIndex
CREATE UNIQUE INDEX "SalaryBand_tenantId_id_key" ON "SalaryBand"("tenantId", "id");

-- AddForeignKey
ALTER TABLE "JobVersion" ADD CONSTRAINT "JobVersion_tenantId_familyId_fkey" FOREIGN KEY ("tenantId", "familyId") REFERENCES "JobFamily"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobVersion" ADD CONSTRAINT "JobVersion_tenantId_categoryId_fkey" FOREIGN KEY ("tenantId", "categoryId") REFERENCES "JobCategory"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobVersion" ADD CONSTRAINT "JobVersion_tenantId_sequenceId_fkey" FOREIGN KEY ("tenantId", "sequenceId") REFERENCES "CareerSequence"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PositionVersion" ADD CONSTRAINT "PositionVersion_tenantId_gradeId_fkey" FOREIGN KEY ("tenantId", "gradeId") REFERENCES "Grade"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PositionVersion" ADD CONSTRAINT "PositionVersion_tenantId_costCenterId_fkey" FOREIGN KEY ("tenantId", "costCenterId") REFERENCES "CostCenter"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgUnitVersion" ADD CONSTRAINT "OrgUnitVersion_tenantId_orgUnitId_fkey" FOREIGN KEY ("tenantId", "orgUnitId") REFERENCES "OrgUnit"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgUnitVersion" ADD CONSTRAINT "OrgUnitVersion_tenantId_parentOrgUnitId_fkey" FOREIGN KEY ("tenantId", "parentOrgUnitId") REFERENCES "OrgUnit"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgUnitVersion" ADD CONSTRAINT "OrgUnitVersion_tenantId_costCenterId_fkey" FOREIGN KEY ("tenantId", "costCenterId") REFERENCES "CostCenter"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgUnitVersion" ADD CONSTRAINT "OrgUnitVersion_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgCapacity" ADD CONSTRAINT "OrgCapacity_tenantId_orgUnitId_fkey" FOREIGN KEY ("tenantId", "orgUnitId") REFERENCES "OrgUnit"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgCapacity" ADD CONSTRAINT "OrgCapacity_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeStatusPeriod" ADD CONSTRAINT "EmployeeStatusPeriod_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeStatusPeriod" ADD CONSTRAINT "EmployeeStatusPeriod_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgLeadershipBinding" ADD CONSTRAINT "OrgLeadershipBinding_tenantId_orgUnitId_fkey" FOREIGN KEY ("tenantId", "orgUnitId") REFERENCES "OrgUnit"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgLeadershipBinding" ADD CONSTRAINT "OrgLeadershipBinding_tenantId_positionId_fkey" FOREIGN KEY ("tenantId", "positionId") REFERENCES "Position"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgLeadershipBinding" ADD CONSTRAINT "OrgLeadershipBinding_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationMigrationIssue" ADD CONSTRAINT "OrganizationMigrationIssue_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobFamily" ADD CONSTRAINT "JobFamily_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobCategory" ADD CONSTRAINT "JobCategory_tenantId_familyId_fkey" FOREIGN KEY ("tenantId", "familyId") REFERENCES "JobFamily"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobCategory" ADD CONSTRAINT "JobCategory_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CareerSequence" ADD CONSTRAINT "CareerSequence_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Grade" ADD CONSTRAINT "Grade_tenantId_sequenceId_fkey" FOREIGN KEY ("tenantId", "sequenceId") REFERENCES "CareerSequence"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Grade" ADD CONSTRAINT "Grade_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobDescription" ADD CONSTRAINT "JobDescription_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JDVersion" ADD CONSTRAINT "JDVersion_tenantId_jdId_fkey" FOREIGN KEY ("tenantId", "jdId") REFERENCES "JobDescription"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JDVersion" ADD CONSTRAINT "JDVersion_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PositionJDAssignment" ADD CONSTRAINT "PositionJDAssignment_tenantId_positionId_fkey" FOREIGN KEY ("tenantId", "positionId") REFERENCES "Position"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PositionJDAssignment" ADD CONSTRAINT "PositionJDAssignment_tenantId_jdVersionId_fkey" FOREIGN KEY ("tenantId", "jdVersionId") REFERENCES "JDVersion"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PositionJDAssignment" ADD CONSTRAINT "PositionJDAssignment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VirtualOrg" ADD CONSTRAINT "VirtualOrg_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VirtualOrgMembership" ADD CONSTRAINT "VirtualOrgMembership_tenantId_virtualOrgId_fkey" FOREIGN KEY ("tenantId", "virtualOrgId") REFERENCES "VirtualOrg"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VirtualOrgMembership" ADD CONSTRAINT "VirtualOrgMembership_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VirtualOrgMembership" ADD CONSTRAINT "VirtualOrgMembership_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationChange" ADD CONSTRAINT "OrganizationChange_tenantId_requestedById_fkey" FOREIGN KEY ("tenantId", "requestedById") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationChange" ADD CONSTRAINT "OrganizationChange_tenantId_reviewerId_fkey" FOREIGN KEY ("tenantId", "reviewerId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationChange" ADD CONSTRAINT "OrganizationChange_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationEvent" ADD CONSTRAINT "OrganizationEvent_tenantId_changeId_fkey" FOREIGN KEY ("tenantId", "changeId") REFERENCES "OrganizationChange"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationEvent" ADD CONSTRAINT "OrganizationEvent_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalaryBand" ADD CONSTRAINT "SalaryBand_tenantId_gradeId_fkey" FOREIGN KEY ("tenantId", "gradeId") REFERENCES "Grade"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalaryBand" ADD CONSTRAINT "SalaryBand_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "OrgUnitVersion" ADD CONSTRAINT "OrgUnitVersion_valid_period" CHECK ("validTo" IS NULL OR "validTo" > "validFrom");
ALTER TABLE "OrgUnitVersion" ADD CONSTRAINT "OrgUnitVersion_no_overlap" EXCLUDE USING gist ("tenantId" WITH =, "orgUnitId" WITH =, tstzrange("validFrom", "validTo", '[)') WITH &&) WHERE ("recordedTo" IS NULL);

ALTER TABLE "OrgCapacity" ADD CONSTRAINT "OrgCapacity_valid_period" CHECK ("validTo" IS NULL OR "validTo" > "validFrom");
ALTER TABLE "OrgCapacity" ADD CONSTRAINT "OrgCapacity_no_overlap" EXCLUDE USING gist ("tenantId" WITH =, "orgUnitId" WITH =, "scope" WITH =, tstzrange("validFrom", "validTo", '[)') WITH &&);

ALTER TABLE "EmployeeStatusPeriod" ADD CONSTRAINT "EmployeeStatusPeriod_valid_period" CHECK ("validTo" IS NULL OR "validTo" > "validFrom");
ALTER TABLE "EmployeeStatusPeriod" ADD CONSTRAINT "EmployeeStatusPeriod_no_overlap" EXCLUDE USING gist ("tenantId" WITH =, "employeeId" WITH =, tstzrange("validFrom", "validTo", '[)') WITH &&);

ALTER TABLE "OrgLeadershipBinding" ADD CONSTRAINT "OrgLeadershipBinding_valid_period" CHECK ("validTo" IS NULL OR "validTo" > "validFrom");
ALTER TABLE "OrgLeadershipBinding" ADD CONSTRAINT "OrgLeadershipBinding_no_overlap" EXCLUDE USING gist ("tenantId" WITH =, "orgUnitId" WITH =, "kind" WITH =, tstzrange("validFrom", "validTo", '[)') WITH &&) WHERE ("cancelledAt" IS NULL);

ALTER TABLE "PositionJDAssignment" ADD CONSTRAINT "PositionJDAssignment_valid_period" CHECK ("validTo" IS NULL OR "validTo" > "validFrom");
ALTER TABLE "PositionJDAssignment" ADD CONSTRAINT "PositionJDAssignment_no_overlap" EXCLUDE USING gist ("tenantId" WITH =, "positionId" WITH =, "jdVersionId" WITH =, tstzrange("validFrom", "validTo", '[)') WITH &&) WHERE ("cancelledAt" IS NULL);

ALTER TABLE "VirtualOrgMembership" ADD CONSTRAINT "VirtualOrgMembership_valid_period" CHECK ("validTo" IS NULL OR "validTo" > "validFrom");
ALTER TABLE "VirtualOrgMembership" ADD CONSTRAINT "VirtualOrgMembership_no_overlap" EXCLUDE USING gist ("tenantId" WITH =, "virtualOrgId" WITH =, "employeeId" WITH =, tstzrange("validFrom", "validTo", '[)') WITH &&) WHERE ("cancelledAt" IS NULL);

ALTER TABLE "SalaryBand" ADD CONSTRAINT "SalaryBand_valid_period" CHECK ("validTo" IS NULL OR "validTo" > "validFrom");
ALTER TABLE "SalaryBand" ADD CONSTRAINT "SalaryBand_no_overlap" EXCLUDE USING gist ("tenantId" WITH =, "gradeId" WITH =, "currency" WITH =, tstzrange("validFrom", "validTo", '[)') WITH &&);

ALTER TABLE "OrgUnitVersion" ADD CONSTRAINT "OrgUnitVersion_recorded_period" CHECK ("recordedTo" IS NULL OR "recordedTo" > "recordedFrom"), ADD CONSTRAINT "OrgUnitVersion_revision_positive" CHECK (revision > 0);
ALTER TABLE "OrgCapacity" ADD CONSTRAINT "OrgCapacity_nonnegative" CHECK ("approvedHc" >= 0 AND "approvedFte" >= 0);
ALTER TABLE "OrgLeadershipBinding" ADD CONSTRAINT "OrgLeadershipBinding_acting_expiry" CHECK (kind <> 'ACTING' OR "validTo" IS NOT NULL);
ALTER TABLE "JDVersion" ADD CONSTRAINT "JDVersion_positive_version" CHECK ("versionNo" > 0);
ALTER TABLE "OrganizationChange" ADD CONSTRAINT "OrganizationChange_positive_version" CHECK (version > 0);
ALTER TABLE "SalaryBand" ADD CONSTRAINT "SalaryBand_amount_range" CHECK ("minAmount" >= 0 AND "maxAmount" >= "minAmount");

-- Legacy snapshots establish known state only at migration time. No earlier
-- organizational or employee-status history can be inferred from these rows.
INSERT INTO "OrgUnitVersion" (id,"tenantId","orgUnitId","parentOrgUnitId",name,type,active,"costCenterId","validFrom","recordedFrom",reason)
SELECT gen_random_uuid(),"tenantId",id,"parentId",name,type,active,"costCenterId",CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,'migration: current organization snapshot; earlier history unknown' FROM "OrgUnit";
INSERT INTO "EmployeeStatusPeriod" (id,"tenantId","employeeId",status,"validFrom","recordedAt",reason)
SELECT gen_random_uuid(),"tenantId",id,status,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,'migration: current status snapshot; earlier history unknown' FROM "Employee";

-- A person-based legacy leader can be mapped only where exactly one uncancelled
-- PRIMARY assignment overlaps. Preserve only that known intersection; retain the
-- legacy row and flag missing/ambiguous or partially covered periods for review.
WITH candidates AS (
 SELECT l.id, count(a.id) AS matches
 FROM "OrgLeadership" l LEFT JOIN "EmploymentAssignment" a
 ON a."tenantId"=l."tenantId" AND a."employeeId"=l."employeeId" AND a.kind='PRIMARY' AND a."cancelledAt" IS NULL
 AND tstzrange(a."validFrom",a."validTo",'[)') && tstzrange(l."validFrom" AT TIME ZONE 'UTC',l."validTo" AT TIME ZONE 'UTC','[)')
 WHERE l."cancelledAt" IS NULL GROUP BY l.id
)
INSERT INTO "OrgLeadershipBinding" (id,"tenantId","orgUnitId","positionId",kind,"validFrom","validTo",reason)
SELECT gen_random_uuid(),l."tenantId",l."orgUnitId",a."positionId",l.kind::text::"OrgLeadershipKind",
 greatest(l."validFrom" AT TIME ZONE 'UTC',a."validFrom"),
 least(l."validTo" AT TIME ZONE 'UTC',a."validTo"),l.reason
FROM "OrgLeadership" l JOIN candidates c ON c.id=l.id AND c.matches=1
JOIN "EmploymentAssignment" a ON a."tenantId"=l."tenantId" AND a."employeeId"=l."employeeId" AND a.kind='PRIMARY' AND a."cancelledAt" IS NULL
AND tstzrange(a."validFrom",a."validTo",'[)') && tstzrange(l."validFrom" AT TIME ZONE 'UTC',l."validTo" AT TIME ZONE 'UTC','[)');

INSERT INTO "OrganizationMigrationIssue" (id,"tenantId","resourceId",kind,details)
SELECT gen_random_uuid(),l."tenantId",l.id,'LEGACY_LEADERSHIP_REVIEW',jsonb_build_object('employeeId',l."employeeId",'reason','No unique PRIMARY assignment covers the complete legacy period; legacy row retained')
FROM "OrgLeadership" l WHERE l."cancelledAt" IS NULL AND (
 (SELECT count(*) FROM "EmploymentAssignment" a WHERE a."tenantId"=l."tenantId" AND a."employeeId"=l."employeeId" AND a.kind='PRIMARY' AND a."cancelledAt" IS NULL AND tstzrange(a."validFrom",a."validTo",'[)') && tstzrange(l."validFrom" AT TIME ZONE 'UTC',l."validTo" AT TIME ZONE 'UTC','[)')) <> 1
 OR NOT EXISTS (SELECT 1 FROM "EmploymentAssignment" a WHERE a."tenantId"=l."tenantId" AND a."employeeId"=l."employeeId" AND a.kind='PRIMARY' AND a."cancelledAt" IS NULL AND tstzrange(a."validFrom",a."validTo",'[)') @> tstzrange(l."validFrom" AT TIME ZONE 'UTC',l."validTo" AT TIME ZONE 'UTC','[)')));

CREATE FUNCTION record_employee_status_period() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE transition_at timestamptz(3);
BEGIN
 IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
 transition_at := clock_timestamp();
 IF TG_OP = 'UPDATE' THEN
  SELECT greatest(transition_at,"validFrom" + interval '1 millisecond') INTO transition_at
  FROM "EmployeeStatusPeriod" WHERE "tenantId"=NEW."tenantId" AND "employeeId"=NEW.id AND "validTo" IS NULL FOR UPDATE;
  transition_at := coalesce(transition_at,clock_timestamp());
  UPDATE "EmployeeStatusPeriod" SET "validTo"=transition_at
  WHERE "tenantId"=NEW."tenantId" AND "employeeId"=NEW.id AND "validTo" IS NULL;
 END IF;
 INSERT INTO "EmployeeStatusPeriod" (id,"tenantId","employeeId",status,"validFrom","recordedAt",reason)
 VALUES (gen_random_uuid(),NEW."tenantId",NEW.id,NEW.status,transition_at,clock_timestamp(),'employee status transition');
 RETURN NEW;
END $$;
CREATE TRIGGER employee_status_period AFTER INSERT OR UPDATE OF status ON "Employee" FOR EACH ROW EXECUTE FUNCTION record_employee_status_period();

ALTER TABLE "OrganizationChange" ADD CONSTRAINT "OrganizationChange_separate_reviewer" CHECK ("reviewerId" IS NULL OR "reviewerId" <> "requestedById");
ALTER TABLE "OrganizationChange" ADD CONSTRAINT "OrganizationChange_publication_review" CHECK (status <> 'PUBLISHED' OR ("reviewerId" IS NOT NULL AND "publishedAt" IS NOT NULL));
ALTER TABLE "OrganizationChange" ADD CONSTRAINT "OrganizationChange_payload_object" CHECK (jsonb_typeof(payload) = 'object');
ALTER TABLE "OrganizationEvent" ADD CONSTRAINT "OrganizationEvent_payload_object" CHECK (jsonb_typeof(payload) = 'object');

INSERT INTO "Permission" (code,module,description) VALUES ('organization.changes.approve','organization','Approve organization changes') ON CONFLICT (code) DO NOTHING;
INSERT INTO "RolePermission" ("tenantId","roleId","permissionCode") SELECT "tenantId",id,'organization.changes.approve' FROM "Role" WHERE code='workspace_admin' ON CONFLICT DO NOTHING;

-- Snapshot state becomes observable at migration time, never retrospectively.
INSERT INTO "OrganizationEvent" (id,"tenantId",type,"resourceId","effectiveAt",payload,"createdAt")
SELECT gen_random_uuid(),"tenantId",'HC_REQUEST_STATE',id,CURRENT_TIMESTAMP,jsonb_build_object('positionId',"positionId",'orgUnitId',"orgUnitId",'status',status,'requestedCount',"requestedCount",'neededBy',"neededBy"),CURRENT_TIMESTAMP FROM "HCRequest";
INSERT INTO "OrganizationEvent" (id,"tenantId",type,"resourceId","effectiveAt",payload,"createdAt")
SELECT gen_random_uuid(),"tenantId",'OFFER_STATE',id,CURRENT_TIMESTAMP,jsonb_build_object('hcRequestId',"hcRequestId",'status',status,'employeeId',"employeeId"),CURRENT_TIMESTAMP FROM "Offer";

CREATE FUNCTION record_hc_request_state() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE event_at timestamptz(3);
BEGIN
 IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status AND NEW."requestedCount" IS NOT DISTINCT FROM OLD."requestedCount" AND NEW."neededBy" IS NOT DISTINCT FROM OLD."neededBy" THEN RETURN NEW; END IF;
 SELECT greatest(clock_timestamp(),max("effectiveAt") + interval '1 millisecond') INTO event_at FROM "OrganizationEvent" WHERE "tenantId"=NEW."tenantId" AND "resourceId"=NEW.id AND type='HC_REQUEST_STATE';
 INSERT INTO "OrganizationEvent" (id,"tenantId",type,"resourceId","effectiveAt",payload,"createdAt") VALUES (gen_random_uuid(),NEW."tenantId",'HC_REQUEST_STATE',NEW.id,event_at,jsonb_build_object('positionId',NEW."positionId",'orgUnitId',NEW."orgUnitId",'status',NEW.status,'requestedCount',NEW."requestedCount",'neededBy',NEW."neededBy"),clock_timestamp());
 RETURN NEW;
END $$;
CREATE TRIGGER hc_request_state AFTER INSERT OR UPDATE OF status,"requestedCount","neededBy" ON "HCRequest" FOR EACH ROW EXECUTE FUNCTION record_hc_request_state();

CREATE FUNCTION record_offer_state() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE event_at timestamptz(3);
BEGIN
 IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status AND NEW."employeeId" IS NOT DISTINCT FROM OLD."employeeId" THEN RETURN NEW; END IF;
 SELECT greatest(clock_timestamp(),max("effectiveAt") + interval '1 millisecond') INTO event_at FROM "OrganizationEvent" WHERE "tenantId"=NEW."tenantId" AND "resourceId"=NEW.id AND type='OFFER_STATE';
 INSERT INTO "OrganizationEvent" (id,"tenantId",type,"resourceId","effectiveAt",payload,"createdAt") VALUES (gen_random_uuid(),NEW."tenantId",'OFFER_STATE',NEW.id,event_at,jsonb_build_object('hcRequestId',NEW."hcRequestId",'status',NEW.status,'employeeId',NEW."employeeId"),clock_timestamp());
 RETURN NEW;
END $$;
CREATE TRIGGER offer_state AFTER INSERT OR UPDATE OF status,"employeeId" ON "Offer" FOR EACH ROW EXECUTE FUNCTION record_offer_state();

ALTER TABLE "WorkflowTemplateStep" ADD COLUMN "approverOrgLeader" BOOLEAN NOT NULL DEFAULT false;
-- Earlier migrations imposed no target-count CHECK. Preserve any legacy invalid
-- steps for repair while enforcing exactly one target on all future writes.
ALTER TABLE "WorkflowTemplateStep" ADD CONSTRAINT "WorkflowTemplateStep_exactly_one_approver" CHECK (
 ("approverRoleId" IS NOT NULL)::integer + ("approverUserId" IS NOT NULL)::integer + "approverOrgLeader"::integer = 1
) NOT VALID;
INSERT INTO "OrganizationMigrationIssue" (id,"tenantId","resourceId",kind,details)
SELECT gen_random_uuid(),t."tenantId",s.id,'WORKFLOW_APPROVER_REVIEW',jsonb_build_object('templateId',s."templateId",'reason','Legacy workflow step must select exactly one user, role, or organization leader')
FROM "WorkflowTemplateStep" s JOIN "WorkflowTemplate" t ON t.id=s."templateId"
WHERE (s."approverRoleId" IS NOT NULL)::integer + (s."approverUserId" IS NOT NULL)::integer <> 1;
