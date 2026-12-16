import { Module } from '@nestjs/common';
import { WorkflowsModule } from '../workflows/workflows.module';
import { AttendanceController } from './attendance.controller';
import { AttendanceService } from './attendance.service';
import { LeaveConfigurationService } from './leave-configuration.service';
import { TimeClockController } from './time-clock.controller';
import { TimeClockService } from './time-clock.service';
import { TimeBankController } from './time-bank.controller';
import { TimeBankService } from './time-bank.service';

@Module({ imports: [WorkflowsModule], controllers: [AttendanceController, TimeClockController, TimeBankController], providers: [AttendanceService, LeaveConfigurationService, TimeClockService, TimeBankService] })
export class AttendanceModule {}
