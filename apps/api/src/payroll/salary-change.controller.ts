import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentActor, RequirePermissions } from '../auth/auth.decorators';
import { ActorContext } from '../auth/auth.types';
import { SalaryChangeEmployeeQuery, SalaryChangeInput, SalaryChangeQuery, SalaryChangeWithdrawInput } from './salary-change.dto';
import { SalaryChangeService } from './salary-change.service';

@ApiTags('Salary changes')
@Controller('v1/salary-changes')
@RequirePermissions('payroll.salary_change')
export class SalaryChangeController {
  constructor(private readonly salaryChanges: SalaryChangeService) {}

  @Get() @Header('Cache-Control', 'no-store')
  list(@CurrentActor() actor: ActorContext, @Query() query: SalaryChangeQuery) {
    return this.salaryChanges.list(actor, query);
  }

  @Get('employee-options') @Header('Cache-Control', 'no-store')
  employeeOptions(@CurrentActor() actor: ActorContext, @Query() query: SalaryChangeEmployeeQuery) {
    return this.salaryChanges.employeeOptions(actor, query);
  }

  @Post() @Header('Cache-Control', 'no-store')
  create(@CurrentActor() actor: ActorContext, @Body() input: SalaryChangeInput) {
    return this.salaryChanges.create(actor, input);
  }

  @Post(':id/withdraw') @HttpCode(200) @Header('Cache-Control', 'no-store')
  withdraw(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: SalaryChangeWithdrawInput) {
    return this.salaryChanges.withdraw(actor, id, input);
  }
}
