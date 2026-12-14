import { PositionReportingService } from './position-reporting.service';
import { assertNotBlacklisted, normalizeEmail, normalizePhone } from '../platform/blacklist-policy';
import { assertOrganizationTypeTimeline } from '../platform/organization-type-policy';
import { OrganizationTemporalService } from './organization-temporal.service';
import { OrganizationSnapshotService } from '../platform/organization-snapshot.service';
import { assertOrganizationTimeline } from '../platform/organization-temporal-policy';
import { assertOrganizationWriteScope, organizationReadScope, projectScopedOrganizationSnapshot, requireOrganizationPermission, tenantOrganizationAction, tenantOrganizationRead } from '../platform/organization-access.service';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { EmployeeStatus, Prisma } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { AuditService } from '../platform/audit.service';
import { EmployeeScopeService } from '../platform/employee-scope.service';
import { PrismaService } from '../prisma.service';
import { CreateEmployeeDto, CreateOrgUnitDto, CreatePositionDto, UpdatePositionDto } from './people.dto';
import { effectiveAt, fteUnits, PositionLedgerService, PositionSnapshot } from '../platform/position-ledger.service';
import { PositionDefinitionService } from './position-definition.service';
import { employeeWorkProfile } from '../platform/employee-work-profile';
import { employeeFieldAccess, employeeFieldValue, employeePrivateFields } from '../platform/employee-field-policy';
import { assertOrganizationIdentityRange } from '../platform/organization-identity-policy';

@Injectable()
export class PeopleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scopes: EmployeeScopeService,
    private readonly audit: AuditService,
    private readonly ledger: PositionLedgerService,
    private readonly definitions: PositionDefinitionService,
    private readonly snapshots: OrganizationSnapshotService,
    private readonly changes: OrganizationTemporalService,
    private readonly reporting: PositionReportingService,
  ) {}

  private async activeOrganization(tx: Prisma.TransactionClient, tenantId: string, orgUnitId: string, from: Date) {
    const versions = await tx.orgUnitVersion.findMany({ where: { tenantId, orgUnitId, recordedTo: null, OR: [{ validTo: null }, { validTo: { gt: from } }] }, orderBy: { validFrom: 'asc' } });
    let cursor = from.getTime();
    for (const version of versions) {
      if (version.validFrom.getTime() > cursor || !version.active) break;
      cursor = version.validTo?.getTime() ?? Infinity;
    }
    if (cursor !== Infinity) throw new BadRequestException('Active organization must cover the complete position or assignment period');
    return versions[0];
  }

  private async employeePosition(tx: Prisma.TransactionClient, tenantId: string, employee: { id: string; positionId: string }, at: Date) {
    const primary = await tx.employmentAssignment.findFirst({ where: { tenantId, employeeId: employee.id, kind: 'PRIMARY', cancelledAt: null, ...effectiveAt(at) }, select: { positionId: true } });
    if (!primary) return null;
    try { return await this.ledger.snapshot(tx, tenantId, primary.positionId, at); }
    catch (error) { if (error instanceof NotFoundException) return null; throw error; }
  }

  /** Batched employeePosition(): effective primary position per employee id; employees without covered history are omitted. */
  private async employeePositions(tx: Prisma.TransactionClient, tenantId: string, employeeIds: string[], at: Date): Promise<Map<string, PositionSnapshot>> {
    const primaries = await tx.employmentAssignment.findMany({ where: { tenantId, employeeId: { in: employeeIds }, kind: 'PRIMARY', cancelledAt: null, ...effectiveAt(at) }, select: { employeeId: true, positionId: true } });
    const positions = await this.ledger.snapshotMany(tx, tenantId, primaries.map(primary => primary.positionId), at);
    return new Map(primaries.flatMap(({ employeeId, positionId }) => { const position = positions.get(positionId); return position ? [[employeeId, position] as const] : []; }));
  }

  async listOrgUnits(actor: ActorContext, parentId?: string, at = new Date()) {
    requireOrganizationPermission(actor);
    const snapshot = await this.prisma.$transaction(async tx => projectScopedOrganizationSnapshot(actor,await this.snapshots.read(tx, actor.tenantId, at)), { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    if (parentId && !snapshot.units.some(u => u.id === parentId && !('contextOnly' in u && u.contextOnly))) throw new ForbiddenException('Parent organization is outside the effective authorized scope');
    return snapshot.units.filter(u => !parentId || u.parentId === parentId);
  }

  async createOrgUnit(actor: ActorContext, input: CreateOrgUnitDto) {
    requireOrganizationPermission(actor,'organization.create');
    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const at = input.effectiveAt ? new Date(input.effectiveAt) : now;
      if (at < now) throw new BadRequestException('Creation may be effective now or in the future; past baselines cannot be invented');
      if ((input.legalEntityId !== undefined || input.operatingUnitId !== undefined) && !tenantOrganizationAction(actor,'organization.create')) throw new ForbiddenException('Tenant-wide organization.create is required to configure organization identities');
      if(!tenantOrganizationAction(actor,'organization.create')) {
        if(!input.parentId) throw new ForbiddenException('Scoped organization creation requires a parent');
        await assertOrganizationWriteScope(tx,actor,'organization.create',{at,orgUnitIds:[input.parentId],creatingChild:true});
      }
      await assertOrganizationIdentityRange(tx,actor.tenantId,input.legalEntityId,'LEGAL_ENTITY',at,null);
      await assertOrganizationIdentityRange(tx,actor.tenantId,input.operatingUnitId,'OPERATING_UNIT',at,null);
      const identities = { legalEntityId: input.legalEntityId ?? null, operatingUnitId: input.operatingUnitId ?? null };
      const unit = await tx.orgUnit.create({ data: { tenantId: actor.tenantId, parentId: input.parentId, type: input.type, code: input.code.trim(), name: input.name.trim(), ...identities } });
      await tx.orgUnitVersion.create({ data: { tenantId: actor.tenantId, orgUnitId: unit.id, parentOrgUnitId: input.parentId, name: unit.name, type: unit.type, validFrom: at, reason: 'Organization creation', ...identities } });
      try { const timeline = await tx.orgUnitVersion.findMany({ where: { tenantId: actor.tenantId, recordedTo: null } }); assertOrganizationTimeline(timeline); assertOrganizationTypeTimeline(timeline,[{orgUnitId:unit.id,validFrom:at,validTo:null}]); }
      catch (error) { throw new ConflictException((error as Error).message); }
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          action: 'organization.create',
          resourceType: 'org_unit',
          resourceId: unit.id,
          summary: `Created organization unit ${unit.code}`,
        },
      });
      return { ...unit, validFrom: at };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async listPositions(actor: ActorContext, orgUnitId?: string, at = new Date()) {
    requireOrganizationPermission(actor);
    return this.prisma.$transaction(async tx => {
      let visiblePositions: Set<string> | undefined;
      if(!tenantOrganizationRead(actor)) {
        const units=await tx.orgUnitVersion.findMany({where:{tenantId:actor.tenantId,recordedTo:null,...effectiveAt(at)},select:{orgUnitId:true,parentOrgUnitId:true}});
        const allowed=organizationReadScope(actor,units.map(u=>({id:u.orgUnitId,parentId:u.parentOrgUnitId})));
        if(orgUnitId&&!allowed.has(orgUnitId)) throw new ForbiddenException('Organization is outside your scope');
        const versions=await tx.positionVersion.findMany({where:{tenantId:actor.tenantId,...effectiveAt(at)},select:{positionId:true,orgUnitId:true}});
        visiblePositions=new Set(versions.filter(p=>allowed.has(p.orgUnitId)).map(p=>p.positionId));
      }
      const positions = await tx.position.findMany({ where: { tenantId:actor.tenantId, ...(visiblePositions?{id:{in:[...visiblePositions]}}:{}), versions: { some: effectiveAt(at) } }, orderBy: { code: 'asc' } });
      const visible = positions.filter(p => !visiblePositions || visiblePositions.has(p.id));
      const batch = await this.ledger.snapshotMany(tx, actor.tenantId, visible.map(p => p.id), at);
      const snapshots = await Promise.all(visible.map(async p => batch.get(p.id) ?? await this.ledger.snapshot(tx, actor.tenantId, p.id, at)));
      return snapshots.filter(position => !orgUnitId || position.orgUnitId === orgUnitId);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  async createPosition(actor: ActorContext, input: CreatePositionDto) {
    requireOrganizationPermission(actor,'organization.create');
    if (input.approvedHc !== undefined && input.maxOccupants !== undefined && input.approvedHc !== input.maxOccupants) throw new BadRequestException('approvedHc and legacy maxOccupants must agree');
    const now = new Date();
    const at = input.effectiveAt ? new Date(input.effectiveAt) : now;
    if (at < now) throw new BadRequestException('Position creation must be current or future');
    return this.prisma.$transaction(async (tx) => {
      const now = at;
      await assertOrganizationWriteScope(tx,actor,'organization.create',{at,orgUnitIds:[input.orgUnitId]});
      const unit = await this.activeOrganization(tx, actor.tenantId, input.orgUnitId, at);
      if (input.jobId && !await tx.jobVersion.findFirst({ where: { tenantId: actor.tenantId, jobId: input.jobId, active: true, ...effectiveAt(now) } })) throw new BadRequestException('Job must be effective and active in this tenant');
      if (input.gradeId && !await tx.grade.findFirst({ where: { id: input.gradeId, tenantId: actor.tenantId, active: true } })) throw new BadRequestException('Grade must be active in this tenant');
      const position = await tx.position.create({
        data: { tenantId: actor.tenantId, orgUnitId: unit.orgUnitId, code: input.code.trim(), title: input.title.trim(), jobId: input.jobId, maxOccupants: input.approvedHc ?? input.maxOccupants ?? 1 },
      });
      await tx.positionVersion.create({ data: { tenantId: actor.tenantId, positionId: position.id, jobId: input.jobId, gradeId: input.gradeId, orgUnitId: unit.orgUnitId, title: position.title, allowMultipleHolders: input.allowMultipleHolders ?? position.maxOccupants > 1, validFrom: now, reason: 'Position creation' } });
      await tx.positionCapacity.create({ data: { tenantId: actor.tenantId, positionId: position.id, approvedHc: position.maxOccupants, approvedFte: input.approvedFte ?? position.maxOccupants, validFrom: now, reason: 'Position creation' } });
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          action: 'position.create',
          resourceType: 'position',
          resourceId: position.id,
          summary: `Created position ${position.code}`,
        },
      });
      return this.ledger.snapshot(tx, actor.tenantId, position.id, now);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async updatePosition(actor: ActorContext, positionId: string, input: UpdatePositionDto) {
    const current = await this.prisma.position.findFirst({ where: { id: positionId, tenantId: actor.tenantId } });
    if (!current) throw new NotFoundException('Position not found');
    if (input.code && input.code.trim() !== current.code) throw new ConflictException('Position code is a stable identity and cannot be changed');
    const payload: Record<string, unknown> = {};
    if (input.title !== undefined) payload.title = input.title;
    if (input.active !== undefined) payload.active = input.active;
    return this.changes.save(actor, { kind: 'POSITION', resourceId: positionId, reason: 'Updated through position maintenance', payload });
  }

  async listEmployees(actor: ActorContext, query: { hireFrom?: Date; hireTo?: Date; orgUnitId?: string; status?: EmployeeStatus; q?: string; page: number; pageSize: number }) {
    const scope = await this.scopes.where(actor, 'employees.read');
    const where: Prisma.EmployeeWhereInput = {
      AND: [scope, {
        ...(query.orgUnitId ? { orgUnitId: query.orgUnitId } : {}),
        ...((query.hireFrom || query.hireTo) ? { hireDate: { gte: query.hireFrom, lte: query.hireTo } } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.q ? { OR: [
        { fullName: { contains: query.q, mode: 'insensitive' } },
        { employeeNo: { contains: query.q, mode: 'insensitive' } },
        ] } : {}),
      }],
    };
    return this.prisma.$transaction(async tx => {
      const at = new Date();
      const [items, total] = await Promise.all([
        tx.employee.findMany({ where, select: { id: true, employeeNo: true, fullName: true, orgUnitId: true, positionId: true, status: true, hireDate: true }, orderBy: [{ fullName: 'asc' }, { id: 'asc' }], skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
        tx.employee.count({ where }),
      ]);
      const positions = await this.employeePositions(tx, actor.tenantId, items.map(employee => employee.id), at);
      const rows = items.map(employee => {
        const position = positions.get(employee.id) ?? null;
        return { ...employee, positionId: position?.id ?? null, orgUnitId: position?.orgUnitId ?? null, orgUnit: position?.orgUnit ?? null, position, positionHistoryAvailable: !!position };
      });
      return { items: rows, page: query.page, pageSize: query.pageSize, total };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  async getEmployee(actor: ActorContext, employeeId: string) {
    const scope = await this.scopes.where(actor, 'employees.read');
    return this.prisma.$transaction(async tx => {
      const at = new Date();
      const employee = await tx.employee.findFirst({ where: { AND: [scope, { id: employeeId }] }, include: { supervisor: { select: { id: true, displayName: true } } } });
      if (!employee) throw new NotFoundException('Employee not found');
      const position = await this.employeePosition(tx, actor.tenantId, employee, at);
      const primary = position && this.reporting ? await tx.employmentAssignment.findFirst({
        where: { tenantId: actor.tenantId, employeeId: employee.id, kind: 'PRIMARY', cancelledAt: null, ...effectiveAt(at) },
        select: { id: true },
      }) : null;
      const lines = primary && position ? await this.reporting.forAssignment(tx, actor.tenantId, primary.id, position.id, at, { orgUnitId: position.orgUnitId, employeeId }) : [];
      const direct = lines.find(line => line.type === 'SOLID');
      const holder = direct?.holders.length === 1 ? direct.holders[0] : null;
      const supervisor = direct ? (holder ? { id: holder.id, displayName: holder.fullName } : null) : employee.supervisor;
      const profile = { ...employee, supervisor, positionId: position?.id ?? null, orgUnitId: position?.orgUnitId ?? null, orgUnit: position?.orgUnit ?? null, position, positionHistoryAvailable: !!position };
      const coveredRoles = async (permission: string) => {
        const roles = actor.roles.filter(role => role.permissionCodes.includes(permission));
        const covered = await Promise.all(roles.map(async role => {
          const roleScope = await this.scopes.where({ ...actor, roles: [role] }, permission);
          return await tx.employee.count({ where: { AND: [roleScope, { id: employee.id }] } }) ? role : null;
        }));
        return covered.filter((role): role is ActorContext['roles'][number] => role !== null);
      };
      const [readRoles, writeRoles] = await Promise.all([coveredRoles('employees.read_private'), coveredRoles('employees.update')]);
      const fieldAccess = {
        email: employeeFieldAccess('email', readRoles, writeRoles, employee.id === actor.employeeId),
        phone: employeeFieldAccess('phone', readRoles, writeRoles, employee.id === actor.employeeId),
      };
      const { email, phone, ...workProfile } = profile;
      return { ...workProfile,
        canEditProfile:writeRoles.length>0,
        canConfirmArrival:employee.status==='PRE_ONBOARDING'&&employee.userId!==actor.userId&&writeRoles.some(role=>role.dataScope==='TENANT'),
        canManageAccount:writeRoles.length>0&&actor.roles.some(role=>role.dataScope==='TENANT'&&role.permissionCodes.includes('rbac.users.assign_roles')),
        ...(fieldAccess.email.readMode !== 'HIDDEN' ? { email: employeeFieldValue('email', email, fieldAccess.email.readMode) } : {}),
        ...(fieldAccess.phone.readMode !== 'HIDDEN' ? { phone: employeeFieldValue('phone', phone, fieldAccess.phone.readMode) } : {}),
        fieldAccess,
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  async selfProfile(actor:ActorContext){
    const at=new Date();
    const employeeId=actor.employeeId;
    if(!employeeId)return{linked:false,asOf:at.toISOString(),profile:null};
    return this.prisma.$transaction(async tx=>{
      const employee=await tx.employee.findFirst({where:{tenantId:actor.tenantId,id:employeeId,userId:actor.userId}});
      if(!employee)return{linked:false,asOf:at.toISOString(),profile:null};
      const position=await this.employeePosition(tx,actor.tenantId,employee,at),unit=position?.orgUnit;
      const grade=position?.gradeId?await tx.grade.findFirst({where:{tenantId:actor.tenantId,id:position.gradeId},select:{id:true,code:true,name:true}}):null;
      return{linked:true,asOf:at.toISOString(),profile:{id:employee.id,employeeNo:employee.employeeNo,fullName:employee.fullName,email:employee.email,phone:employee.phone,hireDate:employee.hireDate?.toISOString().slice(0,10)??null,status:employee.status,profileVersion:employee.profileVersion,
        organization:unit?{id:unit.id,code:unit.code,name:unit.name,type:unit.type}:null,
        position:position?{id:position.id,code:position.code,title:position.title,grade}:null}};
    },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  }

  async employeeFormOptions(actor:ActorContext,at=new Date()){
    if(!actor.roles.some(role=>role.dataScope==='TENANT'&&role.permissionCodes.includes('employees.create')))throw new ForbiddenException('Tenant-wide employees.create is required');
    return this.prisma.$transaction(async tx=>{
      const units=await tx.orgUnitVersion.findMany({where:{tenantId:actor.tenantId,recordedTo:null,active:true,...effectiveAt(at)},include:{orgUnit:{select:{code:true}}},orderBy:{name:'asc'}});
      const positions=await tx.positionVersion.findMany({where:{tenantId:actor.tenantId,active:true,...effectiveAt(at),orgUnitId:{in:units.map(unit=>unit.orgUnitId)}},include:{position:{select:{code:true}}},orderBy:{title:'asc'}});
      return{orgUnits:units.map(unit=>({id:unit.orgUnitId,code:unit.orgUnit.code,name:unit.name,type:unit.type})),positions:positions.map(position=>({id:position.positionId,code:position.position.code,title:position.title,orgUnitId:position.orgUnitId}))};
    },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  }

  async createEmployee(actor: ActorContext, input: CreateEmployeeDto) {
    const writeRoles = actor.roles.filter(role => role.permissionCodes.includes('employees.create') && role.dataScope === 'TENANT');
    const fieldAccess = {
      email: employeeFieldAccess('email', [], writeRoles),
      phone: employeeFieldAccess('phone', [], writeRoles),
    };
    for (const field of employeePrivateFields) {
      if (input[field] !== undefined && (!fieldAccess[field].editable || input[field] === null)) throw new ForbiddenException(`Employee ${field} is not editable for this action`);
    }
    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const planned = input.hireDate ? new Date(`${input.hireDate}T00:00:00.000Z`) : now;
      const start = planned > now ? planned : now;
      const unit = await this.activeOrganization(tx, actor.tenantId, input.orgUnitId, start);
      const position = await this.ledger.snapshot(tx, actor.tenantId, input.positionId, start);
      if (!position.active || position.orgUnitId !== unit.orgUnitId || !position.orgUnit.active) throw new BadRequestException('Position must belong to the selected effective organization unit');
      if (input.supervisorUserId && !await tx.user.findFirst({ where: { id: input.supervisorUserId, tenantId: actor.tenantId } })) throw new BadRequestException('Supervisor is not valid for this tenant');
      const workloadFte = input.workloadFte ?? 1, hcUnits = input.hcUnits ?? 1;
      await this.ledger.assertAvailable(tx, actor.tenantId, position.id, { validFrom: start, validTo: null, hc: hcUnits, fteUnits: fteUnits(workloadFte), holders: 1 }, start, null);
      await assertNotBlacklisted(tx, actor.tenantId, input.email, input.phone);
      const employee = await tx.employee.create({
        data: {
          tenantId: actor.tenantId,
          employeeNo: input.employeeNo.trim(),
          fullName: input.fullName.trim(),
          email: normalizeEmail(input.email),
          phone: normalizePhone(input.phone),
          orgUnitId: unit.orgUnitId,
          positionId: position.id,
          supervisorUserId: input.supervisorUserId,
          hireDate: input.hireDate ? new Date(`${input.hireDate}T00:00:00.000Z`) : undefined,
          status: 'PRE_ONBOARDING',
        },
        include: { orgUnit: true, position: true },
      });
      const assignment = await tx.employmentAssignment.create({ data: {
        tenantId: actor.tenantId, employeeId: employee.id, positionId: position.id, kind: 'PRIMARY',
        validFrom: start, workloadFte, hcUnits, reason: 'Employee profile created',
      } });
      await tx.positionReservation.create({ data: { tenantId: actor.tenantId, positionId: position.id, employeeId: employee.id, plannedAssignmentId: assignment.id, reservedFte: workloadFte, reservedHc: hcUnits, validFrom: start, reason: 'Manual pre-onboarding employee' } });
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          action: 'employee.create',
          resourceType: 'employee',
          resourceId: employee.id,
          summary: `Created employee profile ${employee.employeeNo}`,
        },
      });
      return { ...employeeWorkProfile(employee), orgUnit: position.orgUnit, position, fieldAccess };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async directory(actor: ActorContext, query: { orgUnitId?: string; q?: string; page: number; pageSize: number }) {
    const scope = await this.scopes.where(actor, 'directory.read');
    const where: Prisma.EmployeeWhereInput = { AND: [scope, {
      status: { in: ['ACTIVE', 'PENDING_EXIT'] },
      ...(query.orgUnitId ? { orgUnitId: query.orgUnitId } : {}),
      ...(query.q ? { fullName: { contains: query.q, mode: 'insensitive' as const } } : {}),
    }] };
    return this.prisma.$transaction(async tx => {
      const at = new Date();
      const [items, total] = await Promise.all([
        tx.employee.findMany({ where, select: { id: true, fullName: true, positionId: true }, orderBy: { fullName: 'asc' }, skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
        tx.employee.count({ where }),
      ]);
      const positions = await this.employeePositions(tx, actor.tenantId, items.map(item => item.id), at);
      const cards = items.map(item => {
        const position = positions.get(item.id) ?? null;
        return { id: item.id, fullName: item.fullName, orgUnitId: position?.orgUnitId ?? null, organizationName: position?.orgUnit.name ?? null, positionTitle: position?.title ?? null, positionHistoryAvailable: !!position };
      });
      return { items: cards, total, page: query.page, pageSize: query.pageSize };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
}
