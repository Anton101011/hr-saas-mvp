-- CreateEnum
CREATE TYPE "PayrollRunKind" AS ENUM ('MONTHLY', 'THIRTEENTH_FIRST', 'THIRTEENTH_SECOND');

-- AlterTable
ALTER TABLE "PayrollRun" ADD COLUMN     "kind" "PayrollRunKind" NOT NULL DEFAULT 'MONTHLY';

-- One live monthly run per month, and one live run of each 13th-salary installment per year.
DROP INDEX "PayrollRun_one_live_per_period";
CREATE UNIQUE INDEX "PayrollRun_one_live_per_period" ON "PayrollRun"("tenantId", "period") WHERE "status" <> 'CANCELLED' AND "kind" = 'MONTHLY';
CREATE UNIQUE INDEX "PayrollRun_one_live_thirteenth_per_year" ON "PayrollRun"("tenantId", substr("period", 1, 4), "kind") WHERE "status" <> 'CANCELLED' AND "kind" <> 'MONTHLY';
-- The 2nd installment is settled in December; the 1st may be advanced from February to November.
ALTER TABLE "PayrollRun" ADD CONSTRAINT "PayrollRun_kind_month_check" CHECK (
  "kind" = 'MONTHLY'
  OR ("kind" = 'THIRTEENTH_SECOND' AND substr("period", 6, 2) = '12')
  OR ("kind" = 'THIRTEENTH_FIRST' AND substr("period", 6, 2) BETWEEN '02' AND '11')
);
ALTER TABLE "PayrollRun" ADD CONSTRAINT "PayrollRun_kind_attendance_check" CHECK ("kind" = 'MONTHLY' OR "attendancePeriodId" IS NULL);
