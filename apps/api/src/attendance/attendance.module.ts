import { Module } from '@nestjs/common';
import { WorkflowsModule } from '../workflows/workflows.module';
import { AttendanceController } from './attendance.controller';
import { AttendanceService } from './attendance.service';
import { LeaveConfigurationService } from './leave-configuration.service';

@Module({ imports: [WorkflowsModule], controllers: [AttendanceController], providers: [AttendanceService, LeaveConfigurationService] })
export class AttendanceModule {}
