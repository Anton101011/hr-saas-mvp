import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { ApiTags } from '@nestjs/swagger';
import { AuthenticatedOnly, CurrentActor, RequirePermissions } from '../auth/auth.decorators';
import { ActorContext } from '../auth/auth.types';
import { AttendanceListQuery, AttendanceSettingsInput, CorrectionInput, LeaveBalanceAdjustmentInput, LeaveBalanceEmployeesQuery, LeaveBalanceEntriesQuery, LeaveBalanceImportInput, LeaveBalanceImportPreviewInput, LeaveInput, LeavePolicyDraftUpdateInput, LeavePolicyInput, LeaveTypeInput, LeaveTypeUpdateInput, LeaveTypesQuery, PublishCalendarVersionInput, PublishLeavePolicyInput, WorkCalendarDraftUpdateInput, WorkCalendarInput, WorkCalendarVersionInput } from './attendance.dto';
import { AttendanceService } from './attendance.service';
import { LeaveConfigurationService } from './leave-configuration.service';

@ApiTags('Attendance and leave')
@Controller('v1')
export class AttendanceController {
  constructor(private readonly attendance: AttendanceService, private readonly leaveConfiguration: LeaveConfigurationService) {}
  @Get('work-calendars') @RequirePermissions('organization.update')
  calendars(@CurrentActor() actor: ActorContext) { return this.leaveConfiguration.listCalendars(actor); }
  @Post('work-calendars') @RequirePermissions('organization.update')
  createCalendar(@CurrentActor() actor: ActorContext, @Body() input: WorkCalendarInput) { return this.leaveConfiguration.createCalendar(actor, input); }
  @Post('work-calendars/:calendarId/versions') @RequirePermissions('organization.update')
  createCalendarVersion(@CurrentActor() actor: ActorContext, @Param('calendarId', new ParseUUIDPipe({ version: '4' })) calendarId: string, @Body() input: WorkCalendarVersionInput) { return this.leaveConfiguration.createCalendarVersion(actor, calendarId, input); }
  @Patch('work-calendars/:calendarId/versions/:versionId') @RequirePermissions('organization.update')
  updateCalendarVersion(@CurrentActor() actor: ActorContext, @Param('calendarId', new ParseUUIDPipe({ version: '4' })) calendarId: string, @Param('versionId', new ParseUUIDPipe({ version: '4' })) versionId: string, @Body() input: WorkCalendarDraftUpdateInput) { return this.leaveConfiguration.updateCalendarVersionDraft(actor, calendarId, versionId, input.expectedRevision, input); }
  @Post('work-calendars/:calendarId/versions/:versionId/preview') @HttpCode(200) @RequirePermissions('organization.update')
  previewCalendar(@CurrentActor() actor: ActorContext, @Param('calendarId', new ParseUUIDPipe({ version: '4' })) calendarId: string, @Param('versionId', new ParseUUIDPipe({ version: '4' })) versionId: string, @Body() input: PublishCalendarVersionInput) { return this.leaveConfiguration.previewCalendarVersion(actor, calendarId, versionId, input.expectedRevision); }
  @Post('work-calendars/:calendarId/versions/:versionId/publish') @RequirePermissions('organization.update')
  publishCalendar(@CurrentActor() actor: ActorContext, @Param('calendarId', new ParseUUIDPipe({ version: '4' })) calendarId: string, @Param('versionId', new ParseUUIDPipe({ version: '4' })) versionId: string, @Body() input: PublishCalendarVersionInput) { return this.leaveConfiguration.publishCalendarVersion(actor, calendarId, versionId, input.expectedRevision); }
  @Get('leave-policy-versions') @RequirePermissions('organization.update')
  leavePolicies(@CurrentActor() actor: ActorContext) { return this.leaveConfiguration.listLeavePolicies(actor); }
  @Post('leave-policy-versions') @RequirePermissions('organization.update')
  createLeavePolicy(@CurrentActor() actor: ActorContext, @Body() input: LeavePolicyInput) { return this.leaveConfiguration.createLeavePolicyDraft(actor, input); }
  @Patch('leave-policy-versions/:id') @RequirePermissions('organization.update')
  updateLeavePolicy(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: LeavePolicyDraftUpdateInput) { return this.leaveConfiguration.updateLeavePolicyDraft(actor, id, input.expectedRevision, input); }
  @Post('leave-policy-versions/:id/preview') @RequirePermissions('organization.update')
  previewLeavePolicy(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: PublishLeavePolicyInput) { return this.leaveConfiguration.previewLeavePolicy(actor, id, input.expectedRevision); }
  @Post('leave-policy-versions/:id/publish') @RequirePermissions('organization.update')
  publishLeavePolicy(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: PublishLeavePolicyInput) { return this.leaveConfiguration.publishLeavePolicy(actor, id, input.expectedRevision); }
  @Get('attendance/settings') @AuthenticatedOnly()
  settings(@CurrentActor() actor: ActorContext) { return this.attendance.settings(actor); }
  @Put('attendance/settings') @RequirePermissions('organization.update')
  updateSettings(@CurrentActor() actor: ActorContext, @Body() input: AttendanceSettingsInput) { return this.attendance.updateSettings(actor, input); }
  @Get('leave-types') @AuthenticatedOnly()
  leaveTypes(@CurrentActor() actor: ActorContext, @Query() query: LeaveTypesQuery) { return this.attendance.leaveTypes(actor, query); }
  @Post('leave-types') @RequirePermissions('organization.update')
  createLeaveType(@CurrentActor() actor: ActorContext, @Body() input: LeaveTypeInput) { return this.attendance.createLeaveType(actor, input); }
  @Patch('leave-types/:id') @RequirePermissions('organization.update')
  updateLeaveType(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: LeaveTypeUpdateInput) { return this.attendance.updateLeaveType(actor, id, input); }
  @Get('leave-balances') @RequirePermissions('organization.update')
  leaveBalances(@CurrentActor() actor: ActorContext, @Query('employeeId', new ParseUUIDPipe({ version: '4' })) employeeId: string, @Query() query: LeaveBalanceEntriesQuery) { return this.attendance.leaveBalances(actor, employeeId, query); }
  @Get('leave-balances/employees') @RequirePermissions('organization.update')
  leaveBalanceEmployees(@CurrentActor() actor: ActorContext, @Query() query: LeaveBalanceEmployeesQuery) { return this.attendance.leaveBalanceEmployees(actor, query); }
  @Post('leave-balances/adjustments') @RequirePermissions('organization.update')
  adjustLeaveBalance(@CurrentActor() actor: ActorContext, @Body() input: LeaveBalanceAdjustmentInput) { return this.attendance.adjustLeaveBalance(actor, input); }
  @Post('leave-balances/import-preview') @HttpCode(200) @RequirePermissions('organization.update')
  previewOpeningLeaveBalances(@CurrentActor() actor: ActorContext, @Body() input: LeaveBalanceImportPreviewInput) { return this.attendance.previewOpeningLeaveBalances(actor, input); }
  @Post('leave-balances/import') @RequirePermissions('organization.update')
  importOpeningLeaveBalances(@CurrentActor() actor: ActorContext, @Body() input: LeaveBalanceImportInput) { return this.attendance.importOpeningLeaveBalances(actor, input); }
  @Get('me/leave-balances') @Header('Cache-Control', 'no-store') @RequirePermissions('leave.read_self')
  myLeaveBalances(@CurrentActor() actor: ActorContext, @Query() query: LeaveBalanceEntriesQuery) { return this.attendance.myLeaveBalances(actor, query); }
  @Get('leave-requests') @RequirePermissions('leave.read')
  leaves(@CurrentActor() actor: ActorContext, @Query() query: AttendanceListQuery) { return this.attendance.leaves(actor, query); }
  @Post('leave-requests') @RequirePermissions('leave.create')
  createLeave(@CurrentActor() actor: ActorContext, @Body() input: LeaveInput) { return this.attendance.createLeave(actor, input); }
  @Get('leave-requests/:id/attachment') @AuthenticatedOnly() @Header('Cache-Control', 'private, no-store')
  async leaveAttachment(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Res() response: Response) {
    const file = await this.attendance.leaveAttachment(actor, id);
    response.setHeader('Content-Type', file.mime); response.setHeader('X-Content-Type-Options', 'nosniff'); response.setHeader('Content-Disposition', `inline; filename="atestado-${file.sha256.slice(0, 8)}.${file.mime === 'application/pdf' ? 'pdf' : file.mime === 'image/png' ? 'png' : 'jpg'}"`);
    response.end(file.content);
  }
  @Post('leave-requests/:id/withdraw') @HttpCode(200) @RequirePermissions('leave.create')
  withdrawLeave(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) { return this.attendance.withdrawLeave(actor, id); }
  @Get('attendance/corrections') @RequirePermissions('attendance.read')
  corrections(@CurrentActor() actor: ActorContext, @Query() query: AttendanceListQuery) { return this.attendance.corrections(actor, query); }
  @Post('attendance/corrections') @RequirePermissions('attendance.correct')
  createCorrection(@CurrentActor() actor: ActorContext, @Body() input: CorrectionInput) { return this.attendance.createCorrection(actor, input); }
  @Post('attendance/corrections/:id/withdraw') @HttpCode(200) @RequirePermissions('attendance.correct')
  withdrawCorrection(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) { return this.attendance.withdrawCorrection(actor, id); }
}
