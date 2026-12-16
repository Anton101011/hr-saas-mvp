import { Body, Controller, Delete, Get, Header, Headers, HttpCode, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentActor, Public, RequirePermissions } from '../auth/auth.decorators';
import { ActorContext } from '../auth/auth.types';
import { KioskInput, KioskMarkInput, KioskPinInput } from './time-clock.dto';
import { TimeKioskService } from './time-kiosk.service';

const uuid = new ParseUUIDPipe({ version: '4' });

@ApiTags('Time clock kiosk (REP-P)')
@Controller('v1/time')
export class TimeKioskController {
  constructor(private readonly kiosks: TimeKioskService) {}

  // Administration
  @Get('kiosks') @RequirePermissions('attendance.manage')
  list(@CurrentActor() actor: ActorContext) { return this.kiosks.list(actor); }
  @Post('kiosks') @Header('Cache-Control', 'no-store') @RequirePermissions('attendance.manage')
  create(@CurrentActor() actor: ActorContext, @Body() input: KioskInput) { return this.kiosks.create(actor, input); }
  @Post('kiosks/:id/rotate') @HttpCode(200) @Header('Cache-Control', 'no-store') @RequirePermissions('attendance.manage')
  rotate(@CurrentActor() actor: ActorContext, @Param('id', uuid) id: string) { return this.kiosks.rotate(actor, id); }
  @Post('kiosks/:id/deactivate') @HttpCode(200) @RequirePermissions('attendance.manage')
  deactivate(@CurrentActor() actor: ActorContext, @Param('id', uuid) id: string) { return this.kiosks.deactivate(actor, id); }
  @Delete('profiles/:employeeId/kiosk-pin') @RequirePermissions('attendance.manage')
  resetPin(@CurrentActor() actor: ActorContext, @Param('employeeId', uuid) employeeId: string) { return this.kiosks.resetPin(actor, employeeId); }

  // Employee self-service
  @Get('me/kiosk-pin') @Header('Cache-Control', 'no-store') @RequirePermissions('attendance.punch')
  myPin(@CurrentActor() actor: ActorContext) { return this.kiosks.myPinStatus(actor); }
  @Put('me/kiosk-pin') @RequirePermissions('attendance.punch')
  setMyPin(@CurrentActor() actor: ActorContext, @Body() input: KioskPinInput) { return this.kiosks.setMyPin(actor, input); }

  // The tablet itself: no user session, authenticated by its device token.
  @Get('kiosk/session') @Public() @Header('Cache-Control', 'no-store')
  session(@Headers('x-kiosk-token') token?: string) { return this.kiosks.kioskInfo(token); }
  @Post('kiosk/marks') @Public() @Header('Cache-Control', 'no-store')
  mark(@Headers('x-kiosk-token') token: string | undefined, @Body() input: KioskMarkInput) { return this.kiosks.mark(token, input); }
}
