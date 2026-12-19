import { Module } from '@nestjs/common';
import { AttendanceModule } from '../attendance/attendance.module';
import { WorkflowsModule } from '../workflows/workflows.module';
import { EsocialController } from './br/esocial.controller';
import { EsocialService } from './br/esocial.service';
import { PayrollBankController } from './br/payroll-bank.controller';
import { PayrollBankService } from './br/payroll-bank.service';
import { BrPayrollController } from './br/payroll-br.controller';
import { BrPayrollService } from './br/payroll-br.service';
import { MyPayslipsController, PayrollController } from './payroll.controller';
import { PayrollService } from './payroll.service';
import { SalaryChangeController } from './salary-change.controller';
import { SalaryChangeService } from './salary-change.service';

@Module({ imports: [WorkflowsModule, AttendanceModule], controllers: [PayrollController, MyPayslipsController, SalaryChangeController, BrPayrollController, PayrollBankController, EsocialController], providers: [PayrollService, SalaryChangeService, BrPayrollService, PayrollBankService, EsocialService] })
export class PayrollModule {}