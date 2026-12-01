-- CreateEnum
CREATE TYPE "OrganizationIdentityKind" AS ENUM ('LEGAL_ENTITY', 'OPERATING_UNIT');

-- AlterEnum
ALTER TYPE "OrganizationChangeKind" ADD VALUE 'ORG_IDENTITY';

-- AlterTable
ALTER TABLE "OrgUnit" ADD COLUMN     "legalEntityId" UUID,
ADD COLUMN     "operatingUnitId" UUID;

-- AlterTable
ALTER TABLE "OrgUnitVersion" ADD COLUMN     "legalEntityId" UUID,
ADD COLUMN     "operatingUnitId" UUID;

-- CreateTable
CREATE TABLE "OrganizationIdentity" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "kind" "OrganizationIdentityKind" NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "OrganizationIdentity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrganizationIdentityVersion" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "identityId" UUID NOT NULL,
    "versionNo" INTEGER NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "validFrom" TIMESTAMPTZ(3) NOT NULL,
    "validTo" TIMESTAMPTZ(3),
    "recordedFrom" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recordedTo" TIMESTAMPTZ(3),
    "reason" TEXT NOT NULL,

    CONSTRAINT "OrganizationIdentityVersion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationIdentity_tenantId_id_key" ON "OrganizationIdentity"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationIdentity_tenantId_kind_code_key" ON "OrganizationIdentity"("tenantId", "kind", "code");

-- CreateIndex
CREATE INDEX "OrganizationIdentityVersion_tenantId_identityId_validFrom_r_idx" ON "OrganizationIdentityVersion"("tenantId", "identityId", "validFrom", "recordedFrom");

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationIdentityVersion_tenantId_id_key" ON "OrganizationIdentityVersion"("tenantId", "id");

-- AddForeignKey
ALTER TABLE "OrgUnit" ADD CONSTRAINT "OrgUnit_tenantId_legalEntityId_fkey" FOREIGN KEY ("tenantId", "legalEntityId") REFERENCES "OrganizationIdentity"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgUnit" ADD CONSTRAINT "OrgUnit_tenantId_operatingUnitId_fkey" FOREIGN KEY ("tenantId", "operatingUnitId") REFERENCES "OrganizationIdentity"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgUnitVersion" ADD CONSTRAINT "OrgUnitVersion_tenantId_legalEntityId_fkey" FOREIGN KEY ("tenantId", "legalEntityId") REFERENCES "OrganizationIdentity"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgUnitVersion" ADD CONSTRAINT "OrgUnitVersion_tenantId_operatingUnitId_fkey" FOREIGN KEY ("tenantId", "operatingUnitId") REFERENCES "OrganizationIdentity"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationIdentity" ADD CONSTRAINT "OrganizationIdentity_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationIdentityVersion" ADD CONSTRAINT "OrganizationIdentityVersion_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationIdentityVersion" ADD CONSTRAINT "OrganizationIdentityVersion_tenantId_identityId_fkey" FOREIGN KEY ("tenantId", "identityId") REFERENCES "OrganizationIdentity"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "OrganizationIdentity" ADD CONSTRAINT "org_identity_definition"
  CHECK (version > 0 AND btrim(code) <> '' AND code = btrim(code));
ALTER TABLE "OrganizationIdentityVersion" ADD CONSTRAINT "org_identity_version_definition"
  CHECK ("versionNo" > 0 AND btrim(name) <> '' AND name = btrim(name) AND btrim(reason) <> '' AND char_length(reason) <= 500
    AND ("validTo" IS NULL OR "validTo" > "validFrom") AND ("recordedTo" IS NULL OR "recordedTo" > "recordedFrom"));
CREATE UNIQUE INDEX "org_identity_current_version_no" ON "OrganizationIdentityVersion" ("tenantId", "identityId", "versionNo") WHERE "recordedTo" IS NULL;
ALTER TABLE "OrganizationIdentityVersion" ADD CONSTRAINT "org_identity_bitemporal_no_overlap"
  EXCLUDE USING gist ("tenantId" WITH =, "identityId" WITH =,
    tstzrange("validFrom", "validTo", '[)') WITH &&,
    tstzrange("recordedFrom", "recordedTo", '[)') WITH &&);

CREATE FUNCTION enforce_org_identity_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id, NEW."tenantId", NEW.kind, NEW.code) IS DISTINCT FROM (OLD.id, OLD."tenantId", OLD.kind, OLD.code) THEN
    RAISE EXCEPTION 'Organization identity keys are immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER organization_identity_immutable BEFORE UPDATE ON "OrganizationIdentity" FOR EACH ROW EXECUTE FUNCTION enforce_org_identity_immutable();

CREATE FUNCTION enforce_org_identity_version_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW IS NOT DISTINCT FROM OLD THEN RETURN NEW; END IF;
  IF OLD."recordedTo" IS NOT NULL OR NEW."recordedTo" IS NULL OR
    (NEW.id, NEW."tenantId", NEW."identityId", NEW."versionNo", NEW.name, NEW.active, NEW."validFrom", NEW."validTo", NEW."recordedFrom", NEW.reason)
      IS DISTINCT FROM
    (OLD.id, OLD."tenantId", OLD."identityId", OLD."versionNo", OLD.name, OLD.active, OLD."validFrom", OLD."validTo", OLD."recordedFrom", OLD.reason) THEN
    RAISE EXCEPTION 'Published identity facts can only close their knowledge interval' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER organization_identity_version_immutable BEFORE UPDATE ON "OrganizationIdentityVersion" FOR EACH ROW EXECUTE FUNCTION enforce_org_identity_version_immutable();

CREATE FUNCTION enforce_org_governance_identity_kinds() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE identity_kind "OrganizationIdentityKind";
BEGIN
  IF NEW."legalEntityId" IS NOT NULL THEN
    SELECT kind INTO identity_kind FROM "OrganizationIdentity" WHERE "tenantId" = NEW."tenantId" AND id = NEW."legalEntityId";
    IF FOUND AND identity_kind <> 'LEGAL_ENTITY' THEN
      RAISE EXCEPTION 'Legal entity reference requires a legal identity' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF NEW."operatingUnitId" IS NOT NULL THEN
    SELECT kind INTO identity_kind FROM "OrganizationIdentity" WHERE "tenantId" = NEW."tenantId" AND id = NEW."operatingUnitId";
    IF FOUND AND identity_kind <> 'OPERATING_UNIT' THEN
      RAISE EXCEPTION 'Operating unit reference requires an operating identity' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER org_unit_identity_kinds BEFORE INSERT OR UPDATE OF "tenantId", "legalEntityId", "operatingUnitId" ON "OrgUnit" FOR EACH ROW EXECUTE FUNCTION enforce_org_governance_identity_kinds();
CREATE TRIGGER org_unit_version_identity_kinds BEFORE INSERT OR UPDATE OF "tenantId", "legalEntityId", "operatingUnitId" ON "OrgUnitVersion" FOR EACH ROW EXECUTE FUNCTION enforce_org_governance_identity_kinds();
