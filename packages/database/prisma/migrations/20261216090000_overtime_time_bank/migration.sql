-- CreateEnum
CREATE TYPE "OvertimeTreatment" AS ENUM ('PAY', 'BANK');

-- CreateEnum
CREATE TYPE "TimeBankEntryKind" AS ENUM ('CREDIT', 'DEBIT', 'PAYOUT', 'ADJUST');

-- AlterTable
ALTER TABLE "EmployeeTimeProfile" ADD COLUMN     "timeBankAgreementRef" TEXT,
ADD COLUMN     "timeBankMode" TEXT NOT NULL DEFAULT 'NONE';

-- CreateTable
CREATE TABLE "OvertimeDecision" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "workDate" DATE NOT NULL,
    "treatment" "OvertimeTreatment" NOT NULL,
    "authorized" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "decidedByUserId" UUID NOT NULL,
    "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "OvertimeDecision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimeBankEntry" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "workDate" DATE NOT NULL,
    "kind" "TimeBankEntryKind" NOT NULL,
    "minutes" INTEGER NOT NULL,
    "expiresOn" DATE,
    "periodId" UUID,
    "reason" TEXT,
    "createdByUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TimeBankEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OvertimeDecision_tenantId_workDate_idx" ON "OvertimeDecision"("tenantId", "workDate");

-- CreateIndex
CREATE UNIQUE INDEX "OvertimeDecision_tenantId_employeeId_workDate_key" ON "OvertimeDecision"("tenantId", "employeeId", "workDate");

-- CreateIndex
CREATE INDEX "TimeBankEntry_tenantId_employeeId_workDate_idx" ON "TimeBankEntry"("tenantId", "employeeId", "workDate");

-- CreateIndex
CREATE INDEX "TimeBankEntry_tenantId_periodId_idx" ON "TimeBankEntry"("tenantId", "periodId");

-- AddForeignKey
ALTER TABLE "OvertimeDecision" ADD CONSTRAINT "OvertimeDecision_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OvertimeDecision" ADD CONSTRAINT "OvertimeDecision_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeBankEntry" ADD CONSTRAINT "TimeBankEntry_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeBankEntry" ADD CONSTRAINT "TimeBankEntry_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Constraints the Prisma schema cannot express
ALTER TABLE "EmployeeTimeProfile" ADD CONSTRAINT "EmployeeTimeProfile_timeBankMode_check" CHECK ("timeBankMode" IN ('NONE', 'MONTHLY', 'INDIVIDUAL_6M', 'COLLECTIVE_12M'));
ALTER TABLE "TimeBankEntry" ADD CONSTRAINT "TimeBankEntry_minutes_check" CHECK (
  "minutes" <> 0
  AND (("minutes" > 0) = ("expiresOn" IS NOT NULL))
  AND ("kind" <> 'CREDIT' OR "minutes" > 0)
  AND ("kind" NOT IN ('DEBIT', 'PAYOUT') OR "minutes" < 0)
);

-- NSR runs per establishment (MTE FAQ Q41): one REP-P clock per employer CNPJ/CPF.
CREATE UNIQUE INDEX "TimeClock_tenantId_employerDocument_key" ON "TimeClock"("tenantId", "employerDocument") WHERE "employerDocument" IS NOT NULL;

INSERT INTO "Permission" (code, module, description) VALUES
  ('attendance.approve_overtime', 'attendance', 'Decide whether overtime is paid or banked, and manage the time bank')
ON CONFLICT (code) DO NOTHING;

INSERT INTO "RolePermission" ("tenantId", "roleId", "permissionCode")
SELECT r."tenantId", r.id, 'attendance.approve_overtime' FROM "Role" r
WHERE r.code = 'workspace_admin'
ON CONFLICT DO NOTHING;
