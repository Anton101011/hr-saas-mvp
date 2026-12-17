-- CreateEnum
CREATE TYPE "BrTerminationType" AS ENUM ('SEM_JUSTA_CAUSA', 'PEDIDO_DEMISSAO', 'JUSTA_CAUSA', 'ACORDO', 'FIM_CONTRATO');

-- CreateEnum
CREATE TYPE "BrNoticeType" AS ENUM ('INDEMNIFIED', 'WORKED', 'WAIVED', 'NOT_FULFILLED', 'NONE');

-- CreateTable
CREATE TABLE "PayrollTermination" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "type" "BrTerminationType" NOT NULL,
    "notice" "BrNoticeType" NOT NULL,
    "lastDay" DATE NOT NULL,
    "noticeDays" INTEGER NOT NULL,
    "indemnifiedDays" INTEGER NOT NULL,
    "projectedEnd" DATE NOT NULL,
    "paymentDeadline" DATE NOT NULL,
    "unjustifiedAbsences" INTEGER NOT NULL DEFAULT 0,
    "fgtsBalance" DECIMAL(14,2) NOT NULL,
    "fgtsFine" DECIMAL(14,2) NOT NULL,
    "reason" TEXT,
    "status" "PayrollRunStatus" NOT NULL DEFAULT 'CALCULATED',
    "version" INTEGER NOT NULL DEFAULT 1,
    "gross" DECIMAL(14,2) NOT NULL,
    "deductions" DECIMAL(14,2) NOT NULL,
    "net" DECIMAL(14,2) NOT NULL,
    "inss" DECIMAL(14,2) NOT NULL,
    "irrf" DECIMAL(14,2) NOT NULL,
    "fgts" DECIMAL(14,2) NOT NULL,
    "lines" JSONB NOT NULL,
    "inputs" JSONB NOT NULL,
    "warnings" TEXT[],
    "batchId" UUID,
    "createdByUserId" UUID NOT NULL,
    "approvedByUserId" UUID,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayrollTermination_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PayrollTermination_tenantId_employeeId_idx" ON "PayrollTermination"("tenantId", "employeeId");

-- CreateIndex
CREATE INDEX "PayrollTermination_tenantId_lastDay_idx" ON "PayrollTermination"("tenantId", "lastDay");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollTermination_tenantId_id_key" ON "PayrollTermination"("tenantId", "id");

-- AddForeignKey
ALTER TABLE "PayrollTermination" ADD CONSTRAINT "PayrollTermination_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollTermination" ADD CONSTRAINT "PayrollTermination_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollTermination" ADD CONSTRAINT "PayrollTermination_tenantId_batchId_fkey" FOREIGN KEY ("tenantId", "batchId") REFERENCES "PayrollBatch"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- Data integrity beyond Prisma's model
ALTER TABLE "PayrollTermination" ADD CONSTRAINT "PayrollTermination_days_check" CHECK ("noticeDays" BETWEEN 0 AND 90 AND "indemnifiedDays" BETWEEN 0 AND "noticeDays" AND "unjustifiedAbsences" >= 0 AND "fgtsBalance" >= 0 AND "fgtsFine" >= 0);
ALTER TABLE "PayrollTermination" ADD CONSTRAINT "PayrollTermination_dates_check" CHECK ("projectedEnd" = "lastDay" + "indemnifiedDays" AND "paymentDeadline" = "lastDay" + 10);
ALTER TABLE "PayrollTermination" ADD CONSTRAINT "PayrollTermination_notice_check" CHECK (
  ("type" IN ('SEM_JUSTA_CAUSA', 'ACORDO') AND "notice" IN ('INDEMNIFIED', 'WORKED')) OR
  ("type" = 'PEDIDO_DEMISSAO' AND "notice" IN ('WORKED', 'WAIVED', 'NOT_FULFILLED')) OR
  ("type" IN ('JUSTA_CAUSA', 'FIM_CONTRATO') AND "notice" = 'NONE'));
ALTER TABLE "PayrollTermination" ADD CONSTRAINT "PayrollTermination_status_check" CHECK ("status" IN ('CALCULATED', 'APPROVED', 'CANCELLED'));
ALTER TABLE "PayrollTermination" ADD CONSTRAINT "PayrollTermination_approved_check" CHECK ("status" <> 'APPROVED' OR ("batchId" IS NOT NULL AND "approvedAt" IS NOT NULL));
-- One live settlement per employee.
CREATE UNIQUE INDEX "PayrollTermination_one_live_per_employee" ON "PayrollTermination"("tenantId", "employeeId") WHERE "status" <> 'CANCELLED';
ALTER TABLE "PayrollTermination" ADD CONSTRAINT "PayrollTermination_createdBy_fkey" FOREIGN KEY ("tenantId", "createdByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollTermination" ADD CONSTRAINT "PayrollTermination_approvedBy_fkey" FOREIGN KEY ("tenantId", "approvedByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;