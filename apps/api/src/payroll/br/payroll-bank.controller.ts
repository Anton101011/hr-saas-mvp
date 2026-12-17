import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentActor, RequirePermissions } from '../../auth/auth.decorators';
import { ActorContext } from '../../auth/auth.types';
import { BankAccountImportInput, BankAccountInput, BankConfigInput, BankFileInput, BankFileListQuery, BankFileVersionInput, BankPaymentListQuery, BankReturnInput } from './payroll-bank.dto';
import { PayrollBankService } from './payroll-bank.service';

const uuid = new ParseUUIDPipe({ version: '4' });

@ApiTags('Payroll Brazil (CLT)')
@Controller('v1/payroll/br')
export class PayrollBankController {
  constructor(private readonly bank: PayrollBankService) {}

  @Get('employees/:employeeId/bank-account') @Header('Cache-Control', 'no-store') @RequirePermissions('payroll.import')
  bankAccount(@CurrentActor() actor: ActorContext, @Param('employeeId', uuid) employeeId: string) { return this.bank.bankAccount(actor, employeeId); }
  @Put('employees/:employeeId/bank-account') @RequirePermissions('payroll.import')
  saveBankAccount(@CurrentActor() actor: ActorContext, @Param('employeeId', uuid) employeeId: string, @Body() input: BankAccountInput) { return this.bank.saveBankAccount(actor, employeeId, input); }
  @Post('bank-accounts/import') @HttpCode(200) @RequirePermissions('payroll.import')
  importBankAccounts(@CurrentActor() actor: ActorContext, @Body() input: BankAccountImportInput) { return this.bank.importBankAccounts(actor, input); }

  @Get('bank/config') @Header('Cache-Control', 'no-store') @RequirePermissions('payroll.publish')
  config(@CurrentActor() actor: ActorContext) { return this.bank.config(actor); }
  @Put('bank/config') @RequirePermissions('payroll.publish')
  saveConfig(@CurrentActor() actor: ActorContext, @Body() input: BankConfigInput) { return this.bank.saveConfig(actor, input); }
  @Get('bank/batches') @Header('Cache-Control', 'no-store') @RequirePermissions('payroll.publish')
  batches(@CurrentActor() actor: ActorContext) { return this.bank.batches(actor); }
  @Post('bank/files') @HttpCode(200) @RequirePermissions('payroll.publish')
  generate(@CurrentActor() actor: ActorContext, @Body() input: BankFileInput) { return this.bank.generate(actor, input); }
  @Get('bank/files') @Header('Cache-Control', 'no-store') @RequirePermissions('payroll.publish')
  files(@CurrentActor() actor: ActorContext, @Query() query: BankFileListQuery) { return this.bank.files(actor, query); }
  @Get('bank/files/:id') @Header('Cache-Control', 'no-store') @RequirePermissions('payroll.publish')
  filePayments(@CurrentActor() actor: ActorContext, @Param('id', uuid) id: string, @Query() query: BankPaymentListQuery) { return this.bank.filePayments(actor, id, query); }
  @Get('bank/files/:id/download') @Header('Cache-Control', 'no-store') @RequirePermissions('payroll.publish')
  download(@CurrentActor() actor: ActorContext, @Param('id', uuid) id: string) { return this.bank.download(actor, id); }
  @Post('bank/files/:id/cancel') @HttpCode(200) @RequirePermissions('payroll.publish')
  cancelFile(@CurrentActor() actor: ActorContext, @Param('id', uuid) id: string, @Body() input: BankFileVersionInput) { return this.bank.cancelFile(actor, id, input); }
  @Post('bank/returns') @HttpCode(200) @RequirePermissions('payroll.publish')
  importReturn(@CurrentActor() actor: ActorContext, @Body() input: BankReturnInput) { return this.bank.importReturn(actor, input); }
}
