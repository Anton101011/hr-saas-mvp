import { organizationReadScope, requireOrganizationPermission, tenantOrganizationRead } from '../platform/organization-access.service';
import { effectiveAt } from '../platform/effective-period';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { PrismaService } from '../prisma.service';
import { CostCenterInput, CostCenterUpdate, OrgLeaderInput, OrgMetadataInput } from './organization-workspace.dto';
import { parseSnapshotTime } from '../platform/position-ledger.service';
@Injectable()
export class OrganizationWorkspaceService {
  constructor(private readonly prisma: PrismaService) {}
  async listCostCenters(actor: ActorContext, at=new Date()) {
    requireOrganizationPermission(actor);
    return this.prisma.$transaction(async tx=>{
      let visible: Set<string> | undefined;
      if(!tenantOrganizationRead(actor)) {
        const units=await tx.orgUnitVersion.findMany({where:{tenantId:actor.tenantId,active:true,recordedTo:null,...effectiveAt(at)},select:{orgUnitId:true,parentOrgUnitId:true,costCenterId:true}});
        const allowed=organizationReadScope(actor,units.map(u=>({id:u.orgUnitId,parentId:u.parentOrgUnitId})));
        const positions=await tx.positionVersion.findMany({where:{tenantId:actor.tenantId,active:true,...effectiveAt(at)},select:{orgUnitId:true,costCenterId:true}});
        visible=new Set([...units.filter(u=>allowed.has(u.orgUnitId)),...positions.filter(p=>allowed.has(p.orgUnitId))].map(row=>row.costCenterId).filter((id):id is string=>!!id));
      }
      const centers=await tx.costCenter.findMany({where:{tenantId:actor.tenantId,...(visible?{id:{in:[...visible]}}:{})},orderBy:{code:'asc'}});
      return centers.filter(center=>!visible||visible.has(center.id));
    },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  }
  async createCostCenter(actor: ActorContext, input: CostCenterInput) {
    return this.prisma.$transaction(async tx => {
      const item = await tx.costCenter.create({ data: { tenantId: actor.tenantId, code: input.code.trim(), name: input.name.trim() } });
      await this.audit(tx, actor, 'cost_center.create', item.id, input); return item;
    });
  }
  async updateCostCenter(actor: ActorContext, id: string, input: CostCenterUpdate) {
    return this.prisma.$transaction(async tx => {
      const before = await tx.costCenter.findFirst({ where: { id, tenantId: actor.tenantId } });
      if (!before) throw new NotFoundException('Cost center not found');
      if (input.active === false && (await tx.orgUnitVersion.count({ where: { tenantId: actor.tenantId, costCenterId: id, active: true, recordedTo: null, OR: [{ validTo: null }, { validTo: { gt: new Date() } }] } }) || await tx.positionVersion.count({ where: { tenantId: actor.tenantId, costCenterId: id, active: true, OR: [{ validTo: null }, { validTo: { gt: new Date() } }] } }))) throw new ConflictException('Unlink active organizations before disabling this cost center');
      if (input.active === false && await tx.employeeCostAllocationLine.count({ where: { tenantId: actor.tenantId, costCenterId: id, allocation: { cancelledAt: null, OR: [{ validTo: null }, { validTo: { gt: new Date() } }] } } })) throw new ConflictException('End current and scheduled cost allocations before disabling this cost center');
      const after = await tx.costCenter.update({ where: { id }, data: { ...input, name: input.name?.trim() } });
      await this.audit(tx, actor, 'cost_center.update', id, { before, after }); return after;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async updateMetadata(actor: ActorContext, id: string, input: OrgMetadataInput) {
    throw new ConflictException('Use an organization change request to version cost-center metadata');
  }
  listLeaders(tenantId: string, orgUnitId: string) {
    return this.prisma.orgLeadership.findMany({ where: { tenantId, orgUnitId }, include: { employee: { select: { id: true, fullName: true, status: true } } }, orderBy: { validFrom: 'desc' } });
  }
  async createLeader(actor: ActorContext, orgUnitId: string, input: OrgLeaderInput) {
    throw new ConflictException('Use /organization/org-units/:id/leaders to bind a position instead of a person');
  }
  async endLeader(actor: ActorContext, id: string) {
    return this.prisma.$transaction(async tx => {
      const item = await tx.orgLeadership.findFirst({ where: { tenantId: actor.tenantId, id, cancelledAt: null, OR: [{ validTo: null }, { validTo: { gt: new Date() } }] } });
      if (!item) throw new NotFoundException('Current or scheduled leadership not found');
      const now = new Date();
      const result = await tx.orgLeadership.update({ where: { id }, data: item.validFrom >= now ? { cancelledAt: now } : { validTo: now } });
      await this.audit(tx, actor, 'organization.leader.end', id, { before: item, after: result }); return result;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  private audit(tx: Prisma.TransactionClient, actor: ActorContext, action: string, id: string, data: unknown) {
    return tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action, resourceType: 'organization', resourceId: id, summary: JSON.stringify(data) } });
  }
}
