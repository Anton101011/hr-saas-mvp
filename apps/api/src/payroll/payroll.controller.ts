import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AuthenticatedOnly, CurrentActor, RequirePermissions } from '../auth/auth.decorators';
import { ActorContext } from '../auth/auth.types';
import { PayrollBatchQuery, PayrollImportInput, PayrollPageQuery, PayrollPublishInput } from './payroll.dto';
import { PayrollService } from './payroll.service';

@ApiTags('Payroll results')
@Controller('v1/payroll-batches')
export class PayrollController {
  constructor(private readonly payroll: PayrollService) {}
  @Post('preview') @HttpCode(200) @RequirePermissions('payroll.import')
  preview(@CurrentActor() actor: ActorContext, @Body() input: PayrollImportInput) { return this.payroll.preview(actor, input); }
  @Post('import') @RequirePermissions('payroll.import')
  import(@CurrentActor() actor: ActorContext, @Body() input: PayrollImportInput) { return this.payroll.import(actor, input); }
  @Get() @AuthenticatedOnly()
  list(@CurrentActor() actor: ActorContext, @Query() query: PayrollBatchQuery) { return this.payroll.list(actor, query); }
  @Get(':id') @AuthenticatedOnly()
  detail(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Query() query: PayrollPageQuery) { return this.payroll.detail(actor, id, query); }
  @Post(':id/publish') @HttpCode(200) @RequirePermissions('payroll.publish')
  publish(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: PayrollPublishInput) { return this.payroll.publish(actor, id, input); }
}
@ApiTags('My payslips')
@Controller('v1/me/payslips')
export class MyPayslipsController {
  constructor(private readonly payroll: PayrollService) {}
  @Get() @Header('Cache-Control', 'no-store') @RequirePermissions('payroll.read_self')
  list(@CurrentActor() actor: ActorContext, @Query() query: PayrollPageQuery) { return this.payroll.mine(actor, query); }
  @Get(':id') @Header('Cache-Control', 'no-store') @RequirePermissions('payroll.read_self')
  detail(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) { return this.payroll.myDetail(actor, id); }
  @Get(':id/download') @Header('Cache-Control', 'no-store') @Header('Content-Disposition', 'attachment; filename="payslip.json"') @RequirePermissions('payroll.read_self')
  download(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) { return this.payroll.download(actor, id); }
}
