CREATE TYPE "LeaveUnit" AS ENUM ('WORKDAY', 'HALF_DAY', 'HOUR');
CREATE TYPE "ConfigurationVersionStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'RETIRED');
CREATE TYPE "LeavePolicyScopeType" AS ENUM ('TENANT', 'ORG_UNIT', 'POSITION');
CREATE TYPE "LeaveBalanceEntryKind" AS ENUM ('OPENING', 'MANUAL_CREDIT', 'MANUAL_DEBIT', 'RESERVATION', 'CONSUMPTION', 'RELEASE', 'REVERSAL');

ALTER TABLE "LeaveType" ADD COLUMN "unit" "LeaveUnit" NOT NULL DEFAULT 'WORKDAY';
ALTER TABLE "LeaveRequest" ADD COLUMN "policyVersionId" UUID;
ALTER TABLE "LeaveRequest" ADD COLUMN "calendarVersionId" UUID;
ALTER TABLE "LeaveRequest" ADD COLUMN "leaveUnit" "LeaveUnit";
ALTER TABLE "LeaveRequest" ADD COLUMN "leaveUnits" DECIMAL(12,4);
CREATE UNIQUE INDEX "LeaveRequest_tenantId_id_key" ON "LeaveRequest"("tenantId", "id");

CREATE TABLE "WorkCalendar" (
  "id" UUID NOT NULL,
  "tenantId" UUID NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT TRUE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WorkCalendar_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WorkCalendar_scope_key" UNIQUE ("tenantId", "id"),
  CONSTRAINT "WorkCalendar_tenant_code_key" UNIQUE ("tenantId", "code"),
  CONSTRAINT "WorkCalendar_tenant_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "WorkCalendarVersion" (
  "id" UUID NOT NULL,
  "tenantId" UUID NOT NULL,
  "calendarId" UUID NOT NULL,
  "version" INTEGER NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "status" "ConfigurationVersionStatus" NOT NULL DEFAULT 'DRAFT',
  "effectiveFrom" DATE NOT NULL,
  "effectiveTo" DATE,
  "timeZone" TEXT NOT NULL,
  "workWeekDays" INTEGER[] NOT NULL,
  "dayStart" TEXT NOT NULL,
  "dayEnd" TEXT NOT NULL,
  "breakStart" TEXT,
  "breakEnd" TEXT,
  "createdByUserId" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "publishedAt" TIMESTAMP(3),
  CONSTRAINT "WorkCalendarVersion_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WorkCalendarVersion_scope_key" UNIQUE ("tenantId", "id"),
  CONSTRAINT "WorkCalendarVersion_number_key" UNIQUE ("tenantId", "calendarId", "version"),
  CONSTRAINT "WorkCalendarVersion_date_check" CHECK ("effectiveTo" IS NULL OR "effectiveTo" >= "effectiveFrom"),
  CONSTRAINT "WorkCalendarVersion_revision_check" CHECK ("revision" > 0),
  CONSTRAINT "WorkCalendarVersion_publish_check" CHECK (("status" = 'DRAFT' AND "publishedAt" IS NULL) OR ("status" IN ('PUBLISHED','RETIRED') AND "publishedAt" IS NOT NULL)),
  CONSTRAINT "WorkCalendarVersion_days_check" CHECK (cardinality("workWeekDays") > 0 AND 0 <= ALL("workWeekDays") AND 6 >= ALL("workWeekDays")),
  CONSTRAINT "WorkCalendarVersion_times_check" CHECK ("dayStart" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "dayEnd" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "dayStart" < "dayEnd" AND (("breakStart" IS NULL AND "breakEnd" IS NULL) OR ("breakStart" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "breakEnd" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "dayStart" <= "breakStart" AND "breakStart" < "breakEnd" AND "breakEnd" <= "dayEnd"))),
  CONSTRAINT "WorkCalendarVersion_tenant_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "WorkCalendarVersion_calendar_fkey" FOREIGN KEY ("tenantId", "calendarId") REFERENCES "WorkCalendar"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "WorkCalendarVersion_creator_fkey" FOREIGN KEY ("tenantId", "createdByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "WorkCalendarVersion_status_effective_idx" ON "WorkCalendarVersion"("tenantId", "status", "effectiveFrom");

CREATE TABLE "WorkCalendarHoliday" (
  "id" UUID NOT NULL,
  "tenantId" UUID NOT NULL,
  "calendarVersionId" UUID NOT NULL,
  "unit" "LeaveUnit" NOT NULL DEFAULT 'WORKDAY',
  "date" DATE NOT NULL,
  "name" TEXT NOT NULL,
  CONSTRAINT "WorkCalendarHoliday_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WorkCalendarHoliday_date_key" UNIQUE ("tenantId", "calendarVersionId", "date"),
  CONSTRAINT "WorkCalendarHoliday_scope_key" UNIQUE ("tenantId", "id"),
  CONSTRAINT "WorkCalendarHoliday_tenant_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "WorkCalendarHoliday_calendar_fkey" FOREIGN KEY ("tenantId", "calendarVersionId") REFERENCES "WorkCalendarVersion"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "LeavePolicyVersion" (
  "id" UUID NOT NULL,
  "tenantId" UUID NOT NULL,
  "leaveTypeId" UUID NOT NULL,
  "version" INTEGER NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "status" "ConfigurationVersionStatus" NOT NULL DEFAULT 'DRAFT',
  "scopeType" "LeavePolicyScopeType" NOT NULL,
  "orgUnitId" UUID,
  "positionId" UUID,
  "calendarVersionId" UUID NOT NULL,
  "effectiveFrom" DATE NOT NULL,
  "effectiveTo" DATE,
  "minimumNoticeMinutes" INTEGER NOT NULL DEFAULT 0,
  "maximumConsecutiveUnits" DECIMAL(12,4),
  "allowOverlap" BOOLEAN NOT NULL DEFAULT FALSE,
  "requireSufficientBalance" BOOLEAN NOT NULL DEFAULT FALSE,
  "createdByUserId" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "publishedAt" TIMESTAMP(3),
  CONSTRAINT "LeavePolicyVersion_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LeavePolicyVersion_scope_key" UNIQUE ("tenantId", "id"),
  CONSTRAINT "LeavePolicyVersion_scope_shape_check" CHECK (("scopeType" = 'TENANT' AND "orgUnitId" IS NULL AND "positionId" IS NULL) OR ("scopeType" = 'ORG_UNIT' AND "orgUnitId" IS NOT NULL AND "positionId" IS NULL) OR ("scopeType" = 'POSITION' AND "positionId" IS NOT NULL AND "orgUnitId" IS NULL)),
  CONSTRAINT "LeavePolicyVersion_date_check" CHECK ("effectiveTo" IS NULL OR "effectiveTo" >= "effectiveFrom"),
  CONSTRAINT "LeavePolicyVersion_revision_check" CHECK ("revision" > 0),
  CONSTRAINT "LeavePolicyVersion_rules_check" CHECK ("minimumNoticeMinutes" >= 0 AND ("maximumConsecutiveUnits" IS NULL OR "maximumConsecutiveUnits" > 0)),
  CONSTRAINT "LeavePolicyVersion_publish_check" CHECK (("status" = 'DRAFT' AND "publishedAt" IS NULL) OR ("status" IN ('PUBLISHED','RETIRED') AND "publishedAt" IS NOT NULL)),
  CONSTRAINT "LeavePolicyVersion_tenant_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LeavePolicyVersion_type_fkey" FOREIGN KEY ("tenantId", "leaveTypeId") REFERENCES "LeaveType"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LeavePolicyVersion_calendar_fkey" FOREIGN KEY ("tenantId", "calendarVersionId") REFERENCES "WorkCalendarVersion"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LeavePolicyVersion_org_fkey" FOREIGN KEY ("tenantId", "orgUnitId") REFERENCES "OrgUnit"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LeavePolicyVersion_position_fkey" FOREIGN KEY ("tenantId", "positionId") REFERENCES "Position"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LeavePolicyVersion_creator_fkey" FOREIGN KEY ("tenantId", "createdByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "LeavePolicyVersion_type_status_effective_idx" ON "LeavePolicyVersion"("tenantId", "leaveTypeId", "status", "effectiveFrom");
CREATE INDEX "LeavePolicyVersion_scope_effective_idx" ON "LeavePolicyVersion"("tenantId", "scopeType", "orgUnitId", "positionId", "effectiveFrom");

CREATE TABLE "LeaveBalanceEntry" (
  "id" UUID NOT NULL,
  "tenantId" UUID NOT NULL,
  "employeeId" UUID NOT NULL,
  "leaveTypeId" UUID NOT NULL,
  "requestId" UUID,
  "policyVersionId" UUID,
  "kind" "LeaveBalanceEntryKind" NOT NULL,
  "delta" DECIMAL(12,4) NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "reason" TEXT,
  "sourceType" TEXT NOT NULL,
  "sourceId" TEXT,
  "actorUserId" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LeaveBalanceEntry_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LeaveBalanceEntry_scope_key" UNIQUE ("tenantId", "id"),
  CONSTRAINT "LeaveBalanceEntry_idempotency_key" UNIQUE ("tenantId", "employeeId", "leaveTypeId", "idempotencyKey"),
  CONSTRAINT "LeaveBalanceEntry_delta_check" CHECK ("delta" <> 0),
  CONSTRAINT "LeaveBalanceEntry_tenant_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LeaveBalanceEntry_employee_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LeaveBalanceEntry_type_fkey" FOREIGN KEY ("tenantId", "leaveTypeId") REFERENCES "LeaveType"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LeaveBalanceEntry_request_fkey" FOREIGN KEY ("tenantId", "requestId") REFERENCES "LeaveRequest"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LeaveBalanceEntry_policy_fkey" FOREIGN KEY ("tenantId", "policyVersionId") REFERENCES "LeavePolicyVersion"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LeaveBalanceEntry_actor_fkey" FOREIGN KEY ("tenantId", "actorUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "LeaveBalanceEntry_employee_type_created_idx" ON "LeaveBalanceEntry"("tenantId", "employeeId", "leaveTypeId", "createdAt");
CREATE INDEX "LeaveBalanceEntry_request_kind_idx" ON "LeaveBalanceEntry"("tenantId", "requestId", "kind");

ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_policy_fkey" FOREIGN KEY ("tenantId", "policyVersionId") REFERENCES "LeavePolicyVersion"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_calendar_fkey" FOREIGN KEY ("tenantId", "calendarVersionId") REFERENCES "WorkCalendarVersion"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION prevent_leave_balance_entry_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Leave balance ledger entries are immutable';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "LeaveBalanceEntry_immutable" BEFORE UPDATE OR DELETE ON "LeaveBalanceEntry" FOR EACH ROW EXECUTE FUNCTION prevent_leave_balance_entry_mutation();
