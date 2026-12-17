-- CreateTable
CREATE TABLE "VacationGrant" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "acquisitionStart" DATE NOT NULL,
    "acquisitionEnd" DATE NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "days" INTEGER NOT NULL,
    "abonoDays" INTEGER NOT NULL DEFAULT 0,
    "unjustifiedAbsences" INTEGER NOT NULL DEFAULT 0,
    "double" BOOLEAN NOT NULL DEFAULT false,
    "paymentDate" DATE NOT NULL,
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
    "competences" JSONB NOT NULL,
    "warnings" TEXT[],
    "batchId" UUID,
    "leaveRequestId" UUID,
    "createdByUserId" UUID NOT NULL,
    "approvedByUserId" UUID,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VacationGrant_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VacationGrant_tenantId_employeeId_startDate_idx" ON "VacationGrant"("tenantId", "employeeId", "startDate");

-- CreateIndex
CREATE INDEX "VacationGrant_tenantId_startDate_idx" ON "VacationGrant"("tenantId", "startDate");

-- CreateIndex
CREATE UNIQUE INDEX "VacationGrant_tenantId_id_key" ON "VacationGrant"("tenantId", "id");

-- AddForeignKey
ALTER TABLE "VacationGrant" ADD CONSTRAINT "VacationGrant_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VacationGrant" ADD CONSTRAINT "VacationGrant_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VacationGrant" ADD CONSTRAINT "VacationGrant_tenantId_batchId_fkey" FOREIGN KEY ("tenantId", "batchId") REFERENCES "PayrollBatch"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Data integrity beyond Prisma's model
ALTER TABLE "VacationGrant" ADD CONSTRAINT "VacationGrant_days_check" CHECK ("days" BETWEEN 5 AND 30 AND "abonoDays" BETWEEN 0 AND 10 AND "unjustifiedAbsences" >= 0);
ALTER TABLE "VacationGrant" ADD CONSTRAINT "VacationGrant_dates_check" CHECK ("endDate" = "startDate" + ("days" - 1) AND "acquisitionEnd" > "acquisitionStart" AND "startDate" > "acquisitionEnd" AND "paymentDate" < "startDate");
ALTER TABLE "VacationGrant" ADD CONSTRAINT "VacationGrant_status_check" CHECK ("status" IN ('CALCULATED', 'APPROVED', 'CANCELLED'));
ALTER TABLE "VacationGrant" ADD CONSTRAINT "VacationGrant_approved_check" CHECK ("status" <> 'APPROVED' OR ("batchId" IS NOT NULL AND "approvedAt" IS NOT NULL AND "leaveRequestId" IS NOT NULL));
ALTER TABLE "VacationGrant" ADD CONSTRAINT "VacationGrant_createdBy_fkey" FOREIGN KEY ("tenantId", "createdByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VacationGrant" ADD CONSTRAINT "VacationGrant_approvedBy_fkey" FOREIGN KEY ("tenantId", "approvedByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VacationGrant" ADD CONSTRAINT "VacationGrant_leaveRequest_fkey" FOREIGN KEY ("leaveRequestId") REFERENCES "LeaveRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;