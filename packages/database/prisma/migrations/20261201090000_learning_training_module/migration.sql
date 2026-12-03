-- CreateEnum
CREATE TYPE "CoursewareVisibility" AS ENUM ('PRIVATE', 'ORGANIZATION', 'PUBLIC');

-- CreateEnum
CREATE TYPE "LearningDeliveryMode" AS ENUM ('SELF_PACED', 'LIVE_ONLINE', 'IN_PERSON', 'HYBRID');

-- CreateEnum
CREATE TYPE "LearningSessionStatus" AS ENUM ('SCHEDULED', 'CANCELLED', 'COMPLETED');

-- CreateEnum
CREATE TYPE "LearningEnrollmentStatus" AS ENUM ('ENROLLED', 'WAITLISTED', 'ATTENDED', 'ABSENT', 'CANCELLED');

-- AlterTable
ALTER TABLE "LearningAssignment" ADD COLUMN     "courseVersionId" UUID,
ADD COLUMN     "progress" JSONB NOT NULL DEFAULT '{}';

-- CreateTable
CREATE TABLE "CoursewareCategory" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "code" VARCHAR(60) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CoursewareCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CoursewareAsset" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "categoryId" UUID,
    "createdByUserId" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "description" VARCHAR(2000),
    "fileName" VARCHAR(255),
    "mimeType" VARCHAR(150),
    "sizeBytes" BIGINT,
    "storageKey" VARCHAR(500),
    "externalUrl" VARCHAR(2000),
    "mediaKind" VARCHAR(30) NOT NULL,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "visibility" "CoursewareVisibility" NOT NULL DEFAULT 'ORGANIZATION',
    "currentVersion" INTEGER NOT NULL DEFAULT 1,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CoursewareAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CoursewareAssetVersion" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "assetId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "fileName" VARCHAR(255),
    "mimeType" VARCHAR(150),
    "sizeBytes" BIGINT,
    "storageKey" VARCHAR(500),
    "externalUrl" VARCHAR(2000),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CoursewareAssetVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningCourse" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "createdByUserId" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "summary" VARCHAR(2000),
    "category" VARCHAR(100),
    "status" "TrainingCourseStatus" NOT NULL DEFAULT 'DRAFT',
    "currentVersion" INTEGER NOT NULL DEFAULT 1,
    "publishedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "LearningCourse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningCourseVersion" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "summary" VARCHAR(2000),
    "estimatedMinutes" INTEGER,
    "activities" JSONB NOT NULL,
    "publishedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LearningCourseVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningPath" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "createdByUserId" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "summary" VARCHAR(2000),
    "status" "TrainingCourseStatus" NOT NULL DEFAULT 'DRAFT',
    "currentVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "LearningPath_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningPathVersion" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "pathId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "summary" VARCHAR(2000),
    "courses" JSONB NOT NULL,
    "publishedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LearningPathVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningAssignmentRun" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "courseVersionId" UUID NOT NULL,
    "createdByUserId" UUID NOT NULL,
    "rule" JSONB NOT NULL,
    "dueDate" DATE,
    "matchedCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LearningAssignmentRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningAssignmentRecipient" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "assignedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LearningAssignmentRecipient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningSession" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "courseVersionId" UUID NOT NULL,
    "createdByUserId" UUID NOT NULL,
    "mode" "LearningDeliveryMode" NOT NULL,
    "status" "LearningSessionStatus" NOT NULL DEFAULT 'SCHEDULED',
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "timeZone" VARCHAR(80) NOT NULL,
    "location" VARCHAR(300),
    "meetingUrl" VARCHAR(2000),
    "capacity" INTEGER,
    "checkInTokenHash" VARCHAR(128),
    "checkInExpiresAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LearningSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningEnrollment" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "status" "LearningEnrollmentStatus" NOT NULL DEFAULT 'ENROLLED',
    "checkedInAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LearningEnrollment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningAttendanceEvent" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "actorUserId" UUID,
    "method" VARCHAR(20) NOT NULL,
    "recordedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LearningAttendanceEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningAssessment" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "passPercent" INTEGER NOT NULL DEFAULT 70,
    "questions" JSONB NOT NULL,
    "published" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LearningAssessment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningQuestionBankItem" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "type" VARCHAR(40) NOT NULL,
    "category" VARCHAR(100),
    "question" JSONB NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LearningQuestionBankItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningAssessmentAttempt" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "assessmentId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "answers" JSONB NOT NULL,
    "scorePercent" INTEGER,
    "passed" BOOLEAN,
    "submittedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMPTZ(3),

    CONSTRAINT "LearningAssessmentAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningSurvey" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "questions" JSONB NOT NULL,
    "anonymous" BOOLEAN NOT NULL DEFAULT false,
    "published" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LearningSurvey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningSurveyResponse" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "surveyId" UUID NOT NULL,
    "employeeId" UUID,
    "answers" JSONB NOT NULL,
    "submittedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LearningSurveyResponse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningTrainerNote" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "authorUserId" UUID NOT NULL,
    "sessionId" UUID,
    "note" VARCHAR(4000) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LearningTrainerNote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CoursewareCategory_tenantId_active_sortOrder_idx" ON "CoursewareCategory"("tenantId", "active", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "CoursewareCategory_tenantId_id_key" ON "CoursewareCategory"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CoursewareCategory_tenantId_code_key" ON "CoursewareCategory"("tenantId", "code");

-- CreateIndex
CREATE INDEX "CoursewareAsset_tenantId_categoryId_active_updatedAt_idx" ON "CoursewareAsset"("tenantId", "categoryId", "active", "updatedAt");

-- CreateIndex
CREATE INDEX "CoursewareAsset_tenantId_visibility_active_idx" ON "CoursewareAsset"("tenantId", "visibility", "active");

-- CreateIndex
CREATE UNIQUE INDEX "CoursewareAsset_tenantId_id_key" ON "CoursewareAsset"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CoursewareAssetVersion_tenantId_id_key" ON "CoursewareAssetVersion"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CoursewareAssetVersion_tenantId_assetId_version_key" ON "CoursewareAssetVersion"("tenantId", "assetId", "version");

-- CreateIndex
CREATE INDEX "LearningCourse_tenantId_status_updatedAt_idx" ON "LearningCourse"("tenantId", "status", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "LearningCourse_tenantId_id_key" ON "LearningCourse"("tenantId", "id");

-- CreateIndex
CREATE INDEX "LearningCourseVersion_tenantId_courseId_publishedAt_idx" ON "LearningCourseVersion"("tenantId", "courseId", "publishedAt");

-- CreateIndex
CREATE UNIQUE INDEX "LearningCourseVersion_tenantId_id_key" ON "LearningCourseVersion"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "LearningCourseVersion_tenantId_courseId_version_key" ON "LearningCourseVersion"("tenantId", "courseId", "version");

-- CreateIndex
CREATE INDEX "LearningPath_tenantId_status_updatedAt_idx" ON "LearningPath"("tenantId", "status", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "LearningPath_tenantId_id_key" ON "LearningPath"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "LearningPathVersion_tenantId_id_key" ON "LearningPathVersion"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "LearningPathVersion_tenantId_pathId_version_key" ON "LearningPathVersion"("tenantId", "pathId", "version");

-- CreateIndex
CREATE INDEX "LearningAssignmentRun_tenantId_createdAt_idx" ON "LearningAssignmentRun"("tenantId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "LearningAssignmentRun_tenantId_id_key" ON "LearningAssignmentRun"("tenantId", "id");

-- CreateIndex
CREATE INDEX "LearningAssignmentRecipient_tenantId_employeeId_assignedAt_idx" ON "LearningAssignmentRecipient"("tenantId", "employeeId", "assignedAt");

-- CreateIndex
CREATE UNIQUE INDEX "LearningAssignmentRecipient_tenantId_runId_employeeId_key" ON "LearningAssignmentRecipient"("tenantId", "runId", "employeeId");

-- CreateIndex
CREATE INDEX "LearningSession_tenantId_status_startsAt_idx" ON "LearningSession"("tenantId", "status", "startsAt");

-- CreateIndex
CREATE UNIQUE INDEX "LearningSession_tenantId_id_key" ON "LearningSession"("tenantId", "id");

-- CreateIndex
CREATE INDEX "LearningEnrollment_tenantId_employeeId_status_idx" ON "LearningEnrollment"("tenantId", "employeeId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "LearningEnrollment_tenantId_id_key" ON "LearningEnrollment"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "LearningEnrollment_tenantId_sessionId_employeeId_key" ON "LearningEnrollment"("tenantId", "sessionId", "employeeId");

-- CreateIndex
CREATE INDEX "LearningAttendanceEvent_tenantId_enrollmentId_recordedAt_idx" ON "LearningAttendanceEvent"("tenantId", "enrollmentId", "recordedAt");

-- CreateIndex
CREATE INDEX "LearningAssessment_tenantId_published_createdAt_idx" ON "LearningAssessment"("tenantId", "published", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "LearningAssessment_tenantId_id_key" ON "LearningAssessment"("tenantId", "id");

-- CreateIndex
CREATE INDEX "LearningQuestionBankItem_tenantId_type_category_active_idx" ON "LearningQuestionBankItem"("tenantId", "type", "category", "active");

-- CreateIndex
CREATE UNIQUE INDEX "LearningQuestionBankItem_tenantId_id_key" ON "LearningQuestionBankItem"("tenantId", "id");

-- CreateIndex
CREATE INDEX "LearningAssessmentAttempt_tenantId_assessmentId_submittedAt_idx" ON "LearningAssessmentAttempt"("tenantId", "assessmentId", "submittedAt");

-- CreateIndex
CREATE INDEX "LearningAssessmentAttempt_tenantId_employeeId_submittedAt_idx" ON "LearningAssessmentAttempt"("tenantId", "employeeId", "submittedAt");

-- CreateIndex
CREATE INDEX "LearningSurvey_tenantId_published_createdAt_idx" ON "LearningSurvey"("tenantId", "published", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "LearningSurvey_tenantId_id_key" ON "LearningSurvey"("tenantId", "id");

-- CreateIndex
CREATE INDEX "LearningSurveyResponse_tenantId_surveyId_submittedAt_idx" ON "LearningSurveyResponse"("tenantId", "surveyId", "submittedAt");

-- CreateIndex
CREATE INDEX "LearningTrainerNote_tenantId_employeeId_createdAt_idx" ON "LearningTrainerNote"("tenantId", "employeeId", "createdAt");

-- AddForeignKey
ALTER TABLE "LearningAssignment" ADD CONSTRAINT "LearningAssignment_tenantId_courseVersionId_fkey" FOREIGN KEY ("tenantId", "courseVersionId") REFERENCES "LearningCourseVersion"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoursewareCategory" ADD CONSTRAINT "CoursewareCategory_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoursewareAsset" ADD CONSTRAINT "CoursewareAsset_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoursewareAsset" ADD CONSTRAINT "CoursewareAsset_tenantId_categoryId_fkey" FOREIGN KEY ("tenantId", "categoryId") REFERENCES "CoursewareCategory"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoursewareAsset" ADD CONSTRAINT "CoursewareAsset_tenantId_createdByUserId_fkey" FOREIGN KEY ("tenantId", "createdByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoursewareAssetVersion" ADD CONSTRAINT "CoursewareAssetVersion_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoursewareAssetVersion" ADD CONSTRAINT "CoursewareAssetVersion_tenantId_assetId_fkey" FOREIGN KEY ("tenantId", "assetId") REFERENCES "CoursewareAsset"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningCourse" ADD CONSTRAINT "LearningCourse_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningCourse" ADD CONSTRAINT "LearningCourse_tenantId_createdByUserId_fkey" FOREIGN KEY ("tenantId", "createdByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningCourseVersion" ADD CONSTRAINT "LearningCourseVersion_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningCourseVersion" ADD CONSTRAINT "LearningCourseVersion_tenantId_courseId_fkey" FOREIGN KEY ("tenantId", "courseId") REFERENCES "LearningCourse"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningPath" ADD CONSTRAINT "LearningPath_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningPathVersion" ADD CONSTRAINT "LearningPathVersion_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningPathVersion" ADD CONSTRAINT "LearningPathVersion_tenantId_pathId_fkey" FOREIGN KEY ("tenantId", "pathId") REFERENCES "LearningPath"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningAssignmentRun" ADD CONSTRAINT "LearningAssignmentRun_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningAssignmentRun" ADD CONSTRAINT "LearningAssignmentRun_tenantId_courseVersionId_fkey" FOREIGN KEY ("tenantId", "courseVersionId") REFERENCES "LearningCourseVersion"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningAssignmentRun" ADD CONSTRAINT "LearningAssignmentRun_tenantId_createdByUserId_fkey" FOREIGN KEY ("tenantId", "createdByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningAssignmentRecipient" ADD CONSTRAINT "LearningAssignmentRecipient_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningAssignmentRecipient" ADD CONSTRAINT "LearningAssignmentRecipient_tenantId_runId_fkey" FOREIGN KEY ("tenantId", "runId") REFERENCES "LearningAssignmentRun"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningAssignmentRecipient" ADD CONSTRAINT "LearningAssignmentRecipient_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningSession" ADD CONSTRAINT "LearningSession_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningSession" ADD CONSTRAINT "LearningSession_tenantId_courseId_fkey" FOREIGN KEY ("tenantId", "courseId") REFERENCES "LearningCourse"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningSession" ADD CONSTRAINT "LearningSession_tenantId_courseVersionId_fkey" FOREIGN KEY ("tenantId", "courseVersionId") REFERENCES "LearningCourseVersion"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningSession" ADD CONSTRAINT "LearningSession_tenantId_createdByUserId_fkey" FOREIGN KEY ("tenantId", "createdByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningEnrollment" ADD CONSTRAINT "LearningEnrollment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningEnrollment" ADD CONSTRAINT "LearningEnrollment_tenantId_sessionId_fkey" FOREIGN KEY ("tenantId", "sessionId") REFERENCES "LearningSession"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningEnrollment" ADD CONSTRAINT "LearningEnrollment_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningAttendanceEvent" ADD CONSTRAINT "LearningAttendanceEvent_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningAttendanceEvent" ADD CONSTRAINT "LearningAttendanceEvent_tenantId_enrollmentId_fkey" FOREIGN KEY ("tenantId", "enrollmentId") REFERENCES "LearningEnrollment"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningAttendanceEvent" ADD CONSTRAINT "LearningAttendanceEvent_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningAttendanceEvent" ADD CONSTRAINT "LearningAttendanceEvent_tenantId_actorUserId_fkey" FOREIGN KEY ("tenantId", "actorUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningAssessment" ADD CONSTRAINT "LearningAssessment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningQuestionBankItem" ADD CONSTRAINT "LearningQuestionBankItem_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningAssessmentAttempt" ADD CONSTRAINT "LearningAssessmentAttempt_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningAssessmentAttempt" ADD CONSTRAINT "LearningAssessmentAttempt_tenantId_assessmentId_fkey" FOREIGN KEY ("tenantId", "assessmentId") REFERENCES "LearningAssessment"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningAssessmentAttempt" ADD CONSTRAINT "LearningAssessmentAttempt_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningSurvey" ADD CONSTRAINT "LearningSurvey_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningSurveyResponse" ADD CONSTRAINT "LearningSurveyResponse_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningSurveyResponse" ADD CONSTRAINT "LearningSurveyResponse_tenantId_surveyId_fkey" FOREIGN KEY ("tenantId", "surveyId") REFERENCES "LearningSurvey"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningSurveyResponse" ADD CONSTRAINT "LearningSurveyResponse_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningTrainerNote" ADD CONSTRAINT "LearningTrainerNote_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningTrainerNote" ADD CONSTRAINT "LearningTrainerNote_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningTrainerNote" ADD CONSTRAINT "LearningTrainerNote_tenantId_authorUserId_fkey" FOREIGN KEY ("tenantId", "authorUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

