import { Module } from '@nestjs/common';
import { WorkflowsModule } from '../workflows/workflows.module';
import { MyPayslipsController, PayrollController } from './payroll.controller';
import { PayrollService } from './payroll.service';
import { SalaryChangeController } from './salary-change.controller';
import { SalaryChangeService } from './salary-change.service';

@Module({ imports: [WorkflowsModule], controllers: [PayrollController, MyPayslipsController, SalaryChangeController], providers: [PayrollService, SalaryChangeService] })
export class PayrollModule {}
