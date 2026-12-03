CREATE TABLE "LearningCourseCompetency" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "courseVersionId" UUID NOT NULL,
    "competencyId" UUID NOT NULL,
    "targetLevel" INTEGER NOT NULL,
    "required" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "LearningCourseCompetency_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LearningCourseCompetency_tenantId_id_key"
ON "LearningCourseCompetency"("tenantId", "id");
CREATE UNIQUE INDEX "LearningCourseCompetency_tenantId_courseVersionId_competencyId_key"
ON "LearningCourseCompetency"("tenantId", "courseVersionId", "competencyId");
CREATE INDEX "LearningCourseCompetency_tenantId_competencyId_targetLevel_idx"
ON "LearningCourseCompetency"("tenantId", "competencyId", "targetLevel");

ALTER TABLE "LearningCourseCompetency" ADD CONSTRAINT "LearningCourseCompetency_tenantId_fkey"
FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LearningCourseCompetency" ADD CONSTRAINT "LearningCourseCompetency_tenantId_courseVersionId_fkey"
FOREIGN KEY ("tenantId", "courseVersionId") REFERENCES "LearningCourseVersion"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LearningCourseCompetency" ADD CONSTRAINT "LearningCourseCompetency_tenantId_competencyId_fkey"
FOREIGN KEY ("tenantId", "competencyId") REFERENCES "Competency"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
