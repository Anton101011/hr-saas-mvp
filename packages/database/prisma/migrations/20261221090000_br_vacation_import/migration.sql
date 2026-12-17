-- Vacation history taken under the previous payroll system (go-live load).
ALTER TABLE "VacationGrant" ADD COLUMN "imported" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "EmployeePayrollProfile" ADD COLUMN "vacationSettledBefore" DATE;

-- Legacy fractions may be shorter than the 5-day minimum of the 2017 reform; receipts issued here may not.
ALTER TABLE "VacationGrant" DROP CONSTRAINT "VacationGrant_days_check";
ALTER TABLE "VacationGrant" ADD CONSTRAINT "VacationGrant_days_check" CHECK ("days" BETWEEN (CASE WHEN "imported" THEN 1 ELSE 5 END) AND 30 AND "abonoDays" BETWEEN 0 AND 10 AND "unjustifiedAbsences" >= 0);

-- An imported vacation has no receipt batch or leave request here; one issued here still needs both.
ALTER TABLE "VacationGrant" DROP CONSTRAINT "VacationGrant_approved_check";
ALTER TABLE "VacationGrant" ADD CONSTRAINT "VacationGrant_approved_check" CHECK ("status" <> 'APPROVED' OR "approvedAt" IS NOT NULL AND ("imported" OR ("batchId" IS NOT NULL AND "leaveRequestId" IS NOT NULL)));
ALTER TABLE "VacationGrant" ADD CONSTRAINT "VacationGrant_imported_check" CHECK (NOT "imported" OR ("status" IN ('APPROVED', 'CANCELLED') AND "batchId" IS NULL AND "leaveRequestId" IS NULL));
