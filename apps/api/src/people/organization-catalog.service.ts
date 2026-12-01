import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { assertOrganizationWriteScope, organizationReadScope, requireOrganizationPermission, tenantOrganizationRead } from '../platform/organization-access.service';
import { rolesForPermission } from '../platform/authorization-policy';
import { effectiveAt, overlaps, PositionLedgerService } from '../platform/position-ledger.service';
import { PrismaService } from '../prisma.service';
import { AssignJDDto, CatalogCreateDto, CatalogUpdateDto, LeaderBindingDto, PublishJDDto, VirtualMemberDto } from './organization-catalog.dto';

const catalogs = { families: 'jobFamily', categories: 'jobCategory', sequences: 'careerSequence', grades: 'grade', jds: 'jobDescription', 'virtual-orgs': 'virtualOrg', 'salary-bands': 'salaryBand' } as const;
type Tx = Prisma.TransactionClient;
@Injectable()
export class OrganizationCatalogService {
  constructor(private readonly prisma: PrismaService, private readonly ledger: PositionLedgerService) {}
  private authorize(actor: ActorContext, permission: string) {
    if (!rolesForPermission(actor.roles, permission).some(role => role.dataScope === 'TENANT')) throw new ForbiddenException(`Tenant-wide ${permission} is required`);
  }
  private model(tx: Tx | PrismaService, kind: string): any {
    const name = catalogs[kind as keyof typeof catalogs];
    if (!name) throw new BadRequestException('Unknown catalog kind');
    return tx[name];
  }
  private period(input: { validFrom?: string; validTo?: string | null; reason?: string }) {
    const validFrom = new Date(input.validFrom ?? ''), validTo = input.validTo ? new Date(input.validTo) : null;
    if (!Number.isFinite(validFrom.getTime()) || (validTo && (!Number.isFinite(validTo.getTime()) || validTo <= validFrom))) throw new BadRequestException('Invalid effective period');
    if (!input.reason?.trim()) throw new BadRequestException('Reason is required');
    return { validFrom, validTo, reason: input.reason.trim() };
  }
  private async active(tx: Tx, model: 'jobFamily' | 'careerSequence' | 'grade' | 'virtualOrg', tenantId: string, id?: string) {
    if (!id || !await (tx[model] as any).findFirst({ where: { tenantId, id, active: true } })) throw new BadRequestException(`Active ${model} in this tenant is required`);
  }
  private audit(tx: Tx, actor: ActorContext, action: string, id: string, value: unknown) {
    return tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action, resourceType: 'organization_catalog', resourceId: id, summary: JSON.stringify(value) } });
  }
  async catalog(actor: ActorContext) {
    requireOrganizationPermission(actor);
    const [families, categories, sequences, grades, jds, virtualOrgs, salaryBands] = await Promise.all(Object.keys(catalogs).map(kind => this.model(this.prisma, kind).findMany({ where: { tenantId: actor.tenantId } })));
    return { families, categories, sequences, grades, jds, virtualOrgs:tenantOrganizationRead(actor)?virtualOrgs:[], salaryBands };
  }
  async create(actor: ActorContext, kind: string, input: CatalogCreateDto) {
    this.authorize(actor, 'organization.create');
    this.model(this.prisma, kind);
    const salary = kind === 'salary-bands';
    if (!salary && (!input.code?.trim() || !input.name?.trim())) throw new BadRequestException('Code and name are required');
    if (salary && (input.minAmount == null || input.maxAmount == null || input.maxAmount < input.minAmount || input.minAmount < 0)) throw new BadRequestException('Salary maximum must be at least its nonnegative minimum');
    const period = salary ? this.period(input) : null;
    if (salary && !/^[A-Z]{3}$/.test(input.currency ?? '')) throw new BadRequestException('Currency must be a three-letter uppercase code');
    return this.prisma.$transaction(async tx => {
      if (kind === 'categories') await this.active(tx, 'jobFamily', actor.tenantId, input.familyId);
      if (kind === 'grades' && input.sequenceId) await this.active(tx, 'careerSequence', actor.tenantId, input.sequenceId);
      if (kind === 'grades' && (!Number.isInteger(input.rank) || input.rank! < 0)) throw new BadRequestException('Grade rank is required');
      if (kind === 'virtual-orgs' && !['PROJECT','COMMITTEE','OTHER'].includes(input.type ?? '')) throw new BadRequestException('Virtual organization type is required');
      if (salary) {
        await this.active(tx, 'grade', actor.tenantId, input.gradeId);
        if (await tx.salaryBand.count({ where: { tenantId: actor.tenantId, gradeId: input.gradeId, currency: input.currency, ...overlaps(period!.validFrom, period!.validTo) } })) throw new ConflictException('Salary bands may not overlap for the same grade and currency');
      }
      const data = salary ? { tenantId: actor.tenantId, gradeId: input.gradeId, currency: input.currency, minAmount: input.minAmount, maxAmount: input.maxAmount, ...period } : { tenantId: actor.tenantId, code: input.code!.trim(), name: input.name!.trim(), ...(kind === 'categories' ? { familyId: input.familyId } : {}), ...(kind === 'grades' ? { rank: input.rank, sequenceId: input.sequenceId } : {}), ...(kind === 'virtual-orgs' ? { type: input.type } : {}) };
      const result = await this.model(tx, kind).create({ data });
      await this.audit(tx, actor, `catalog.${kind}.create`, result.id, result);
      return result;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async update(actor: ActorContext, kind: string, id: string, input: CatalogUpdateDto) {
    this.authorize(actor, 'organization.update');
    this.model(this.prisma, kind);
    if (['salary-bands','jds'].includes(kind)) throw new BadRequestException('Published salary bands and JD identities are immutable');
    return this.prisma.$transaction(async tx => {
      const current = await this.model(tx, kind).findFirst({ where: { tenantId: actor.tenantId, id } });
      if (!current) throw new NotFoundException('Catalog item not found');
      if (kind === 'categories' && input.familyId) await this.active(tx, 'jobFamily', actor.tenantId, input.familyId);
      if (kind === 'grades' && input.sequenceId) await this.active(tx, 'careerSequence', actor.tenantId, input.sequenceId);
      if (input.active === false || (kind === 'categories' && input.familyId && input.familyId !== current.familyId)) {
        const count = kind === 'families' ? await tx.jobCategory.count({ where: { tenantId: actor.tenantId, familyId: id } }) + await tx.jobVersion.count({ where: { tenantId: actor.tenantId, familyId: id } }) : kind === 'categories' ? await tx.jobVersion.count({ where: { tenantId: actor.tenantId, categoryId: id } }) : kind === 'sequences' ? await tx.grade.count({ where: { tenantId: actor.tenantId, sequenceId: id } }) + await tx.jobVersion.count({ where: { tenantId: actor.tenantId, sequenceId: id } }) : kind === 'grades' ? await tx.positionVersion.count({ where: { tenantId: actor.tenantId, gradeId: id } }) + await tx.salaryBand.count({ where: { tenantId: actor.tenantId, gradeId: id } }) : await tx.virtualOrgMembership.count({ where: { tenantId: actor.tenantId, virtualOrgId: id, cancelledAt: null, OR: [{ validTo: null }, { validTo: { gt: new Date() } }] } });
        if (count) throw new ConflictException('Referenced catalog items cannot be disabled or reparented');
      }
      const result = await this.model(tx, kind).update({ where: { id }, data: { name: input.name?.trim(), active: input.active, ...(kind === 'categories' ? { familyId: input.familyId } : {}), ...(kind === 'grades' ? { sequenceId: input.sequenceId, rank: input.rank } : {}) } });
      await this.audit(tx, actor, `catalog.${kind}.update`, id, { before: current, after: result });
      return result;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async jdVersions(actor: ActorContext, jdId: string) {
    requireOrganizationPermission(actor);
    return this.prisma.$transaction(async tx => {
      const versions = await tx.jDVersion.findMany({ where: { tenantId: actor.tenantId, jdId }, orderBy: { versionNo: 'asc' } });
      const retired = await tx.jDDraft.findMany({ where: { tenantId: actor.tenantId, jdId, state: 'RETIRED', publishedVersionId: { in: versions.map(version => version.id) } }, select: { publishedVersionId: true } });
      const retiredIds = new Set(retired.map(draft => draft.publishedVersionId));
      return versions.map(version => ({ ...version, state: retiredIds.has(version.id) ? 'RETIRED' as const : 'PUBLISHED' as const }));
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  async publishJD(actor: ActorContext, jdId: string, input: PublishJDDto) {
    this.authorize(actor, 'organization.update');
    throw new BadRequestException('Direct JD publication is disabled; use /organization/jd-drafts and independent review');
  }
  async positionJDs(actor: ActorContext, positionId: string) {
    this.authorize(actor, 'organization.read');
    return this.prisma.positionJDAssignment.findMany({ where: { tenantId: actor.tenantId, positionId }, orderBy: { validFrom: 'asc' } });
  }
  async assignJD(actor: ActorContext, positionId: string, input: AssignJDDto) {
    requireOrganizationPermission(actor, 'organization.update');
    const period = this.period(input);
    return this.prisma.$transaction(async tx => {
      await assertOrganizationWriteScope(tx,actor,'organization.update',{at:period.validFrom,until:period.validTo,positionIds:[positionId]});
      await this.ledger.assertDefinitionRange(tx, actor.tenantId, positionId, period.validFrom, period.validTo);
      const jdVersion = await tx.jDVersion.findFirst({ where: { tenantId: actor.tenantId, id: input.jdVersionId } });
      if (!jdVersion) throw new BadRequestException('JD version not found in this tenant');
      if (await tx.jDDraft.findFirst({where:{tenantId:actor.tenantId,publishedVersionId:input.jdVersionId,state:'RETIRED'}})) throw new ConflictException('Retired JD versions cannot be newly assigned');
      if (await tx.positionJDAssignment.count({ where: { tenantId: actor.tenantId, positionId, jdVersion: { jdId: jdVersion.jdId }, cancelledAt: null, ...overlaps(period.validFrom, period.validTo) } })) throw new ConflictException('Versions of the same JD cannot overlap; different JDs may coexist');
      const result = await tx.positionJDAssignment.create({ data: { tenantId: actor.tenantId, positionId, jdVersionId: input.jdVersionId, ...period } });
      await this.audit(tx, actor, 'position.jd.assign', result.id, result);
      return result;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async leaders(actor: ActorContext, orgUnitId: string, at = new Date()) {
    requireOrganizationPermission(actor);
    if (!Number.isFinite(at.getTime())) throw new BadRequestException('Invalid asOf');
    return this.prisma.$transaction(async tx => {
      let visiblePositions: Set<string> | undefined;
      if (!tenantOrganizationRead(actor)) {
        const orgs=await tx.orgUnitVersion.findMany({where:{tenantId:actor.tenantId,active:true,recordedTo:null,...effectiveAt(at)},select:{orgUnitId:true,parentOrgUnitId:true}});
        const allowed=organizationReadScope(actor,orgs.map(o=>({id:o.orgUnitId,parentId:o.parentOrgUnitId})));
        if(!allowed.has(orgUnitId)) throw new ForbiddenException('Organization is outside your scope');
        const positions=await tx.positionVersion.findMany({where:{tenantId:actor.tenantId,active:true,...effectiveAt(at)},select:{positionId:true,orgUnitId:true}});
        visiblePositions=new Set(positions.filter(p=>allowed.has(p.orgUnitId)).map(p=>p.positionId));
      }
      const bindings = await tx.orgLeadershipBinding.findMany({ where: { tenantId: actor.tenantId, orgUnitId, cancelledAt: null, ...effectiveAt(at) } });
      return Promise.all(bindings.filter(binding=>!visiblePositions||visiblePositions.has(binding.positionId)).map(async binding => {
        const assignments = await tx.employmentAssignment.findMany({ where: { tenantId: actor.tenantId, positionId: binding.positionId, cancelledAt: null, ...(binding.selection === 'PRIMARY_HOLDER' ? { kind: 'PRIMARY' as const } : {}), ...effectiveAt(at) }, include: { employee: { select: { id: true, fullName: true } } }, orderBy: [{ validFrom: 'asc' }, { id: 'asc' }] });
        const statuses = await tx.employeeStatusPeriod.findMany({ where: { tenantId: actor.tenantId, employeeId: { in: assignments.map(a => a.employeeId) }, status: { in: ['ACTIVE','SUSPENDED','PENDING_EXIT'] }, ...effectiveAt(at) } });
        const eligible = new Set(statuses.map(s => s.employeeId));
        const holders = [...new Map(assignments.filter(a => eligible.has(a.employeeId)).map(a => [a.employeeId, a.employee])).values()];
        return { ...binding, holders };
      }));
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  async bindLeader(actor: ActorContext, orgUnitId: string, input: LeaderBindingDto) {
    requireOrganizationPermission(actor, 'organization.update');
    const period = this.period(input);
    if (input.kind === 'ACTING' && !period.validTo) throw new BadRequestException('Acting leadership requires an expiry');
    return this.prisma.$transaction(async tx => {
      await assertOrganizationWriteScope(tx,actor,'organization.update',{at:period.validFrom,until:period.validTo,orgUnitIds:[orgUnitId],positionIds:[input.positionId]});
      await this.ledger.assertDefinitionRange(tx, actor.tenantId, input.positionId, period.validFrom, period.validTo);
      const versions = await tx.orgUnitVersion.findMany({ where: { tenantId: actor.tenantId, orgUnitId, recordedTo: null, ...overlaps(period.validFrom, period.validTo) }, orderBy: { validFrom: 'asc' } });
      let coveredTo = period.validFrom.getTime();
      const end = period.validTo?.getTime() ?? Infinity;
      for (const version of versions) {
        if (coveredTo >= end) break;
        if (!version.active || version.validFrom.getTime() > coveredTo) break;
        coveredTo = version.validTo?.getTime() ?? Infinity;
      }
      if (coveredTo < end) throw new BadRequestException('Active organization must cover the binding period');
      if (await tx.orgLeadershipBinding.count({ where: { tenantId: actor.tenantId, orgUnitId, kind: input.kind, ...(input.kind === 'DEPUTY' ? { positionId: input.positionId } : {}), cancelledAt: null, ...overlaps(period.validFrom, period.validTo) } })) throw new ConflictException('Leadership bindings overlap');
      const result = await tx.orgLeadershipBinding.create({ data: { tenantId: actor.tenantId, orgUnitId, positionId: input.positionId, kind: input.kind, selection: input.selection, ...period } });
      await this.audit(tx, actor, 'organization.leader.bind', result.id, result);
      return result;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async members(actor: ActorContext, virtualOrgId: string) {
    this.authorize(actor, 'organization.read');
    const rows = await this.prisma.virtualOrgMembership.findMany({ where: { tenantId: actor.tenantId, virtualOrgId }, include: { employee: { select: { id: true, employeeNo: true, fullName: true, status: true } } }, orderBy: [{ validFrom: 'asc' }, { id: 'asc' }] });
    return rows.map(row => ({ ...row, plannedFte: row.plannedFte === null ? null : Number(row.plannedFte) }));
  }
  async addMember(actor: ActorContext, virtualOrgId: string, input: VirtualMemberDto) {
    requireOrganizationPermission(actor, 'organization.update');
    const period = this.period(input);
    return this.prisma.$transaction(async tx => {
      await assertOrganizationWriteScope(tx,actor,'organization.update',{at:period.validFrom,until:period.validTo,employeeIds:[input.employeeId]});
      await this.active(tx, 'virtualOrg', actor.tenantId, virtualOrgId);
      const employee = await tx.employee.findFirst({ where: { tenantId: actor.tenantId, id: input.employeeId } });
      if (!employee) throw new BadRequestException('Employee not found in this tenant');
      if (['SEPARATED', 'CANCELLED'].includes(employee.status)) throw new ConflictException('Ended employment cannot join a virtual organization');
      if (await tx.virtualOrgMembership.count({ where: { tenantId: actor.tenantId, virtualOrgId, employeeId: input.employeeId, cancelledAt: null, ...overlaps(period.validFrom, period.validTo) } })) throw new ConflictException('Membership periods overlap');
      const result = await tx.virtualOrgMembership.create({ data: { tenantId: actor.tenantId, virtualOrgId, employeeId: input.employeeId, memberRole: input.memberRole.trim(), ...period } });
      await this.audit(tx, actor, 'virtual-organization.member.add', result.id, result);
      return result;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async end(actor: ActorContext, kind: 'jd' | 'leader' | 'member', id: string) {
    requireOrganizationPermission(actor, 'organization.update');
    return this.prisma.$transaction(async tx => {
      const model: any = kind === 'jd' ? tx.positionJDAssignment : kind === 'leader' ? tx.orgLeadershipBinding : tx.virtualOrgMembership;
      const current = await model.findFirst({ where: { tenantId: actor.tenantId, id } });
      if (!current) throw new NotFoundException('Effective record not found');
      const now = new Date();
      if (current.cancelledAt || (current.validTo && current.validTo <= now)) throw new ConflictException('Record has ended');
      await assertOrganizationWriteScope(tx,actor,'organization.update',{at:current.validFrom>now?current.validFrom:now,until:current.validTo,...(kind==='member'?{employeeIds:[current.employeeId]}:kind==='leader'?{orgUnitIds:[current.orgUnitId],positionIds:[current.positionId]}:{positionIds:[current.positionId]})});
      if (kind === 'member') {
        const endAt = current.validFrom > now ? current.validFrom : now;
        const seriesId = current.seriesId ?? current.id;
        const segments = await tx.virtualOrgMembership.findMany({ where: {
          tenantId: actor.tenantId, virtualOrgId: current.virtualOrgId, employeeId: current.employeeId,
          cancelledAt: null, AND: [{ OR: [{ id: seriesId }, { seriesId }] }, overlaps(endAt, null)],
        } });
        const until = segments.some(segment => segment.validTo === null) ? null
          : new Date(Math.max(...segments.map(segment => segment.validTo!.getTime())));
        await assertOrganizationWriteScope(tx, actor, 'organization.update', { at: endAt, until, employeeIds: [current.employeeId] });
        const ids = segments.map(segment => segment.id);
        await tx.virtualOrgMembership.updateMany({ where: { tenantId: actor.tenantId, id: { in: ids }, validFrom: { gte: endAt } }, data: { cancelledAt: now, version: { increment: 1 } } });
        await tx.virtualOrgMembership.updateMany({ where: { tenantId: actor.tenantId, id: { in: ids }, validFrom: { lt: endAt } }, data: { validTo: endAt, version: { increment: 1 } } });
        const result = await tx.virtualOrgMembership.findUniqueOrThrow({ where: { id } });
        await this.audit(tx, actor, 'member.end', id, { before: current, after: result, endedSegmentIds: ids });
        return { ...result, plannedFte: result.plannedFte === null ? null : Number(result.plannedFte) };
      }
      const result = await model.update({ where: { id }, data: { ...(current.validFrom >= now ? { cancelledAt: now } : { validTo: now }) } });
      await this.audit(tx, actor, `${kind}.end`, id, { before: current, after: result });
      return result;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
}
