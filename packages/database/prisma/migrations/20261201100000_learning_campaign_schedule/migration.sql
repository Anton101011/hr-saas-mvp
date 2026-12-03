CREATE TYPE "LearningAudienceMode" AS ENUM ('SNAPSHOT', 'DYNAMIC');

CREATE TABLE "LearningCampaign" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "courseVersionId" UUID NOT NULL,
    "createdByUserId" UUID NOT NULL,
    "rule" JSONB NOT NULL,
    "audienceMode" "LearningAudienceMode" NOT NULL DEFAULT 'SNAPSHOT',
    "snapshotEmployeeIds" JSONB,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "repeatEveryDays" INTEGER,
    "endsAt" TIMESTAMPTZ(3),
    "dueDays" INTEGER NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "nextRunAt" TIMESTAMPTZ(3) NOT NULL,
    "lastRunAt" TIMESTAMPTZ(3),
    "lastError" VARCHAR(500),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "LearningCampaign_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "LearningAssignmentRun"
ADD COLUMN "campaignId" UUID,
ADD COLUMN "scheduledAt" TIMESTAMPTZ(3);

CREATE UNIQUE INDEX "LearningAssignmentRun_tenantId_campaignId_scheduledAt_key"
ON "LearningAssignmentRun"("tenantId", "campaignId", "scheduledAt");
CREATE UNIQUE INDEX "LearningCampaign_tenantId_id_key" ON "LearningCampaign"("tenantId", "id");
CREATE INDEX "LearningCampaign_tenantId_enabled_nextRunAt_idx" ON "LearningCampaign"("tenantId", "enabled", "nextRunAt");
CREATE INDEX "LearningCampaign_tenantId_createdAt_idx" ON "LearningCampaign"("tenantId", "createdAt");

ALTER TABLE "LearningCampaign" ADD CONSTRAINT "LearningCampaign_tenantId_fkey"
FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LearningCampaign" ADD CONSTRAINT "LearningCampaign_tenantId_courseVersionId_fkey"
FOREIGN KEY ("tenantId", "courseVersionId") REFERENCES "LearningCourseVersion"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LearningCampaign" ADD CONSTRAINT "LearningCampaign_tenantId_createdByUserId_fkey"
FOREIGN KEY ("tenantId", "createdByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LearningAssignmentRun" ADD CONSTRAINT "LearningAssignmentRun_tenantId_campaignId_fkey"
FOREIGN KEY ("tenantId", "campaignId") REFERENCES "LearningCampaign"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
