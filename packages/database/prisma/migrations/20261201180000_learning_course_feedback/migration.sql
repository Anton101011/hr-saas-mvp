CREATE TABLE "LearningCourseFeedback" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "tenantId" UUID NOT NULL,
  "employeeId" UUID NOT NULL,
  "courseVersionId" UUID NOT NULL,
  "assignmentId" UUID NOT NULL,
  "rating" INTEGER NOT NULL,
  "comments" VARCHAR(2000),
  "submittedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LearningCourseFeedback_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LearningCourseFeedback_rating_check" CHECK ("rating" BETWEEN 1 AND 5),
  CONSTRAINT "LearningCourseFeedback_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LearningCourseFeedback_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LearningCourseFeedback_tenantId_courseVersionId_fkey" FOREIGN KEY ("tenantId", "courseVersionId") REFERENCES "LearningCourseVersion"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LearningCourseFeedback_tenantId_assignmentId_fkey" FOREIGN KEY ("tenantId", "assignmentId") REFERENCES "LearningAssignment"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "LearningCourseFeedback_tenantId_assignmentId_key" ON "LearningCourseFeedback"("tenantId", "assignmentId");
CREATE INDEX "LearningCourseFeedback_tenantId_courseVersionId_submittedAt_idx" ON "LearningCourseFeedback"("tenantId", "courseVersionId", "submittedAt");
