ALTER TYPE "BusinessType" ADD VALUE 'LEARNING_NOMINATION';

CREATE TYPE "LearningNominationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

CREATE TABLE "LearningNomination" (
  "id" UUID NOT NULL,
  "tenantId" UUID NOT NULL,
  "employeeId" UUID NOT NULL,
  "courseVersionId" UUID NOT NULL,
  "requestedByUserId" UUID NOT NULL,
  "workflowId" UUID NOT NULL,
  "dueDate" DATE,
  "reminderOffsets" INTEGER[] NOT NULL DEFAULT ARRAY[7, 3, 1, 0, -1, -3, -7],
  "rationale" VARCHAR(2000) NOT NULL,
  "status" "LearningNominationStatus" NOT NULL DEFAULT 'PENDING',
  "reviewedByUserId" UUID,
  "reviewNote" VARCHAR(2000),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewedAt" TIMESTAMPTZ(3),
  CONSTRAINT "LearningNomination_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LearningNomination_tenantId_id_key" UNIQUE ("tenantId", "id"),
  CONSTRAINT "LearningNomination_tenantId_workflowId_key" UNIQUE ("tenantId", "workflowId"),
  CONSTRAINT "LearningNomination_tenant_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LearningNomination_employee_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LearningNomination_courseVersion_fkey" FOREIGN KEY ("tenantId", "courseVersionId") REFERENCES "LearningCourseVersion"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LearningNomination_requester_fkey" FOREIGN KEY ("tenantId", "requestedByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LearningNomination_reviewer_fkey" FOREIGN KEY ("tenantId", "reviewedByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "LearningNomination_tenantId_status_createdAt_idx"
  ON "LearningNomination"("tenantId", "status", "createdAt");
CREATE INDEX "LearningNomination_tenantId_employeeId_createdAt_idx"
  ON "LearningNomination"("tenantId", "employeeId", "createdAt");
CREATE UNIQUE INDEX "LearningNomination_one_pending_course_per_employee_key"
  ON "LearningNomination"("tenantId", "employeeId", "courseVersionId")
  WHERE "status" = 'PENDING';
