-- CreateTable
CREATE TABLE "Competency" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "maxLevel" INTEGER NOT NULL DEFAULT 5,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Competency_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobProfile" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "jobId" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "state" TEXT NOT NULL DEFAULT 'DRAFT',
    "draft" JSONB NOT NULL,
    "requestedById" UUID,
    "reviewerId" UUID,
    "reason" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "JobProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobProfileVersion" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "profileId" UUID NOT NULL,
    "versionNo" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT '',
    "responsibilities" TEXT NOT NULL,
    "qualifications" TEXT NOT NULL,
    "jdVersionId" UUID,
    "publishedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JobProfileVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProfileRequirement" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "profileVersionId" UUID NOT NULL,
    "competencyId" UUID NOT NULL,
    "targetLevel" INTEGER NOT NULL,
    "weight" INTEGER NOT NULL,
    "required" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "ProfileRequirement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PositionProfileBinding" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "positionId" UUID NOT NULL,
    "profileVersionId" UUID NOT NULL,
    "validFrom" TIMESTAMPTZ(3) NOT NULL,
    "validTo" TIMESTAMPTZ(3),
    "cancelledAt" TIMESTAMPTZ(3),
    "reason" TEXT NOT NULL,

    CONSTRAINT "PositionProfileBinding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompetencyAssessment" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "competencyId" UUID NOT NULL,
    "level" INTEGER NOT NULL,
    "evidence" TEXT NOT NULL,
    "assessorUserId" UUID NOT NULL,
    "assessedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "validUntil" TIMESTAMPTZ(3),
    "recordedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CompetencyAssessment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JDDraft" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "jdId" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "language" TEXT NOT NULL DEFAULT 'zh-CN',
    "content" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'DRAFT',
    "requestedById" UUID,
    "reviewerId" UUID,
    "reason" TEXT NOT NULL DEFAULT '',
    "publishedVersionId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "JDDraft_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Competency_tenantId_id_key" ON "Competency"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Competency_tenantId_code_key" ON "Competency"("tenantId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "JobProfile_tenantId_id_key" ON "JobProfile"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "JobProfile_tenantId_code_key" ON "JobProfile"("tenantId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "JobProfileVersion_tenantId_id_key" ON "JobProfileVersion"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "JobProfileVersion_tenantId_profileId_versionNo_key" ON "JobProfileVersion"("tenantId", "profileId", "versionNo");

-- CreateIndex
CREATE UNIQUE INDEX "ProfileRequirement_tenantId_id_key" ON "ProfileRequirement"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ProfileRequirement_tenantId_profileVersionId_competencyId_key" ON "ProfileRequirement"("tenantId", "profileVersionId", "competencyId");

-- CreateIndex
CREATE INDEX "PositionProfileBinding_tenantId_positionId_validFrom_idx" ON "PositionProfileBinding"("tenantId", "positionId", "validFrom");

-- CreateIndex
CREATE UNIQUE INDEX "PositionProfileBinding_tenantId_id_key" ON "PositionProfileBinding"("tenantId", "id");

-- CreateIndex
CREATE INDEX "CompetencyAssessment_tenantId_employeeId_assessedAt_idx" ON "CompetencyAssessment"("tenantId", "employeeId", "assessedAt");

-- CreateIndex
CREATE UNIQUE INDEX "CompetencyAssessment_tenantId_id_key" ON "CompetencyAssessment"("tenantId", "id");

-- CreateIndex
CREATE INDEX "JDDraft_tenantId_publishedVersionId_idx" ON "JDDraft"("tenantId", "publishedVersionId");

-- CreateIndex
CREATE UNIQUE INDEX "JDDraft_tenantId_id_key" ON "JDDraft"("tenantId", "id");

-- AddForeignKey
ALTER TABLE "Competency" ADD CONSTRAINT "Competency_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobProfile" ADD CONSTRAINT "JobProfile_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobProfile" ADD CONSTRAINT "JobProfile_tenantId_jobId_fkey" FOREIGN KEY ("tenantId", "jobId") REFERENCES "Job"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobProfile" ADD CONSTRAINT "JobProfile_tenantId_requestedById_fkey" FOREIGN KEY ("tenantId", "requestedById") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobProfile" ADD CONSTRAINT "JobProfile_tenantId_reviewerId_fkey" FOREIGN KEY ("tenantId", "reviewerId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobProfileVersion" ADD CONSTRAINT "JobProfileVersion_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobProfileVersion" ADD CONSTRAINT "JobProfileVersion_tenantId_profileId_fkey" FOREIGN KEY ("tenantId", "profileId") REFERENCES "JobProfile"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobProfileVersion" ADD CONSTRAINT "JobProfileVersion_tenantId_jdVersionId_fkey" FOREIGN KEY ("tenantId", "jdVersionId") REFERENCES "JDVersion"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProfileRequirement" ADD CONSTRAINT "ProfileRequirement_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProfileRequirement" ADD CONSTRAINT "ProfileRequirement_tenantId_profileVersionId_fkey" FOREIGN KEY ("tenantId", "profileVersionId") REFERENCES "JobProfileVersion"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProfileRequirement" ADD CONSTRAINT "ProfileRequirement_tenantId_competencyId_fkey" FOREIGN KEY ("tenantId", "competencyId") REFERENCES "Competency"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PositionProfileBinding" ADD CONSTRAINT "PositionProfileBinding_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PositionProfileBinding" ADD CONSTRAINT "PositionProfileBinding_tenantId_positionId_fkey" FOREIGN KEY ("tenantId", "positionId") REFERENCES "Position"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PositionProfileBinding" ADD CONSTRAINT "PositionProfileBinding_tenantId_profileVersionId_fkey" FOREIGN KEY ("tenantId", "profileVersionId") REFERENCES "JobProfileVersion"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompetencyAssessment" ADD CONSTRAINT "CompetencyAssessment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompetencyAssessment" ADD CONSTRAINT "CompetencyAssessment_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompetencyAssessment" ADD CONSTRAINT "CompetencyAssessment_tenantId_competencyId_fkey" FOREIGN KEY ("tenantId", "competencyId") REFERENCES "Competency"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompetencyAssessment" ADD CONSTRAINT "CompetencyAssessment_tenantId_assessorUserId_fkey" FOREIGN KEY ("tenantId", "assessorUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JDDraft" ADD CONSTRAINT "JDDraft_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JDDraft" ADD CONSTRAINT "JDDraft_tenantId_jdId_fkey" FOREIGN KEY ("tenantId", "jdId") REFERENCES "JobDescription"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JDDraft" ADD CONSTRAINT "JDDraft_tenantId_requestedById_fkey" FOREIGN KEY ("tenantId", "requestedById") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JDDraft" ADD CONSTRAINT "JDDraft_tenantId_reviewerId_fkey" FOREIGN KEY ("tenantId", "reviewerId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JDDraft" ADD CONSTRAINT "JDDraft_tenantId_publishedVersionId_fkey" FOREIGN KEY ("tenantId", "publishedVersionId") REFERENCES "JDVersion"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Keep published standards stable and staffing links half-open.
ALTER TABLE "Competency" ADD CONSTRAINT "competency_scale_bounds" CHECK ("maxLevel" BETWEEN 1 AND 100);
ALTER TABLE "JobProfile" ADD CONSTRAINT "job_profile_state" CHECK (state IN ('DRAFT','PENDING','PUBLISHED','REJECTED','RETIRED'));
ALTER TABLE "JobProfile" ADD CONSTRAINT "job_profile_version_positive" CHECK (version > 0);
ALTER TABLE "JobProfileVersion" ADD CONSTRAINT "job_profile_version_no_positive" CHECK ("versionNo" > 0);
ALTER TABLE "ProfileRequirement" ADD CONSTRAINT "profile_requirement_level_weight" CHECK ("targetLevel" BETWEEN 1 AND 100 AND weight BETWEEN 1 AND 1000);
ALTER TABLE "CompetencyAssessment" ADD CONSTRAINT "assessment_level_evidence" CHECK (level BETWEEN 1 AND 100 AND length(trim(evidence)) >= 3 AND ("validUntil" IS NULL OR "validUntil" > "assessedAt"));
ALTER TABLE "PositionProfileBinding" ADD CONSTRAINT "position_profile_period" CHECK ("validTo" IS NULL OR "validTo" > "validFrom");
ALTER TABLE "PositionProfileBinding" ADD CONSTRAINT "position_profile_no_overlap" EXCLUDE USING gist ("tenantId" WITH =,"positionId" WITH =,tstzrange("validFrom","validTo",'[)') WITH &&) WHERE ("cancelledAt" IS NULL);
ALTER TABLE "JDDraft" ADD CONSTRAINT "jd_draft_state" CHECK (state IN ('DRAFT','PENDING','PUBLISHED','REJECTED','RETIRED'));
ALTER TABLE "JDDraft" ADD CONSTRAINT "jd_draft_version_positive" CHECK (version > 0);
CREATE FUNCTION reject_published_standard_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Published standard or assessment is immutable; create a new version' USING ERRCODE='23514'; END;
$$;
CREATE TRIGGER immutable_job_profile_version BEFORE UPDATE ON "JobProfileVersion" FOR EACH ROW EXECUTE FUNCTION reject_published_standard_update();
CREATE TRIGGER immutable_profile_requirement BEFORE UPDATE ON "ProfileRequirement" FOR EACH ROW EXECUTE FUNCTION reject_published_standard_update();
CREATE TRIGGER immutable_competency_assessment BEFORE UPDATE ON "CompetencyAssessment" FOR EACH ROW EXECUTE FUNCTION reject_published_standard_update();

ALTER TABLE "JobProfile" ADD CONSTRAINT "profile_independent_review" CHECK ("reviewerId" IS NULL OR "reviewerId"<>"requestedById");
ALTER TABLE "JDDraft" ADD CONSTRAINT "jd_independent_review" CHECK ("reviewerId" IS NULL OR "reviewerId"<>"requestedById");
ALTER TABLE "JDDraft" ADD CONSTRAINT "published_draft_has_version" CHECK (state NOT IN ('PUBLISHED','RETIRED') OR "publishedVersionId" IS NOT NULL);
