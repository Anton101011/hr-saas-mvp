-- AlterEnum
ALTER TYPE "CorrectionStatus" ADD VALUE 'WITHDRAWN';

-- DropForeignKey
ALTER TABLE "LeaveRequest" DROP CONSTRAINT "LeaveRequest_employeeId_fkey";

-- DropForeignKey
ALTER TABLE "LeaveRequest" DROP CONSTRAINT "LeaveRequest_leaveTypeId_fkey";

-- DropForeignKey
ALTER TABLE "AttendancePunch" DROP CONSTRAINT "AttendancePunch_employeeId_fkey";

-- DropForeignKey
ALTER TABLE "AttendanceCorrection" DROP CONSTRAINT "AttendanceCorrection_employeeId_fkey";

-- DropForeignKey
ALTER TABLE "AttendanceCorrection" DROP CONSTRAINT "AttendanceCorrection_approverUserId_fkey";

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "attendanceSettingsVersion" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "businessTimeZone" TEXT NOT NULL DEFAULT 'UTC';

-- AlterTable
ALTER TABLE "LeaveType" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "LeaveRequest" ADD COLUMN     "leaveTypeNameSnapshot" TEXT;

-- AlterTable
ALTER TABLE "AttendancePunch" ADD COLUMN     "businessTimeZone" TEXT,
ADD COLUMN     "recordedAt" TIMESTAMP(3),
ADD COLUMN     "workDate" DATE;

-- AlterTable
ALTER TABLE "AttendanceCorrection" ADD COLUMN     "businessTimeZone" TEXT,
ALTER COLUMN "approverUserId" DROP NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "WorkflowInstance_tenantId_id_key" ON "WorkflowInstance"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "LeaveType_tenantId_id_key" ON "LeaveType"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "AttendancePunch_tenantId_employeeId_workDate_type_key" ON "AttendancePunch"("tenantId", "employeeId", "workDate", "type");

-- AddForeignKey
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_tenantId_workflowId_fkey" FOREIGN KEY ("tenantId", "workflowId") REFERENCES "WorkflowInstance"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_tenantId_leaveTypeId_fkey" FOREIGN KEY ("tenantId", "leaveTypeId") REFERENCES "LeaveType"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendancePunch" ADD CONSTRAINT "AttendancePunch_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceCorrection" ADD CONSTRAINT "AttendanceCorrection_tenantId_workflowId_fkey" FOREIGN KEY ("tenantId", "workflowId") REFERENCES "WorkflowInstance"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceCorrection" ADD CONSTRAINT "AttendanceCorrection_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceCorrection" ADD CONSTRAINT "AttendanceCorrection_tenantId_approverUserId_fkey" FOREIGN KEY ("tenantId", "approverUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Legacy facts intentionally retain null metadata; new facts carry a complete snapshot.
ALTER TABLE "Tenant" ADD CONSTRAINT "tenant_attendance_version_positive" CHECK ("attendanceSettingsVersion" > 0);
ALTER TABLE "LeaveType" ADD CONSTRAINT "leave_type_version_positive" CHECK ("version" > 0);
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "leave_request_positive_period" CHECK ("endAt" > "startAt");
ALTER TABLE "AttendancePunch" ADD CONSTRAINT "attendance_punch_snapshot_complete" CHECK (
  ("workDate" IS NULL AND "businessTimeZone" IS NULL AND "recordedAt" IS NULL) OR
  ("workDate" IS NOT NULL AND "businessTimeZone" IS NOT NULL AND length("businessTimeZone") > 0 AND "recordedAt" IS NOT NULL AND "recordedAt" >= "occurredAt")
);
CREATE FUNCTION attendance_punch_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW IS DISTINCT FROM OLD THEN
    RAISE EXCEPTION 'Attendance facts are immutable; use an approved correction' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER attendance_punch_immutable_trigger BEFORE UPDATE ON "AttendancePunch"
FOR EACH ROW EXECUTE FUNCTION attendance_punch_immutable();
