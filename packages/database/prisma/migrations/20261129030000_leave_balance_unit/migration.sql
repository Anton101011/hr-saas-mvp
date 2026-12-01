-- Balance deltas must remain comparable when a policy changes its unit.
ALTER TABLE "LeaveBalanceEntry" ADD COLUMN "unit" "LeaveUnit" NOT NULL DEFAULT 'WORKDAY';

-- This column was not part of the calendar holiday model and is unused.
ALTER TABLE "WorkCalendarHoliday" DROP COLUMN "unit";
