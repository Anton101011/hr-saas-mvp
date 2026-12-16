import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentActor, RequirePermissions } from '../auth/auth.decorators';
import { ActorContext } from '../auth/auth.types';
import { BankAdjustInput, BankSettleInput, OvertimeDecisionInput, OvertimeQuery } from './time-clock.dto';
import { TimeBankService } from './time-bank.service';

const uuid = new ParseUUIDPipe({ version: '4' });

@ApiTags('Overtime and time bank')
@Controller('v1/time')
export class TimeBankController {
  constructor(private readonly bank: TimeBankService) {}

  @Get('overtime') @RequirePermissions('attendance.approve_overtime')
  overtime(@CurrentActor() actor: ActorContext, @Query() query: OvertimeQuery) { return this.bank.overtime(actor, query); }
  @Post('overtime/decide') @HttpCode(200) @RequirePermissions('attendance.approve_overtime')
  decide(@CurrentActor() actor: ActorContext, @Body() input: OvertimeDecisionInput) { return this.bank.decide(actor, input); }

  @Get('me/bank') @Header('Cache-Control', 'no-store') @RequirePermissions('attendance.punch')
  myBank(@CurrentActor() actor: ActorContext) { return this.bank.myBalance(actor); }
  @Get('bank/:employeeId') @Header('Cache-Control', 'no-store') @RequirePermissions('attendance.read')
  balance(@CurrentActor() actor: ActorContext, @Param('employeeId', uuid) employeeId: string) { return this.bank.balance(actor, employeeId); }
  @Post('bank/adjust') @RequirePermissions('attendance.approve_overtime')
  adjust(@CurrentActor() actor: ActorContext, @Body() input: BankAdjustInput) { return this.bank.adjust(actor, input); }
  @Post('bank/settle') @HttpCode(200) @RequirePermissions('attendance.approve_overtime')
  settle(@CurrentActor() actor: ActorContext, @Body() input: BankSettleInput) { return this.bank.settle(actor, input); }
}
