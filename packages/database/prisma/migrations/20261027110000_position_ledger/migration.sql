ALTER TYPE "EmployeeStatus" ADD VALUE 'CANCELLED';

-- CreateEnum
CREATE TYPE "ReportingType" AS ENUM ('SOLID', 'DOTTED', 'PROJECT');

-- CreateEnum
CREATE TYPE "ReportingOverrideMode" AS ENUM ('ADD', 'REPLACE');

-- CreateEnum
CREATE TYPE "ReservationStatus" AS ENUM ('RESERVED', 'CONVERTED', 'RELEASED');

ALTER TABLE "Offer" ADD COLUMN "workloadFte" DECIMAL(8,3) NOT NULL DEFAULT 1;
ALTER TABLE "Offer" ADD CONSTRAINT "offer_workload" CHECK ("workloadFte">0 AND "workloadFte"<=1);

-- AlterTable
ALTER TABLE "EmploymentAssignment" ADD COLUMN     "hcUnits" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "workloadFte" DECIMAL(8,3) NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "JobVersion" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "jobId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "validFrom" TIMESTAMPTZ(3) NOT NULL,
    "validTo" TIMESTAMPTZ(3),
    "reason" TEXT NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JobVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PositionVersion" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "positionId" UUID NOT NULL,
    "jobId" UUID,
    "orgUnitId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "allowMultipleHolders" BOOLEAN NOT NULL DEFAULT false,
    "validFrom" TIMESTAMPTZ(3) NOT NULL,
    "validTo" TIMESTAMPTZ(3),
    "reason" TEXT NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PositionVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PositionCapacity" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "positionId" UUID NOT NULL,
    "approvedHc" INTEGER NOT NULL,
    "approvedFte" DECIMAL(10,3) NOT NULL,
    "validFrom" TIMESTAMPTZ(3) NOT NULL,
    "validTo" TIMESTAMPTZ(3),
    "reason" TEXT NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PositionCapacity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PositionReportingRelation" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "sourcePositionId" UUID NOT NULL,
    "targetPositionId" UUID NOT NULL,
    "type" "ReportingType" NOT NULL,
    "contextLabel" TEXT,
    "validFrom" TIMESTAMPTZ(3) NOT NULL,
    "validTo" TIMESTAMPTZ(3),
    "cancelledAt" TIMESTAMP(3),
    "reason" TEXT NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PositionReportingRelation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssignmentReportingOverride" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "sourceAssignmentId" UUID NOT NULL,
    "targetPositionId" UUID NOT NULL,
    "type" "ReportingType" NOT NULL,
    "mode" "ReportingOverrideMode" NOT NULL,
    "contextLabel" TEXT,
    "validFrom" TIMESTAMPTZ(3) NOT NULL,
    "validTo" TIMESTAMPTZ(3),
    "cancelledAt" TIMESTAMP(3),
    "reason" TEXT NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssignmentReportingOverride_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PositionReservation" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "positionId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "offerId" UUID,
    "convertedAssignmentId" UUID,
    "plannedAssignmentId" UUID,
    "reservedHc" INTEGER NOT NULL DEFAULT 1,
    "reservedFte" DECIMAL(8,3) NOT NULL DEFAULT 1,
    "status" "ReservationStatus" NOT NULL DEFAULT 'RESERVED',
    "validFrom" TIMESTAMPTZ(3) NOT NULL,
    "validTo" TIMESTAMPTZ(3),
    "endedAt" TIMESTAMPTZ(3),
    "reason" TEXT NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PositionReservation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "JobVersion_tenantId_jobId_validFrom_idx" ON "JobVersion"("tenantId", "jobId", "validFrom");

-- CreateIndex
CREATE INDEX "PositionVersion_tenantId_positionId_validFrom_idx" ON "PositionVersion"("tenantId", "positionId", "validFrom");

-- CreateIndex
CREATE INDEX "PositionCapacity_tenantId_positionId_validFrom_idx" ON "PositionCapacity"("tenantId", "positionId", "validFrom");

-- CreateIndex
CREATE INDEX "PositionReportingRelation_tenantId_sourcePositionId_validFr_idx" ON "PositionReportingRelation"("tenantId", "sourcePositionId", "validFrom");

-- CreateIndex
CREATE INDEX "AssignmentReportingOverride_tenantId_sourceAssignmentId_val_idx" ON "AssignmentReportingOverride"("tenantId", "sourceAssignmentId", "validFrom");

-- CreateIndex
CREATE UNIQUE INDEX "PositionReservation_offerId_key" ON "PositionReservation"("offerId");

-- CreateIndex
CREATE INDEX "PositionReservation_tenantId_positionId_status_validFrom_idx" ON "PositionReservation"("tenantId", "positionId", "status", "validFrom");

-- CreateIndex
CREATE INDEX "PositionReservation_tenantId_employeeId_status_idx" ON "PositionReservation"("tenantId", "employeeId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "EmploymentAssignment_tenantId_id_key" ON "EmploymentAssignment"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Offer_tenantId_id_key" ON "Offer"("tenantId", "id");

-- AddForeignKey
ALTER TABLE "JobVersion" ADD CONSTRAINT "JobVersion_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobVersion" ADD CONSTRAINT "JobVersion_tenantId_jobId_fkey" FOREIGN KEY ("tenantId", "jobId") REFERENCES "Job"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PositionVersion" ADD CONSTRAINT "PositionVersion_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PositionVersion" ADD CONSTRAINT "PositionVersion_tenantId_positionId_fkey" FOREIGN KEY ("tenantId", "positionId") REFERENCES "Position"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PositionVersion" ADD CONSTRAINT "PositionVersion_tenantId_jobId_fkey" FOREIGN KEY ("tenantId", "jobId") REFERENCES "Job"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PositionVersion" ADD CONSTRAINT "PositionVersion_tenantId_orgUnitId_fkey" FOREIGN KEY ("tenantId", "orgUnitId") REFERENCES "OrgUnit"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PositionCapacity" ADD CONSTRAINT "PositionCapacity_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PositionCapacity" ADD CONSTRAINT "PositionCapacity_tenantId_positionId_fkey" FOREIGN KEY ("tenantId", "positionId") REFERENCES "Position"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PositionReportingRelation" ADD CONSTRAINT "PositionReportingRelation_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PositionReportingRelation" ADD CONSTRAINT "PositionReportingRelation_tenantId_sourcePositionId_fkey" FOREIGN KEY ("tenantId", "sourcePositionId") REFERENCES "Position"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PositionReportingRelation" ADD CONSTRAINT "PositionReportingRelation_tenantId_targetPositionId_fkey" FOREIGN KEY ("tenantId", "targetPositionId") REFERENCES "Position"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssignmentReportingOverride" ADD CONSTRAINT "AssignmentReportingOverride_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssignmentReportingOverride" ADD CONSTRAINT "AssignmentReportingOverride_tenantId_sourceAssignmentId_fkey" FOREIGN KEY ("tenantId", "sourceAssignmentId") REFERENCES "EmploymentAssignment"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssignmentReportingOverride" ADD CONSTRAINT "AssignmentReportingOverride_tenantId_targetPositionId_fkey" FOREIGN KEY ("tenantId", "targetPositionId") REFERENCES "Position"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PositionReservation" ADD CONSTRAINT "PositionReservation_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PositionReservation" ADD CONSTRAINT "PositionReservation_tenantId_positionId_fkey" FOREIGN KEY ("tenantId", "positionId") REFERENCES "Position"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PositionReservation" ADD CONSTRAINT "PositionReservation_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PositionReservation" ADD CONSTRAINT "PositionReservation_tenantId_offerId_fkey" FOREIGN KEY ("tenantId", "offerId") REFERENCES "Offer"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
CREATE UNIQUE INDEX "assignment_reservation_context_key" ON "EmploymentAssignment"("tenantId",id,"employeeId","positionId");
ALTER TABLE "PositionReservation" ADD CONSTRAINT "PositionReservation_tenantId_convertedAssignmentId_fkey" FOREIGN KEY ("tenantId", "convertedAssignmentId", "employeeId", "positionId") REFERENCES "EmploymentAssignment"("tenantId", "id", "employeeId", "positionId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Preserve existing identities. Baselines start at migration time, never invent history.
DO $baseline$
BEGIN
INSERT INTO "JobVersion" (id,"tenantId","jobId",title,description,active,"validFrom",reason)
SELECT gen_random_uuid(),"tenantId",id,title,description,active,CURRENT_TIMESTAMP,'Migration baseline' FROM "Job";
INSERT INTO "PositionVersion" (id,"tenantId","positionId","jobId","orgUnitId",title,active,"allowMultipleHolders","validFrom",reason)
SELECT gen_random_uuid(),"tenantId",id,"jobId","orgUnitId",title,active,"maxOccupants">1,CURRENT_TIMESTAMP,'Migration baseline' FROM "Position";
INSERT INTO "PositionCapacity" (id,"tenantId","positionId","approvedHc","approvedFte","validFrom",reason)
SELECT gen_random_uuid(),"tenantId",id,"maxOccupants","maxOccupants",CURRENT_TIMESTAMP,'Migration baseline' FROM "Position";
UPDATE "EmploymentAssignment" SET "hcUnits"=0 WHERE kind='SECONDARY';
INSERT INTO "EmploymentAssignment" (id,"tenantId","employeeId","positionId",kind,"validFrom",reason)
SELECT gen_random_uuid(),e."tenantId",e.id,e."positionId",'PRIMARY',CURRENT_TIMESTAMP,'Migration baseline for untracked primary'
FROM "Employee" e WHERE e.status<>'SEPARATED'
AND NOT EXISTS (SELECT 1 FROM "EmploymentAssignment" a WHERE a."tenantId"=e."tenantId" AND a."employeeId"=e.id AND a.kind='PRIMARY' AND a."cancelledAt" IS NULL AND (a."validTo" IS NULL OR a."validTo">CURRENT_TIMESTAMP));
INSERT INTO "PositionReservation" (id,"tenantId","positionId","employeeId","offerId","validFrom",reason)
SELECT gen_random_uuid(),e."tenantId",e."positionId",e.id,
  (SELECT o.id FROM "Offer" o WHERE o."tenantId"=e."tenantId" AND o."employeeId"=e.id AND o.status='ACCEPTED' ORDER BY o."acceptedAt" DESC NULLS LAST LIMIT 1),
  GREATEST(CURRENT_TIMESTAMP,COALESCE(e."hireDate"::timestamptz,CURRENT_TIMESTAMP)), 'Migration baseline for pre-onboarding'
FROM "Employee" e WHERE e.status='PRE_ONBOARDING';

END $baseline$;

ALTER TABLE "Position" DROP CONSTRAINT "position_positive_capacity";
ALTER TABLE "Position" ADD CONSTRAINT "position_nonnegative_capacity" CHECK ("maxOccupants">=0);
ALTER TABLE "EmploymentAssignment" ADD CONSTRAINT "assignment_workload" CHECK ("workloadFte">0 AND "workloadFte"<=1 AND "hcUnits" IN (0,1));
ALTER TABLE "PositionCapacity" ADD CONSTRAINT "capacity_nonnegative" CHECK ("approvedHc">=0 AND "approvedFte">=0);
ALTER TABLE "PositionReservation" ADD CONSTRAINT "reservation_load" CHECK ("reservedHc" IN (0,1) AND "reservedFte">0 AND "reservedFte"<=1);
ALTER TABLE "PositionReservation" ADD CONSTRAINT "reservation_termination" CHECK ((status='RESERVED' AND "endedAt" IS NULL AND "convertedAssignmentId" IS NULL) OR (status='CONVERTED' AND "endedAt" IS NOT NULL AND "convertedAssignmentId" IS NOT NULL) OR (status='RELEASED' AND "endedAt" IS NOT NULL AND "convertedAssignmentId" IS NULL));

DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['JobVersion','PositionVersion','PositionCapacity','PositionReportingRelation','AssignmentReportingOverride','PositionReservation'] LOOP
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I CHECK ("validTo" IS NULL OR "validTo">"validFrom")',table_name,table_name || '_valid_period');
  END LOOP;
END $$;
ALTER TABLE "JobVersion" ADD CONSTRAINT "job_version_no_overlap" EXCLUDE USING gist ("tenantId" WITH =,"jobId" WITH =,tstzrange("validFrom","validTo",'[)') WITH &&);
ALTER TABLE "PositionVersion" ADD CONSTRAINT "position_version_no_overlap" EXCLUDE USING gist ("tenantId" WITH =,"positionId" WITH =,tstzrange("validFrom","validTo",'[)') WITH &&);
ALTER TABLE "PositionCapacity" ADD CONSTRAINT "position_capacity_no_overlap" EXCLUDE USING gist ("tenantId" WITH =,"positionId" WITH =,tstzrange("validFrom","validTo",'[)') WITH &&);
ALTER TABLE "PositionReportingRelation" ADD CONSTRAINT "reporting_not_self" CHECK ("sourcePositionId"<>"targetPositionId");
ALTER TABLE "PositionReportingRelation" ADD CONSTRAINT "reporting_single_solid" EXCLUDE USING gist ("tenantId" WITH =,"sourcePositionId" WITH =,tstzrange("validFrom","validTo",'[)') WITH &&) WHERE (type='SOLID' AND "cancelledAt" IS NULL);
ALTER TABLE "PositionReportingRelation" ADD CONSTRAINT "reporting_not_duplicate" EXCLUDE USING gist ("tenantId" WITH =,"sourcePositionId" WITH =,"targetPositionId" WITH =,type WITH =,tstzrange("validFrom","validTo",'[)') WITH &&) WHERE ("cancelledAt" IS NULL);
ALTER TABLE "AssignmentReportingOverride" ADD CONSTRAINT "override_solid_replaces" CHECK (type<>'SOLID' OR mode='REPLACE');
ALTER TABLE "AssignmentReportingOverride" ADD CONSTRAINT "override_single_replacement" EXCLUDE USING gist ("tenantId" WITH =,"sourceAssignmentId" WITH =,type WITH =,tstzrange("validFrom","validTo",'[)') WITH &&) WHERE (mode='REPLACE' AND "cancelledAt" IS NULL);
ALTER TABLE "AssignmentReportingOverride" ADD CONSTRAINT "override_not_duplicate" EXCLUDE USING gist ("tenantId" WITH =,"sourceAssignmentId" WITH =,"targetPositionId" WITH =,type WITH =,tstzrange("validFrom","validTo",'[)') WITH &&) WHERE ("cancelledAt" IS NULL);
ALTER TABLE "PositionReservation" ADD CONSTRAINT "reservation_one_period_employee_position" EXCLUDE USING gist ("tenantId" WITH =,"employeeId" WITH =,"positionId" WITH =,tstzrange("validFrom","validTo",'[)') WITH &&) WHERE (status='RESERVED');

CREATE UNIQUE INDEX "PositionReservation_plannedAssignmentId_key" ON "PositionReservation"("plannedAssignmentId");
ALTER TABLE "PositionReservation" ADD CONSTRAINT "reservation_planned_assignment_fkey" FOREIGN KEY ("tenantId","plannedAssignmentId","employeeId","positionId") REFERENCES "EmploymentAssignment"("tenantId",id,"employeeId","positionId") ON DELETE RESTRICT ON UPDATE CASCADE;
UPDATE "PositionReservation" r SET "plannedAssignmentId"=(SELECT a.id FROM "EmploymentAssignment" a WHERE a."tenantId"=r."tenantId" AND a."employeeId"=r."employeeId" AND a."positionId"=r."positionId" AND a.kind='PRIMARY' AND a."cancelledAt" IS NULL AND (a."validTo" IS NULL OR a."validTo">CURRENT_TIMESTAMP) ORDER BY a."validFrom" LIMIT 1);

-- Secondary staffing never inherits management templates unless explicitly enabled.
ALTER TABLE "PositionRoleMapping" ADD COLUMN "assignmentKinds" "AssignmentKind"[] NOT NULL DEFAULT ARRAY['PRIMARY']::"AssignmentKind"[];
ALTER TABLE "PositionRoleMapping" ADD CONSTRAINT "position_mapping_kinds" CHECK (cardinality("assignmentKinds") BETWEEN 1 AND 2 AND array_position("assignmentKinds",NULL) IS NULL);
