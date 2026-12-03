ALTER TABLE "LearningCredential"
ADD COLUMN "revokedAt" TIMESTAMPTZ(3),
ADD COLUMN "revokeReason" VARCHAR(1000);

DROP INDEX "LearningCredential_tenantId_renewalAssignmentCreatedAt_expiresAt_idx";
CREATE INDEX "LearningCredential_tenantId_renewalAssignmentCreatedAt_expiresAt_revokedAt_idx"
ON "LearningCredential"("tenantId", "renewalAssignmentCreatedAt", "expiresAt", "revokedAt");
