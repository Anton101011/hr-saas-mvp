ALTER TABLE "LearningAssessmentAttempt"
ADD COLUMN "assignmentId" UUID;

CREATE INDEX "LearningAssessmentAttempt_tenantId_assignmentId_submittedAt_idx"
ON "LearningAssessmentAttempt"("tenantId", "assignmentId", "submittedAt");

ALTER TABLE "LearningAssessmentAttempt" ADD CONSTRAINT "LearningAssessmentAttempt_tenantId_assignmentId_fkey"
FOREIGN KEY ("tenantId", "assignmentId") REFERENCES "LearningAssignment"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
