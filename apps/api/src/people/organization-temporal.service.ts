import { costAllocationBase, publishCostAllocation, validateCostAllocationPayload } from './cost-allocation.service';
import { assertOrganizationIdentityRange, publishOrganizationIdentity } from '../platform/organization-identity-policy';
import { assertOrganizationTypeTimeline } from '../platform/organization-type-policy';
import { PlanOperation } from './organization-plan.policy';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { OrgUnitType, Prisma } from '@northstar/database';
import { isUUID } from 'class-validator';
import { ActorContext } from '../auth/auth.types';
import { PrismaService } from '../prisma.service';
import { writeLocalizedNotifications } from '../notifications/notification-writer';
import { effectiveAt, parseSnapshotTime, PositionLedgerService } from '../platform/position-ledger.service';
import { assertOrganizationWriteScope, tenantOrganizationAction, projectScopedOrganizationSnapshot, requireOrganizationPermission } from '../platform/organization-access.service';
import { OrganizationSnapshotService } from '../platform/organization-snapshot.service';
import { assertOrganizationTimeline } from '../platform/organization-temporal-policy';
import { OrganizationCapacityService } from '../platform/organization-capacity.service';
import { PositionDefinitionService } from './position-definition.service';
import { OrganizationChangeInput, OrganizationDecisionInput } from './organization-temporal.dto';

@Injectable()
export class OrganizationTemporalService {
  constructor(private readonly prisma: PrismaService,private readonly snapshots:OrganizationSnapshotService,private readonly capacities:OrganizationCapacityService,private readonly definitions:PositionDefinitionService,private readonly ledger:PositionLedgerService) {}
  snapshot(actor:ActorContext,asOf?:string,knownAt?:string) {
    requireOrganizationPermission(actor);
    return this.prisma.$transaction(async tx=>projectScopedOrganizationSnapshot(actor,await this.snapshots.read(tx,actor.tenantId,parseSnapshotTime(asOf),knownAt?parseSnapshotTime(knownAt):undefined)),{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  }
  async publishPlanOperationInTransaction(tx:Prisma.TransactionClient,actor:ActorContext,operation:PlanOperation,at:Date,reason:string) {
    if(!tenantOrganizationAction(actor,'organization.update')) throw new ForbiddenException('Tenant-wide organization.update is required for plan publication');
    const {kind,resourceId:id,payload:p}=operation;
    if(kind.endsWith('_CREATE')&&!tenantOrganizationAction(actor,'organization.create')) throw new ForbiddenException('Tenant-wide organization.create is required for create operations');
    if(kind==='ORG_CREATE') {
      if(await tx.orgUnit.findFirst({where:{tenantId:actor.tenantId,OR:[{id},{code:String(p.code)}]}})) throw new ConflictException('Organization code or identifier already exists');
      if(p.parentOrgUnitId&&!await tx.orgUnit.findFirst({where:{tenantId:actor.tenantId,id:String(p.parentOrgUnitId)}})) throw new BadRequestException('Parent organization must belong to this tenant');
      const active=(p.active??true) as boolean;
      const identityFields={legalEntityId:p.legalEntityId as string|null??null,operatingUnitId:p.operatingUnitId as string|null??null};
      if(active) {await assertOrganizationIdentityRange(tx,actor.tenantId,identityFields.legalEntityId,'LEGAL_ENTITY',at,null);await assertOrganizationIdentityRange(tx,actor.tenantId,identityFields.operatingUnitId,'OPERATING_UNIT',at,null);}
      await tx.orgUnit.create({data:{id,tenantId:actor.tenantId,...identityFields,code:String(p.code).trim(),name:String(p.name).trim(),type:p.type as OrgUnitType,parentId:p.parentOrgUnitId as string|null??null,active:at<=new Date()?active:false}});
      const version=await tx.orgUnitVersion.create({data:{tenantId:actor.tenantId,...identityFields,orgUnitId:id,parentOrgUnitId:p.parentOrgUnitId as string|null??null,name:String(p.name).trim(),type:p.type as OrgUnitType,active,validFrom:at,reason}});
      const timeline=await tx.orgUnitVersion.findMany({where:{tenantId:actor.tenantId,recordedTo:null}});
      try{assertOrganizationTimeline(timeline);assertOrganizationTypeTimeline(timeline,[version]);}catch(error){throw new ConflictException((error as Error).message);}
      await this.capacities.assertTimeline(tx,actor.tenantId,at,null);
      return {kind,resourceId:id,versionId:version.id};
    }
    if(kind==='POSITION_CREATE') {
      if(await tx.position.findFirst({where:{tenantId:actor.tenantId,OR:[{id},{code:String(p.code)}]}})) throw new ConflictException('Position code or identifier already exists');
      const orgUnitId=String(p.orgUnitId),jobId=p.jobId as string|null??null,gradeId=p.gradeId as string|null??null;
      const orgs=await tx.orgUnitVersion.findMany({where:{tenantId:actor.tenantId,orgUnitId,recordedTo:null,OR:[{validTo:null},{validTo:{gt:at}}]},orderBy:{validFrom:'asc'}});
      let covered=at.getTime();for(const org of orgs){if(!org.active||org.validFrom.getTime()>covered)break;covered=org.validTo?.getTime()??Infinity;}
      if(covered!==Infinity) throw new BadRequestException('Active tenant organization must cover the complete position period');
      if(jobId){const jobs=await tx.jobVersion.findMany({where:{tenantId:actor.tenantId,jobId,OR:[{validTo:null},{validTo:{gt:at}}]},orderBy:{validFrom:'asc'}});let end=at.getTime();for(const job of jobs){if(!job.active||job.validFrom.getTime()>end)break;end=job.validTo?.getTime()??Infinity;}if(end!==Infinity) throw new BadRequestException('Active tenant job must cover the complete position period');}
      if(gradeId&&!await tx.grade.findFirst({where:{tenantId:actor.tenantId,id:gradeId,active:true}})) throw new BadRequestException('Active tenant grade is required');
      const active=(p.active??true) as boolean;
      await tx.position.create({data:{id,tenantId:actor.tenantId,orgUnitId,jobId,code:String(p.code).trim(),title:String(p.title).trim(),active:at<=new Date()?active:false,maxOccupants:Number(p.approvedHc)}});
      const version=await tx.positionVersion.create({data:{tenantId:actor.tenantId,positionId:id,orgUnitId,jobId,gradeId,title:String(p.title).trim(),active,allowMultipleHolders:(p.allowMultipleHolders??false) as boolean,validFrom:at,reason}});
      const capacity=await tx.positionCapacity.create({data:{tenantId:actor.tenantId,positionId:id,approvedHc:Number(p.approvedHc),approvedFte:Number(p.approvedFte),validFrom:at,reason}});
      await this.ledger.assertAvailable(tx,actor.tenantId,id,null,at,null);
      return {kind,resourceId:id,versionId:version.id,capacityId:capacity.id};
    }
    if(kind==='ORG_UPDATE') {this.validate({kind:'ORG',resourceId:id,payload:p,reason});const version=await this.publishOrg(tx,actor,id,p,at,reason);return{kind,resourceId:id,versionId:version.id};}
    if(kind==='POSITION_UPDATE') {this.validate({kind:'POSITION',resourceId:id,payload:p,reason});const version=await this.definitions.publishPositionInTransaction(tx,actor,id,{...p,reason} as any,at);return{kind,resourceId:id,versionId:version.id};}
    if(kind==='POSITION_CAPACITY') {const capacity=await this.definitions.publishCapacityInTransaction(tx,actor,id,{approvedHc:Number(p.approvedHc),approvedFte:Number(p.approvedFte),reason},at);return{kind,resourceId:id,capacityId:capacity.id};}
    if(kind==='ORG_CAPACITY') {this.validate({kind:'ORG_CAPACITY',resourceId:id,payload:p,reason});await this.publishCapacity(tx,actor,id,p,at,reason);const capacity=await tx.orgCapacity.findFirstOrThrow({where:{tenantId:actor.tenantId,orgUnitId:id,scope:p.scope as 'DIRECT'|'SUBTREE',validFrom:at}});return{kind,resourceId:id,capacityId:capacity.id};}
    throw new BadRequestException('Unknown organization plan operation');
  }
  async history(actor:ActorContext,id:string) {
    requireOrganizationPermission(actor);
    return this.prisma.$transaction(async tx=>{
      const rows=await tx.orgUnitVersion.findMany({where:{tenantId:actor.tenantId,orgUnitId:id},orderBy:[{validFrom:'asc'},{recordedFrom:'asc'}]});
      if(tenantOrganizationAction(actor,'organization.read')) return rows;
      const visible=[] as typeof rows;
      for(const row of rows) {
        try {await assertOrganizationWriteScope(tx,actor,'organization.read',{at:row.validFrom,until:row.validTo,knownAt:row.recordedFrom,orgUnitIds:[id]});}
        catch(error) {if(error instanceof ForbiddenException) continue;throw error;}
        visible.push(row);
      }
      return visible;
    },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  }
  async events(actor:ActorContext) {
    requireOrganizationPermission(actor);
    return this.prisma.$transaction(async tx=>{
      const items=await tx.organizationEvent.findMany({where:{tenantId:actor.tenantId,type:{notIn:['HC_REQUEST_STATE','OFFER_STATE']}},orderBy:{createdAt:'desc'},take:200});
      if(tenantOrganizationAction(actor,'organization.read')) return items;
      const visible=[] as typeof items;
      for(const item of items) {
        const kind=item.type==='ORG_PUBLISHED'?'ORG':item.type==='POSITION_PUBLISHED'?'POSITION':item.type==='ORG_CAPACITY_PUBLISHED'?'ORG_CAPACITY':null;
        if(!kind) continue;
        try {await this.authorizeChange(tx,actor,'organization.read',kind,item.resourceId,item.payload as Record<string,unknown>,item.effectiveAt);}
        catch(error) {if(error instanceof ForbiddenException) continue;throw error;}
        visible.push(item);
      }
      return visible;
    },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  }
  async changes(actor:ActorContext) {
    requireOrganizationPermission(actor);
    return this.prisma.$transaction(async tx=>{
      const items=await tx.organizationChange.findMany({where:{tenantId:actor.tenantId},orderBy:{createdAt:'desc'},take:200});
      const visible=[] as typeof items;
      for(const item of items) {
        const payload=item.payload as Record<string,unknown>;
        try {await this.authorizeChange(tx,actor,'organization.read',item.kind,String(payload.resourceId),payload,item.effectiveAt);}
        catch(error) {if(error instanceof ForbiddenException) continue;throw error;}
        visible.push(item);
      }
      return visible.map(item=>({...item,resourceId:(item.payload as Record<string,unknown>).resourceId}));
    },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  }
  private validate(input:OrganizationChangeInput) {
    const allowed:Record<string,string[]>={COST_ALLOCATION:['items'],ORG_IDENTITY:['name','active'],ORG:['name','type','parentOrgUnitId','active','costCenterId','legalEntityId','operatingUnitId','correctVersionId','primaryPositionId','actingPositionId','actingValidTo'],POSITION:['title','orgUnitId','jobId','gradeId','costCenterId','active','allowMultipleHolders','approvedHc','approvedFte'],ORG_CAPACITY:['scope','approvedHc','approvedFte']};
    const p=input.payload;
    if(!p||!Object.keys(p).length||Array.isArray(p)||Object.keys(p).some(k=>!allowed[input.kind]?.includes(k))) throw new BadRequestException('Unknown change payload field');
    if(input.kind==='COST_ALLOCATION') validateCostAllocationPayload(p);
    for(const key of ['orgUnitId','parentOrgUnitId','jobId','gradeId','costCenterId','legalEntityId','operatingUnitId','correctVersionId','primaryPositionId','actingPositionId']) if(p[key]!==undefined&&p[key]!==null&&(typeof p[key]!=='string'||!isUUID(p[key] as string,'4'))) throw new BadRequestException(`${key} must be a UUID or null`);
    for(const key of ['active','allowMultipleHolders']) if(p[key]!==undefined&&typeof p[key]!=='boolean') throw new BadRequestException(`${key} must be boolean`);
    for(const key of ['name','title']) if(p[key]!==undefined&&(typeof p[key]!=='string'||!(p[key] as string).trim()||(p[key] as string).length>120)) throw new BadRequestException(`${key} must be nonempty text up to 120 characters`);
    if(p.type!==undefined&&!Object.values(OrgUnitType).includes(p.type as OrgUnitType)) throw new BadRequestException('Unknown organization type');
    if(input.kind==='ORG') {
      const leaders=this.leaderKinds(p);
      if(p.correctVersionId&&leaders.length) throw new BadRequestException('Historical correction cannot alter leadership');
      if(p.actingValidTo!==undefined&&p.actingValidTo!==null) parseSnapshotTime(String(p.actingValidTo));
      if(p.actingValidTo!==undefined&&p.actingPositionId===undefined) throw new BadRequestException('Acting expiry requires an acting position field');
      if(p.actingPositionId&& !p.actingValidTo) throw new BadRequestException('Acting leadership requires an expiry');
      if(p.actingPositionId===null&&p.actingValidTo) throw new BadRequestException('Cleared acting position cannot have an expiry');
    }
    if(input.kind==='ORG_CAPACITY'&&(!['DIRECT','SUBTREE'].includes(String(p.scope))||!Number.isInteger(p.approvedHc)||Number(p.approvedHc)<0||Number(p.approvedHc)>10000||typeof p.approvedFte!=='number'||!Number.isFinite(p.approvedFte)||p.approvedFte<0||p.approvedFte>10000||Math.round(p.approvedFte*1000)!==p.approvedFte*1000)) throw new BadRequestException('Capacity requires scope, nonnegative HC and FTE (up to three decimal places)');
    if(input.kind==='POSITION' && (p.approvedHc!==undefined||p.approvedFte!==undefined) && (!Number.isInteger(p.approvedHc)||Number(p.approvedHc)<0||Number(p.approvedHc)>10000||typeof p.approvedFte!=='number'||!Number.isFinite(p.approvedFte)||p.approvedFte<0||p.approvedFte>10000||Math.abs(p.approvedFte*1000-Math.round(p.approvedFte*1000))>0.000001)) throw new BadRequestException('Position capacity requires both approvedHc and approvedFte');
    if(input.kind==='POSITION'&&p.orgUnitId===null) throw new BadRequestException('Position organization cannot be null');
  }
  async save(actor:ActorContext,input:OrganizationChangeInput,id?:string) {
    requireOrganizationPermission(actor,'organization.update'); this.validate(input);
    if(input.kind==='COST_ALLOCATION'&&!tenantOrganizationAction(actor,'organization.update')) throw new ForbiddenException('Cost governance requires a tenant-wide grant for this action');
    return this.prisma.$transaction(async tx=>{
      const resource=input.kind==='COST_ALLOCATION'?await tx.employee.findFirst({where:{tenantId:actor.tenantId,id:input.resourceId}}):input.kind==='ORG_IDENTITY'?await tx.organizationIdentity.findFirst({where:{tenantId:actor.tenantId,id:input.resourceId}}):input.kind==='POSITION'?await tx.position.findFirst({where:{tenantId:actor.tenantId,id:input.resourceId}}):await tx.orgUnit.findFirst({where:{tenantId:actor.tenantId,id:input.resourceId}});
      if(!resource) throw new NotFoundException('Change resource not found');
      const at=input.effectiveAt?parseSnapshotTime(input.effectiveAt):new Date();
      await this.authorizeChange(tx,actor,'organization.update',input.kind,input.resourceId,input.payload,at);
      const data={kind:input.kind,effectiveAt:at,reason:input.reason.trim(),payload:{...input.payload,resourceId:input.resourceId} as Prisma.InputJsonObject};
      let item;
      if(id) {
        const old=await tx.organizationChange.findFirst({where:{tenantId:actor.tenantId,id}});
        if(!old||old.requestedById!==actor.userId||old.status!=='DRAFT') throw new ConflictException('Only your draft may be edited');
        if(input.expectedVersion!==old.version) throw new ConflictException('Change version is stale');
        item=await tx.organizationChange.update({where:{id},data:{...data,version:{increment:1}}});
      }else item=await tx.organizationChange.create({data:{...data,tenantId:actor.tenantId,requestedById:actor.userId}});
      await this.audit(tx,actor,'organization.change.save',item.id,item);
      return {...item,resourceId:input.resourceId};
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
  }
  async decide(actor:ActorContext,id:string,action:'submit'|'approve'|'reject'|'withdraw',input:OrganizationDecisionInput) {
    const permission=action==='approve'||action==='reject'?'organization.changes.approve':'organization.update';
    requireOrganizationPermission(actor,permission);
    return this.prisma.$transaction(async tx=>{
      const change=await tx.organizationChange.findFirst({where:{tenantId:actor.tenantId,id}});
      if(!change) throw new NotFoundException('Change not found');
      if(change.version!==input.expectedVersion) throw new ConflictException('Change version is stale');
      const review=action==='approve'||action==='reject';
      if(review&&change.requestedById===actor.userId) throw new ForbiddenException('You cannot review your own change');
      if(!review&&change.requestedById!==actor.userId) throw new ForbiddenException('Only the requester may submit or withdraw');
      if(action==='submit'?change.status!=='DRAFT':action==='withdraw'?!['DRAFT','PENDING'].includes(change.status):change.status!=='PENDING') throw new ConflictException('Change state does not allow this action');
      const p=change.payload as Record<string,unknown>,resourceId=String(p.resourceId);
      const authorizationAt=action==='approve'&&change.effectiveAt<new Date()?new Date():change.effectiveAt;
      await this.authorizeChange(tx,actor,permission,change.kind,resourceId,p,authorizationAt);
      let submittedPayload: Prisma.InputJsonObject | undefined;
      if(action==='submit' || action==='approve') {
        if(change.kind==='ORG'&&this.leaderKinds(p).length) {
          const signature=await this.leaderBase(tx,actor.tenantId,resourceId,p,change.effectiveAt);
          if(action==='approve'&&p._leaderBase!==signature) throw new ConflictException('Leadership changed after submission; withdraw and resubmit');
          if(action==='submit') p._leaderBase=signature;
        }
        let base: {id:string}|null;
        if(change.kind==='COST_ALLOCATION') base=await costAllocationBase(tx,actor.tenantId,resourceId);
        else if(change.kind==='ORG_IDENTITY') base=await tx.organizationIdentityVersion.findFirst({where:{tenantId:actor.tenantId,identityId:resourceId,recordedTo:null},orderBy:{validFrom:'desc'}});
        else if(change.kind==='ORG') base=await tx.orgUnitVersion.findFirst({where:{tenantId:actor.tenantId,orgUnitId:resourceId,recordedTo:null,...(p.correctVersionId?{id:String(p.correctVersionId)}:{})},orderBy:{validFrom:'desc'}});
        else if(change.kind==='POSITION') base=await tx.positionVersion.findFirst({where:{tenantId:actor.tenantId,positionId:resourceId},orderBy:{validFrom:'desc'}});
        else base=await tx.orgCapacity.findFirst({where:{tenantId:actor.tenantId,orgUnitId:resourceId,scope:p.scope as 'DIRECT'|'SUBTREE'},orderBy:{validFrom:'desc'}});
        let capacityBase: {id:string}|null = null;
        if(change.kind==='POSITION'&&p.approvedHc!==undefined) capacityBase=await tx.positionCapacity.findFirst({where:{tenantId:actor.tenantId,positionId:resourceId},orderBy:{validFrom:'desc'}});
        if(action==='approve'&&change.kind==='POSITION'&&p.approvedHc!==undefined&&p._baseCapacityId!==(capacityBase?.id??null)) throw new ConflictException('Position capacity changed after submission');
        if(action==='submit') submittedPayload={...p,_baseVersionId:base?.id??null,...(change.kind==='POSITION'&&p.approvedHc!==undefined?{_baseCapacityId:capacityBase?.id??null}:{})} as Prisma.InputJsonObject;
        else if(p._baseVersionId!== (base?.id??null)) throw new ConflictException('Underlying organization configuration changed after submission; withdraw and resubmit');
      }
      let publishedEffectiveAt: Date | undefined;
      if(action==='approve') {
        const now=new Date();
        // An immediate draft may await review. Publication, rather than application time, becomes its start.
        const at=change.effectiveAt<now?now:change.effectiveAt;
        publishedEffectiveAt=at;
        if(change.kind==='COST_ALLOCATION') publishedEffectiveAt=(await publishCostAllocation(tx,actor,resourceId,p,at,change.reason,id)).validFrom;
        else if(change.kind==='ORG_IDENTITY') publishedEffectiveAt=(await publishOrganizationIdentity(tx,actor.tenantId,resourceId,p,at,change.reason)).validFrom;
        else if(change.kind==='ORG') publishedEffectiveAt=(await this.publishOrg(tx,actor,resourceId,p,at,change.reason)).validFrom;
        else if(change.kind==='POSITION') {
          const publisher:ActorContext={...actor,roles:[...actor.roles,{code:'approved_change',source:'DIRECT',sourceId:actor.userId,dataScope:'TENANT',orgUnitIds:[],permissionCodes:['organization.update']}]};
          const definitionKeys=['title','orgUnitId','jobId','gradeId','costCenterId','active','allowMultipleHolders'];
          if(definitionKeys.some(key=>p[key]!==undefined)) await this.definitions.publishPositionInTransaction(tx,publisher,resourceId,{...p,reason:change.reason} as any,at);
          if(p.approvedHc!==undefined) await this.definitions.publishCapacityInTransaction(tx,publisher,resourceId,{approvedHc:Number(p.approvedHc),approvedFte:Number(p.approvedFte),reason:change.reason},at);
        }
        else await this.publishCapacity(tx,actor,resourceId,p,at,change.reason);
        await tx.organizationEvent.create({data:{tenantId:actor.tenantId,changeId:id,type:`${change.kind}_PUBLISHED`,resourceId,effectiveAt:publishedEffectiveAt??at,payload:{...p,impacts:change.kind==='COST_ALLOCATION'?['COST_ALLOCATION']:['PERMISSION_SCOPE','WORKFLOW_ROUTING','HEADCOUNT','DIRECTORY','COST_CENTER'] } as Prisma.InputJsonObject}});
      }
      const status=action==='submit'?'PENDING':action==='approve'?'PUBLISHED':action==='reject'?'REJECTED':'WITHDRAWN';
      const updated=await tx.organizationChange.update({where:{id},data:{status,version:{increment:1},...(submittedPayload?{payload:submittedPayload}:{}),...(review?{reviewerId:actor.userId,decisionNote:input.note?.trim()??null}:{}),...(action==='approve'?{publishedAt:new Date(),effectiveAt:publishedEffectiveAt}: {})}});
      if(action==='submit') {
        const reviewers=await tx.user.findMany({where:{tenantId:actor.tenantId,id:{not:change.requestedById},status:'ACTIVE',OR:[{employee:null},{employee:{status:{notIn:['SUSPENDED','SEPARATED','CANCELLED']}}}],roleAssignments:{some:{role:{active:true,dataScope:'TENANT',permissions:{some:{permissionCode:'organization.changes.approve'}}}}}},select:{id:true}});
        if(reviewers.length) await writeLocalizedNotifications(tx,reviewers.map(user=>({tenantId:actor.tenantId,recipientUserId:user.id,eventType:'ORGANIZATION_REVIEW_REQUIRED',businessType:'ORGANIZATION_CHANGE',businessId:id})));
      } else if(review || action==='withdraw') await writeLocalizedNotifications(tx,[{tenantId:actor.tenantId,recipientUserId:change.requestedById,eventType:`ORGANIZATION_${status}`,variant:action.toUpperCase(),businessType:'ORGANIZATION_CHANGE',businessId:id}]);
      await this.audit(tx,actor,`organization.change.${action}`,id,{before:change,after:updated});
      return {...updated,resourceId};
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
  }
  private async authorizeChange(tx:Prisma.TransactionClient,actor:ActorContext,permission:string,kind:string,id:string,p:Record<string,unknown>,at:Date) {
    if(tenantOrganizationAction(actor,permission)) return;
    if(['ORG_IDENTITY','COST_ALLOCATION'].includes(kind)) throw new ForbiddenException('Identity and cost governance require a tenant-wide grant for this action');
    if(kind==='ORG'&&['legalEntityId','operatingUnitId'].some(key=>p[key]!==undefined)) {
      const current=await tx.orgUnitVersion.findFirst({where:{tenantId:actor.tenantId,orgUnitId:id,recordedTo:null,...(p.correctVersionId?{id:String(p.correctVersionId)}:{})},orderBy:{validFrom:'desc'}});
      if((['legalEntityId','operatingUnitId'] as const).some(key=>p[key]!==undefined&&p[key]!== (current?.[key]??null))) throw new ForbiddenException('Identity reassignment requires a tenant-wide grant for this action');
    }
    // Historical corrections and global cost-center reassignment require tenant governance.
    if(p.correctVersionId||p.costCenterId!==undefined) throw new ForbiddenException('Historical corrections and cost-center changes require tenant-wide permission');
    const positionIds=[p.primaryPositionId,p.actingPositionId].filter((value):value is string=>typeof value==='string');
    const orgUnitIds=kind==='POSITION'?[]:[id];
    if(kind==='POSITION') {positionIds.push(id);if(typeof p.orgUnitId==='string') orgUnitIds.push(p.orgUnitId);}
    await assertOrganizationWriteScope(tx,actor,permission,{at,orgUnitIds,positionIds,descendants:kind!=='POSITION',includeLeadership:kind==='ORG',includePositionReferences:kind==='POSITION'||kind==='ORG',...(kind==='ORG'&&p.parentOrgUnitId!==undefined?{move:{orgUnitId:id,parentOrgUnitId:p.parentOrgUnitId as string|null}}:{})});
  }
  private async publishOrg(tx:Prisma.TransactionClient,actor:ActorContext,id:string,p:Record<string,unknown>,at:Date,reason:string) {
    const old=p.correctVersionId?await tx.orgUnitVersion.findFirst({where:{tenantId:actor.tenantId,orgUnitId:id,id:String(p.correctVersionId),recordedTo:null}}):await tx.orgUnitVersion.findFirst({where:{tenantId:actor.tenantId,orgUnitId:id,recordedTo:null},orderBy:{validFrom:'desc'}});
    if(!old) throw new NotFoundException('Organization version not found');
    if(!p.correctVersionId&&at<=old.validFrom) throw new ConflictException('Publication must follow the latest scheduled version');
    // Validate selected anchors before any metadata write; all effects publish in this transaction.
    if(!p.correctVersionId) for(const kind of this.leaderKinds(p)) {
      const position=p[kind==='PRIMARY'?'primaryPositionId':'actingPositionId'];
      if(position) {
        const end=kind==='ACTING'?parseSnapshotTime(String(p.actingValidTo)):null;
        if(kind==='ACTING'&&(!p.actingValidTo||!end||end<=at)) throw new BadRequestException('Acting expiry must follow publication');
        await this.ledger.assertDefinitionRange(tx,actor.tenantId,String(position),at,end);
      }
    }
    const cc=p.costCenterId===undefined?old.costCenterId:p.costCenterId as string|null;
    if(cc&&!await tx.costCenter.findFirst({where:{tenantId:actor.tenantId,id:cc,active:true}})) throw new BadRequestException('Active tenant cost center required');
    const identityFields={legalEntityId:p.legalEntityId===undefined?old.legalEntityId??null:p.legalEntityId as string|null,operatingUnitId:p.operatingUnitId===undefined?old.operatingUnitId??null:p.operatingUnitId as string|null};
    const effectiveFrom=p.correctVersionId?old.validFrom:at,effectiveTo=p.correctVersionId?old.validTo:null;
    if(p.active??old.active) {await assertOrganizationIdentityRange(tx,actor.tenantId,identityFields.legalEntityId,'LEGAL_ENTITY',effectiveFrom,effectiveTo);await assertOrganizationIdentityRange(tx,actor.tenantId,identityFields.operatingUnitId,'OPERATING_UNIT',effectiveFrom,effectiveTo);}
    const values={...identityFields,orgUnitId:id,parentOrgUnitId:p.parentOrgUnitId===undefined?old.parentOrgUnitId:p.parentOrgUnitId as string|null,name:p.name===undefined?old.name:String(p.name).trim(),type:(p.type??old.type) as OrgUnitType,active:(p.active??old.active) as boolean,costCenterId:cc};
    const now=new Date();
    if(p.correctVersionId) await tx.orgUnitVersion.update({where:{id:old.id},data:{recordedTo:now}});
    else {
      await tx.orgUnitVersion.update({where:{id:old.id},data:{recordedTo:now}});
      await tx.orgUnitVersion.create({ data: { tenantId: old.tenantId, orgUnitId: old.orgUnitId, parentOrgUnitId: old.parentOrgUnitId, name: old.name, type: old.type, active: old.active, costCenterId: old.costCenterId, legalEntityId:old.legalEntityId??null,operatingUnitId:old.operatingUnitId??null, validFrom: old.validFrom, validTo: at, recordedFrom: now, reason: old.reason, revision: old.revision } });
    }
    const version=await tx.orgUnitVersion.create({data:{...values,tenantId:actor.tenantId,validFrom:p.correctVersionId?old.validFrom:at,validTo:p.correctVersionId?old.validTo:null,recordedFrom:now,revision:old.revision+1,reason}});
    const timeline=await tx.orgUnitVersion.findMany({where:{tenantId:actor.tenantId,recordedTo:null}});
    try{assertOrganizationTimeline(timeline);if(old.type!==version.type||old.parentOrgUnitId!==version.parentOrgUnitId||(!old.active&&version.active)) assertOrganizationTypeTimeline(timeline,[version]);}catch(error){throw new ConflictException((error as Error).message);}
    if(!p.correctVersionId) await this.publishLeaders(tx,actor,id,p,at,reason,timeline);
    // Deactivation cannot strand effective positions or management anchors.
    if(!version.active) {
      if(await tx.positionVersion.count({where:{tenantId:actor.tenantId,orgUnitId:id,active:true,...(version.validTo?{validFrom:{lt:version.validTo}}:{}),OR:[{validTo:null},{validTo:{gt:version.validFrom}}]}})) throw new ConflictException('Move or close active positions before deactivating organization');
      if(await tx.orgLeadershipBinding.count({where:{tenantId:actor.tenantId,orgUnitId:id,cancelledAt:null,...(version.validTo?{validFrom:{lt:version.validTo}}:{}),OR:[{validTo:null},{validTo:{gt:version.validFrom}}]}})) throw new ConflictException('End leadership bindings before deactivating organization');
    }
    await this.capacities.assertTimeline(tx,actor.tenantId,version.validFrom,version.validTo);
    // Master fields are a compatibility projection only. All authoritative reads use versions.
    if(version.validFrom<=now&&(!version.validTo||version.validTo>now)) await tx.orgUnit.update({where:{id},data:{name:version.name,type:version.type,parentId:version.parentOrgUnitId,active:version.active,costCenterId:version.costCenterId,legalEntityId:version.legalEntityId,operatingUnitId:version.operatingUnitId}});
    return version;
  }
  private leaderKinds(p:Record<string,unknown>): ('PRIMARY'|'ACTING')[] {
    return [...(p.primaryPositionId!==undefined?['PRIMARY' as const]:[]),...(p.actingPositionId!==undefined?['ACTING' as const]:[])];
  }
  private async leaderBase(tx:Prisma.TransactionClient,tenantId:string,id:string,p:Record<string,unknown>,at:Date) {
    const kinds=this.leaderKinds(p);
    const bindings=await tx.orgLeadershipBinding.findMany({where:{tenantId,orgUnitId:id,kind:{in:kinds},cancelledAt:null,OR:[{validTo:null},{validTo:{gt:at}}]}});
    return JSON.stringify(bindings.filter(b=>kinds.includes(b.kind as 'PRIMARY'|'ACTING')&&(!b.validTo||b.validTo>at)).sort((a,b)=>a.id.localeCompare(b.id)).map(b=>[b.id,b.kind,b.positionId,b.validFrom.toISOString(),b.validTo?.toISOString()??null,b.selection]));
  }
  private async publishLeaders(tx:Prisma.TransactionClient,actor:ActorContext,id:string,p:Record<string,unknown>,at:Date,reason:string,timeline:{orgUnitId:string;active:boolean;validFrom:Date;validTo:Date|null}[]) {
    for(const kind of this.leaderKinds(p)) {
      const position=p[kind==='PRIMARY'?'primaryPositionId':'actingPositionId'] as string|null;
      const end=kind==='ACTING'&&position?parseSnapshotTime(String(p.actingValidTo)):null;
      const bindings=(await tx.orgLeadershipBinding.findMany({where:{tenantId:actor.tenantId,orgUnitId:id,kind,cancelledAt:null,OR:[{validTo:null},{validTo:{gt:at}}]}})).filter(b=>b.kind===kind&&(!b.validTo||b.validTo>at));
      if(position) {
        let covered=at.getTime(); const until=end?.getTime()??Infinity;
        for(const version of timeline.filter(v=>v.orgUnitId===id&&(!v.validTo||v.validTo>at)).sort((a,b)=>a.validFrom.getTime()-b.validFrom.getTime())) {
          if(covered>=until) break;
          if(!version.active||version.validFrom.getTime()>covered) break;
          covered=version.validTo?.getTime()??Infinity;
        }
        if(covered<until) throw new ConflictException('Active organization must cover leadership period');
      }
      if(bindings.length===1&&bindings[0].positionId===position&&bindings[0].validFrom<=at&&(bindings[0].validTo?.getTime()??null)===(end?.getTime()??null)) continue;
      const now=new Date();
      for(const binding of bindings) await tx.orgLeadershipBinding.update({where:{id:binding.id},data:binding.validFrom>=at?{cancelledAt:now}:{validTo:at}});
      if(position) await tx.orgLeadershipBinding.create({data:{tenantId:actor.tenantId,orgUnitId:id,positionId:position,kind,selection:'PRIMARY_HOLDER',validFrom:at,validTo:end,reason}});
    }
  }
  private async publishCapacity(tx:Prisma.TransactionClient,actor:ActorContext,id:string,p:Record<string,unknown>,at:Date,reason:string) {
    if(!await tx.orgUnitVersion.findFirst({where:{tenantId:actor.tenantId,orgUnitId:id,active:true,recordedTo:null,...effectiveAt(at)}})) throw new ConflictException('Organization is not effective');
    const scope=p.scope as 'DIRECT'|'SUBTREE';
    const old=await tx.orgCapacity.findFirst({where:{tenantId:actor.tenantId,orgUnitId:id,scope},orderBy:{validFrom:'desc'}});
    if(old&&at<=old.validFrom) throw new ConflictException('Capacity must follow latest scheduled period');
    if(old) await tx.orgCapacity.update({where:{id:old.id},data:{validTo:at}});
    await tx.orgCapacity.create({data:{tenantId:actor.tenantId,orgUnitId:id,scope,approvedHc:Number(p.approvedHc),approvedFte:Number(p.approvedFte),validFrom:at,reason}});
    await this.capacities.assertTimeline(tx,actor.tenantId,at,null);
  }
  private audit(tx:Prisma.TransactionClient,actor:ActorContext,action:string,id:string,data:unknown) {
    return tx.auditLog.create({data:{tenantId:actor.tenantId,actorUserId:actor.userId,action,resourceType:'organization_change',resourceId:id,summary:JSON.stringify(data)}});
  }
}
