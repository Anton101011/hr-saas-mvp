import { Body, Controller, Delete, Get, Header, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentActor, Public, RequirePermissions } from '../auth/auth.decorators';
import { ActorContext } from '../auth/auth.types';
import { AejQuery, AfdQuery, ClockImportInput, ComputeInput, DeviceAfdImportInput, DevicePushInput, ExceptionResolveInput, FacePhotoInput, PayrollLayoutInput, TimesheetAckInput, ProfileAssignInput, DateRangeQuery, HolidayInput, HolidaySeedInput, MarkAdjustInput, MarkDisregardInput, PeriodInput, PeriodTransitionInput, ProfileListQuery, RosterGenerateInput, RosterQuery, RosterUpsertInput, RuleSetInput, ShiftInput, SiteInput, TimeClockInput, TimeMarkInput, TimeMarkSyncInput, TimeProfileInput } from './time-clock.dto';
import { TimeClockService } from './time-clock.service';
import { TimeAejService } from './time-aej.service';
import { TimeDeviceService } from './time-device.service';
import { TimeEnrollmentService } from './time-enrollment.service';
import { TimeTotvsService } from './time-totvs.service';
import { TimeTimesheetService } from './time-timesheet.service';
import { TimeExceptionsService } from './time-exceptions.service';

const uuid = new ParseUUIDPipe({ version: '4' });

@ApiTags('Time clock (REP-C devices and REP-P)')
@Controller('v1/time')
export class TimeClockController {
  constructor(private readonly time: TimeClockService, private readonly aejService: TimeAejService, private readonly devices: TimeDeviceService, private readonly enrollment: TimeEnrollmentService, private readonly totvs: TimeTotvsService, private readonly timesheets: TimeTimesheetService, private readonly exceptions: TimeExceptionsService) {}

  // Employee self-service (mobile and web)
  @Post('marks') @RequirePermissions('attendance.punch')
  mark(@CurrentActor() actor: ActorContext, @Body() input: TimeMarkInput) { return this.time.mark(actor, input); }
  @Post('marks/sync') @HttpCode(200) @RequirePermissions('attendance.punch')
  sync(@CurrentActor() actor: ActorContext, @Body() input: TimeMarkSyncInput) { return this.time.syncMarks(actor, input.marks); }
  @Get('me/profile') @Header('Cache-Control', 'no-store') @RequirePermissions('attendance.punch')
  myProfile(@CurrentActor() actor: ActorContext) { return this.time.myProfile(actor); }
  @Get('me/marks') @Header('Cache-Control', 'no-store') @RequirePermissions('attendance.punch')
  myMarks(@CurrentActor() actor: ActorContext, @Query() query: DateRangeQuery) { return this.time.myMarks(actor, query); }
  @Get('me/days') @Header('Cache-Control', 'no-store') @RequirePermissions('attendance.punch')
  myDays(@CurrentActor() actor: ActorContext, @Query() query: DateRangeQuery) { return this.time.myDays(actor, query); }

  @Get('me/timesheets') @Header('Cache-Control', 'no-store') @RequirePermissions('attendance.punch')
  myTimesheets(@CurrentActor() actor: ActorContext) { return this.timesheets.mine(actor); }
  @Post('me/timesheets/:periodId/ack') @HttpCode(200) @RequirePermissions('attendance.punch')
  ackTimesheet(@CurrentActor() actor: ActorContext, @Param('periodId', uuid) periodId: string, @Body() input: TimesheetAckInput, @Headers('user-agent') userAgent?: string) { return this.timesheets.acknowledge(actor, periodId, input, userAgent); }

  // Configuration
  @Get('clocks') @RequirePermissions('attendance.manage')
  clocks(@CurrentActor() actor: ActorContext) { return this.time.listClocks(actor); }
  @Post('clocks') @RequirePermissions('attendance.manage')
  createClock(@CurrentActor() actor: ActorContext, @Body() input: TimeClockInput) { return this.time.saveClock(actor, input); }
  @Patch('clocks/:id') @RequirePermissions('attendance.manage')
  updateClock(@CurrentActor() actor: ActorContext, @Param('id', uuid) id: string, @Body() input: TimeClockInput) { return this.time.saveClock(actor, input, id); }
  @Post('clocks/:id/push-token') @HttpCode(200) @Header('Cache-Control', 'no-store') @RequirePermissions('attendance.manage')
  pushToken(@CurrentActor() actor: ActorContext, @Param('id', uuid) id: string) { return this.devices.issueToken(actor, id); }
  @Post('devices/afd') @HttpCode(200) @RequirePermissions('attendance.manage')
  importAfd(@CurrentActor() actor: ActorContext, @Body() input: DeviceAfdImportInput) { return this.devices.importAfd(actor, input); }
  /** REP-C device or its on-site agent; no user session, authenticated by the device token. */
  @Post('devices/push') @HttpCode(200) @Public() @Header('Cache-Control', 'no-store')
  push(@Headers('x-device-token') token: string | undefined, @Body() input: DevicePushInput) { return this.devices.push(token, input); }
  /** The device's agent: who must be enrolled on it (from the org chart) and the last NSR already received. */
  @Get('devices/roster') @Public() @Header('Cache-Control', 'no-store')
  deviceRoster(@Headers('x-device-token') token: string | undefined) { return this.enrollment.roster(token); }
  @Get('devices/photos/:cpf') @Public() @Header('Cache-Control', 'no-store')
  devicePhoto(@Headers('x-device-token') token: string | undefined, @Param('cpf') cpf: string) { return this.enrollment.photo(token, cpf); }
  @Put('face-photos/:employeeId') @RequirePermissions('attendance.punch')
  savePhoto(@CurrentActor() actor: ActorContext, @Param('employeeId', uuid) employeeId: string, @Body() input: FacePhotoInput) { return this.enrollment.savePhoto(actor, employeeId, input); }
  @Delete('face-photos/:employeeId') @RequirePermissions('attendance.punch')
  deletePhoto(@CurrentActor() actor: ActorContext, @Param('employeeId', uuid) employeeId: string) { return this.enrollment.deletePhoto(actor, employeeId); }
  @Get('payroll-layout') @RequirePermissions('attendance.export')
  payrollLayout(@CurrentActor() actor: ActorContext) { return this.totvs.layout(actor); }
  @Put('payroll-layout') @RequirePermissions('attendance.manage')
  savePayrollLayout(@CurrentActor() actor: ActorContext, @Body() input: PayrollLayoutInput) { return this.totvs.saveLayout(actor, input); }
  @Post('periods/:id/totvs') @HttpCode(200) @RequirePermissions('attendance.export')
  totvsExport(@CurrentActor() actor: ActorContext, @Param('id', uuid) id: string) { return this.totvs.export(actor, id); }
  @Get('marks/unmatched') @RequirePermissions('attendance.manage')
  unmatched(@CurrentActor() actor: ActorContext, @Query() query: DateRangeQuery) { return this.time.unmatchedMarks(actor, query); }
  @Post('clocks/import') @HttpCode(200) @RequirePermissions('attendance.manage')
  importClocks(@CurrentActor() actor: ActorContext, @Body() input: ClockImportInput) { return this.time.importClocks(actor, input); }
  @Post('profiles/assign') @HttpCode(200) @RequirePermissions('attendance.manage')
  assignProfiles(@CurrentActor() actor: ActorContext, @Body() input: ProfileAssignInput) { return this.time.assignProfiles(actor, input); }
  @Get('sites') @RequirePermissions('attendance.manage')
  sites(@CurrentActor() actor: ActorContext) { return this.time.listSites(actor); }
  @Post('sites') @RequirePermissions('attendance.manage')
  createSite(@CurrentActor() actor: ActorContext, @Body() input: SiteInput) { return this.time.saveSite(actor, input); }
  @Patch('sites/:id') @RequirePermissions('attendance.manage')
  updateSite(@CurrentActor() actor: ActorContext, @Param('id', uuid) id: string, @Body() input: SiteInput) { return this.time.saveSite(actor, input, id); }
  @Get('shifts') @RequirePermissions('attendance.read')
  shifts(@CurrentActor() actor: ActorContext) { return this.time.listShifts(actor); }
  @Post('shifts') @RequirePermissions('attendance.manage')
  createShift(@CurrentActor() actor: ActorContext, @Body() input: ShiftInput) { return this.time.saveShift(actor, input); }
  @Patch('shifts/:id') @RequirePermissions('attendance.manage')
  updateShift(@CurrentActor() actor: ActorContext, @Param('id', uuid) id: string, @Body() input: ShiftInput) { return this.time.saveShift(actor, input, id); }
  @Get('profiles') @RequirePermissions('attendance.manage')
  profiles(@CurrentActor() actor: ActorContext, @Query() query: ProfileListQuery) { return this.time.listProfiles(actor, query); }
  @Put('profiles/:employeeId') @RequirePermissions('attendance.manage')
  saveProfile(@CurrentActor() actor: ActorContext, @Param('employeeId', uuid) employeeId: string, @Body() input: TimeProfileInput) { return this.time.saveProfile(actor, employeeId, input); }
  @Get('holidays') @RequirePermissions('attendance.read')
  holidays(@CurrentActor() actor: ActorContext, @Query('year') year?: string) { return this.time.listHolidays(actor, year); }
  @Post('holidays') @RequirePermissions('attendance.manage')
  addHoliday(@CurrentActor() actor: ActorContext, @Body() input: HolidayInput) { return this.time.addHoliday(actor, input); }
  @Post('holidays/seed-br') @RequirePermissions('attendance.manage')
  seedHolidays(@CurrentActor() actor: ActorContext, @Body() input: HolidaySeedInput) { return this.time.seedBrazilHolidays(actor, input); }
  @Delete('holidays/:id') @RequirePermissions('attendance.manage')
  removeHoliday(@CurrentActor() actor: ActorContext, @Param('id', uuid) id: string) { return this.time.removeHoliday(actor, id); }
  @Get('rules') @RequirePermissions('attendance.manage')
  rules(@CurrentActor() actor: ActorContext) { return this.time.listRules(actor); }
  @Put('rules') @RequirePermissions('attendance.manage')
  saveRules(@CurrentActor() actor: ActorContext, @Body() input: RuleSetInput) { return this.time.saveRules(actor, input); }

  // Roster
  @Get('roster') @RequirePermissions('attendance.read')
  roster(@CurrentActor() actor: ActorContext, @Query() query: RosterQuery) { return this.time.roster(actor, query); }
  @Put('roster') @RequirePermissions('attendance.manage')
  upsertRoster(@CurrentActor() actor: ActorContext, @Body() input: RosterUpsertInput) { return this.time.upsertRoster(actor, input); }
  @Post('roster/generate') @RequirePermissions('attendance.manage')
  generateRoster(@CurrentActor() actor: ActorContext, @Body() input: RosterGenerateInput) { return this.time.generateRoster(actor, input); }

  // Marks administration
  @Get('marks') @RequirePermissions('attendance.read')
  marks(@CurrentActor() actor: ActorContext, @Query() query: DateRangeQuery) { return this.time.marks(actor, query); }
  @Get('presence') @Header('Cache-Control', 'no-store') @RequirePermissions('attendance.read')
  presence(@CurrentActor() actor: ActorContext, @Query('orgUnitId', new ParseUUIDPipe({ version: '4', optional: true })) orgUnitId?: string) { return this.exceptions.presence(actor, orgUnitId); }
  @Get('exceptions') @Header('Cache-Control', 'no-store') @RequirePermissions('attendance.read')
  exceptionInbox(@CurrentActor() actor: ActorContext, @Query() query: DateRangeQuery) { return this.exceptions.inbox(actor, query); }
  @Post('exceptions/resolve') @HttpCode(200) @RequirePermissions('attendance.adjust')
  resolveExceptions(@CurrentActor() actor: ActorContext, @Body() input: ExceptionResolveInput) { return this.exceptions.resolve(actor, input); }
  @Post('marks/adjust') @RequirePermissions('attendance.adjust')
  adjust(@CurrentActor() actor: ActorContext, @Body() input: MarkAdjustInput) { return this.time.adjustMark(actor, input); }
  @Post('marks/:id/disregard') @HttpCode(200) @RequirePermissions('attendance.adjust')
  disregard(@CurrentActor() actor: ActorContext, @Param('id', uuid) id: string, @Body() input: MarkDisregardInput) { return this.time.disregardMark(actor, id, input); }

  // Daily results and periods
  @Get('days') @RequirePermissions('attendance.read')
  days(@CurrentActor() actor: ActorContext, @Query() query: DateRangeQuery) { return this.time.days(actor, query); }
  @Post('days/compute') @HttpCode(200) @RequirePermissions('attendance.close_period')
  compute(@CurrentActor() actor: ActorContext, @Body() input: ComputeInput) { return this.time.compute(actor, input); }
  @Get('periods') @RequirePermissions('attendance.read')
  periods(@CurrentActor() actor: ActorContext) { return this.time.periods(actor); }
  @Post('periods') @RequirePermissions('attendance.close_period')
  createPeriod(@CurrentActor() actor: ActorContext, @Body() input: PeriodInput) { return this.time.createPeriod(actor, input); }
  @Post('periods/:id/review') @HttpCode(200) @RequirePermissions('attendance.close_period')
  review(@CurrentActor() actor: ActorContext, @Param('id', uuid) id: string, @Body() input: PeriodTransitionInput) { return this.time.transitionPeriod(actor, id, 'REVIEW', input); }
  @Post('periods/:id/close') @HttpCode(200) @RequirePermissions('attendance.close_period')
  close(@CurrentActor() actor: ActorContext, @Param('id', uuid) id: string, @Body() input: PeriodTransitionInput) { return this.time.transitionPeriod(actor, id, 'CLOSED', input); }
  @Post('periods/:id/reopen') @HttpCode(200) @RequirePermissions('attendance.close_period')
  reopen(@CurrentActor() actor: ActorContext, @Param('id', uuid) id: string, @Body() input: PeriodTransitionInput) { return this.time.transitionPeriod(actor, id, 'OPEN', input); }
  @Get('periods/:id/timesheets') @RequirePermissions('attendance.read')
  timesheetStatus(@CurrentActor() actor: ActorContext, @Param('id', uuid) id: string, @Query('state') state?: string) { return this.timesheets.status(actor, id, state); }
  @Post('periods/:id/timesheets/remind') @HttpCode(200) @RequirePermissions('attendance.close_period')
  remindTimesheets(@CurrentActor() actor: ActorContext, @Param('id', uuid) id: string) { return this.timesheets.remind(actor, id); }
  @Get('periods/:id/summary') @RequirePermissions('attendance.export')
  summary(@CurrentActor() actor: ActorContext, @Param('id', uuid) id: string) { return this.time.periodSummary(actor, id, false); }
  @Post('periods/:id/export') @HttpCode(200) @RequirePermissions('attendance.export')
  exportPeriod(@CurrentActor() actor: ActorContext, @Param('id', uuid) id: string) { return this.time.periodSummary(actor, id, true); }
  @Get('afd') @RequirePermissions('attendance.export')
  async afd(@CurrentActor() actor: ActorContext, @Query() query: AfdQuery, @Res() response: Response): Promise<void> {
    sendLatin1(response, await this.time.afd(actor, query));
  }
  /** Same build as the download, returning only what the file would contain and its warnings. */
  @Get('aej/preview') @Header('Cache-Control', 'no-store') @RequirePermissions('attendance.export')
  async aejPreview(@CurrentActor() actor: ActorContext, @Query() query: AejQuery) {
    const file = await this.aejService.aej(actor, query, false);
    const counts: Record<string, number> = {};
    for (const line of file.content.split('\r\n')) if (/^\d{2}\|/.test(line)) counts[line.slice(0, 2)] = (counts[line.slice(0, 2)] ?? 0) + 1;
    return { filename: file.filename, warnings: file.warnings, records: counts, bytes: Buffer.byteLength(file.content, 'latin1') };
  }
  @Get('aej') @RequirePermissions('attendance.export')
  async aej(@CurrentActor() actor: ActorContext, @Query() query: AejQuery, @Res() response: Response): Promise<void> {
    const file = await this.aejService.aej(actor, query);
    response.setHeader('X-Export-Warnings', file.warnings.join(','));
    sendLatin1(response, file);
  }
}

/** AFD and AEJ are ISO 8859-1 text files (Portaria 671, Anexos V and VI). */
function sendLatin1(response: Response, file: { filename: string; content: string }): void {
  response.setHeader('Content-Type', 'text/plain; charset=ISO-8859-1');
  response.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Access-Control-Expose-Headers', 'Content-Disposition, X-Export-Warnings');
  response.send(Buffer.from(file.content, 'latin1'));
}
