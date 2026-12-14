import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import { isISO8601, isUUID } from 'class-validator';
import { ActorContext } from '../auth/auth.types';
import { PrismaService } from '../prisma.service';
import { effectiveAt } from '../platform/effective-period';
import { OrgChartCapacityMode, PositionStaff } from '../platform/org-chart-policy';
import { projectScopedOrgChart, requireOrganizationPermission } from '../platform/organization-access.service';

export type OrgChartQuery={rootId?:string;asOf?:string;capacityMode?:string;maxDepartmentDepth?:string|number};
@Injectable()
export class OrgChartService {
  constructor(private readonly prisma:PrismaService) {}
  async chart(actor:ActorContext,query:OrgChartQuery={}) {
    requireOrganizationPermission(actor);
    if(query.rootId!==undefined&&(typeof query.rootId!=='string'||!isUUID(query.rootId))) throw new BadRequestException('rootId must be a UUID');
    const capacityMode=query.capacityMode??'ORG_APPROVED_SUBTREE';
    if(!['ORG_APPROVED_SUBTREE','POSITION_ROLLUP'].includes(capacityMode)) throw new BadRequestException('Unknown capacityMode');
    const maxDepartmentDepth=query.maxDepartmentDepth===undefined?undefined:Number(query.maxDepartmentDepth);
    if(maxDepartmentDepth!==undefined&&(!/^\d+$/.test(String(query.maxDepartmentDepth))||!Number.isInteger(maxDepartmentDepth)||maxDepartmentDepth<1||maxDepartmentDepth>30)) throw new BadRequestException('maxDepartmentDepth must be an integer from 1 to 30');
    if(query.asOf!==undefined&&(typeof query.asOf!=='string'||!isISO8601(query.asOf,{strict:true,strictSeparator:true})||!/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(query.asOf)||!Number.isFinite(Date.parse(query.asOf)))) throw new BadRequestException('asOf must be an ISO timestamp');
    const at=query.asOf?new Date(query.asOf):new Date(),tenantId=actor.tenantId;
    return this.prisma.$transaction(async tx=>{
      if(query.rootId&&!await tx.orgUnit.findFirst({where:{tenantId,id:query.rootId},select:{id:true}})) throw new NotFoundException('Organization root not found');
      const baseline=await tx.orgUnitVersion.aggregate({where:{tenantId},_min:{validFrom:true}});
      const historyStartsAt=baseline._min.validFrom?.toISOString()??null;
      const envelope={asOf:at.toISOString(),historyStartsAt,capacityMode:capacityMode as OrgChartCapacityMode,scopeRootId:query.rootId??null};
      if(baseline._min.validFrom&&at<baseline._min.validFrom) return {...envelope,nodes:[],positions:[],warnings:['组织历史基线之前的数据不可用'],summary:{approvedHc:null,onPostCount:null,occupiedHc:null,reservedHc:null,pendingHc:null,overHc:null,budgetOverHc:null}};
      const [orgs,positions,positionCapacities,orgCapacities,staffing,reservations,events]=await Promise.all([
        tx.orgUnitVersion.findMany({where:{tenantId,active:true,recordedTo:null,...effectiveAt(at)},select:{orgUnitId:true,parentOrgUnitId:true,name:true,type:true,costCenterId:true,costCenter:{select:{code:true,name:true}},orgUnit:{select:{code:true}}}}),
        // Grade membership is effective-dated; Grade labels/rank come from the current tenant dictionary.
        tx.positionVersion.findMany({where:{tenantId,active:true,...effectiveAt(at)},select:{positionId:true,orgUnitId:true,title:true,gradeId:true,grade:{select:{code:true,name:true,rank:true}},position:{select:{code:true}}}}),
        tx.positionCapacity.findMany({where:{tenantId,...effectiveAt(at)},select:{positionId:true,approvedHc:true}}),
        tx.orgCapacity.findMany({where:{tenantId,scope:'SUBTREE',...effectiveAt(at)},select:{orgUnitId:true,scope:true,approvedHc:true}}),
        this.staffing(tx,tenantId,at),
        tx.positionReservation.findMany({where:{tenantId,AND:[effectiveAt(at),{OR:[{endedAt:null},{endedAt:{gt:at}}]}]},select:{positionId:true,reservedHc:true}}),
        tx.organizationEvent.findMany({where:{tenantId,type:{in:['HC_REQUEST_STATE','OFFER_STATE']},effectiveAt:{lte:at}},orderBy:[{effectiveAt:'asc'},{createdAt:'asc'}],select:{type:true,resourceId:true,payload:true}}),
      ]);
      if(query.rootId&&!orgs.some(o=>o.orgUnitId===query.rootId)) throw new NotFoundException('Organization root is not effective at this date');
      try {
        return {...envelope,...projectScopedOrgChart(actor,{orgs:orgs.map(o=>({id:o.orgUnitId,parentId:o.parentOrgUnitId,name:o.name,code:o.orgUnit.code,orgType:o.type,costCenterId:o.costCenterId,costCenterCode:o.costCenter?.code??null,costCenterName:o.costCenter?.name??null})),positions:positions.map(p=>({...p,code:p.position.code})),positionCapacities,orgCapacities,staffing,reservations,events},{rootId:query.rootId,capacityMode:capacityMode as OrgChartCapacityMode,maxDepartmentDepth,asOf:at})};
      }catch(error){if(error instanceof ForbiddenException) throw error;throw new ConflictException((error as Error).message);}
    },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  }
  private staffing(tx:Prisma.TransactionClient,tenantId:string,at:Date):Promise<PositionStaff[]> {
    return tx.$queryRaw<PositionStaff[]>`
      SELECT a."positionId", SUM(a."hcUnits")::int AS "occupiedHc",
        COALESCE(array_agg(DISTINCT a."employeeId"::text) FILTER (WHERE a.kind = 'PRIMARY' AND s.status IN ('ACTIVE', 'PENDING_EXIT')), '{}') AS "onPost"
      FROM "EmploymentAssignment" a JOIN "EmployeeStatusPeriod" s ON s."tenantId" = a."tenantId" AND s."employeeId" = a."employeeId"
        AND s."validFrom" <= ${at}::timestamptz AND (s."validTo" IS NULL OR s."validTo" > ${at}::timestamptz)
      WHERE a."tenantId" = ${tenantId}::uuid AND a."cancelledAt" IS NULL AND a."validFrom" <= ${at}::timestamptz AND (a."validTo" IS NULL OR a."validTo" > ${at}::timestamptz)
        AND s.status IN ('ACTIVE', 'SUSPENDED', 'PENDING_EXIT')
      GROUP BY a."positionId"`;
  }
}
