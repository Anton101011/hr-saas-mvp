import { OrganizationTemporalService } from './organization-temporal.service';
import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentActor, RequirePermissions } from '../auth/auth.decorators';
import { ActorContext } from '../auth/auth.types';
import { PositionDefinitionService } from './position-definition.service';
import { PositionReportingService } from './position-reporting.service';
import { JobVersionDto, PositionCapacityDto, PositionVersionDto, ReportingOverrideDto, ReportingRelationDto } from './position-ledger.dto';
import { parseSnapshotTime } from '../platform/position-ledger.service';

@ApiTags('Position definitions, capacity and reporting')
@Controller('v1')
export class PositionLedgerController {
  constructor(private readonly definitions: PositionDefinitionService, private readonly reporting: PositionReportingService, private readonly changes: OrganizationTemporalService) {}

  @Get('jobs/:id/versions') @RequirePermissions('organization.read') @ApiOperation({ operationId: 'listJobVersions' })
  jobVersions(@CurrentActor() actor: ActorContext, @Param('id') id: string) { return this.definitions.jobVersions(actor.tenantId, id); }
  @Post('jobs/:id/versions') @RequirePermissions('organization.update') @ApiOperation({ operationId: 'publishJobVersion' })
  publishJob(@CurrentActor() actor: ActorContext, @Param('id') id: string, @Body() input: JobVersionDto) { return this.definitions.publishJob(actor, id, input); }
  @Get('positions/:id/snapshot') @RequirePermissions('organization.read') @ApiOperation({ operationId: 'getPositionSnapshot' })
  snapshot(@CurrentActor() actor: ActorContext, @Param('id') id: string, @Query('asOf') asOf?: string) { return this.definitions.snapshot(actor.tenantId, id, parseSnapshotTime(asOf)); }
  @Get('positions/:id/versions') @RequirePermissions('organization.read') @ApiOperation({ operationId: 'listPositionVersions' })
  versions(@CurrentActor() actor: ActorContext, @Param('id') id: string) { return this.definitions.positionVersions(actor.tenantId, id); }
  @Post('positions/:id/versions') @RequirePermissions('organization.update') @ApiOperation({ operationId: 'publishPositionVersion' })
  publishPosition(@CurrentActor() actor: ActorContext, @Param('id') id: string, @Body() input: PositionVersionDto) { const { effectiveAt, reason, ...payload } = input; return this.changes.save(actor, { kind: 'POSITION', resourceId: id, effectiveAt, reason, payload }); }
  @Get('positions/:id/capacities') @RequirePermissions('organization.read') @ApiOperation({ operationId: 'listPositionCapacities' })
  capacities(@CurrentActor() actor: ActorContext, @Param('id') id: string) { return this.definitions.capacities(actor.tenantId, id); }
  @Post('positions/:id/capacities') @RequirePermissions('organization.update') @ApiOperation({ operationId: 'publishPositionCapacity' })
  publishCapacity(@CurrentActor() actor: ActorContext, @Param('id') id: string, @Body() input: PositionCapacityDto) { const { effectiveAt, reason, ...payload } = input; return this.changes.save(actor, { kind: 'POSITION', resourceId: id, effectiveAt, reason, payload }); }
  @Get('positions/:id/reporting-relations') @RequirePermissions('organization.read') @ApiOperation({ operationId: 'listPositionReporting' })
  relations(@CurrentActor() actor: ActorContext, @Param('id') id: string, @Query('asOf') asOf?: string) { return this.reporting.listRelations(actor.tenantId, id, asOf ? parseSnapshotTime(asOf) : undefined); }
  @Post('positions/:id/reporting-relations') @RequirePermissions('organization.update') @ApiOperation({ operationId: 'createPositionReporting' })
  createRelation(@CurrentActor() actor: ActorContext, @Param('id') id: string, @Body() input: ReportingRelationDto) { return this.reporting.createRelation(actor, id, input); }
  @Post('position-reporting-relations/:id/end') @HttpCode(200) @RequirePermissions('organization.update') @ApiOperation({ operationId: 'endPositionReporting' })
  endRelation(@CurrentActor() actor: ActorContext, @Param('id') id: string) { return this.reporting.end(actor, 'relation', id); }
  @Get('employment-assignments/:id/reporting-overrides') @RequirePermissions('employees.update') @ApiOperation({ operationId: 'listAssignmentReportingOverrides' })
  overrides(@CurrentActor() actor: ActorContext, @Param('id') id: string) { return this.reporting.listOverrides(actor, id); }
  @Post('employment-assignments/:id/reporting-overrides') @RequirePermissions('employees.update') @ApiOperation({ operationId: 'createAssignmentReportingOverride' })
  createOverride(@CurrentActor() actor: ActorContext, @Param('id') id: string, @Body() input: ReportingOverrideDto) { return this.reporting.createOverride(actor, id, input); }
  @Post('assignment-reporting-overrides/:id/end') @HttpCode(200) @RequirePermissions('employees.update') @ApiOperation({ operationId: 'endAssignmentReportingOverride' })
  endOverride(@CurrentActor() actor: ActorContext, @Param('id') id: string) { return this.reporting.end(actor, 'override', id); }
}
