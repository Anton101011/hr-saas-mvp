CREATE TYPE "WarningStatus" AS ENUM ('ISSUED','ACKNOWLEDGED','APPEALED','REVIEWED','WITHDRAWN');
CREATE TYPE "ConfidentialReportStatus" AS ENUM ('SUBMITTED','TRIAGED','INVESTIGATING','FEEDBACK_SENT','CLOSED');

CREATE TABLE "WarningRecord" (
 "id" UUID NOT NULL,"tenantId" UUID NOT NULL,"employeeId" UUID NOT NULL,"issuedByUserId" UUID NOT NULL,"reviewedByUserId" UUID,
 "subject" VARCHAR(200) NOT NULL,"details" VARCHAR(4000) NOT NULL,"status" "WarningStatus" NOT NULL DEFAULT 'ISSUED',"version" INTEGER NOT NULL DEFAULT 1,
 "employeeResponse" VARCHAR(2000),"reviewNote" VARCHAR(2000),"createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "acknowledgedAt" TIMESTAMPTZ(3),"reviewedAt" TIMESTAMPTZ(3),CONSTRAINT "WarningRecord_pkey" PRIMARY KEY("id"),
 CONSTRAINT "WarningRecord_version_positive" CHECK("version">0),
 CONSTRAINT "WarningRecord_ack_fact" CHECK (("status" IN ('ACKNOWLEDGED','APPEALED','REVIEWED','WITHDRAWN')) = ("acknowledgedAt" IS NOT NULL)),
 CONSTRAINT "WarningRecord_review_fact" CHECK (("status" IN ('REVIEWED','WITHDRAWN')) = ("reviewedAt" IS NOT NULL AND "reviewedByUserId" IS NOT NULL))
);
CREATE UNIQUE INDEX "WarningRecord_tenantId_id_key" ON "WarningRecord"("tenantId","id");
CREATE INDEX "WarningRecord_tenantId_employeeId_createdAt_idx" ON "WarningRecord"("tenantId","employeeId","createdAt");
CREATE INDEX "WarningRecord_tenantId_status_createdAt_idx" ON "WarningRecord"("tenantId","status","createdAt");
ALTER TABLE "WarningRecord" ADD CONSTRAINT "WarningRecord_tenantId_fkey" FOREIGN KEY("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WarningRecord" ADD CONSTRAINT "WarningRecord_tenantId_employeeId_fkey" FOREIGN KEY("tenantId","employeeId") REFERENCES "Employee"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WarningRecord" ADD CONSTRAINT "WarningRecord_tenantId_issuedByUserId_fkey" FOREIGN KEY("tenantId","issuedByUserId") REFERENCES "User"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WarningRecord" ADD CONSTRAINT "WarningRecord_tenantId_reviewedByUserId_fkey" FOREIGN KEY("tenantId","reviewedByUserId") REFERENCES "User"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "WarningEvent" (
 "id" UUID NOT NULL,"tenantId" UUID NOT NULL,"warningId" UUID NOT NULL,"actorUserId" UUID NOT NULL,"eventType" VARCHAR(40) NOT NULL,"details" JSONB NOT NULL,"createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,CONSTRAINT "WarningEvent_pkey" PRIMARY KEY("id")
);
CREATE UNIQUE INDEX "WarningEvent_tenantId_id_key" ON "WarningEvent"("tenantId","id");
CREATE INDEX "WarningEvent_tenantId_warningId_createdAt_idx" ON "WarningEvent"("tenantId","warningId","createdAt");
ALTER TABLE "WarningEvent" ADD CONSTRAINT "WarningEvent_tenantId_fkey" FOREIGN KEY("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WarningEvent" ADD CONSTRAINT "WarningEvent_tenantId_warningId_fkey" FOREIGN KEY("tenantId","warningId") REFERENCES "WarningRecord"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WarningEvent" ADD CONSTRAINT "WarningEvent_tenantId_actorUserId_fkey" FOREIGN KEY("tenantId","actorUserId") REFERENCES "User"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "ConfidentialReport" (
 "id" UUID NOT NULL,"tenantId" UUID NOT NULL,"subjectEmployeeId" UUID,"category" VARCHAR(80) NOT NULL,"subject" VARCHAR(200) NOT NULL,"details" VARCHAR(8000) NOT NULL,"submitterFeedback" VARCHAR(4000),
 "status" "ConfidentialReportStatus" NOT NULL DEFAULT 'SUBMITTED',"version" INTEGER NOT NULL DEFAULT 1,"createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,CONSTRAINT "ConfidentialReport_pkey" PRIMARY KEY("id"),CONSTRAINT "ConfidentialReport_version_positive" CHECK("version">0)
);
CREATE UNIQUE INDEX "ConfidentialReport_tenantId_id_key" ON "ConfidentialReport"("tenantId","id");
CREATE INDEX "ConfidentialReport_tenantId_status_createdAt_idx" ON "ConfidentialReport"("tenantId","status","createdAt");
ALTER TABLE "ConfidentialReport" ADD CONSTRAINT "ConfidentialReport_tenantId_fkey" FOREIGN KEY("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ConfidentialReport" ADD CONSTRAINT "ConfidentialReport_tenantId_subjectEmployeeId_fkey" FOREIGN KEY("tenantId","subjectEmployeeId") REFERENCES "Employee"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "ConfidentialReportIdentity" (
 "tenantId" UUID NOT NULL,"reportId" UUID NOT NULL,"submitterUserId" UUID,"named" BOOLEAN NOT NULL DEFAULT false,CONSTRAINT "ConfidentialReportIdentity_pkey" PRIMARY KEY("tenantId","reportId"),
 CONSTRAINT "ConfidentialReportIdentity_named_fact" CHECK (("named"=true AND "submitterUserId" IS NOT NULL) OR ("named"=false AND "submitterUserId" IS NULL))
);
ALTER TABLE "ConfidentialReportIdentity" ADD CONSTRAINT "ConfidentialReportIdentity_tenantId_fkey" FOREIGN KEY("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ConfidentialReportIdentity" ADD CONSTRAINT "ConfidentialReportIdentity_tenantId_reportId_fkey" FOREIGN KEY("tenantId","reportId") REFERENCES "ConfidentialReport"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ConfidentialReportIdentity" ADD CONSTRAINT "ConfidentialReportIdentity_tenantId_submitterUserId_fkey" FOREIGN KEY("tenantId","submitterUserId") REFERENCES "User"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "ConfidentialReportEvent" (
 "id" UUID NOT NULL,"tenantId" UUID NOT NULL,"reportId" UUID NOT NULL,"actorUserId" UUID,"eventType" VARCHAR(40) NOT NULL,"note" VARCHAR(4000),"createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,CONSTRAINT "ConfidentialReportEvent_pkey" PRIMARY KEY("id")
);
CREATE UNIQUE INDEX "ConfidentialReportEvent_tenantId_id_key" ON "ConfidentialReportEvent"("tenantId","id");
CREATE INDEX "ConfidentialReportEvent_tenantId_reportId_createdAt_idx" ON "ConfidentialReportEvent"("tenantId","reportId","createdAt");
ALTER TABLE "ConfidentialReportEvent" ADD CONSTRAINT "ConfidentialReportEvent_tenantId_fkey" FOREIGN KEY("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ConfidentialReportEvent" ADD CONSTRAINT "ConfidentialReportEvent_tenantId_reportId_fkey" FOREIGN KEY("tenantId","reportId") REFERENCES "ConfidentialReport"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ConfidentialReportEvent" ADD CONSTRAINT "ConfidentialReportEvent_tenantId_actorUserId_fkey" FOREIGN KEY("tenantId","actorUserId") REFERENCES "User"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION restricted_hr_event_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Restricted workflow history is immutable' USING ERRCODE='23514'; END; $$;
CREATE TRIGGER warning_event_immutable BEFORE UPDATE OR DELETE ON "WarningEvent" FOR EACH ROW EXECUTE FUNCTION restricted_hr_event_immutable();
CREATE TRIGGER confidential_report_event_immutable BEFORE UPDATE OR DELETE ON "ConfidentialReportEvent" FOR EACH ROW EXECUTE FUNCTION restricted_hr_event_immutable();
