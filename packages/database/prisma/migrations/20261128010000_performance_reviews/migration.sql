CREATE TYPE "PerformanceCycleStatus" AS ENUM ('DRAFT', 'OPEN', 'CLOSED');
CREATE TYPE "PerformanceReviewStatus" AS ENUM ('DRAFT', 'SELF_SUBMITTED', 'MANAGER_SUBMITTED', 'ACKNOWLEDGED', 'APPEALED', 'APPEAL_RESOLVED');
CREATE TYPE "PerformanceAppealOutcome" AS ENUM ('UPHELD', 'REVISED');

CREATE TABLE "PerformanceCycle" (
  "id" UUID NOT NULL, "tenantId" UUID NOT NULL, "createdByUserId" UUID NOT NULL,
  "name" VARCHAR(160) NOT NULL, "startsAt" TIMESTAMPTZ(3) NOT NULL, "endsAt" TIMESTAMPTZ(3) NOT NULL,
  "status" "PerformanceCycleStatus" NOT NULL DEFAULT 'DRAFT', "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PerformanceCycle_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PerformanceCycle_interval_valid" CHECK ("endsAt" > "startsAt"),
  CONSTRAINT "PerformanceCycle_version_positive" CHECK ("version" > 0)
);
CREATE UNIQUE INDEX "PerformanceCycle_tenantId_id_key" ON "PerformanceCycle"("tenantId", "id");
CREATE UNIQUE INDEX "PerformanceCycle_tenantId_name_key" ON "PerformanceCycle"("tenantId", "name");
CREATE INDEX "PerformanceCycle_tenantId_status_startsAt_idx" ON "PerformanceCycle"("tenantId", "status", "startsAt");
ALTER TABLE "PerformanceCycle" ADD CONSTRAINT "PerformanceCycle_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PerformanceCycle" ADD CONSTRAINT "PerformanceCycle_tenantId_createdByUserId_fkey" FOREIGN KEY ("tenantId", "createdByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "PerformanceReview" (
  "id" UUID NOT NULL, "tenantId" UUID NOT NULL, "cycleId" UUID NOT NULL, "employeeId" UUID NOT NULL,
  "managerUserId" UUID NOT NULL, "createdByUserId" UUID NOT NULL, "appealResolvedByUserId" UUID,
  "status" "PerformanceReviewStatus" NOT NULL DEFAULT 'DRAFT', "version" INTEGER NOT NULL DEFAULT 1,
  "selfSummary" VARCHAR(4000), "managerSummary" VARCHAR(4000), "managerScore" DECIMAL(4,2), "appealNote" VARCHAR(2000),
  "appealOutcome" "PerformanceAppealOutcome", "appealResolutionNote" VARCHAR(2000),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "selfSubmittedAt" TIMESTAMPTZ(3),
  "managerSubmittedAt" TIMESTAMPTZ(3), "respondedAt" TIMESTAMPTZ(3), "appealResolvedAt" TIMESTAMPTZ(3),
  CONSTRAINT "PerformanceReview_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PerformanceReview_version_positive" CHECK ("version" > 0),
  CONSTRAINT "PerformanceReview_score_valid" CHECK ("managerScore" IS NULL OR ("managerScore" >= 0 AND "managerScore" <= 5)),
  CONSTRAINT "PerformanceReview_self_submission_fact" CHECK (("status" IN ('DRAFT')) = ("selfSubmittedAt" IS NULL)),
  CONSTRAINT "PerformanceReview_manager_submission_fact" CHECK (("status" IN ('MANAGER_SUBMITTED', 'ACKNOWLEDGED', 'APPEALED', 'APPEAL_RESOLVED')) = ("managerSubmittedAt" IS NOT NULL AND "managerScore" IS NOT NULL AND "managerSummary" IS NOT NULL)),
  CONSTRAINT "PerformanceReview_response_fact" CHECK (("status" IN ('ACKNOWLEDGED', 'APPEALED', 'APPEAL_RESOLVED')) = ("respondedAt" IS NOT NULL)),
  CONSTRAINT "PerformanceReview_appeal_fact" CHECK (("status" IN ('APPEALED', 'APPEAL_RESOLVED')) = ("appealNote" IS NOT NULL)),
  CONSTRAINT "PerformanceReview_appeal_resolution_fact" CHECK (("status" = 'APPEAL_RESOLVED') = ("appealOutcome" IS NOT NULL AND "appealResolutionNote" IS NOT NULL AND "appealResolvedAt" IS NOT NULL AND "appealResolvedByUserId" IS NOT NULL))
);
CREATE UNIQUE INDEX "PerformanceReview_tenantId_id_key" ON "PerformanceReview"("tenantId", "id");
CREATE UNIQUE INDEX "PerformanceReview_tenantId_id_cycleId_employeeId_key" ON "PerformanceReview"("tenantId", "id", "cycleId", "employeeId");
CREATE UNIQUE INDEX "PerformanceReview_tenantId_cycleId_employeeId_key" ON "PerformanceReview"("tenantId", "cycleId", "employeeId");
CREATE INDEX "PerformanceReview_tenantId_managerUserId_status_idx" ON "PerformanceReview"("tenantId", "managerUserId", "status");
CREATE INDEX "PerformanceReview_tenantId_employeeId_createdAt_idx" ON "PerformanceReview"("tenantId", "employeeId", "createdAt");
ALTER TABLE "PerformanceReview" ADD CONSTRAINT "PerformanceReview_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PerformanceReview" ADD CONSTRAINT "PerformanceReview_tenantId_cycleId_fkey" FOREIGN KEY ("tenantId", "cycleId") REFERENCES "PerformanceCycle"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PerformanceReview" ADD CONSTRAINT "PerformanceReview_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PerformanceReview" ADD CONSTRAINT "PerformanceReview_tenantId_managerUserId_fkey" FOREIGN KEY ("tenantId", "managerUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PerformanceReview" ADD CONSTRAINT "PerformanceReview_tenantId_createdByUserId_fkey" FOREIGN KEY ("tenantId", "createdByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PerformanceReview" ADD CONSTRAINT "PerformanceReview_tenantId_appealResolvedByUserId_fkey" FOREIGN KEY ("tenantId", "appealResolvedByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "PerformanceGoal" (
  "id" UUID NOT NULL, "tenantId" UUID NOT NULL, "reviewId" UUID NOT NULL, "cycleId" UUID NOT NULL,
  "employeeId" UUID NOT NULL, "createdByUserId" UUID NOT NULL, "title" VARCHAR(200) NOT NULL,
  "target" VARCHAR(2000) NOT NULL, "weight" INTEGER NOT NULL, "selfResult" VARCHAR(2000), "managerResult" VARCHAR(2000),
  "version" INTEGER NOT NULL DEFAULT 1, "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PerformanceGoal_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PerformanceGoal_weight_valid" CHECK ("weight" BETWEEN 1 AND 100),
  CONSTRAINT "PerformanceGoal_version_positive" CHECK ("version" > 0)
);
CREATE UNIQUE INDEX "PerformanceGoal_tenantId_id_key" ON "PerformanceGoal"("tenantId", "id");
CREATE INDEX "PerformanceGoal_tenantId_reviewId_createdAt_idx" ON "PerformanceGoal"("tenantId", "reviewId", "createdAt");
ALTER TABLE "PerformanceGoal" ADD CONSTRAINT "PerformanceGoal_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PerformanceGoal" ADD CONSTRAINT "PerformanceGoal_tenantId_reviewId_cycleId_employeeId_fkey" FOREIGN KEY ("tenantId", "reviewId", "cycleId", "employeeId") REFERENCES "PerformanceReview"("tenantId", "id", "cycleId", "employeeId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PerformanceGoal" ADD CONSTRAINT "PerformanceGoal_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PerformanceGoal" ADD CONSTRAINT "PerformanceGoal_tenantId_createdByUserId_fkey" FOREIGN KEY ("tenantId", "createdByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "PerformanceReviewEvent" (
  "id" UUID NOT NULL, "tenantId" UUID NOT NULL, "reviewId" UUID NOT NULL, "actorUserId" UUID NOT NULL,
  "eventType" VARCHAR(40) NOT NULL, "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "details" JSONB NOT NULL,
  CONSTRAINT "PerformanceReviewEvent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PerformanceReviewEvent_tenantId_id_key" ON "PerformanceReviewEvent"("tenantId", "id");
CREATE INDEX "PerformanceReviewEvent_tenantId_reviewId_createdAt_idx" ON "PerformanceReviewEvent"("tenantId", "reviewId", "createdAt");
ALTER TABLE "PerformanceReviewEvent" ADD CONSTRAINT "PerformanceReviewEvent_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PerformanceReviewEvent" ADD CONSTRAINT "PerformanceReviewEvent_tenantId_reviewId_fkey" FOREIGN KEY ("tenantId", "reviewId") REFERENCES "PerformanceReview"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PerformanceReviewEvent" ADD CONSTRAINT "PerformanceReviewEvent_tenantId_actorUserId_fkey" FOREIGN KEY ("tenantId", "actorUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION performance_review_event_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Performance review events are immutable' USING ERRCODE = '23514';
END;
$$;
CREATE TRIGGER performance_review_event_immutable_trigger BEFORE UPDATE OR DELETE ON "PerformanceReviewEvent"
FOR EACH ROW EXECUTE FUNCTION performance_review_event_immutable();
