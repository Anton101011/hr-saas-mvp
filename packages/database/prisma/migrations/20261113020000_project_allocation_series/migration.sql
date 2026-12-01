ALTER TABLE "VirtualOrgMembership" ADD COLUMN "seriesId" UUID;
CREATE INDEX "VirtualOrgMembership_tenantId_seriesId_validFrom_idx" ON "VirtualOrgMembership" ("tenantId", "seriesId", "validFrom");
