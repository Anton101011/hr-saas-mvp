-- Employee acknowledgement (or reasoned dispute) of a closed period's timesheet, over a hash of the day results shown.
CREATE TABLE "TimesheetAck" (
  "id" UUID NOT NULL,
  "tenantId" UUID NOT NULL,
  "periodId" UUID NOT NULL,
  "employeeId" UUID NOT NULL,
  "agreed" BOOLEAN NOT NULL,
  "comment" TEXT,
  "contentHash" TEXT NOT NULL,
  "userAgent" TEXT,
  "ackedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TimesheetAck_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "TimesheetAck_tenantId_periodId_employeeId_key" ON "TimesheetAck"("tenantId", "periodId", "employeeId");
CREATE INDEX "TimesheetAck_tenantId_periodId_agreed_idx" ON "TimesheetAck"("tenantId", "periodId", "agreed");
ALTER TABLE "TimesheetAck" ADD CONSTRAINT "TimesheetAck_tenantId_periodId_fkey" FOREIGN KEY ("tenantId", "periodId") REFERENCES "AttendancePeriod"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TimesheetAck" ADD CONSTRAINT "TimesheetAck_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
