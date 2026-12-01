import { Body, Controller, Get, Header, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AuthenticatedOnly, CurrentActor, RequirePermissions } from '../auth/auth.decorators';
import { ActorContext } from '../auth/auth.types';
import { PeopleRiskService } from './people-risk.service';
import { CreateConfidentialReportInput, CreateWarningInput, RespondWarningInput, ReviewWarningInput, UpdateConfidentialReportInput } from './risk.dto';
@ApiTags('Warnings and confidential reports')
@Controller('v1')
export class PeopleRiskController {
 constructor(private readonly risk: PeopleRiskService) {}
 @Get('warnings/mine') @Header('Cache-Control','no-store') @RequirePermissions('warning.read_self') mineWarnings(@CurrentActor() a: ActorContext) { return this.risk.myWarnings(a); }
 @Get('warnings') @Header('Cache-Control','no-store') @RequirePermissions('warning.read') warningQueue(@CurrentActor() a: ActorContext) { return this.risk.warningQueue(a); }
 @Post('warnings') @Header('Cache-Control','no-store') @RequirePermissions('warning.manage') createWarning(@CurrentActor() a: ActorContext,@Body() i: CreateWarningInput) { return this.risk.createWarning(a,i); }
 @Post('warnings/:id/respond') @Header('Cache-Control','no-store') @RequirePermissions('warning.read_self') respondWarning(@CurrentActor() a: ActorContext,@Param('id',new ParseUUIDPipe({version:'4'})) id:string,@Body() i:RespondWarningInput) { return this.risk.respondWarning(a,id,i); }
 @Post('warnings/:id/review') @Header('Cache-Control','no-store') @RequirePermissions('warning.manage') reviewWarning(@CurrentActor() a: ActorContext,@Param('id',new ParseUUIDPipe({version:'4'})) id:string,@Body() i:ReviewWarningInput) { return this.risk.reviewWarning(a,id,i); }
 @Get('warnings/:id/history') @Header('Cache-Control','no-store') @AuthenticatedOnly() warningHistory(@CurrentActor() a: ActorContext,@Param('id',new ParseUUIDPipe({version:'4'})) id:string) { return this.risk.warningHistory(a,id); }
 @Post('confidential-reports') @Header('Cache-Control','no-store') @RequirePermissions('report.submit') submitReport(@CurrentActor() a: ActorContext,@Body() i:CreateConfidentialReportInput) { return this.risk.submitReport(a,i); }
 @Get('confidential-reports/mine') @Header('Cache-Control','no-store') @RequirePermissions('report.submit') myReports(@CurrentActor() a: ActorContext) { return this.risk.myReports(a); }
 @Get('confidential-reports') @Header('Cache-Control','no-store') @RequirePermissions('report.handle') reports(@CurrentActor() a: ActorContext) { return this.risk.reportQueue(a); }
 @Get('confidential-reports/:id') @Header('Cache-Control','no-store') @RequirePermissions('report.handle') report(@CurrentActor() a: ActorContext,@Param('id',new ParseUUIDPipe({version:'4'})) id:string) { return this.risk.reportDetail(a,id); }
 @Get('confidential-reports/:id/identity') @Header('Cache-Control','no-store') @RequirePermissions('report.identity') identity(@CurrentActor() a: ActorContext,@Param('id',new ParseUUIDPipe({version:'4'})) id:string) { return this.risk.reportIdentity(a,id); }
 @Post('confidential-reports/:id/status') @Header('Cache-Control','no-store') @RequirePermissions('report.handle') updateReport(@CurrentActor() a: ActorContext,@Param('id',new ParseUUIDPipe({version:'4'})) id:string,@Body() i:UpdateConfidentialReportInput) { return this.risk.updateReport(a,id,i); }
 @Get('confidential-reports/:id/history') @Header('Cache-Control','no-store') @RequirePermissions('report.handle') reportHistory(@CurrentActor() a: ActorContext,@Param('id',new ParseUUIDPipe({version:'4'})) id:string) { return this.risk.reportHistory(a,id); }
}
