-- CreateEnum
CREATE TYPE "PayrollRunStatus" AS ENUM ('DRAFT', 'CALCULATED', 'APPROVED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SalaryType" AS ENUM ('MONTHLY', 'HOURLY');

-- CreateTable
CREATE TABLE "EmployeeCompensation" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "effectiveFrom" DATE NOT NULL,
    "salaryType" "SalaryType" NOT NULL DEFAULT 'MONTHLY',
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'BRL',
    "monthlyHours" INTEGER NOT NULL DEFAULT 220,
    "reason" TEXT,
    "salaryChangeId" UUID,
    "createdByUserId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmployeeCompensation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmployeePayrollProfile" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "irrfDependents" INTEGER NOT NULL DEFAULT 0,
    "salarioFamiliaChildren" INTEGER NOT NULL DEFAULT 0,
    "transportVoucher" BOOLEAN NOT NULL DEFAULT false,
    "transportVoucherCost" DECIMAL(14,2),
    "alimonyPercent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmployeePayrollProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollTaxTable" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "country" VARCHAR(2) NOT NULL DEFAULT 'BR',
    "effectiveFrom" DATE NOT NULL,
    "tables" JSONB NOT NULL,
    "legalReview" TEXT NOT NULL DEFAULT 'PENDING_COUNSEL',
    "note" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayrollTaxTable_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollRun" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "period" TEXT NOT NULL,
    "attendancePeriodId" UUID,
    "status" "PayrollRunStatus" NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "tablesEffectiveFrom" DATE,
    "tablesSource" TEXT,
    "totals" JSONB,
    "batchId" UUID,
    "createdByUserId" UUID NOT NULL,
    "calculatedAt" TIMESTAMP(3),
    "approvedAt" TIMESTAMP(3),
    "approvedByUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayrollRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollRunItem" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "employeeNo" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "gross" DECIMAL(14,2) NOT NULL,
    "deductions" DECIMAL(14,2) NOT NULL,
    "net" DECIMAL(14,2) NOT NULL,
    "inss" DECIMAL(14,2) NOT NULL,
    "irrf" DECIMAL(14,2) NOT NULL,
    "fgts" DECIMAL(14,2) NOT NULL,
    "lines" JSONB NOT NULL,
    "inputs" JSONB NOT NULL,
    "warnings" TEXT[],

    CONSTRAINT "PayrollRunItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EmployeeCompensation_tenantId_effectiveFrom_idx" ON "EmployeeCompensation"("tenantId", "effectiveFrom");

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeCompensation_tenantId_id_key" ON "EmployeeCompensation"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeCompensation_tenantId_employeeId_effectiveFrom_key" ON "EmployeeCompensation"("tenantId", "employeeId", "effectiveFrom");

-- CreateIndex
CREATE UNIQUE INDEX "EmployeePayrollProfile_tenantId_id_key" ON "EmployeePayrollProfile"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "EmployeePayrollProfile_tenantId_employeeId_key" ON "EmployeePayrollProfile"("tenantId", "employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollTaxTable_tenantId_id_key" ON "PayrollTaxTable"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollTaxTable_tenantId_country_effectiveFrom_key" ON "PayrollTaxTable"("tenantId", "country", "effectiveFrom");

-- CreateIndex
CREATE INDEX "PayrollRun_tenantId_period_idx" ON "PayrollRun"("tenantId", "period");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollRun_tenantId_id_key" ON "PayrollRun"("tenantId", "id");

-- CreateIndex
CREATE INDEX "PayrollRunItem_tenantId_runId_employeeNo_idx" ON "PayrollRunItem"("tenantId", "runId", "employeeNo");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollRunItem_tenantId_id_key" ON "PayrollRunItem"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollRunItem_runId_employeeId_key" ON "PayrollRunItem"("runId", "employeeId");

-- AddForeignKey
ALTER TABLE "EmployeeCompensation" ADD CONSTRAINT "EmployeeCompensation_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeCompensation" ADD CONSTRAINT "EmployeeCompensation_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeePayrollProfile" ADD CONSTRAINT "EmployeePayrollProfile_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeePayrollProfile" ADD CONSTRAINT "EmployeePayrollProfile_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollTaxTable" ADD CONSTRAINT "PayrollTaxTable_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollRun" ADD CONSTRAINT "PayrollRun_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollRun" ADD CONSTRAINT "PayrollRun_tenantId_batchId_fkey" FOREIGN KEY ("tenantId", "batchId") REFERENCES "PayrollBatch"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollRunItem" ADD CONSTRAINT "PayrollRunItem_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollRunItem" ADD CONSTRAINT "PayrollRunItem_tenantId_runId_fkey" FOREIGN KEY ("tenantId", "runId") REFERENCES "PayrollRun"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollRunItem" ADD CONSTRAINT "PayrollRunItem_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Data integrity beyond Prisma's model
ALTER TABLE "EmployeeCompensation" ADD CONSTRAINT "EmployeeCompensation_amount_check" CHECK ("amount" > 0);
ALTER TABLE "EmployeeCompensation" ADD CONSTRAINT "EmployeeCompensation_monthlyHours_check" CHECK ("monthlyHours" BETWEEN 1 AND 300);
ALTER TABLE "EmployeeCompensation" ADD CONSTRAINT "EmployeeCompensation_currency_check" CHECK ("currency" ~ '^[A-Z]{3}$');
ALTER TABLE "EmployeeCompensation" ADD CONSTRAINT "EmployeeCompensation_createdBy_fkey" FOREIGN KEY ("tenantId", "createdByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EmployeeCompensation" ADD CONSTRAINT "EmployeeCompensation_salaryChange_fkey" FOREIGN KEY ("tenantId", "salaryChangeId") REFERENCES "SalaryChange"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EmployeePayrollProfile" ADD CONSTRAINT "EmployeePayrollProfile_counts_check" CHECK ("irrfDependents" BETWEEN 0 AND 30 AND "salarioFamiliaChildren" BETWEEN 0 AND 30);
ALTER TABLE "EmployeePayrollProfile" ADD CONSTRAINT "EmployeePayrollProfile_alimony_check" CHECK ("alimonyPercent" >= 0 AND "alimonyPercent" <= 100);
ALTER TABLE "EmployeePayrollProfile" ADD CONSTRAINT "EmployeePayrollProfile_voucher_check" CHECK ("transportVoucherCost" IS NULL OR "transportVoucherCost" >= 0);
ALTER TABLE "PayrollTaxTable" ADD CONSTRAINT "PayrollTaxTable_legalReview_check" CHECK ("legalReview" IN ('PENDING_COUNSEL', 'CONFIRMED'));
ALTER TABLE "PayrollRun" ADD CONSTRAINT "PayrollRun_period_check" CHECK ("period" ~ '^\d{4}-(0[1-9]|1[0-2])$');
ALTER TABLE "PayrollRun" ADD CONSTRAINT "PayrollRun_createdBy_fkey" FOREIGN KEY ("tenantId", "createdByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollRun" ADD CONSTRAINT "PayrollRun_approvedBy_fkey" FOREIGN KEY ("tenantId", "approvedByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollRun" ADD CONSTRAINT "PayrollRun_attendancePeriod_fkey" FOREIGN KEY ("tenantId", "attendancePeriodId") REFERENCES "AttendancePeriod"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollRun" ADD CONSTRAINT "PayrollRun_approved_check" CHECK ("status" <> 'APPROVED' OR ("batchId" IS NOT NULL AND "approvedAt" IS NOT NULL));
-- One live run per month; cancelled runs stay as history.
CREATE UNIQUE INDEX "PayrollRun_one_live_per_period" ON "PayrollRun"("tenantId", "period") WHERE "status" <> 'CANCELLED';