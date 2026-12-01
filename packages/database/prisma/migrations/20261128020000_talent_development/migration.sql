CREATE TYPE "DevelopmentPlanStatus" AS ENUM ('ACTIVE', 'COMPLETED', 'ARCHIVED');
CREATE TYPE "DevelopmentActionType" AS ENUM ('COURSE', 'PROJECT', 'MENTORING', 'OTHER');
CREATE TYPE "DevelopmentActionStatus" AS ENUM ('PLANNED', 'COMPLETED', 'CANCELLED');
CREATE TYPE "TalentNominationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED');

CREATE TABLE "DevelopmentPlan" (
  "id" UUID NOT NULL, "tenantId" UUID NOT NULL, "employeeId" UUID NOT NULL, "createdByUserId" UUID NOT NULL,
  "careerTargetProfileId" UUID, "title" VARCHAR(200) NOT NULL, "status" "DevelopmentPlanStatus" NOT NULL DEFAULT 'ACTIVE',
  "version" INTEGER NOT NULL DEFAULT 1, "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DevelopmentPlan_pkey" PRIMARY KEY ("id"), CONSTRAINT "DevelopmentPlan_version_positive" CHECK ("version" > 0)
);
CREATE UNIQUE INDEX "DevelopmentPlan_tenantId_id_key" ON "DevelopmentPlan"("tenantId", "id");
CREATE UNIQUE INDEX "DevelopmentPlan_tenantId_id_employeeId_key" ON "DevelopmentPlan"("tenantId", "id", "employeeId");
CREATE INDEX "DevelopmentPlan_tenantId_employeeId_status_idx" ON "DevelopmentPlan"("tenantId", "employeeId", "status");
ALTER TABLE "DevelopmentPlan" ADD CONSTRAINT "DevelopmentPlan_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DevelopmentPlan" ADD CONSTRAINT "DevelopmentPlan_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DevelopmentPlan" ADD CONSTRAINT "DevelopmentPlan_tenantId_createdByUserId_fkey" FOREIGN KEY ("tenantId", "createdByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DevelopmentPlan" ADD CONSTRAINT "DevelopmentPlan_tenantId_careerTargetProfileId_fkey" FOREIGN KEY ("tenantId", "careerTargetProfileId") REFERENCES "JobProfile"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "DevelopmentGoal" (
  "id" UUID NOT NULL, "tenantId" UUID NOT NULL, "planId" UUID NOT NULL, "employeeId" UUID NOT NULL, "createdByUserId" UUID NOT NULL,
  "competencyId" UUID, "title" VARCHAR(200) NOT NULL, "description" VARCHAR(2000) NOT NULL, "targetDate" DATE,
  "version" INTEGER NOT NULL DEFAULT 1, "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DevelopmentGoal_pkey" PRIMARY KEY ("id"), CONSTRAINT "DevelopmentGoal_version_positive" CHECK ("version" > 0)
);
CREATE UNIQUE INDEX "DevelopmentGoal_tenantId_id_key" ON "DevelopmentGoal"("tenantId", "id");
CREATE UNIQUE INDEX "DevelopmentGoal_tenantId_id_employeeId_key" ON "DevelopmentGoal"("tenantId", "id", "employeeId");
CREATE INDEX "DevelopmentGoal_tenantId_planId_createdAt_idx" ON "DevelopmentGoal"("tenantId", "planId", "createdAt");
ALTER TABLE "DevelopmentGoal" ADD CONSTRAINT "DevelopmentGoal_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DevelopmentGoal" ADD CONSTRAINT "DevelopmentGoal_tenantId_planId_employeeId_fkey" FOREIGN KEY ("tenantId", "planId", "employeeId") REFERENCES "DevelopmentPlan"("tenantId", "id", "employeeId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DevelopmentGoal" ADD CONSTRAINT "DevelopmentGoal_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DevelopmentGoal" ADD CONSTRAINT "DevelopmentGoal_tenantId_createdByUserId_fkey" FOREIGN KEY ("tenantId", "createdByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DevelopmentGoal" ADD CONSTRAINT "DevelopmentGoal_tenantId_competencyId_fkey" FOREIGN KEY ("tenantId", "competencyId") REFERENCES "Competency"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "DevelopmentAction" (
  "id" UUID NOT NULL, "tenantId" UUID NOT NULL, "goalId" UUID NOT NULL, "employeeId" UUID NOT NULL,
  "createdByUserId" UUID NOT NULL, "trainingSessionId" UUID, "type" "DevelopmentActionType" NOT NULL,
  "title" VARCHAR(200) NOT NULL, "details" VARCHAR(2000) NOT NULL, "dueAt" DATE,
  "status" "DevelopmentActionStatus" NOT NULL DEFAULT 'PLANNED', "version" INTEGER NOT NULL DEFAULT 1,
  "completedAt" TIMESTAMPTZ(3), "completionNote" VARCHAR(2000), "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DevelopmentAction_pkey" PRIMARY KEY ("id"), CONSTRAINT "DevelopmentAction_version_positive" CHECK ("version" > 0),
  CONSTRAINT "DevelopmentAction_completion_fact" CHECK (("status" = 'COMPLETED') = ("completedAt" IS NOT NULL))
);
CREATE UNIQUE INDEX "DevelopmentAction_tenantId_id_key" ON "DevelopmentAction"("tenantId", "id");
CREATE INDEX "DevelopmentAction_tenantId_employeeId_status_dueAt_idx" ON "DevelopmentAction"("tenantId", "employeeId", "status", "dueAt");
ALTER TABLE "DevelopmentAction" ADD CONSTRAINT "DevelopmentAction_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DevelopmentAction" ADD CONSTRAINT "DevelopmentAction_tenantId_goalId_employeeId_fkey" FOREIGN KEY ("tenantId", "goalId", "employeeId") REFERENCES "DevelopmentGoal"("tenantId", "id", "employeeId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DevelopmentAction" ADD CONSTRAINT "DevelopmentAction_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DevelopmentAction" ADD CONSTRAINT "DevelopmentAction_tenantId_createdByUserId_fkey" FOREIGN KEY ("tenantId", "createdByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DevelopmentAction" ADD CONSTRAINT "DevelopmentAction_tenantId_trainingSessionId_fkey" FOREIGN KEY ("tenantId", "trainingSessionId") REFERENCES "TrainingSession"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "TalentNomination" (
  "id" UUID NOT NULL, "tenantId" UUID NOT NULL, "employeeId" UUID NOT NULL, "targetPositionId" UUID NOT NULL,
  "nominatedByUserId" UUID NOT NULL, "reviewedByUserId" UUID, "rationale" VARCHAR(2000) NOT NULL, "reviewNote" VARCHAR(2000),
  "status" "TalentNominationStatus" NOT NULL DEFAULT 'PENDING', "version" INTEGER NOT NULL DEFAULT 1,
  "nominatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "reviewedAt" TIMESTAMPTZ(3),
  CONSTRAINT "TalentNomination_pkey" PRIMARY KEY ("id"), CONSTRAINT "TalentNomination_version_positive" CHECK ("version" > 0),
  CONSTRAINT "TalentNomination_review_fact" CHECK (("status" = 'PENDING') = ("reviewedAt" IS NULL AND "reviewedByUserId" IS NULL))
);
CREATE UNIQUE INDEX "TalentNomination_tenantId_id_key" ON "TalentNomination"("tenantId", "id");
CREATE INDEX "TalentNomination_tenantId_status_nominatedAt_idx" ON "TalentNomination"("tenantId", "status", "nominatedAt");
CREATE INDEX "TalentNomination_tenantId_employeeId_nominatedAt_idx" ON "TalentNomination"("tenantId", "employeeId", "nominatedAt");
ALTER TABLE "TalentNomination" ADD CONSTRAINT "TalentNomination_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TalentNomination" ADD CONSTRAINT "TalentNomination_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TalentNomination" ADD CONSTRAINT "TalentNomination_tenantId_targetPositionId_fkey" FOREIGN KEY ("tenantId", "targetPositionId") REFERENCES "Position"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TalentNomination" ADD CONSTRAINT "TalentNomination_tenantId_nominatedByUserId_fkey" FOREIGN KEY ("tenantId", "nominatedByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TalentNomination" ADD CONSTRAINT "TalentNomination_tenantId_reviewedByUserId_fkey" FOREIGN KEY ("tenantId", "reviewedByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "TalentNominationEvent" (
  "id" UUID NOT NULL, "tenantId" UUID NOT NULL, "nominationId" UUID NOT NULL, "actorUserId" UUID NOT NULL,
  "eventType" VARCHAR(40) NOT NULL, "details" JSONB NOT NULL, "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TalentNominationEvent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "TalentNominationEvent_tenantId_id_key" ON "TalentNominationEvent"("tenantId", "id");
CREATE INDEX "TalentNominationEvent_tenantId_nominationId_createdAt_idx" ON "TalentNominationEvent"("tenantId", "nominationId", "createdAt");
ALTER TABLE "TalentNominationEvent" ADD CONSTRAINT "TalentNominationEvent_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TalentNominationEvent" ADD CONSTRAINT "TalentNominationEvent_tenantId_nominationId_fkey" FOREIGN KEY ("tenantId", "nominationId") REFERENCES "TalentNomination"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TalentNominationEvent" ADD CONSTRAINT "TalentNominationEvent_tenantId_actorUserId_fkey" FOREIGN KEY ("tenantId", "actorUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION talent_nomination_event_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Talent nomination events are immutable' USING ERRCODE = '23514';
END;
$$;
CREATE TRIGGER talent_nomination_event_immutable_trigger BEFORE UPDATE OR DELETE ON "TalentNominationEvent"
FOR EACH ROW EXECUTE FUNCTION talent_nomination_event_immutable();
