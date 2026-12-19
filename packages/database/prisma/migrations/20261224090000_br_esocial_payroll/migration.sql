-- CreateEnum
CREATE TYPE "EsocialExportKind" AS ENUM ('RUBRICS', 'REMUNERATION', 'PAYMENTS');

-- CreateTable
CREATE TABLE "EsocialConfig" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "employerDocument" CHAR(14) NOT NULL,
    "establishmentDocument" CHAR(14) NOT NULL,
    "lotacaoCode" VARCHAR(30) NOT NULL,
    "rubricTable" VARCHAR(8) NOT NULL DEFAULT 'FOLHA',
    "environment" INTEGER NOT NULL DEFAULT 2,
    "categoryCode" CHAR(3) NOT NULL DEFAULT '101',
    "exposureGrade" INTEGER NOT NULL DEFAULT 1,
    "rubricOverrides" JSONB NOT NULL DEFAULT '{}',
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EsocialConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EsocialExport" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "kind" "EsocialExportKind" NOT NULL,
    "perApur" VARCHAR(7),
    "environment" INTEGER NOT NULL,
    "events" INTEGER NOT NULL,
    "skipped" JSONB NOT NULL,
    "warnings" TEXT[],
    "createdByUserId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EsocialExport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EsocialEvent" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "exportId" UUID NOT NULL,
    "type" VARCHAR(6) NOT NULL,
    "eventId" CHAR(36) NOT NULL,
    "perApur" VARCHAR(7),
    "employeeId" UUID,
    "reference" VARCHAR(40) NOT NULL,
    "xml" TEXT NOT NULL,

    CONSTRAINT "EsocialEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EsocialConfig_tenantId_id_key" ON "EsocialConfig"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "EsocialConfig_tenantId_key" ON "EsocialConfig"("tenantId");

-- CreateIndex
CREATE INDEX "EsocialExport_tenantId_createdAt_idx" ON "EsocialExport"("tenantId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "EsocialExport_tenantId_id_key" ON "EsocialExport"("tenantId", "id");

-- CreateIndex
CREATE INDEX "EsocialEvent_tenantId_exportId_idx" ON "EsocialEvent"("tenantId", "exportId");

-- CreateIndex
CREATE INDEX "EsocialEvent_tenantId_employeeId_idx" ON "EsocialEvent"("tenantId", "employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "EsocialEvent_tenantId_id_key" ON "EsocialEvent"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "EsocialEvent_tenantId_eventId_key" ON "EsocialEvent"("tenantId", "eventId");

-- AddForeignKey
ALTER TABLE "EsocialConfig" ADD CONSTRAINT "EsocialConfig_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EsocialExport" ADD CONSTRAINT "EsocialExport_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EsocialEvent" ADD CONSTRAINT "EsocialEvent_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EsocialEvent" ADD CONSTRAINT "EsocialEvent_tenantId_exportId_fkey" FOREIGN KEY ("tenantId", "exportId") REFERENCES "EsocialExport"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EsocialEvent" ADD CONSTRAINT "EsocialEvent_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Integrity checks
ALTER TABLE "EsocialConfig" ADD CONSTRAINT "EsocialConfig_values_check" CHECK ("employerDocument" ~ '^[0-9A-Z]{12}\d{2}$' AND "establishmentDocument" ~ '^[0-9A-Z]{12}\d{2}$' AND substr("employerDocument", 1, 8) = substr("establishmentDocument", 1, 8) AND length(btrim("lotacaoCode")) > 0 AND length(btrim("rubricTable")) > 0 AND "environment" IN (1, 2) AND "categoryCode" ~ '^\d{3}$' AND "exposureGrade" BETWEEN 1 AND 4 AND jsonb_typeof("rubricOverrides") = 'object');
ALTER TABLE "EsocialExport" ADD CONSTRAINT "EsocialExport_values_check" CHECK ("environment" IN (1, 2) AND "events" > 0 AND ("perApur" IS NULL OR "perApur" ~ '^2\d{3}(-(0[1-9]|1[0-2]))?$') AND ("kind" = 'RUBRICS' OR "perApur" IS NOT NULL));
ALTER TABLE "EsocialEvent" ADD CONSTRAINT "EsocialEvent_values_check" CHECK ("type" IN ('S-1010', 'S-1200', 'S-1210') AND "eventId" ~ '^ID\d[0-9A-Z]{12}\d{21}$' AND ("type" = 'S-1010' OR "employeeId" IS NOT NULL));
ALTER TABLE "EsocialExport" ADD CONSTRAINT "EsocialExport_createdBy_fkey" FOREIGN KEY ("tenantId", "createdByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;