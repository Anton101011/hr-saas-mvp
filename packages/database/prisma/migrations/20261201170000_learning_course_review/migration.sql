CREATE TYPE "LearningCourseReviewStatus" AS ENUM ('NOT_SUBMITTED', 'PENDING', 'APPROVED', 'CHANGES_REQUESTED');

ALTER TABLE "LearningCourseVersion"
  ADD COLUMN "reviewStatus" "LearningCourseReviewStatus" NOT NULL DEFAULT 'NOT_SUBMITTED',
  ADD COLUMN "submittedForReviewAt" TIMESTAMPTZ(3),
  ADD COLUMN "submittedByUserId" UUID,
  ADD COLUMN "reviewedAt" TIMESTAMPTZ(3),
  ADD COLUMN "reviewedByUserId" UUID,
  ADD COLUMN "reviewComment" VARCHAR(2000);

CREATE INDEX "LearningCourseVersion_tenantId_reviewStatus_submittedForReviewAt_idx"
  ON "LearningCourseVersion"("tenantId", "reviewStatus", "submittedForReviewAt");

ALTER TABLE "LearningCourseVersion"
  ADD CONSTRAINT "LearningCourseVersion_tenantId_submittedByUserId_fkey"
  FOREIGN KEY ("tenantId", "submittedByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "LearningCourseVersion_tenantId_reviewedByUserId_fkey"
  FOREIGN KEY ("tenantId", "reviewedByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "Permission" (code, module, description)
VALUES ('learning.course_review', 'learning', 'Review learning course versions')
ON CONFLICT (code) DO NOTHING;

INSERT INTO "RolePermission" ("tenantId", "roleId", "permissionCode")
SELECT "tenantId", id, 'learning.course_review' FROM "Role" WHERE code = 'workspace_admin'
ON CONFLICT DO NOTHING;
