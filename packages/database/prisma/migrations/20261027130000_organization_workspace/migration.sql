-- CreateEnum
CREATE TYPE "OrgLeaderKind" AS ENUM ('PRIMARY', 'ACTING');

-- AlterEnum
ALTER TYPE "EmployeeStatus" ADD VALUE 'SUSPENDED';

-- AlterTable
ALTER TABLE "OrgUnit" ADD COLUMN     "costCenterId" UUID;

-- CreateTable
CREATE TABLE "CostCenter" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "CostCenter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrgLeadership" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "orgUnitId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "kind" "OrgLeaderKind" NOT NULL,
    "validFrom" TIMESTAMP(3) NOT NULL,
    "validTo" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "reason" TEXT NOT NULL,

    CONSTRAINT "OrgLeadership_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CostCenter_tenantId_id_key" ON "CostCenter"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CostCenter_tenantId_code_key" ON "CostCenter"("tenantId", "code");

-- CreateIndex
CREATE INDEX "OrgLeadership_tenantId_orgUnitId_validFrom_idx" ON "OrgLeadership"("tenantId", "orgUnitId", "validFrom");

-- CreateIndex
CREATE UNIQUE INDEX "OrgLeadership_tenantId_id_key" ON "OrgLeadership"("tenantId", "id");

-- AddForeignKey
ALTER TABLE "OrgUnit" ADD CONSTRAINT "OrgUnit_tenantId_costCenterId_fkey" FOREIGN KEY ("tenantId", "costCenterId") REFERENCES "CostCenter"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CostCenter" ADD CONSTRAINT "CostCenter_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgLeadership" ADD CONSTRAINT "OrgLeadership_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgLeadership" ADD CONSTRAINT "OrgLeadership_tenantId_orgUnitId_fkey" FOREIGN KEY ("tenantId", "orgUnitId") REFERENCES "OrgUnit"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgLeadership" ADD CONSTRAINT "OrgLeadership_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "OrgLeadership" ADD CONSTRAINT "org_leadership_period" CHECK ("validTo" IS NULL OR "validTo" > "validFrom");
ALTER TABLE "OrgLeadership" ADD CONSTRAINT "acting_requires_expiry" CHECK (kind <> 'ACTING' OR "validTo" IS NOT NULL);
ALTER TABLE "OrgLeadership" ADD CONSTRAINT "org_leader_no_overlap" EXCLUDE USING gist ("tenantId" WITH =, "orgUnitId" WITH =, kind WITH =, tsrange("validFrom", "validTo", '[)') WITH &&) WHERE ("cancelledAt" IS NULL);
