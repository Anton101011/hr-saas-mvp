CREATE TYPE "CertificateType" AS ENUM ('EMPLOYMENT', 'PAYROLL');
CREATE TYPE "CertificateRequestStatus" AS ENUM ('PENDING', 'ISSUED', 'REJECTED', 'CANCELLED');

CREATE UNIQUE INDEX "Payslip_tenantId_id_employeeId_key" ON "Payslip"("tenantId", "id", "employeeId");
CREATE UNIQUE INDEX "OrganizationIdentityVersion_tenantId_id_identityId_key" ON "OrganizationIdentityVersion"("tenantId", "id", "identityId");

CREATE TABLE "CertificateRequest" (
  "id" UUID NOT NULL,
  "tenantId" UUID NOT NULL,
  "employeeId" UUID NOT NULL,
  "requesterUserId" UUID NOT NULL,
  "reviewedByUserId" UUID,
  "type" "CertificateType" NOT NULL,
  "status" "CertificateRequestStatus" NOT NULL DEFAULT 'PENDING',
  "sourcePayslipId" UUID,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewedAt" TIMESTAMPTZ(3),
  "reviewNote" VARCHAR(1000),
  CONSTRAINT "CertificateRequest_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CertificateRequest_version_positive" CHECK ("version" > 0),
  CONSTRAINT "CertificateRequest_source_matches_type" CHECK (("type" = 'PAYROLL' AND "sourcePayslipId" IS NOT NULL) OR ("type" = 'EMPLOYMENT' AND "sourcePayslipId" IS NULL))
);

CREATE TABLE "CertificateIssue" (
  "id" UUID NOT NULL,
  "tenantId" UUID NOT NULL,
  "requestId" UUID NOT NULL,
  "employeeId" UUID NOT NULL,
  "issuedByUserId" UUID NOT NULL,
  "issuerIdentityId" UUID NOT NULL,
  "issuerIdentityVersionId" UUID NOT NULL,
  "sourcePayslipId" UUID,
  "type" "CertificateType" NOT NULL,
  "templateVersion" INTEGER NOT NULL DEFAULT 1,
  "issuedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "snapshot" JSONB NOT NULL,
  CONSTRAINT "CertificateIssue_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CertificateIssue_template_version_positive" CHECK ("templateVersion" > 0),
  CONSTRAINT "CertificateIssue_source_matches_type" CHECK (("type" = 'PAYROLL' AND "sourcePayslipId" IS NOT NULL) OR ("type" = 'EMPLOYMENT' AND "sourcePayslipId" IS NULL))
);

CREATE UNIQUE INDEX "CertificateRequest_tenantId_id_key" ON "CertificateRequest"("tenantId", "id");
CREATE UNIQUE INDEX "CertificateRequest_tenantId_id_employeeId_key" ON "CertificateRequest"("tenantId", "id", "employeeId");
CREATE INDEX "CertificateRequest_tenantId_employeeId_createdAt_idx" ON "CertificateRequest"("tenantId", "employeeId", "createdAt");
CREATE INDEX "CertificateRequest_tenantId_status_createdAt_idx" ON "CertificateRequest"("tenantId", "status", "createdAt");
CREATE UNIQUE INDEX "CertificateIssue_tenantId_id_key" ON "CertificateIssue"("tenantId", "id");
CREATE UNIQUE INDEX "CertificateIssue_tenantId_requestId_key" ON "CertificateIssue"("tenantId", "requestId");
CREATE UNIQUE INDEX "CertificateIssue_tenantId_requestId_employeeId_key" ON "CertificateIssue"("tenantId", "requestId", "employeeId");
CREATE INDEX "CertificateIssue_tenantId_employeeId_issuedAt_idx" ON "CertificateIssue"("tenantId", "employeeId", "issuedAt");

ALTER TABLE "CertificateRequest" ADD CONSTRAINT "CertificateRequest_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CertificateRequest" ADD CONSTRAINT "CertificateRequest_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CertificateRequest" ADD CONSTRAINT "CertificateRequest_tenantId_requesterUserId_fkey" FOREIGN KEY ("tenantId", "requesterUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CertificateRequest" ADD CONSTRAINT "CertificateRequest_tenantId_reviewedByUserId_fkey" FOREIGN KEY ("tenantId", "reviewedByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CertificateRequest" ADD CONSTRAINT "CertificateRequest_tenantId_sourcePayslipId_employeeId_fkey" FOREIGN KEY ("tenantId", "sourcePayslipId", "employeeId") REFERENCES "Payslip"("tenantId", "id", "employeeId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CertificateIssue" ADD CONSTRAINT "CertificateIssue_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CertificateIssue" ADD CONSTRAINT "CertificateIssue_tenantId_requestId_employeeId_fkey" FOREIGN KEY ("tenantId", "requestId", "employeeId") REFERENCES "CertificateRequest"("tenantId", "id", "employeeId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CertificateIssue" ADD CONSTRAINT "CertificateIssue_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CertificateIssue" ADD CONSTRAINT "CertificateIssue_tenantId_issuedByUserId_fkey" FOREIGN KEY ("tenantId", "issuedByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CertificateIssue" ADD CONSTRAINT "CertificateIssue_tenantId_issuerIdentityId_fkey" FOREIGN KEY ("tenantId", "issuerIdentityId") REFERENCES "OrganizationIdentity"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CertificateIssue" ADD CONSTRAINT "CertificateIssue_tenantId_issuerIdentityVersionId_issuerIdentityId_fkey" FOREIGN KEY ("tenantId", "issuerIdentityVersionId", "issuerIdentityId") REFERENCES "OrganizationIdentityVersion"("tenantId", "id", "identityId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CertificateIssue" ADD CONSTRAINT "CertificateIssue_tenantId_sourcePayslipId_employeeId_fkey" FOREIGN KEY ("tenantId", "sourcePayslipId", "employeeId") REFERENCES "Payslip"("tenantId", "id", "employeeId") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION certificate_issue_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Certificate issues are immutable' USING ERRCODE = '23514';
END;
$$;
CREATE TRIGGER certificate_issue_immutable_trigger BEFORE UPDATE OR DELETE ON "CertificateIssue"
FOR EACH ROW EXECUTE FUNCTION certificate_issue_immutable();
