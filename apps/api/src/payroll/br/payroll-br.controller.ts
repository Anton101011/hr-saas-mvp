import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentActor, RequirePermissions } from '../../auth/auth.decorators';
import { ActorContext } from '../../auth/auth.types';
import { CompensationImportInput, CompensationInput, PayrollEmployeesQuery, PayrollProfileInput, PayrollRunInput, PayrollRunItemsQuery, PayrollRunVersionInput, TaxTableInput, TerminationInput, TerminationListQuery, VacationHistoryImportInput, VacationInput, VacationListQuery } from './payroll-br.dto';
import { BrPayrollService } from './payroll-br.service';

const uuid = new ParseUUIDPipe({ version: '4' });

@ApiTags('Payroll Brazil (CLT)')
@Controller('v1/payroll/br')
export class BrPayrollController {
  constructor(private readonly payroll: BrPayrollService) {}

  @Get('employees') @Header('Cache-Control', 'no-store') @RequirePermissions('payroll.import')
  employees(@CurrentActor() actor: ActorContext, @Query() query: PayrollEmployeesQuery) { return this.payroll.employees(actor, query); }
  @Get('employees/:employeeId/compensation') @Header('Cache-Control', 'no-store') @RequirePermissions('payroll.import')
  compensation(@CurrentActor() actor: ActorContext, @Param('employeeId', uuid) employeeId: string) { return this.payroll.compensation(actor, employeeId); }
  @Put('employees/:employeeId/compensation') @RequirePermissions('payroll.import')
  saveCompensation(@CurrentActor() actor: ActorContext, @Param('employeeId', uuid) employeeId: string, @Body() input: CompensationInput) { return this.payroll.saveCompensation(actor, employeeId, input); }
  @Post('compensation/import') @HttpCode(200) @RequirePermissions('payroll.import')
  importCompensation(@CurrentActor() actor: ActorContext, @Body() input: CompensationImportInput) { return this.payroll.importCompensation(actor, input); }

  @Get('employees/:employeeId/profile') @Header('Cache-Control', 'no-store') @RequirePermissions('payroll.import')
  profile(@CurrentActor() actor: ActorContext, @Param('employeeId', uuid) employeeId: string) { return this.payroll.profile(actor, employeeId); }
  @Put('employees/:employeeId/profile') @RequirePermissions('payroll.import')
  saveProfile(@CurrentActor() actor: ActorContext, @Param('employeeId', uuid) employeeId: string, @Body() input: PayrollProfileInput) { return this.payroll.saveProfile(actor, employeeId, input); }

  @Get('tax-tables') @RequirePermissions('payroll.import')
  taxTables(@CurrentActor() actor: ActorContext) { return this.payroll.taxTables(actor); }
  @Put('tax-tables') @RequirePermissions('payroll.import')
  saveTaxTable(@CurrentActor() actor: ActorContext, @Body() input: TaxTableInput) { return this.payroll.saveTaxTable(actor, input); }

  @Get('runs') @Header('Cache-Control', 'no-store') @RequirePermissions('payroll.import')
  runs(@CurrentActor() actor: ActorContext) { return this.payroll.runs(actor); }
  @Post('runs') @RequirePermissions('payroll.import')
  createRun(@CurrentActor() actor: ActorContext, @Body() input: PayrollRunInput) { return this.payroll.createRun(actor, input); }
  @Get('runs/:id') @Header('Cache-Control', 'no-store') @RequirePermissions('payroll.import')
  run(@CurrentActor() actor: ActorContext, @Param('id', uuid) id: string, @Query() query: PayrollRunItemsQuery) { return this.payroll.run(actor, id, query); }
  @Post('runs/:id/calculate') @HttpCode(200) @RequirePermissions('payroll.import')
  calculate(@CurrentActor() actor: ActorContext, @Param('id', uuid) id: string, @Body() input: PayrollRunVersionInput) { return this.payroll.calculate(actor, id, input); }
  @Post('runs/:id/approve') @HttpCode(200) @RequirePermissions('payroll.publish')
  approve(@CurrentActor() actor: ActorContext, @Param('id', uuid) id: string, @Body() input: PayrollRunVersionInput) { return this.payroll.approve(actor, id, input); }
  @Post('runs/:id/cancel') @HttpCode(200) @RequirePermissions('payroll.import')
  cancel(@CurrentActor() actor: ActorContext, @Param('id', uuid) id: string, @Body() input: PayrollRunVersionInput) { return this.payroll.cancel(actor, id, input); }

  @Get('terminations') @Header('Cache-Control', 'no-store') @RequirePermissions('payroll.import')
  terminations(@CurrentActor() actor: ActorContext, @Query() query: TerminationListQuery) { return this.payroll.terminations(actor, query); }
  @Post('terminations') @RequirePermissions('payroll.import')
  createTermination(@CurrentActor() actor: ActorContext, @Body() input: TerminationInput) { return this.payroll.createTermination(actor, input); }
  @Post('terminations/:id/approve') @HttpCode(200) @RequirePermissions('payroll.publish')
  approveTermination(@CurrentActor() actor: ActorContext, @Param('id', uuid) id: string, @Body() input: PayrollRunVersionInput) { return this.payroll.approveTermination(actor, id, input); }
  @Post('terminations/:id/cancel') @HttpCode(200) @RequirePermissions('payroll.import')
  cancelTermination(@CurrentActor() actor: ActorContext, @Param('id', uuid) id: string, @Body() input: PayrollRunVersionInput) { return this.payroll.cancelTermination(actor, id, input); }

  @Get('vacations') @Header('Cache-Control', 'no-store') @RequirePermissions('payroll.import')
  vacations(@CurrentActor() actor: ActorContext, @Query() query: VacationListQuery) { return this.payroll.vacations(actor, query); }
  @Get('employees/:employeeId/vacations') @Header('Cache-Control', 'no-store') @RequirePermissions('payroll.import')
  employeeVacations(@CurrentActor() actor: ActorContext, @Param('employeeId', uuid) employeeId: string) { return this.payroll.employeeVacations(actor, employeeId); }
  @Post('vacations') @RequirePermissions('payroll.import')
  createVacation(@CurrentActor() actor: ActorContext, @Body() input: VacationInput) { return this.payroll.createVacation(actor, input); }
  @Post('vacations/import') @HttpCode(200) @RequirePermissions('payroll.import')
  importVacationHistory(@CurrentActor() actor: ActorContext, @Body() input: VacationHistoryImportInput) { return this.payroll.importVacationHistory(actor, input); }
  @Post('vacations/:id/approve') @HttpCode(200) @RequirePermissions('payroll.publish')
  approveVacation(@CurrentActor() actor: ActorContext, @Param('id', uuid) id: string, @Body() input: PayrollRunVersionInput) { return this.payroll.approveVacation(actor, id, input); }
  @Post('vacations/:id/cancel') @HttpCode(200) @RequirePermissions('payroll.import')
  cancelVacation(@CurrentActor() actor: ActorContext, @Param('id', uuid) id: string, @Body() input: PayrollRunVersionInput) { return this.payroll.cancelVacation(actor, id, input); }
}