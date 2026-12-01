ALTER TABLE "VirtualOrgMembership"
  ADD COLUMN "plannedFte" DECIMAL(4,3),
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "VirtualOrgMembership"
  ADD CONSTRAINT "VirtualOrgMembership_planned_fte_range"
    CHECK ("plannedFte" IS NULL OR ("plannedFte" >= 0 AND "plannedFte" <= 1)),
  ADD CONSTRAINT "VirtualOrgMembership_positive_version" CHECK ("version" > 0);
