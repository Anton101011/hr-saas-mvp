import { Module } from '@nestjs/common';
import { WorkflowsModule } from '../workflows/workflows.module';
import { AttendanceController } from './attendance.controller';
import { AttendanceService } from './attendance.service';
import { LeaveConfigurationService } from './leave-configuration.service';
import { TimeClockController } from './time-clock.controller';
import { TimeClockService } from './time-clock.service';
import { TimeBankController } from './time-bank.controller';
import { TimeBankService } from './time-bank.service';
import { TimeAejService } from './time-aej.service';
import { TimeDeviceService } from './time-device.service';
import { TimeEnrollmentService } from './time-enrollment.service';
import { TimeTotvsService } from './time-totvs.service';
import { TimeTimesheetService } from './time-timesheet.service';
import { TimeExceptionsService } from './time-exceptions.service';

@Module({ imports: [WorkflowsModule], controllers: [AttendanceController, TimeClockController, TimeBankController], providers: [AttendanceService, LeaveConfigurationService, TimeClockService, TimeBankService, TimeAejService, TimeDeviceService, TimeEnrollmentService, TimeTotvsService, TimeTimesheetService, TimeExceptionsService], exports: [TimeClockService] })
export class AttendanceModule {}
