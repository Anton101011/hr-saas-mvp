-- REP-C device enrollment by branch, face photos for face devices, and the TOTVS payroll hand-off layout.
ALTER TABLE "TimeClock" ADD COLUMN "orgUnitId" UUID;

CREATE TABLE "EmployeeFacePhoto" (
  "id" UUID NOT NULL,
  "tenantId" UUID NOT NULL,
  "employeeId" UUID NOT NULL,
  "image" BYTEA NOT NULL,
  "sha256" TEXT NOT NULL,
  "consentAt" TIMESTAMP(3) NOT NULL,
  "uploadedByUserId" UUID NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "EmployeeFacePhoto_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "EmployeeFacePhoto_tenantId_employeeId_key" ON "EmployeeFacePhoto"("tenantId", "employeeId");
ALTER TABLE "EmployeeFacePhoto" ADD CONSTRAINT "EmployeeFacePhoto_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "TimePayrollLayout" (
  "tenantId" UUID NOT NULL,
  "system" TEXT NOT NULL DEFAULT 'PROTHEUS',
  "codes" JSONB NOT NULL DEFAULT '{}',
  "branches" JSONB NOT NULL DEFAULT '{}',
  "defaultBranch" TEXT NOT NULL DEFAULT '01',
  "hoursFormat" TEXT NOT NULL DEFAULT 'DECIMAL',
  "version" INTEGER NOT NULL DEFAULT 1,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "TimePayrollLayout_pkey" PRIMARY KEY ("tenantId")
);
