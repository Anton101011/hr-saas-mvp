CREATE TABLE "LearningCompetencyEvidence" (
  "id" UUID NOT NULL,
  "tenantId" UUID NOT NULL,
  "employeeId" UUID NOT NULL,
  "assignmentId" UUID NOT NULL,
  "courseVersionId" UUID NOT NULL,
  "competencyId" UUID NOT NULL,
  "targetLevel" INTEGER NOT NULL,
  "status" VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  "reviewNote" VARCHAR(2000),
  "reviewedByUserId" UUID,
  "reviewedAt" TIMESTAMPTZ(3),
  "assessmentId" UUID,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LearningCompetencyEvidence_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LearningCompetencyEvidence_tenantId_id_key" UNIQUE ("tenantId", "id"),
  CONSTRAINT "LearningCompetencyEvidence_tenantId_assignmentId_competencyId_key" UNIQUE ("tenantId", "assignmentId", "competencyId"),
  CONSTRAINT "LearningCompetencyEvidence_tenantId_assessmentId_key" UNIQUE ("tenantId", "assessmentId"),
  CONSTRAINT "LearningCompetencyEvidence_tenant_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LearningCompetencyEvidence_employee_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LearningCompetencyEvidence_assignment_fkey" FOREIGN KEY ("tenantId", "assignmentId") REFERENCES "LearningAssignment"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LearningCompetencyEvidence_courseVersion_fkey" FOREIGN KEY ("tenantId", "courseVersionId") REFERENCES "LearningCourseVersion"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LearningCompetencyEvidence_competency_fkey" FOREIGN KEY ("tenantId", "competencyId") REFERENCES "Competency"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LearningCompetencyEvidence_reviewer_fkey" FOREIGN KEY ("tenantId", "reviewedByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LearningCompetencyEvidence_assessment_fkey" FOREIGN KEY ("tenantId", "assessmentId") REFERENCES "CompetencyAssessment"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "LearningCompetencyEvidence_tenantId_status_createdAt_idx"
  ON "LearningCompetencyEvidence"("tenantId", "status", "createdAt");

CREATE INDEX "LearningCompetencyEvidence_tenantId_employeeId_competencyId_status_idx"
  ON "LearningCompetencyEvidence"("tenantId", "employeeId", "competencyId", "status");
