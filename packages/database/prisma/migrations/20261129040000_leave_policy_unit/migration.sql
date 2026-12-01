BEGIN;

ALTER TABLE "LeavePolicyVersion" ADD COLUMN "unit" "LeaveUnit" NOT NULL DEFAULT 'WORKDAY';

UPDATE "LeavePolicyVersion" AS policy
SET "unit" = leave_type."unit"
FROM "LeaveType" AS leave_type
WHERE leave_type."tenantId" = policy."tenantId"
  AND leave_type."id" = policy."leaveTypeId"
  AND leave_type."unit" <> 'WORKDAY';

COMMIT;
