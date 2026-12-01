-- DropForeignKey
ALTER TABLE "PayrollBatch" DROP CONSTRAINT "PayrollBatch_uploadedByUserId_fkey";

-- DropForeignKey
ALTER TABLE "SalaryChange" DROP CONSTRAINT "SalaryChange_employeeId_fkey";

-- DropForeignKey
ALTER TABLE "SalaryChange" DROP CONSTRAINT "SalaryChange_requesterUserId_fkey";

-- DropForeignKey
ALTER TABLE "Payslip" DROP CONSTRAINT "Payslip_batchId_fkey";

-- DropForeignKey
ALTER TABLE "Payslip" DROP CONSTRAINT "Payslip_employeeId_fkey";

-- DropForeignKey
ALTER TABLE "PayslipLine" DROP CONSTRAINT "PayslipLine_payslipId_fkey";

-- AlterTable
ALTER TABLE "PayrollBatch" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "SalaryChange" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "Payslip" ADD COLUMN     "createdAt" TIMESTAMP(3),
ADD COLUMN     "employeeNoSnapshot" TEXT,
ADD COLUMN     "fullNameSnapshot" TEXT,
ADD COLUMN     "organizationNameSnapshot" TEXT,
ADD COLUMN     "positionTitleSnapshot" TEXT,
ADD COLUMN     "snapshotTakenAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "PayslipLine" ADD COLUMN     "createdAt" TIMESTAMP(3),
ADD COLUMN     "sortOrder" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX "PayrollBatch_tenantId_id_key" ON "PayrollBatch"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "SalaryChange_tenantId_id_key" ON "SalaryChange"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Payslip_tenantId_id_key" ON "Payslip"("tenantId", "id");

-- AddForeignKey
ALTER TABLE "PayrollBatch" ADD CONSTRAINT "PayrollBatch_tenantId_uploadedByUserId_fkey" FOREIGN KEY ("tenantId", "uploadedByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalaryChange" ADD CONSTRAINT "SalaryChange_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalaryChange" ADD CONSTRAINT "SalaryChange_tenantId_requesterUserId_fkey" FOREIGN KEY ("tenantId", "requesterUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payslip" ADD CONSTRAINT "Payslip_tenantId_batchId_fkey" FOREIGN KEY ("tenantId", "batchId") REFERENCES "PayrollBatch"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payslip" ADD CONSTRAINT "Payslip_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayslipLine" ADD CONSTRAINT "PayslipLine_tenantId_payslipId_fkey" FOREIGN KEY ("tenantId", "payslipId") REFERENCES "Payslip"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Versioned commands and explicitly captured identities; legacy snapshots stay unknown.
ALTER TABLE "PayrollBatch" ADD CONSTRAINT "PayrollBatch_positive_version" CHECK (version > 0);
ALTER TABLE "SalaryChange" ADD CONSTRAINT "SalaryChange_positive_version" CHECK (version > 0);
ALTER TABLE "PayslipLine" ADD CONSTRAINT "PayslipLine_nonnegative_order" CHECK ("sortOrder" IS NULL OR "sortOrder" >= 0);
ALTER TABLE "Payslip" ADD CONSTRAINT "Payslip_captured_identity" CHECK (
 "snapshotTakenAt" IS NULL OR (
  "employeeNoSnapshot" IS NOT NULL AND length(btrim("employeeNoSnapshot")) > 0 AND
  "fullNameSnapshot" IS NOT NULL AND length(btrim("fullNameSnapshot")) > 0
 ));

-- No public delete endpoints. UPDATE/INSERT guards preserve published facts;
-- physical DELETE remains available to controlled maintenance and isolated tests.
CREATE FUNCTION protect_published_payroll_batch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.status = 'PUBLISHED' AND NEW IS DISTINCT FROM OLD THEN
  RAISE EXCEPTION 'Published payroll batch is immutable' USING ERRCODE = '23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER "PayrollBatch_published_update_guard" BEFORE UPDATE ON "PayrollBatch"
 FOR EACH ROW EXECUTE FUNCTION protect_published_payroll_batch();

CREATE FUNCTION protect_published_payslip() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent_status text;
BEGIN
 IF TG_OP = 'UPDATE' THEN
  IF OLD.status = 'PUBLISHED' THEN
   RAISE EXCEPTION 'Published payslip is immutable' USING ERRCODE = '23514';
  END IF;
  SELECT status::text INTO parent_status FROM "PayrollBatch" WHERE id = OLD."batchId" FOR SHARE;
  IF parent_status = 'PUBLISHED' THEN
   RAISE EXCEPTION 'Published payroll facts are immutable' USING ERRCODE = '23514';
  END IF;
 END IF;
 SELECT status::text INTO parent_status FROM "PayrollBatch" WHERE id = NEW."batchId" FOR SHARE;
 IF parent_status = 'PUBLISHED' THEN
  RAISE EXCEPTION 'Cannot append or change a published payslip' USING ERRCODE = '23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER "Payslip_published_write_guard" BEFORE INSERT OR UPDATE ON "Payslip"
 FOR EACH ROW EXECUTE FUNCTION protect_published_payslip();

CREATE FUNCTION protect_published_payslip_line() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent_status text; slip_status text;
BEGIN
 IF TG_OP = 'UPDATE' THEN
  SELECT b.status::text, p.status INTO parent_status, slip_status
   FROM "Payslip" p JOIN "PayrollBatch" b ON b.id = p."batchId"
   WHERE p.id = OLD."payslipId" FOR SHARE OF b, p;
  IF parent_status = 'PUBLISHED' OR slip_status = 'PUBLISHED' THEN
   RAISE EXCEPTION 'Published payslip lines are immutable' USING ERRCODE = '23514';
  END IF;
 END IF;
 SELECT b.status::text, p.status INTO parent_status, slip_status
  FROM "Payslip" p JOIN "PayrollBatch" b ON b.id = p."batchId"
  WHERE p.id = NEW."payslipId" FOR SHARE OF b, p;
 IF parent_status = 'PUBLISHED' OR slip_status = 'PUBLISHED' THEN
  RAISE EXCEPTION 'Cannot append or change a published payslip line' USING ERRCODE = '23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER "PayslipLine_published_write_guard" BEFORE INSERT OR UPDATE ON "PayslipLine"
 FOR EACH ROW EXECUTE FUNCTION protect_published_payslip_line();
