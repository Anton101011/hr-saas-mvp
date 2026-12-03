CREATE TABLE "LearningAudienceSegment" (
  "id" UUID NOT NULL,
  "tenantId" UUID NOT NULL,
  "name" VARCHAR(100) NOT NULL,
  "rule" JSONB NOT NULL,
  "createdByUserId" UUID NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "LearningAudienceSegment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LearningAudienceSegment_tenantId_id_key" UNIQUE ("tenantId", "id"),
  CONSTRAINT "LearningAudienceSegment_tenantId_name_key" UNIQUE ("tenantId", "name"),
  CONSTRAINT "LearningAudienceSegment_tenant_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LearningAudienceSegment_author_fkey" FOREIGN KEY ("tenantId", "createdByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "LearningAudienceSegment_tenantId_updatedAt_idx"
  ON "LearningAudienceSegment"("tenantId", "updatedAt");
