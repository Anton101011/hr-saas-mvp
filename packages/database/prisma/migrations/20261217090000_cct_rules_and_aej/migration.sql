-- Contractual break start for the AEJ "horário contratual" (Portaria 671, Anexo VI, record 04).
ALTER TABLE "ShiftDefinition" ADD COLUMN "breakStartTime" TEXT;
ALTER TABLE "ShiftDefinition" ADD CONSTRAINT "ShiftDefinition_breakStartTime_format" CHECK ("breakStartTime" IS NULL OR "breakStartTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');

-- Collective agreement (CCT/ACT) metadata on attendance rule sets.
ALTER TABLE "AttendanceRuleSet" ADD COLUMN "name" TEXT,
ADD COLUMN "unionName" TEXT,
ADD COLUMN "agreementRef" TEXT,
ADD COLUMN "validUntil" DATE;
ALTER TABLE "AttendanceRuleSet" ADD CONSTRAINT "AttendanceRuleSet_validUntil_after_start" CHECK ("validUntil" IS NULL OR "validUntil" >= "effectiveFrom");
