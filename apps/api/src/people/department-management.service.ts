import { assertOrganizationTypeTimeline } from '../platform/organization-type-policy';
import { BadRequestException, ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { OrgUnitType, Prisma } from '@northstar/database';
import { randomUUID } from 'crypto';
import { isUUID } from 'class-validator';
import { ActorContext } from '../auth/auth.types';
import { PrismaService } from '../prisma.service';
import { PositionLedgerService, parseSnapshotTime } from '../platform/position-ledger.service';
import { assertOrganizationWriteScope, requireOrganizationPermission, tenantOrganizationAction } from '../platform/organization-access.service';
import { assertOrganizationTimeline } from '../platform/organization-temporal-policy';
import { DepartmentCreateDto, DepartmentImportDto } from './department-management.dto';
import { assertOrganizationIdentityRange } from '../platform/organization-identity-policy';

@Injectable()
export class DepartmentManagementService {
  constructor(private readonly prisma: PrismaService, private readonly ledger: PositionLedgerService) {}
  private grant(actor: ActorContext) {
    requireOrganizationPermission(actor,'organization.create');
  }
  private text(value: unknown, label: string, max = 120): string {
    if (typeof value !== 'string' || !value.trim() || value.length > max) throw new BadRequestException(`${label} must be nonempty text up to ${max} characters`);
    return value.trim();
  }
  private start(value: string | undefined, now: Date) {
    const at = value === undefined ? now : parseSnapshotTime(value);
    if (at.getTime() < now.getTime() - 5000) throw new BadRequestException('New departments cannot create past history');
    return at < now ? now : at;
  }
  private fields(input: object, allowed: string[]) {
    if (Object.keys(input).some(key => !allowed.includes(key))) throw new BadRequestException('Unknown department input field');
  }
  private row(input: {code:string;name:string;type:OrgUnitType;legalEntityId?:string|null;operatingUnitId?:string|null}) {
    if (!Object.values(OrgUnitType).includes(input.type)) throw new BadRequestException('Unknown organization type');
    for (const field of ['legalEntityId','operatingUnitId'] as const) if (input[field] != null && !isUUID(input[field], '4')) throw new BadRequestException(`${field} must be a UUID or null`);
    return { code: this.text(input.code, 'code'), name: this.text(input.name, 'name'), type: input.type, legalEntityId:input.legalEntityId??null, operatingUnitId:input.operatingUnitId??null };
  }
  async create(actor: ActorContext, input: DepartmentCreateDto) {
    this.grant(actor);
    this.fields(input, ['code','name','type','parentId','costCenterId','primaryPositionId','actingPositionId','actingValidTo','effectiveAt','reason','legalEntityId','operatingUnitId']);
    if ((input.legalEntityId !== undefined || input.operatingUnitId !== undefined) && !tenantOrganizationAction(actor,'organization.create')) throw new ForbiddenException('Tenant-wide organization.create is required to configure organization identities');
    const id = randomUUID();
    const values = this.row({ ...input, code: input.code ?? `ORG-${id.replace(/-/g, '').toUpperCase()}` }), reason = this.text(input.reason, 'reason', 500), now = new Date(), at = this.start(input.effectiveAt, now);
    for (const key of ['parentId','costCenterId','primaryPositionId','actingPositionId'] as const) if (input[key] !== undefined && !isUUID(input[key], '4')) throw new BadRequestException(`${key} must be a UUID`);
    const expiry = input.actingValidTo === undefined ? null : parseSnapshotTime(input.actingValidTo);
    if (input.actingPositionId && (!expiry || expiry <= at)) throw new BadRequestException('Acting leadership requires an expiry after its start');
    if (expiry && !input.actingPositionId) throw new BadRequestException('Acting expiry requires an acting position');
    return this.prisma.$transaction(async tx => {
      const [orgs, versions, centers] = await Promise.all([
        tx.orgUnit.findMany({where:{tenantId:actor.tenantId}}),
        tx.orgUnitVersion.findMany({where:{tenantId:actor.tenantId,recordedTo:null}}),
        tx.costCenter.findMany({where:{tenantId:actor.tenantId,active:true}}),
      ]);
      if (orgs.some(o => o.code === values.code)) throw new ConflictException('Department code already exists');
      if (input.parentId && !orgs.some(o => o.id === input.parentId)) throw new BadRequestException('Parent must belong to this tenant');
      if (input.costCenterId && !centers.some(c => c.id === input.costCenterId)) throw new BadRequestException('Active tenant cost center required');
      if(!tenantOrganizationAction(actor,'organization.create')) {
        if(!input.parentId||input.costCenterId) throw new ForbiddenException('Scoped creation requires a parent and cannot assign a global cost center');
        await assertOrganizationWriteScope(tx,actor,'organization.create',{at,orgUnitIds:[input.parentId],positionIds:[input.primaryPositionId,input.actingPositionId].filter((id):id is string=>!!id),creatingChild:true});
      }
      await assertOrganizationIdentityRange(tx,actor.tenantId,values.legalEntityId,'LEGAL_ENTITY',at,null);
      await assertOrganizationIdentityRange(tx,actor.tenantId,values.operatingUnitId,'OPERATING_UNIT',at,null);
      const version = {name:values.name,type:values.type,orgUnitId:id,parentOrgUnitId:input.parentId??null,costCenterId:input.costCenterId??null,active:true,validFrom:at,validTo:null,legalEntityId:values.legalEntityId,operatingUnitId:values.operatingUnitId};
      try { assertOrganizationTimeline([...versions,version]); assertOrganizationTypeTimeline([...versions,version],[version]); } catch (error) { throw new ConflictException((error as Error).message); }
      for (const [position, end] of [[input.primaryPositionId,null],[input.actingPositionId,expiry]] as const) if (position) await this.ledger.assertDefinitionRange(tx,actor.tenantId,position,at,end);
      const org = await tx.orgUnit.create({data:{id,tenantId:actor.tenantId,...values,parentId:input.parentId??null,costCenterId:input.costCenterId??null}});
      const createdVersion = await tx.orgUnitVersion.create({data:{...version,tenantId:actor.tenantId,reason}});
      for (const [position,kind,end] of [[input.primaryPositionId,'PRIMARY',null],[input.actingPositionId,'ACTING',expiry]] as const) if (position) await tx.orgLeadershipBinding.create({data:{tenantId:actor.tenantId,orgUnitId:id,positionId:position,kind,selection:'PRIMARY_HOLDER',validFrom:at,validTo:end,reason}});
      await this.audit(tx,actor,'organization.department.create',id,{org,version:createdVersion});
      return {...org,version:createdVersion};
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
  }
  async import(actor: ActorContext, input: DepartmentImportDto) {
    this.grant(actor); this.fields(input,['rows','reason']);
    const reason = this.text(input.reason,'reason',500), now = new Date();
    if (!Array.isArray(input.rows) || !input.rows.length || input.rows.length > 200) throw new BadRequestException('Import requires 1 to 200 rows');
    const rows = input.rows.map(row => {
      this.fields(row,['code','name','type','parentCode','costCenterCode','effectiveAt','legalEntityId','operatingUnitId']);
      if ((row.legalEntityId !== undefined || row.operatingUnitId !== undefined) && !tenantOrganizationAction(actor,'organization.create')) throw new ForbiddenException('Tenant-wide organization.create is required to configure organization identities');
      return {...this.row(row),id:randomUUID(),parentCode:row.parentCode===undefined?undefined:this.text(row.parentCode,'parentCode'),costCenterCode:row.costCenterCode===undefined?undefined:this.text(row.costCenterCode,'costCenterCode'),at:this.start(row.effectiveAt,now)};
    });
    if (new Set(rows.map(r=>r.code)).size !== rows.length) throw new BadRequestException('Duplicate department code in import');
    return this.prisma.$transaction(async tx => {
      const [orgs,versions,centers] = await Promise.all([tx.orgUnit.findMany({where:{tenantId:actor.tenantId}}),tx.orgUnitVersion.findMany({where:{tenantId:actor.tenantId,recordedTo:null}}),tx.costCenter.findMany({where:{tenantId:actor.tenantId,active:true}})]);
      const ids = new Map([...orgs,...rows].map(o=>[o.code,o.id]));
      const planned = rows.map(row => {
        if (orgs.some(o=>o.code===row.code)) throw new ConflictException(`Department code already exists: ${row.code}`);
        const parentId = row.parentCode ? ids.get(row.parentCode) : null;
        if (row.parentCode && !parentId) throw new BadRequestException(`Unknown parent: ${row.parentCode}`);
        const costCenter = row.costCenterCode ? centers.find(c=>c.code===row.costCenterCode) : null;
        if (row.costCenterCode && !costCenter) throw new BadRequestException(`Unknown active cost center: ${row.costCenterCode}`);
        return {...row,parentId:parentId??null,costCenterId:costCenter?.id??null};
      });
      const plannedVersions = planned.map(r=>({orgUnitId:r.id,parentOrgUnitId:r.parentId,type:r.type,active:true,validFrom:r.at,validTo:null}));
      try { assertOrganizationTimeline([...versions,...plannedVersions]); assertOrganizationTypeTimeline([...versions,...plannedVersions],plannedVersions); } catch (error) { throw new ConflictException((error as Error).message); }
      for (const row of planned) {
        await assertOrganizationIdentityRange(tx,actor.tenantId,row.legalEntityId,'LEGAL_ENTITY',row.at,null);
        await assertOrganizationIdentityRange(tx,actor.tenantId,row.operatingUnitId,'OPERATING_UNIT',row.at,null);
      }
      if(!tenantOrganizationAction(actor,'organization.create')) {
        if(planned.some(row=>!row.parentId||row.costCenterId)) throw new ForbiddenException('Scoped import requires parents and cannot assign global cost centers');
        const extraUnits=planned.map(row=>({orgUnitId:row.id,parentOrgUnitId:row.parentId,validFrom:row.at,validTo:null}));
        for(const row of planned) await assertOrganizationWriteScope(tx,actor,'organization.create',{at:row.at,orgUnitIds:[row.id],creatingChild:true,extraUnits});
      }
      const ordered: typeof planned = [], pending = [...planned], createdIds = new Set(orgs.map(o=>o.id));
      while (pending.length) {
        const index = pending.findIndex(r=>!r.parentId||createdIds.has(r.parentId));
        if (index < 0) throw new BadRequestException('Department parent cycle');
        const [row] = pending.splice(index,1); ordered.push(row); createdIds.add(row.id);
      }
      const items = [] as {id:string;code:string;name:string}[];
      for (const row of ordered) {
        const org = await tx.orgUnit.create({data:{id:row.id,tenantId:actor.tenantId,code:row.code,name:row.name,type:row.type,parentId:row.parentId,costCenterId:row.costCenterId,legalEntityId:row.legalEntityId,operatingUnitId:row.operatingUnitId}});
        const version = await tx.orgUnitVersion.create({data:{tenantId:actor.tenantId,orgUnitId:row.id,name:row.name,type:row.type,parentOrgUnitId:row.parentId,costCenterId:row.costCenterId,active:true,validFrom:row.at,reason,legalEntityId:row.legalEntityId,operatingUnitId:row.operatingUnitId}});
        await this.audit(tx,actor,'organization.department.import',row.id,{org,version}); items.push(org);
      }
      return {createdCount:items.length,items};
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
  }
  private audit(tx: Prisma.TransactionClient, actor: ActorContext, action: string, id: string, data: unknown) {
    return tx.auditLog.create({data:{tenantId:actor.tenantId,actorUserId:actor.userId,action,resourceType:'org_unit',resourceId:id,summary:JSON.stringify(data)}});
  }
}
