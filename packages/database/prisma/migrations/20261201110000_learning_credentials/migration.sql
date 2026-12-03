ALTER TABLE "LearningCourseVersion"
ADD COLUMN "certificateEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "certificateValidityDays" INTEGER,
ADD COLUMN "renewalLeadDays" INTEGER;

CREATE TABLE "LearningCredential" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "courseVersionId" UUID NOT NULL,
    "assignmentId" UUID NOT NULL,
    "issuedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3),
    "renewalAssignmentCreatedAt" TIMESTAMPTZ(3),
    "snapshot" JSONB NOT NULL,
    CONSTRAINT "LearningCredential_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LearningCredential_tenantId_id_key"
ON "LearningCredential"("tenantId", "id");
CREATE UNIQUE INDEX "LearningCredential_tenantId_assignmentId_key"
ON "LearningCredential"("tenantId", "assignmentId");
CREATE INDEX "LearningCredential_tenantId_employeeId_expiresAt_idx"
ON "LearningCredential"("tenantId", "employeeId", "expiresAt");
CREATE INDEX "LearningCredential_tenantId_renewalAssignmentCreatedAt_expiresAt_idx"
ON "LearningCredential"("tenantId", "renewalAssignmentCreatedAt", "expiresAt");

ALTER TABLE "LearningCredential" ADD CONSTRAINT "LearningCredential_tenantId_fkey"
FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LearningCredential" ADD CONSTRAINT "LearningCredential_tenantId_employeeId_fkey"
FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LearningCredential" ADD CONSTRAINT "LearningCredential_tenantId_courseVersionId_fkey"
FOREIGN KEY ("tenantId", "courseVersionId") REFERENCES "LearningCourseVersion"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LearningCredential" ADD CONSTRAINT "LearningCredential_tenantId_assignmentId_fkey"
FOREIGN KEY ("tenantId", "assignmentId") REFERENCES "LearningAssignment"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
