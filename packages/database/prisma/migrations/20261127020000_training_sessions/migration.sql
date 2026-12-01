CREATE TYPE "TrainingCourseStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');
CREATE TYPE "TrainingSessionStatus" AS ENUM ('SCHEDULED', 'CANCELLED', 'COMPLETED');
CREATE TYPE "TrainingParticipationStatus" AS ENUM ('ENROLLED', 'ATTENDED', 'ABSENT', 'CANCELLED');

CREATE TABLE "TrainingCourse" (
  "id" UUID NOT NULL,
  "tenantId" UUID NOT NULL,
  "createdByUserId" UUID NOT NULL,
  "title" VARCHAR(200) NOT NULL,
  "description" VARCHAR(4000),
  "status" "TrainingCourseStatus" NOT NULL DEFAULT 'DRAFT',
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "TrainingCourse_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TrainingCourse_version_positive" CHECK ("version" > 0)
);
CREATE UNIQUE INDEX "TrainingCourse_tenantId_id_key" ON "TrainingCourse"("tenantId", "id");
CREATE INDEX "TrainingCourse_tenantId_status_updatedAt_idx" ON "TrainingCourse"("tenantId", "status", "updatedAt");
ALTER TABLE "TrainingCourse" ADD CONSTRAINT "TrainingCourse_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TrainingCourse" ADD CONSTRAINT "TrainingCourse_tenantId_createdByUserId_fkey" FOREIGN KEY ("tenantId", "createdByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "TrainingSession" (
  "id" UUID NOT NULL,
  "tenantId" UUID NOT NULL,
  "courseId" UUID NOT NULL,
  "createdByUserId" UUID NOT NULL,
  "startsAt" TIMESTAMPTZ(3) NOT NULL,
  "endsAt" TIMESTAMPTZ(3) NOT NULL,
  "location" VARCHAR(200),
  "capacity" INTEGER,
  "status" "TrainingSessionStatus" NOT NULL DEFAULT 'SCHEDULED',
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TrainingSession_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TrainingSession_interval_valid" CHECK ("endsAt" > "startsAt"),
  CONSTRAINT "TrainingSession_capacity_positive" CHECK ("capacity" IS NULL OR "capacity" > 0),
  CONSTRAINT "TrainingSession_version_positive" CHECK ("version" > 0)
);
CREATE UNIQUE INDEX "TrainingSession_tenantId_id_key" ON "TrainingSession"("tenantId", "id");
CREATE UNIQUE INDEX "TrainingSession_tenantId_id_courseId_key" ON "TrainingSession"("tenantId", "id", "courseId");
CREATE INDEX "TrainingSession_tenantId_startsAt_status_idx" ON "TrainingSession"("tenantId", "startsAt", "status");
ALTER TABLE "TrainingSession" ADD CONSTRAINT "TrainingSession_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TrainingSession" ADD CONSTRAINT "TrainingSession_tenantId_courseId_fkey" FOREIGN KEY ("tenantId", "courseId") REFERENCES "TrainingCourse"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TrainingSession" ADD CONSTRAINT "TrainingSession_tenantId_createdByUserId_fkey" FOREIGN KEY ("tenantId", "createdByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "TrainingParticipation" (
  "id" UUID NOT NULL,
  "tenantId" UUID NOT NULL,
  "sessionId" UUID NOT NULL,
  "employeeId" UUID NOT NULL,
  "enrolledByUserId" UUID NOT NULL,
  "recordedByUserId" UUID,
  "status" "TrainingParticipationStatus" NOT NULL DEFAULT 'ENROLLED',
  "enrolledAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "recordedAt" TIMESTAMPTZ(3),
  "version" INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT "TrainingParticipation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TrainingParticipation_version_positive" CHECK ("version" > 0),
  CONSTRAINT "TrainingParticipation_recorded_fact" CHECK (("status" IN ('ATTENDED', 'ABSENT')) = ("recordedAt" IS NOT NULL AND "recordedByUserId" IS NOT NULL))
);
CREATE UNIQUE INDEX "TrainingParticipation_tenantId_id_sessionId_employeeId_key" ON "TrainingParticipation"("tenantId", "id", "sessionId", "employeeId");
CREATE UNIQUE INDEX "TrainingParticipation_tenantId_sessionId_employeeId_key" ON "TrainingParticipation"("tenantId", "sessionId", "employeeId");
CREATE INDEX "TrainingParticipation_tenantId_employeeId_enrolledAt_idx" ON "TrainingParticipation"("tenantId", "employeeId", "enrolledAt");
ALTER TABLE "TrainingParticipation" ADD CONSTRAINT "TrainingParticipation_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TrainingParticipation" ADD CONSTRAINT "TrainingParticipation_tenantId_sessionId_fkey" FOREIGN KEY ("tenantId", "sessionId") REFERENCES "TrainingSession"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TrainingParticipation" ADD CONSTRAINT "TrainingParticipation_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TrainingParticipation" ADD CONSTRAINT "TrainingParticipation_tenantId_enrolledByUserId_fkey" FOREIGN KEY ("tenantId", "enrolledByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TrainingParticipation" ADD CONSTRAINT "TrainingParticipation_tenantId_recordedByUserId_fkey" FOREIGN KEY ("tenantId", "recordedByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "TrainingFeedback" (
  "id" UUID NOT NULL,
  "tenantId" UUID NOT NULL,
  "participationId" UUID NOT NULL,
  "sessionId" UUID NOT NULL,
  "employeeId" UUID NOT NULL,
  "rating" INTEGER NOT NULL,
  "comments" VARCHAR(2000),
  "submittedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TrainingFeedback_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TrainingFeedback_rating_valid" CHECK ("rating" BETWEEN 1 AND 5)
);
CREATE UNIQUE INDEX "TrainingFeedback_tenantId_participationId_key" ON "TrainingFeedback"("tenantId", "participationId");
CREATE UNIQUE INDEX "TrainingFeedback_tenantId_participationId_sessionId_employeeId_key" ON "TrainingFeedback"("tenantId", "participationId", "sessionId", "employeeId");
CREATE INDEX "TrainingFeedback_tenantId_sessionId_submittedAt_idx" ON "TrainingFeedback"("tenantId", "sessionId", "submittedAt");
ALTER TABLE "TrainingFeedback" ADD CONSTRAINT "TrainingFeedback_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TrainingFeedback" ADD CONSTRAINT "TrainingFeedback_tenantId_participationId_sessionId_employeeId_fkey" FOREIGN KEY ("tenantId", "participationId", "sessionId", "employeeId") REFERENCES "TrainingParticipation"("tenantId", "id", "sessionId", "employeeId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TrainingFeedback" ADD CONSTRAINT "TrainingFeedback_tenantId_sessionId_fkey" FOREIGN KEY ("tenantId", "sessionId") REFERENCES "TrainingSession"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TrainingFeedback" ADD CONSTRAINT "TrainingFeedback_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION training_feedback_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Training feedback is immutable' USING ERRCODE = '23514';
END;
$$;
CREATE TRIGGER training_feedback_immutable_trigger BEFORE UPDATE OR DELETE ON "TrainingFeedback"
FOR EACH ROW EXECUTE FUNCTION training_feedback_immutable();
