ALTER TABLE "CoursewareAssetVersion"
  ADD COLUMN "packageStandard" VARCHAR(20),
  ADD COLUMN "packageLaunchPath" VARCHAR(1000),
  ADD COLUMN "packageFiles" JSONB;

CREATE TABLE "LearningScormLaunchGrant" (
  "id" UUID NOT NULL,
  "tenantId" UUID NOT NULL,
  "tokenHash" CHAR(64) NOT NULL,
  "assignmentId" UUID NOT NULL,
  "employeeId" UUID NOT NULL,
  "courseVersionId" UUID NOT NULL,
  "activityId" VARCHAR(100) NOT NULL,
  "assetId" UUID NOT NULL,
  "assetVersion" INTEGER NOT NULL,
  "assignmentVersion" INTEGER NOT NULL,
  "commitVersion" INTEGER NOT NULL DEFAULT 0,
  "cmiData" JSONB NOT NULL DEFAULT '{}',
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "hardExpiresAt" TIMESTAMPTZ(3) NOT NULL,
  "revokedAt" TIMESTAMPTZ(3),
  "finishedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LearningScormLaunchGrant_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LearningScormLaunchGrant_tenantId_id_key" UNIQUE ("tenantId", "id"),
  CONSTRAINT "LearningScormLaunchGrant_tokenHash_key" UNIQUE ("tokenHash"),
  CONSTRAINT "LearningScormLaunchGrant_assignment_fkey" FOREIGN KEY ("tenantId", "assignmentId") REFERENCES "LearningAssignment"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LearningScormLaunchGrant_employee_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LearningScormLaunchGrant_courseVersion_fkey" FOREIGN KEY ("tenantId", "courseVersionId") REFERENCES "LearningCourseVersion"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LearningScormLaunchGrant_asset_fkey" FOREIGN KEY ("tenantId", "assetId") REFERENCES "CoursewareAsset"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LearningScormLaunchGrant_packageVersion_fkey" FOREIGN KEY ("tenantId", "assetId", "assetVersion") REFERENCES "CoursewareAssetVersion"("tenantId", "assetId", "version") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LearningScormLaunchGrant_tenant_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "LearningScormLaunchGrant_tenantId_assignmentId_employeeId_expiresAt_idx"
  ON "LearningScormLaunchGrant"("tenantId", "assignmentId", "employeeId", "expiresAt");
