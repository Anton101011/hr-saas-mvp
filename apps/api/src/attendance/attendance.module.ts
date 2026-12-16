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
import { TimeKioskController } from './time-kiosk.controller';
import { TimeKioskService } from './time-kiosk.service';

@Module({ imports: [WorkflowsModule], controllers: [AttendanceController, TimeClockController, TimeBankController, TimeKioskController], providers: [AttendanceService, LeaveConfigurationService, TimeClockService, TimeBankService, TimeAejService, TimeKioskService], exports: [TimeClockService] })
export class AttendanceModule {}
