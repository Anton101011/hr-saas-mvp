-- CreateEnum
CREATE TYPE "TimeMarkSource" AS ENUM ('MOBILE', 'WEB', 'KIOSK', 'IMPORT', 'ADJUSTMENT');

-- CreateEnum
CREATE TYPE "TimeMarkStatus" AS ENUM ('VALID', 'DISREGARDED');

-- CreateEnum
CREATE TYPE "RosterDayType" AS ENUM ('WORK', 'REST', 'DSR', 'HOLIDAY', 'COMPENSATION');

-- CreateEnum
CREATE TYPE "AttendancePeriodStatus" AS ENUM ('OPEN', 'REVIEW', 'CLOSED', 'EXPORTED');

-- CreateEnum
CREATE TYPE "AttendanceDayStatus" AS ENUM ('NORMAL', 'IRREGULAR', 'ABSENT', 'MISSING_MARK', 'REST', 'HOLIDAY', 'LEAVE', 'UNSCHEDULED');

-- CreateTable
CREATE TABLE "TimeClock" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "employerDocument" TEXT,
    "employerName" TEXT,
    "inpiRegistration" TEXT,
    "timeZone" TEXT NOT NULL,
    "lastNsr" INTEGER NOT NULL DEFAULT 0,
    "lastHash" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TimeClock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AttendanceSite" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "orgUnitId" UUID,
    "latitude" DECIMAL(9,6) NOT NULL,
    "longitude" DECIMAL(9,6) NOT NULL,
    "radiusMeters" INTEGER NOT NULL DEFAULT 150,
    "timeZone" TEXT NOT NULL,
    "countryCode" TEXT NOT NULL DEFAULT 'BR',
    "stateCode" TEXT NOT NULL DEFAULT '',
    "cityCode" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AttendanceSite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShiftDefinition" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    "breakMinutes" INTEGER NOT NULL DEFAULT 60,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShiftDefinition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmployeeTimeProfile" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "documentNumber" TEXT,
    "timeClockId" UUID,
    "siteId" UUID,
    "defaultShiftId" UUID,
    "ruleSetCode" TEXT NOT NULL DEFAULT 'BR-CLT',
    "workPattern" TEXT NOT NULL DEFAULT '6x1',
    "weeklyContractMinutes" INTEGER NOT NULL DEFAULT 2640,
    "geofenceMode" TEXT NOT NULL DEFAULT 'WARN',
    "fieldWork" BOOLEAN NOT NULL DEFAULT false,
    "allowOffline" BOOLEAN NOT NULL DEFAULT true,
    "motorcycleCourier" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmployeeTimeProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RosterDay" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "workDate" DATE NOT NULL,
    "dayType" "RosterDayType" NOT NULL,
    "shiftId" UUID,
    "source" TEXT NOT NULL DEFAULT 'MANUAL',
    "note" TEXT,
    "updatedByUserId" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RosterDay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimeMark" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "timeClockId" UUID NOT NULL,
    "nsr" INTEGER NOT NULL,
    "markedAt" TIMESTAMP(3) NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "timeZone" TEXT NOT NULL,
    "source" "TimeMarkSource" NOT NULL,
    "online" BOOLEAN NOT NULL DEFAULT true,
    "latitude" DECIMAL(9,6),
    "longitude" DECIMAL(9,6),
    "accuracyMeters" INTEGER,
    "siteId" UUID,
    "distanceMeters" INTEGER,
    "withinFence" BOOLEAN,
    "deviceId" TEXT,
    "warnings" TEXT[],
    "idempotencyKey" TEXT NOT NULL,
    "prevHash" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "status" "TimeMarkStatus" NOT NULL DEFAULT 'VALID',
    "reason" TEXT,
    "createdByUserId" UUID,
    "disregardReason" TEXT,
    "disregardedByUserId" UUID,
    "disregardedAt" TIMESTAMP(3),

    CONSTRAINT "TimeMark_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AttendancePeriod" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "status" "AttendancePeriodStatus" NOT NULL DEFAULT 'OPEN',
    "version" INTEGER NOT NULL DEFAULT 1,
    "closedAt" TIMESTAMP(3),
    "closedByUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AttendancePeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AttendanceDay" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "workDate" DATE NOT NULL,
    "dayType" "RosterDayType",
    "shiftId" UUID,
    "status" "AttendanceDayStatus" NOT NULL,
    "scheduledMinutes" INTEGER NOT NULL DEFAULT 0,
    "workedMinutes" INTEGER NOT NULL DEFAULT 0,
    "breakMinutes" INTEGER NOT NULL DEFAULT 0,
    "nightMinutes" INTEGER NOT NULL DEFAULT 0,
    "nightReducedMinutes" INTEGER NOT NULL DEFAULT 0,
    "lateMinutes" INTEGER NOT NULL DEFAULT 0,
    "earlyLeaveMinutes" INTEGER NOT NULL DEFAULT 0,
    "overtimeMinutes" INTEGER NOT NULL DEFAULT 0,
    "absenceMinutes" INTEGER NOT NULL DEFAULT 0,
    "restDayWorkMinutes" INTEGER NOT NULL DEFAULT 0,
    "interjornadaDeficitMinutes" INTEGER NOT NULL DEFAULT 0,
    "suppressedBreakMinutes" INTEGER NOT NULL DEFAULT 0,
    "markCount" INTEGER NOT NULL DEFAULT 0,
    "firstMarkAt" TIMESTAMP(3),
    "lastMarkAt" TIMESTAMP(3),
    "violations" JSONB NOT NULL DEFAULT '[]',
    "locked" BOOLEAN NOT NULL DEFAULT false,
    "computedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AttendanceDay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PublicHoliday" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "countryCode" TEXT NOT NULL DEFAULT 'BR',
    "stateCode" TEXT NOT NULL DEFAULT '',
    "cityCode" TEXT NOT NULL DEFAULT '',
    "date" DATE NOT NULL,
    "name" TEXT NOT NULL,
    "optional" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PublicHoliday_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AttendanceRuleSet" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "countryCode" TEXT NOT NULL DEFAULT 'BR',
    "effectiveFrom" DATE NOT NULL,
    "params" JSONB NOT NULL,
    "legalReview" TEXT NOT NULL DEFAULT 'PENDING_COUNSEL',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AttendanceRuleSet_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TimeClock_tenantId_id_key" ON "TimeClock"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "TimeClock_tenantId_code_key" ON "TimeClock"("tenantId", "code");

-- CreateIndex
CREATE INDEX "AttendanceSite_tenantId_orgUnitId_idx" ON "AttendanceSite"("tenantId", "orgUnitId");

-- CreateIndex
CREATE UNIQUE INDEX "AttendanceSite_tenantId_id_key" ON "AttendanceSite"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "AttendanceSite_tenantId_code_key" ON "AttendanceSite"("tenantId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "ShiftDefinition_tenantId_id_key" ON "ShiftDefinition"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ShiftDefinition_tenantId_code_key" ON "ShiftDefinition"("tenantId", "code");

-- CreateIndex
CREATE INDEX "EmployeeTimeProfile_tenantId_siteId_idx" ON "EmployeeTimeProfile"("tenantId", "siteId");

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeTimeProfile_tenantId_employeeId_key" ON "EmployeeTimeProfile"("tenantId", "employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeTimeProfile_tenantId_id_key" ON "EmployeeTimeProfile"("tenantId", "id");

-- CreateIndex
CREATE INDEX "RosterDay_tenantId_workDate_idx" ON "RosterDay"("tenantId", "workDate");

-- CreateIndex
CREATE UNIQUE INDEX "RosterDay_tenantId_employeeId_workDate_key" ON "RosterDay"("tenantId", "employeeId", "workDate");

-- CreateIndex
CREATE INDEX "TimeMark_tenantId_employeeId_markedAt_idx" ON "TimeMark"("tenantId", "employeeId", "markedAt");

-- CreateIndex
CREATE INDEX "TimeMark_tenantId_markedAt_idx" ON "TimeMark"("tenantId", "markedAt");

-- CreateIndex
CREATE UNIQUE INDEX "TimeMark_tenantId_id_key" ON "TimeMark"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "TimeMark_tenantId_timeClockId_nsr_key" ON "TimeMark"("tenantId", "timeClockId", "nsr");

-- CreateIndex
CREATE UNIQUE INDEX "TimeMark_tenantId_employeeId_idempotencyKey_key" ON "TimeMark"("tenantId", "employeeId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "AttendancePeriod_tenantId_startDate_idx" ON "AttendancePeriod"("tenantId", "startDate");

-- CreateIndex
CREATE UNIQUE INDEX "AttendancePeriod_tenantId_id_key" ON "AttendancePeriod"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "AttendancePeriod_tenantId_code_key" ON "AttendancePeriod"("tenantId", "code");

-- CreateIndex
CREATE INDEX "AttendanceDay_tenantId_workDate_status_idx" ON "AttendanceDay"("tenantId", "workDate", "status");

-- CreateIndex
CREATE UNIQUE INDEX "AttendanceDay_tenantId_employeeId_workDate_key" ON "AttendanceDay"("tenantId", "employeeId", "workDate");

-- CreateIndex
CREATE INDEX "PublicHoliday_tenantId_date_idx" ON "PublicHoliday"("tenantId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "PublicHoliday_tenantId_countryCode_stateCode_cityCode_date_key" ON "PublicHoliday"("tenantId", "countryCode", "stateCode", "cityCode", "date");

-- CreateIndex
CREATE UNIQUE INDEX "AttendanceRuleSet_tenantId_id_key" ON "AttendanceRuleSet"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "AttendanceRuleSet_tenantId_code_effectiveFrom_key" ON "AttendanceRuleSet"("tenantId", "code", "effectiveFrom");

-- AddForeignKey
ALTER TABLE "TimeClock" ADD CONSTRAINT "TimeClock_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceSite" ADD CONSTRAINT "AttendanceSite_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShiftDefinition" ADD CONSTRAINT "ShiftDefinition_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeTimeProfile" ADD CONSTRAINT "EmployeeTimeProfile_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeTimeProfile" ADD CONSTRAINT "EmployeeTimeProfile_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeTimeProfile" ADD CONSTRAINT "EmployeeTimeProfile_tenantId_timeClockId_fkey" FOREIGN KEY ("tenantId", "timeClockId") REFERENCES "TimeClock"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeTimeProfile" ADD CONSTRAINT "EmployeeTimeProfile_tenantId_siteId_fkey" FOREIGN KEY ("tenantId", "siteId") REFERENCES "AttendanceSite"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeTimeProfile" ADD CONSTRAINT "EmployeeTimeProfile_tenantId_defaultShiftId_fkey" FOREIGN KEY ("tenantId", "defaultShiftId") REFERENCES "ShiftDefinition"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RosterDay" ADD CONSTRAINT "RosterDay_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RosterDay" ADD CONSTRAINT "RosterDay_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RosterDay" ADD CONSTRAINT "RosterDay_tenantId_shiftId_fkey" FOREIGN KEY ("tenantId", "shiftId") REFERENCES "ShiftDefinition"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeMark" ADD CONSTRAINT "TimeMark_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeMark" ADD CONSTRAINT "TimeMark_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeMark" ADD CONSTRAINT "TimeMark_tenantId_timeClockId_fkey" FOREIGN KEY ("tenantId", "timeClockId") REFERENCES "TimeClock"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeMark" ADD CONSTRAINT "TimeMark_tenantId_siteId_fkey" FOREIGN KEY ("tenantId", "siteId") REFERENCES "AttendanceSite"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendancePeriod" ADD CONSTRAINT "AttendancePeriod_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceDay" ADD CONSTRAINT "AttendanceDay_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceDay" ADD CONSTRAINT "AttendanceDay_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublicHoliday" ADD CONSTRAINT "PublicHoliday_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceRuleSet" ADD CONSTRAINT "AttendanceRuleSet_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Portaria MTP 671/2021: original marks must never be deleted or altered.
-- Only the treatment columns (status/disregard*) may change.
CREATE OR REPLACE FUNCTION "TimeMark_protect_original"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'TimeMark rows are append-only';
  END IF;
  IF NEW."tenantId" IS DISTINCT FROM OLD."tenantId" OR NEW."employeeId" IS DISTINCT FROM OLD."employeeId"
    OR NEW."timeClockId" IS DISTINCT FROM OLD."timeClockId" OR NEW."nsr" IS DISTINCT FROM OLD."nsr"
    OR NEW."markedAt" IS DISTINCT FROM OLD."markedAt" OR NEW."recordedAt" IS DISTINCT FROM OLD."recordedAt"
    OR NEW."source" IS DISTINCT FROM OLD."source" OR NEW."hash" IS DISTINCT FROM OLD."hash"
    OR NEW."prevHash" IS DISTINCT FROM OLD."prevHash" OR NEW."latitude" IS DISTINCT FROM OLD."latitude"
    OR NEW."longitude" IS DISTINCT FROM OLD."longitude" OR NEW."timeZone" IS DISTINCT FROM OLD."timeZone" THEN
    RAISE EXCEPTION 'Original TimeMark facts are immutable';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "TimeMark_protect_original"
BEFORE UPDATE OR DELETE ON "TimeMark"
FOR EACH ROW EXECUTE FUNCTION "TimeMark_protect_original"();

ALTER TABLE "TimeClock" ADD CONSTRAINT "TimeClock_lastNsr_range" CHECK ("lastNsr" >= 0 AND "lastNsr" <= 999999999);
ALTER TABLE "AttendanceSite" ADD CONSTRAINT "AttendanceSite_radius_range" CHECK ("radiusMeters" BETWEEN 10 AND 5000);
ALTER TABLE "AttendancePeriod" ADD CONSTRAINT "AttendancePeriod_dates" CHECK ("endDate" >= "startDate");

INSERT INTO "Permission" (code, module, description) VALUES
  ('attendance.manage', 'attendance', 'Configure time clocks, sites, shifts, rosters, holidays and rules'),
  ('attendance.adjust', 'attendance', 'Add or disregard time marks with justification'),
  ('attendance.close_period', 'attendance', 'Compute, close and reopen attendance periods'),
  ('attendance.export', 'attendance', 'Export legal files (AFD) and period summaries')
ON CONFLICT (code) DO NOTHING;

INSERT INTO "RolePermission" ("tenantId", "roleId", "permissionCode")
SELECT r."tenantId", r.id, p.code FROM "Role" r
CROSS JOIN (VALUES ('attendance.manage'), ('attendance.adjust'), ('attendance.close_period'), ('attendance.export')) AS p(code)
WHERE r.code = 'workspace_admin'
ON CONFLICT DO NOTHING;
