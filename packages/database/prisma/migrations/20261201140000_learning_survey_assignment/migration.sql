ALTER TABLE "LearningSurveyResponse"
ADD COLUMN "assignmentId" UUID;

CREATE INDEX "LearningSurveyResponse_tenantId_assignmentId_submittedAt_idx"
ON "LearningSurveyResponse"("tenantId", "assignmentId", "submittedAt");

CREATE UNIQUE INDEX "LearningSurveyResponse_tenantId_surveyId_assignmentId_key"
ON "LearningSurveyResponse"("tenantId", "surveyId", "assignmentId");

ALTER TABLE "LearningSurveyResponse" ADD CONSTRAINT "LearningSurveyResponse_tenantId_assignmentId_fkey"
FOREIGN KEY ("tenantId", "assignmentId") REFERENCES "LearningAssignment"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
