-- One mark store for every source: REP-C time clocks (AFD import / push), our REP-P (mobile/web) and treatment.
-- Legacy AttendancePunch rows move into TimeMark; the tablet kiosk is retired.

ALTER TYPE "TimeMarkSource" ADD VALUE 'DEVICE';

-- REP-C devices live next to the REP-P clocks.
ALTER TABLE "TimeClock" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'REP_P',
ADD COLUMN "lastSeenAt" TIMESTAMP(3),
ADD COLUMN "pushTokenHash" TEXT,
ADD COLUMN "serialNumber" TEXT;
ALTER TABLE "TimeClock" ADD CONSTRAINT "TimeClock_kind_check" CHECK ("kind" IN ('REP_P', 'REP_C'));
ALTER TABLE "TimeClock" ADD CONSTRAINT "TimeClock_rep_c_serial" CHECK ("kind" = 'REP_P' OR length(btrim("serialNumber")) > 0);
CREATE UNIQUE INDEX "TimeClock_pushTokenHash_key" ON "TimeClock"("pushTokenHash");
CREATE UNIQUE INDEX "TimeClock_tenantId_serialNumber_key" ON "TimeClock"("tenantId", "serialNumber");
-- One REP-P per employer CNPJ/CPF (NSR is sequential per employer); any number of REP-C devices per CNPJ.
DROP INDEX "TimeClock_tenantId_employerDocument_key";
CREATE UNIQUE INDEX "TimeClock_tenantId_employerDocument_key" ON "TimeClock"("tenantId", "employerDocument") WHERE "employerDocument" IS NOT NULL AND "kind" = 'REP_P';

ALTER TABLE "TimeMark" ADD COLUMN "document" TEXT,
ALTER COLUMN "employeeId" DROP NOT NULL,
ALTER COLUMN "nsr" DROP NOT NULL;
CREATE INDEX "TimeMark_tenantId_document_unmatched_idx" ON "TimeMark"("tenantId", "document") WHERE "employeeId" IS NULL;

-- Treatment marks are not REP records: they carry no NSR and never enter the AFD.
ALTER TABLE "TimeMark" DISABLE TRIGGER "TimeMark_protect_original";
UPDATE "TimeMark" SET "nsr" = NULL WHERE "source" = 'ADJUSTMENT';
ALTER TABLE "TimeMark" ENABLE TRIGGER "TimeMark_protect_original";

-- Legacy punches: one inactive archive clock per tenant keeps them as imported originals; approved
-- corrections become ADJUSTMENT marks.
INSERT INTO "TimeClock" ("id", "tenantId", "code", "name", "timeZone", "kind", "serialNumber", "active")
SELECT gen_random_uuid(), t."id", 'LEGACY-PUNCH', 'Legacy punches (archive)', t."businessTimeZone", 'REP_C', 'LEGACY-PUNCH', false
FROM "Tenant" t WHERE EXISTS (SELECT 1 FROM "AttendancePunch" p WHERE p."tenantId" = t."id");

INSERT INTO "TimeMark" ("id", "tenantId", "employeeId", "timeClockId", "nsr", "markedAt", "recordedAt", "timeZone", "source", "online", "warnings", "idempotencyKey", "prevHash", "hash", "reason")
SELECT gen_random_uuid(), p."tenantId", p."employeeId", c."id",
  CASE WHEN p."source" = 'CORRECTION' THEN NULL ELSE row_number() OVER (PARTITION BY p."tenantId", p."source" = 'CORRECTION' ORDER BY p."occurredAt", p."id") END,
  p."occurredAt", coalesce(p."recordedAt", p."occurredAt"), coalesce(p."businessTimeZone", t."businessTimeZone"),
  (CASE WHEN p."source" = 'CORRECTION' THEN 'ADJUSTMENT' ELSE 'IMPORT' END)::"TimeMarkSource", true, ARRAY[]::TEXT[], 'legacy:' || p."id", '',
  encode(sha256(convert_to(p."id"::TEXT || '|' || p."employeeId"::TEXT || '|' || to_char(p."occurredAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS'), 'UTF8')), 'hex'),
  CASE WHEN p."source" = 'CORRECTION' THEN 'Legacy approved correction' ELSE NULL END
FROM "AttendancePunch" p
JOIN "Tenant" t ON t."id" = p."tenantId"
JOIN "TimeClock" c ON c."tenantId" = p."tenantId" AND c."code" = 'LEGACY-PUNCH';

UPDATE "TimeClock" c SET "lastNsr" = coalesce((SELECT max(m."nsr") FROM "TimeMark" m WHERE m."timeClockId" = c."id"), 0) WHERE c."code" = 'LEGACY-PUNCH';

-- Corrections point at the mark they produced.
ALTER TABLE "AttendanceCorrection" ADD COLUMN "markId" UUID;
UPDATE "AttendanceCorrection" ac SET "markId" = m."id"
FROM "AttendancePunch" p JOIN "TimeMark" m ON m."tenantId" = p."tenantId" AND m."idempotencyKey" = 'legacy:' || p."id"
WHERE p."tenantId" = ac."tenantId" AND p."idempotencyKey" = 'correction:' || ac."id";
ALTER TABLE "AttendanceCorrection" DROP COLUMN "punchType";
CREATE UNIQUE INDEX "AttendanceCorrection_markId_key" ON "AttendanceCorrection"("markId");
ALTER TABLE "AttendanceCorrection" ADD CONSTRAINT "AttendanceCorrection_tenantId_markId_fkey" FOREIGN KEY ("tenantId", "markId") REFERENCES "TimeMark"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AttendanceCorrection" ADD CONSTRAINT "AttendanceCorrection_mark_when_approved" CHECK (("status" = 'APPROVED') = ("markId" IS NOT NULL));

DROP TABLE "AttendancePunch";
DROP FUNCTION IF EXISTS attendance_punch_immutable();
DROP TYPE "PunchType";

-- Tablet kiosk retired: REP-C devices with face recognition replace it.
DROP TABLE "TimeKiosk";
ALTER TABLE "EmployeeTimeProfile" DROP COLUMN "kioskPinFailures",
DROP COLUMN "kioskPinHash",
DROP COLUMN "kioskPinLockedUntil",
ADD COLUMN "pisNumber" TEXT;
ALTER TABLE "EmployeeTimeProfile" ADD CONSTRAINT "EmployeeTimeProfile_pis_format" CHECK ("pisNumber" IS NULL OR "pisNumber" ~ '^\d{11}$');

-- Mark invariants: who (employee or the recorded document), and NSR exactly for REP records.
ALTER TABLE "TimeMark" ADD CONSTRAINT "TimeMark_identity" CHECK ("employeeId" IS NOT NULL OR "document" IS NOT NULL);
ALTER TABLE "TimeMark" ADD CONSTRAINT "TimeMark_nsr_iff_record" CHECK (("nsr" IS NULL) = ("source" = 'ADJUSTMENT'));

-- Originals stay immutable; the only allowed identity change is attaching an unmatched device mark to its employee.
CREATE OR REPLACE FUNCTION "TimeMark_protect_original"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'TimeMark rows are append-only';
  END IF;
  IF NEW."tenantId" IS DISTINCT FROM OLD."tenantId"
    OR (NEW."employeeId" IS DISTINCT FROM OLD."employeeId" AND NOT (OLD."employeeId" IS NULL AND NEW."employeeId" IS NOT NULL))
    OR NEW."document" IS DISTINCT FROM OLD."document"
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
