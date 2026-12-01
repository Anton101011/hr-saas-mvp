-- AlterEnum
ALTER TYPE "OrganizationChangeKind" ADD VALUE 'COST_ALLOCATION';

-- CreateTable
CREATE TABLE "EmployeeCostAllocationProfile" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "EmployeeCostAllocationProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmployeeCostAllocation" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "profileId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "versionNo" INTEGER NOT NULL,
    "changeId" UUID NOT NULL,
    "validFrom" TIMESTAMPTZ(3) NOT NULL,
    "validTo" TIMESTAMPTZ(3),
    "cancelledAt" TIMESTAMPTZ(3),
    "reason" TEXT NOT NULL,
    "recordedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmployeeCostAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmployeeCostAllocationLine" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "allocationId" UUID NOT NULL,
    "costCenterId" UUID NOT NULL,
    "basisPoints" INTEGER NOT NULL,
    "codeSnapshot" TEXT NOT NULL,
    "nameSnapshot" TEXT NOT NULL,

    CONSTRAINT "EmployeeCostAllocationLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeCostAllocationProfile_tenantId_employeeId_key" ON "EmployeeCostAllocationProfile"("tenantId", "employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeCostAllocationProfile_tenantId_id_employeeId_key" ON "EmployeeCostAllocationProfile"("tenantId", "id", "employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeCostAllocationProfile_tenantId_id_key" ON "EmployeeCostAllocationProfile"("tenantId", "id");

-- CreateIndex
CREATE INDEX "EmployeeCostAllocation_tenantId_employeeId_validFrom_idx" ON "EmployeeCostAllocation"("tenantId", "employeeId", "validFrom");

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeCostAllocation_tenantId_id_key" ON "EmployeeCostAllocation"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeCostAllocation_tenantId_profileId_versionNo_key" ON "EmployeeCostAllocation"("tenantId", "profileId", "versionNo");

-- CreateIndex
CREATE INDEX "EmployeeCostAllocationLine_tenantId_costCenterId_idx" ON "EmployeeCostAllocationLine"("tenantId", "costCenterId");

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeCostAllocationLine_tenantId_id_key" ON "EmployeeCostAllocationLine"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeCostAllocationLine_tenantId_allocationId_costCenter_key" ON "EmployeeCostAllocationLine"("tenantId", "allocationId", "costCenterId");

-- AddForeignKey
ALTER TABLE "EmployeeCostAllocationProfile" ADD CONSTRAINT "EmployeeCostAllocationProfile_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeCostAllocationProfile" ADD CONSTRAINT "EmployeeCostAllocationProfile_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeCostAllocation" ADD CONSTRAINT "EmployeeCostAllocation_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeCostAllocation" ADD CONSTRAINT "EmployeeCostAllocation_tenantId_profileId_employeeId_fkey" FOREIGN KEY ("tenantId", "profileId", "employeeId") REFERENCES "EmployeeCostAllocationProfile"("tenantId", "id", "employeeId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeCostAllocation" ADD CONSTRAINT "EmployeeCostAllocation_tenantId_changeId_fkey" FOREIGN KEY ("tenantId", "changeId") REFERENCES "OrganizationChange"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeCostAllocationLine" ADD CONSTRAINT "EmployeeCostAllocationLine_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeCostAllocationLine" ADD CONSTRAINT "EmployeeCostAllocationLine_tenantId_allocationId_fkey" FOREIGN KEY ("tenantId", "allocationId") REFERENCES "EmployeeCostAllocation"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeCostAllocationLine" ADD CONSTRAINT "EmployeeCostAllocationLine_tenantId_costCenterId_fkey" FOREIGN KEY ("tenantId", "costCenterId") REFERENCES "CostCenter"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Published cost allocations are complete effective groups, not mutable lines.
ALTER TABLE "EmployeeCostAllocationProfile"
  ADD CONSTRAINT "cost_allocation_profile_revision" CHECK ("revision" >= 0);
ALTER TABLE "EmployeeCostAllocation"
  ADD CONSTRAINT "cost_allocation_version_positive" CHECK ("versionNo" > 0),
  ADD CONSTRAINT "cost_allocation_period" CHECK ("validTo" IS NULL OR "validTo" > "validFrom"),
  ADD CONSTRAINT "cost_allocation_reason" CHECK ("reason" ~ '[^[:space:]]'),
  ADD CONSTRAINT "cost_allocation_no_overlap" EXCLUDE USING gist (
    "tenantId" WITH =, "employeeId" WITH =,
    tstzrange("validFrom", "validTo", '[)') WITH &&
  ) WHERE ("cancelledAt" IS NULL);
ALTER TABLE "EmployeeCostAllocationLine"
  ADD CONSTRAINT "cost_allocation_basis_points" CHECK ("basisPoints" BETWEEN 1 AND 10000),
  ADD CONSTRAINT "cost_allocation_code_snapshot" CHECK ("codeSnapshot" ~ '[^[:space:]]'),
  ADD CONSTRAINT "cost_allocation_name_snapshot" CHECK ("nameSnapshot" ~ '[^[:space:]]');

CREATE FUNCTION cost_allocation_header_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(NEW) - ARRAY['validTo', 'cancelledAt']) IS DISTINCT FROM
     (to_jsonb(OLD) - ARRAY['validTo', 'cancelledAt']) THEN
    RAISE EXCEPTION 'Published cost allocation facts are immutable' USING ERRCODE = '23514';
  END IF;
  IF OLD."validTo" IS NOT NULL AND (NEW."validTo" IS NULL OR NEW."validTo" > OLD."validTo") THEN
    RAISE EXCEPTION 'Cost allocation end may only be shortened' USING ERRCODE = '23514';
  END IF;
  IF OLD."cancelledAt" IS NOT NULL AND NEW."cancelledAt" IS DISTINCT FROM OLD."cancelledAt" THEN
    RAISE EXCEPTION 'Cost allocation cancellation is irreversible' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER cost_allocation_header_immutable_trigger
  BEFORE UPDATE ON "EmployeeCostAllocation"
  FOR EACH ROW EXECUTE FUNCTION cost_allocation_header_immutable();

CREATE FUNCTION cost_allocation_line_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM "EmployeeCostAllocation" WHERE "id" = OLD."allocationId") THEN
      RAISE EXCEPTION 'Published cost allocation lines cannot be deleted directly' USING ERRCODE = '23514';
    END IF;
    RETURN OLD;
  END IF;
  IF NEW IS DISTINCT FROM OLD THEN
    RAISE EXCEPTION 'Published cost allocation lines are immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER cost_allocation_line_immutable_trigger
  BEFORE UPDATE OR DELETE ON "EmployeeCostAllocationLine"
  FOR EACH ROW EXECUTE FUNCTION cost_allocation_line_immutable();

CREATE FUNCTION cost_allocation_assert_complete() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  affected_ids uuid[];
  allocation_id uuid;
  total_basis_points bigint;
BEGIN
  IF TG_TABLE_NAME = 'EmployeeCostAllocation' THEN
    affected_ids := ARRAY[NEW."id"];
  ELSIF TG_OP = 'INSERT' THEN
    affected_ids := ARRAY[NEW."allocationId"];
  ELSIF TG_OP = 'DELETE' THEN
    affected_ids := ARRAY[OLD."allocationId"];
  ELSE
    affected_ids := ARRAY[OLD."allocationId", NEW."allocationId"];
  END IF;
  FOR allocation_id IN SELECT DISTINCT unnest(affected_ids) LOOP
    -- A cascaded parent deletion needs no complete group. Lock surviving parents
    -- so all checks for a header serialize with other changes to that header.
    PERFORM 1 FROM "EmployeeCostAllocation" WHERE "id" = allocation_id FOR UPDATE;
    IF FOUND THEN
      SELECT COALESCE(SUM("basisPoints"), 0) INTO total_basis_points
        FROM "EmployeeCostAllocationLine" WHERE "allocationId" = allocation_id;
      IF total_basis_points <> 10000 THEN
        RAISE EXCEPTION 'Cost allocation % must contain exactly 10000 basis points', allocation_id USING ERRCODE = '23514';
      END IF;
    END IF;
  END LOOP;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER cost_allocation_header_complete_trigger
  AFTER INSERT OR UPDATE ON "EmployeeCostAllocation"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION cost_allocation_assert_complete();
CREATE CONSTRAINT TRIGGER cost_allocation_line_complete_trigger
  AFTER INSERT OR UPDATE OR DELETE ON "EmployeeCostAllocationLine"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION cost_allocation_assert_complete();
