CREATE TYPE "LearningReminderStatus" AS ENUM ('PENDING', 'SENT', 'SKIPPED');

ALTER TABLE "LearningAssignment"
ADD COLUMN "reminderOffsets" INTEGER[] NOT NULL DEFAULT ARRAY[7, 3, 1, 0, -1, -3, -7]::INTEGER[];

ALTER TABLE "LearningCampaign"
ADD COLUMN "reminderOffsets" INTEGER[] NOT NULL DEFAULT ARRAY[7, 3, 1, 0, -1, -3, -7]::INTEGER[];

CREATE TABLE "LearningAssignmentReminder" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "assignmentId" UUID NOT NULL,
    "offsetDays" INTEGER NOT NULL,
    "scheduledOn" DATE NOT NULL,
    "status" "LearningReminderStatus" NOT NULL DEFAULT 'PENDING',
    "sentAt" TIMESTAMPTZ(3),
    CONSTRAINT "LearningAssignmentReminder_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LearningAssignmentReminder_tenantId_assignmentId_offsetDays_key"
ON "LearningAssignmentReminder"("tenantId", "assignmentId", "offsetDays");
CREATE UNIQUE INDEX "LearningAssignment_tenantId_id_key"
ON "LearningAssignment"("tenantId", "id");
CREATE INDEX "LearningAssignmentReminder_tenantId_status_scheduledOn_idx"
ON "LearningAssignmentReminder"("tenantId", "status", "scheduledOn");
CREATE INDEX "LearningAssignment_tenantId_status_dueDate_idx"
ON "LearningAssignment"("tenantId", "status", "dueDate");

ALTER TABLE "LearningAssignmentReminder" ADD CONSTRAINT "LearningAssignmentReminder_tenantId_fkey"
FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LearningAssignmentReminder" ADD CONSTRAINT "LearningAssignmentReminder_tenantId_assignmentId_fkey"
FOREIGN KEY ("tenantId", "assignmentId") REFERENCES "LearningAssignment"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
