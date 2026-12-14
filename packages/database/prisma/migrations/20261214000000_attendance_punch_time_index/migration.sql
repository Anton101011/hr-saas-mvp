-- Tenant-wide punch lists filter and sort by time.
CREATE INDEX "AttendancePunch_tenantId_occurredAt_id_idx" ON "AttendancePunch"("tenantId", "occurredAt", "id");
