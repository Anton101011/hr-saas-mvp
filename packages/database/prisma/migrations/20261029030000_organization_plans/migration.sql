-- CreateTable
CREATE TABLE "OrganizationPlan" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "requestedById" UUID NOT NULL,
    "reviewerId" UUID,
    "decisionNote" TEXT,
    "effectiveAt" TIMESTAMPTZ(3) NOT NULL,
    "baseline" JSONB NOT NULL,
    "operations" JSONB NOT NULL,
    "preview" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "publishedAt" TIMESTAMPTZ(3),

    CONSTRAINT "OrganizationPlan_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrganizationPlan_tenantId_status_createdAt_idx" ON "OrganizationPlan"("tenantId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationPlan_tenantId_id_key" ON "OrganizationPlan"("tenantId", "id");

-- AddForeignKey
ALTER TABLE "OrganizationPlan" ADD CONSTRAINT "OrganizationPlan_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationPlan" ADD CONSTRAINT "OrganizationPlan_tenantId_requestedById_fkey" FOREIGN KEY ("tenantId", "requestedById") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationPlan" ADD CONSTRAINT "OrganizationPlan_tenantId_reviewerId_fkey" FOREIGN KEY ("tenantId", "reviewerId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "OrganizationPlan" ADD CONSTRAINT "organization_plan_status" CHECK (status IN ('DRAFT','PENDING','PUBLISHED','REJECTED','WITHDRAWN'));
ALTER TABLE "OrganizationPlan" ADD CONSTRAINT "organization_plan_version" CHECK (version > 0);
ALTER TABLE "OrganizationPlan" ADD CONSTRAINT "organization_plan_operations" CHECK (jsonb_typeof(operations)='array' AND jsonb_array_length(operations)<=100);
ALTER TABLE "OrganizationPlan" ADD CONSTRAINT "organization_plan_independent_review" CHECK ("reviewerId" IS NULL OR "reviewerId"<>"requestedById");
