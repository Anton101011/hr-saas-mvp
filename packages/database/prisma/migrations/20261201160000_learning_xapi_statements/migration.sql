CREATE TABLE "LearningXapiStatement" (
  "id" UUID NOT NULL,
  "tenantId" UUID NOT NULL,
  "employeeId" UUID NOT NULL,
  "occurredAt" TIMESTAMPTZ(3) NOT NULL,
  "statement" JSONB NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LearningXapiStatement_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LearningXapiStatement_tenantId_id_key"
ON "LearningXapiStatement"("tenantId", "id");

CREATE INDEX "LearningXapiStatement_tenantId_occurredAt_id_idx"
ON "LearningXapiStatement"("tenantId", "occurredAt", "id");

ALTER TABLE "LearningXapiStatement" ADD CONSTRAINT "LearningXapiStatement_tenantId_fkey"
FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "LearningXapiStatement" ADD CONSTRAINT "LearningXapiStatement_tenantId_employeeId_fkey"
FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
