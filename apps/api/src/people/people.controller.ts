import { parseSnapshotTime } from '../platform/position-ledger.service';
import { BadRequestException, Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { EmployeeStatus } from '@northstar/database';
import { CurrentActor, RequirePermissions } from '../auth/auth.decorators';
import { ActorContext } from '../auth/auth.types';
import { CreateEmployeeDto, CreateOrgUnitDto, CreatePositionDto, UpdatePositionDto } from './people.dto';
import { PeopleService } from './people.service';

@ApiTags('Organization and employees')
@Controller('v1')
export class PeopleController {
  constructor(private readonly people: PeopleService) {}

  @Get('org-units')
  @RequirePermissions('organization.read')
  @ApiOperation({ operationId: 'listOrgUnits' })
  listOrgUnits(@CurrentActor() actor: ActorContext, @Query('parentId') parentId?: string, @Query('asOf') asOf?: string) {
    return this.people.listOrgUnits(actor, parentId, parseSnapshotTime(asOf));
  }

  @Post('org-units')
  @RequirePermissions('organization.create')
  @ApiOperation({ operationId: 'createOrgUnit' })
  createOrgUnit(@CurrentActor() actor: ActorContext, @Body() input: CreateOrgUnitDto) {
    return this.people.createOrgUnit(actor, input);
  }

  @Get('positions')
  @RequirePermissions('organization.read')
  @ApiOperation({ operationId: 'listPositions' })
  listPositions(@CurrentActor() actor: ActorContext, @Query('orgUnitId') orgUnitId?: string, @Query('asOf') asOf?: string) {
    return this.people.listPositions(actor, orgUnitId, parseSnapshotTime(asOf));
  }

  @Post('positions')
  @RequirePermissions('organization.create')
  @ApiOperation({ operationId: 'createPosition' })
  createPosition(@CurrentActor() actor: ActorContext, @Body() input: CreatePositionDto) {
    return this.people.createPosition(actor, input);
  }

  @Patch('positions/:positionId')
  @RequirePermissions('organization.update')
  @ApiOperation({ operationId: 'updatePosition' })
  updatePosition(@CurrentActor() actor: ActorContext, @Param('positionId') positionId: string, @Body() input: UpdatePositionDto) {
    return this.people.updatePosition(actor, positionId, input);
  }

  @Get('employees')
  @RequirePermissions('employees.read')
  @ApiOperation({ operationId: 'listEmployees' })
  listEmployees(
    @CurrentActor() actor: ActorContext,
    @Query('orgUnitId') orgUnitId?: string,
    @Query('status') status?: string,
    @Query('q') q?: string,
    @Query('hireFrom') hireFrom?: string,
    @Query('hireTo') hireTo?: string,
    @Query('page') page = '1',
    @Query('pageSize') pageSize = '20',
  ) {
    if (status && !Object.values(EmployeeStatus).includes(status as EmployeeStatus)) throw new BadRequestException('Unknown employee status');
    const date = (value: string | undefined) => {
      if (value === undefined || value === '') return undefined;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BadRequestException('Invalid hire date');
      const parsed = new Date(value + 'T00:00:00.000Z');
      if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) throw new BadRequestException('Invalid hire date');
      return parsed;
    };
    const from = date(hireFrom), to = date(hireTo);
    if (from && to && from > to) throw new BadRequestException('Invalid hire date range');
    return this.people.listEmployees(actor, { hireFrom: from, hireTo: to, orgUnitId, status: status as EmployeeStatus | undefined, q, page: Math.max(1, Number(page) || 1), pageSize: Math.min(100, Math.max(1, Number(pageSize) || 20)) });
  }

  @Get('directory')
  @RequirePermissions('directory.read')
  @ApiOperation({ operationId: 'listDirectory' })
  directory(@CurrentActor() actor: ActorContext, @Query('orgUnitId') orgUnitId?: string, @Query('q') q?: string, @Query('page') page = '1', @Query('pageSize') pageSize = '20') {
    return this.people.directory(actor, { orgUnitId, q, page: Math.max(1, Math.floor(Number(page) || 1)), pageSize: Math.min(100, Math.max(1, Math.floor(Number(pageSize) || 20))) });
  }

  @Post('employees')
  @RequirePermissions('employees.create')
  @ApiOperation({ operationId: 'createEmployee' })
  createEmployee(@CurrentActor() actor: ActorContext, @Body() input: CreateEmployeeDto) {
    return this.people.createEmployee(actor, input);
  }

  @Get('employees/:employeeId')
  @RequirePermissions('employees.read')
  @ApiOperation({ operationId: 'getEmployee' })
  getEmployee(@CurrentActor() actor: ActorContext, @Param('employeeId') employeeId: string) {
    return this.people.getEmployee(actor, employeeId);
  }
}
