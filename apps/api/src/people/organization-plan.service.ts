import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import { isDeepStrictEqual } from 'node:util';
import { ActorContext } from '../auth/auth.types';
import { PrismaService } from '../prisma.service';
import { writeLocalizedNotifications } from '../notifications/notification-writer';
import { tenantOrganizationAction } from '../platform/organization-access.service';
import { OrganizationSnapshotService } from '../platform/organization-snapshot.service';
import { parseSnapshotTime } from '../platform/position-ledger.service';
import { OrganizationTemporalService } from './organization-temporal.service';
import { OrganizationPlanDecisionInput, OrganizationPlanInput } from './organization-plan.dto';
import { normalizePlanOperations, PlanOperation } from './organization-plan.policy';
type OrganizationPlan = Prisma.OrganizationPlanGetPayload<{}>;
const json = (value:unknown):any => JSON.parse(JSON.stringify(value));
class PreviewRollback extends Error { constructor(readonly preview:any) { super('ROLLBACK_ORGANIZATION_PLAN_PREVIEW'); } }
@Injectable()
export class OrganizationPlanService {
  constructor(private readonly prisma:PrismaService,private readonly snapshots:OrganizationSnapshotService,private readonly temporal:OrganizationTemporalService) {}
  private grant(actor:ActorContext,action:string) { if(!tenantOrganizationAction(actor,action)) throw new ForbiddenException(`Tenant-wide ${action} is required for organization planning`); }
  private createGrant(actor:ActorContext,operations:PlanOperation[]) {if(operations.some(op=>op.kind.endsWith('_CREATE'))) this.grant(actor,'organization.create');}
  private transaction<T>(work:(tx:Prisma.TransactionClient)=>Promise<T>) {return this.prisma.$transaction(work,{isolationLevel:Prisma.TransactionIsolationLevel.Serializable,timeout:120000,maxWait:10000}).catch(error=>{if(error instanceof Prisma.PrismaClientKnownRequestError&&['P2034','P2002'].includes(error.code)) throw new ConflictException('Plan or source resources changed concurrently; reload before continuing');throw error;});}
  list(actor:ActorContext) {this.grant(actor,'organization.read');return this.prisma.organizationPlan.findMany({where:{tenantId:actor.tenantId},orderBy:[{updatedAt:'desc'},{id:'desc'}]});}
  async get(actor:ActorContext,id:string) {this.grant(actor,'organization.read');const plan=await this.prisma.organizationPlan.findFirst({where:{tenantId:actor.tenantId,id}});if(!plan) throw new NotFoundException('Organization plan not found');return plan;}
  private async load(tx:Prisma.TransactionClient,actor:ActorContext,id:string,version:number) {const plan=await tx.organizationPlan.findFirst({where:{tenantId:actor.tenantId,id}});if(!plan) throw new NotFoundException('Organization plan not found');if(plan.version!==version) throw new ConflictException('Plan version changed; reload before continuing');return plan;}

  private async resources(tx:Prisma.TransactionClient,tenantId:string,operations:PlanOperation[]) {
    const records=new Map<string,unknown>(),created=new Set(operations.filter(op=>op.kind.endsWith('_CREATE')).map(op=>op.resourceId));
    const addIdentity=async(id:string,kind:'LEGAL_ENTITY'|'OPERATING_UNIT')=>{
      const key=`IDENTITY:${kind}:${id}`;if(records.has(key))return;
      const row=await tx.organizationIdentity.findFirst({where:{tenantId,id,kind},select:{id:true,kind:true,code:true,version:true}});
      if(!row)throw new BadRequestException('Referenced organization identity must belong to this tenant and have the correct kind');
      const versions=await tx.organizationIdentityVersion.findMany({where:{tenantId,identityId:id},orderBy:[{validFrom:'asc'},{recordedFrom:'asc'},{id:'asc'}]});
      records.set(key,{...row,versions:json(versions)});
    };
    const addOrgIdentities=async(row:{legalEntityId?:string|null;operatingUnitId?:string|null})=>{
      if(row.legalEntityId)await addIdentity(row.legalEntityId,'LEGAL_ENTITY');
      if(row.operatingUnitId)await addIdentity(row.operatingUnitId,'OPERATING_UNIT');
    };
    const addGrade=async(id:string)=>{const key=`GRADE:${id}`;if(records.has(key))return;const row=await tx.grade.findFirst({where:{tenantId,id}});if(!row)throw new BadRequestException('Referenced grade must belong to this tenant');records.set(key,json(row));};
    const addJob=async(id:string)=>{const key=`JOB:${id}`;if(records.has(key))return;const row=await tx.job.findFirst({where:{tenantId,id}});if(!row)throw new BadRequestException('Referenced job must belong to this tenant');records.set(key,{id:row.id,code:row.code,versions:json(await tx.jobVersion.findMany({where:{tenantId,jobId:id},orderBy:[{validFrom:'asc'},{id:'asc'}]}))});};
    const addOrg=async(id:string):Promise<void>=>{const key=`ORG:${id}`;if(records.has(key)||created.has(id))return;records.set(key,null);const row=await tx.orgUnit.findFirst({where:{tenantId,id}});if(!row)throw new BadRequestException('Referenced organization must belong to this tenant');const versions=await tx.orgUnitVersion.findMany({where:{tenantId,orgUnitId:id,recordedTo:null},orderBy:[{validFrom:'asc'},{id:'asc'}]});if(!versions.length)throw new ConflictException('Referenced organization has no definition baseline');records.set(key,{id:row.id,code:row.code,versions:json(versions)});await addOrgIdentities(row);for(const version of versions){await addOrgIdentities(version);if(version.parentOrgUnitId)await addOrg(version.parentOrgUnitId);}};
    const addPosition=async(id:string)=>{const key=`POSITION:${id}`;if(records.has(key)||created.has(id))return;const row=await tx.position.findFirst({where:{tenantId,id}});if(!row)throw new BadRequestException('Referenced position must belong to this tenant');const versions=await tx.positionVersion.findMany({where:{tenantId,positionId:id},orderBy:[{validFrom:'asc'},{id:'asc'}]});if(!versions.length)throw new ConflictException('Referenced position has no definition baseline');const capacities=await tx.positionCapacity.findMany({where:{tenantId,positionId:id},orderBy:[{validFrom:'asc'},{id:'asc'}]});records.set(key,{id:row.id,code:row.code,versions:json(versions),capacities:json(capacities)});for(const version of versions){await addOrg(version.orgUnitId);if(version.jobId)await addJob(version.jobId);if(version.gradeId)await addGrade(version.gradeId);}};
    for(const op of operations) {
      const p=op.payload;
      if(op.kind.endsWith('_CREATE')) {const model=op.kind==='ORG_CREATE'?tx.orgUnit:tx.position;const row=await (model.findFirst as any)({where:{tenantId,OR:[{id:op.resourceId},{code:String(p.code).trim()}]},select:{id:true,code:true}});records.set(`CREATE:${op.kind}:${op.resourceId}`,json(row));}
      else if(op.kind.startsWith('POSITION')) await addPosition(op.resourceId);else await addOrg(op.resourceId);
      if(op.kind==='ORG_CAPACITY')records.set(`ORG_CAPACITY:${op.resourceId}:${p.scope}`,json(await tx.orgCapacity.findMany({where:{tenantId,orgUnitId:op.resourceId,scope:p.scope as 'DIRECT'|'SUBTREE'},orderBy:[{validFrom:'asc'},{id:'asc'}]})));
      if(typeof p.orgUnitId==='string')await addOrg(p.orgUnitId);if(typeof p.parentOrgUnitId==='string')await addOrg(p.parentOrgUnitId);if(typeof p.jobId==='string')await addJob(p.jobId);if(typeof p.gradeId==='string')await addGrade(p.gradeId);
      if(typeof p.legalEntityId==='string')await addIdentity(p.legalEntityId,'LEGAL_ENTITY');if(typeof p.operatingUnitId==='string')await addIdentity(p.operatingUnitId,'OPERATING_UNIT');
    }
    return Object.fromEntries([...records].sort(([a],[b])=>a.localeCompare(b)));
  }
  private async checkBaseline(tx:Prisma.TransactionClient,plan:OrganizationPlan) {const current=await this.resources(tx,plan.tenantId,plan.operations as unknown as PlanOperation[]);if(!isDeepStrictEqual(current,(plan.baseline as any).resources)) throw new ConflictException('A referenced source definition, capacity or code changed; copy a fresh baseline before submitting or publishing');}
  private project(snapshot:any) {
    const units=snapshot.units.map((row:any)=>({id:row.id,code:row.code,name:row.name,type:row.type,parentId:row.parentId,active:row.active,capacity:row.capacity,legalEntityId:row.legalEntityId??null,operatingUnitId:row.operatingUnitId??null,legalEntity:row.legalEntity??null,operatingUnit:row.operatingUnit??null}));
    const positions=snapshot.positions.map((row:any)=>({id:row.id,code:row.code,title:row.title,orgUnitId:row.orgUnitId,active:row.active,approvedHc:row.approvedHc,approvedFte:row.approvedFte,occupancyHc:row.occupancyHc,occupancyFte:row.occupancyFte,actualCount:row.actualCount}));
    const sum=(key:string)=>Math.round(positions.reduce((total:number,row:any)=>total+Number(row[key]??0),0)*1000)/1000;
    return json({units,positions,totals:{approvedHc:positions.some((row:any)=>row.approvedHc==null)?null:sum('approvedHc'),approvedFte:positions.some((row:any)=>row.approvedFte==null)?null:sum('approvedFte'),occupancyHc:sum('occupancyHc'),occupancyFte:sum('occupancyFte'),actualCount:snapshot.units.reduce((total:number,row:any)=>total+Number(row.directCount??0),0)}});
  }
  private comparison(before:any,after:any,at:Date,simulated:boolean,impacts:any,publishedVersions?:unknown[]) {
    const differences:any[]=[],risks:any[]=[];
    for(const [collection,type]of [['units','ORG'],['positions','POSITION']]) {const ids=new Set<string>([...before[collection],...after[collection]].map((row:any)=>row.id));for(const id of ids){const old=before[collection].find((row:any)=>row.id===id)??null,next=after[collection].find((row:any)=>row.id===id)??null;if(isDeepStrictEqual(old,next))continue;const delta=(key:string)=>old?.[key]==null||next?.[key]==null?null:Math.round((next[key]-old[key])*1000)/1000;differences.push({resourceType:type,resourceId:id,before:old,after:next,delta:{approvedHc:delta('approvedHc'),approvedFte:delta('approvedFte')}});if(next?.active===false)risks.push({severity:'WARNING',code:'RESOURCE_DISABLED',message:'资源将在生效时停用，请复核关联授权与后续流程',resourceId:id});if((delta('approvedHc')??0)<0||(delta('approvedFte')??0)<0)risks.push({severity:'WARNING',code:'CAPACITY_REDUCED',message:'核定HC或FTE减少；已按全部有效期检查在岗、预留和招聘占用',resourceId:id});if(old&&next&&(old.parentId!==next.parentId||old.orgUnitId!==next.orgUnitId))risks.push({severity:'WARNING',code:'SCOPE_CHANGED',message:'组织路径变化会影响授权域和流程路由',resourceId:id});}}
    return json({valid:true,at:at.toISOString(),simulated,before,after,differences,risks,impacts,...(!simulated?{publishedVersions}: {})});
  }
  private async impacts(tx:Prisma.TransactionClient,tenantId:string,operations:PlanOperation[]) {
    const orgIds=operations.filter(op=>op.kind.startsWith('ORG')).map(op=>op.resourceId),positionIds=operations.filter(op=>op.kind.startsWith('POSITION')).map(op=>op.resourceId);
    for(const operation of operations)for(const key of ['orgUnitId','parentOrgUnitId'])if(typeof operation.payload[key]==='string')orgIds.push(operation.payload[key] as string);
    const timeline=await tx.orgUnitVersion.findMany({where:{tenantId,recordedTo:null},select:{orgUnitId:true,parentOrgUnitId:true}});
    const footprint=new Set(orgIds);let expanded=true;while(expanded){expanded=false;for(const row of timeline)if(row.parentOrgUnitId&&footprint.has(row.parentOrgUnitId)&&!footprint.has(row.orgUnitId)){footprint.add(row.orgUnitId);expanded=true;}}
    const related=await tx.positionVersion.findMany({where:{tenantId,OR:[{orgUnitId:{in:[...footprint]}},{positionId:{in:positionIds}}]},select:{positionId:true,orgUnitId:true}});positionIds.push(...related.map(row=>row.positionId));
    for(const row of related)if(row.orgUnitId)footprint.add(row.orgUnitId);
    const scopeIds=new Set(footprint);expanded=true;while(expanded){expanded=false;for(const row of timeline)if(scopeIds.has(row.orgUnitId)&&row.parentOrgUnitId&&!scopeIds.has(row.parentOrgUnitId)){scopeIds.add(row.parentOrgUnitId);expanded=true;}}
    const ids=[...new Set(positionIds)];
    const roleScopes=await tx.roleOrgScope.findMany({where:{tenantId,orgUnitId:{in:[...scopeIds]}},select:{roleId:true,orgUnitId:true}});
    const [assignments,reservations,hcRequests,workflowTemplates]=await Promise.all([
      tx.employmentAssignment.findMany({where:{tenantId,positionId:{in:ids},cancelledAt:null,OR:[{validTo:null},{validTo:{gt:new Date()}}]},select:{id:true,employeeId:true,positionId:true,kind:true,employee:{select:{employeeNo:true,fullName:true}}}}),
      tx.positionReservation.findMany({where:{tenantId,positionId:{in:ids},status:'RESERVED'},select:{id:true,positionId:true,employeeId:true}}),
      tx.hCRequest.findMany({where:{tenantId,positionId:{in:ids},status:{in:['DRAFT','PENDING','APPROVED']}},select:{id:true,positionId:true,status:true}}),
      tx.workflowTemplate.findMany({where:{tenantId,active:true,OR:[{steps:{some:{approverOrgLeader:true}}},{steps:{some:{approverRoleId:{in:roleScopes.map(scope=>scope.roleId)}}}}]},select:{id:true,name:true,version:true}}),
    ]);return json({assignments,reservations,hcRequests,roleScopes,workflowTemplates});
  }
  private async apply(tx:Prisma.TransactionClient,actor:ActorContext,plan:OrganizationPlan,at:Date) {
    const operations=plan.operations as unknown as PlanOperation[];
    // Increases precede moves; reductions and deactivation validate the final footprint.
    const priorities=new Map<PlanOperation,number>();
    for(const op of operations) {
      let rank=op.kind==='ORG_CREATE'?0:op.kind==='POSITION_CREATE'?3:op.kind==='ORG_UPDATE'?(op.payload.active===false?9:4):6;
      if(op.kind==='ORG_CAPACITY'||op.kind==='POSITION_CAPACITY') {
        const old=op.kind==='ORG_CAPACITY'?await tx.orgCapacity.findFirst({where:{tenantId:actor.tenantId,orgUnitId:op.resourceId,scope:op.payload.scope as 'DIRECT'|'SUBTREE'},orderBy:{validFrom:'desc'}}):await tx.positionCapacity.findFirst({where:{tenantId:actor.tenantId,positionId:op.resourceId},orderBy:{validFrom:'desc'}});
        const increase=!old||(Number(op.payload.approvedHc)>=old.approvedHc&&Number(op.payload.approvedFte)>=Number(old.approvedFte));
        rank=op.kind==='ORG_CAPACITY'?(increase?1:8):(increase?2:7);
      }
      priorities.set(op,rank);
    }
    const pending=[...operations].sort((a,b)=>priorities.get(a)!-priorities.get(b)!);const results:any[]=[];
    const creates=new Set(operations.filter(op=>op.kind==='ORG_CREATE').map(op=>op.resourceId)),done=new Set<string>();
    while(pending.length){const index=pending.findIndex(op=>!(op.kind==='ORG_CREATE'&&typeof op.payload.parentOrgUnitId==='string'&&creates.has(op.payload.parentOrgUnitId)&&!done.has(op.payload.parentOrgUnitId)));if(index<0)throw new ConflictException('New organization references contain a parent cycle');const[op]=pending.splice(index,1);results.push(await this.temporal.publishPlanOperationInTransaction(tx,actor,op,at,plan.reason));done.add(op.resourceId);}
    return results;
  }
  private async simulate(actor:ActorContext,id:string,version:number) {
    try {return await this.transaction(async tx=>{const plan=await this.load(tx,actor,id,version);await this.checkBaseline(tx,plan);normalizePlanOperations(plan.operations,plan.operations as unknown as PlanOperation[]);const at=plan.effectiveAt>new Date()?plan.effectiveAt:new Date();const before=this.project(await this.snapshots.read(tx,actor.tenantId,at));const impacts=await this.impacts(tx,actor.tenantId,plan.operations as unknown as PlanOperation[]);if(!(plan.operations as any[]).length)throw new PreviewRollback({valid:false,at:at.toISOString(),simulated:true,before,after:null,differences:[],risks:[{severity:'BLOCKING',code:'EMPTY_PLAN',message:'请先添加规划操作'}],impacts});try{const versions=await this.apply(tx,actor,plan,at);const after=this.project(await this.snapshots.read(tx,actor.tenantId,at));throw new PreviewRollback(this.comparison(before,after,at,true,impacts,versions));}catch(error){if(error instanceof PreviewRollback)throw error;if(error instanceof HttpException&&error.getStatus()<500)throw new PreviewRollback({valid:false,at:at.toISOString(),simulated:true,before,after:null,differences:[],risks:[{severity:'BLOCKING',code:'PUBLICATION_BLOCKED',message:error.message}],impacts});throw error;}});}catch(error){if(error instanceof PreviewRollback)return error.preview;throw error;}
  }
  async save(actor:ActorContext,input:OrganizationPlanInput,id?:string) {
    this.grant(actor,'organization.update');
    return this.transaction(async tx=>{let old:OrganizationPlan|null=null;if(id){old=await this.load(tx,actor,id,input.expectedVersion??0);if(old.requestedById!==actor.userId)throw new ForbiddenException('Only the requester may edit this plan');if(old.status!=='DRAFT')throw new ConflictException('Only a draft may be edited');}
      const operations=normalizePlanOperations(input.operations,old?.operations as unknown as PlanOperation[]??[]);this.createGrant(actor,operations);
      const effectiveAt=input.effectiveAt?parseSnapshotTime(input.effectiveAt):old?.effectiveAt??new Date();if(input.effectiveAt&&effectiveAt<new Date())throw new BadRequestException('Choose a future effectiveAt or omit it for immediate publication');
      const resources=await this.resources(tx,actor.tenantId,operations);for(const[key,value]of Object.entries(resources))if(key.startsWith('CREATE:')&&value)throw new ConflictException('New resource code or identifier already exists');
      const current=this.project(await this.snapshots.read(tx,actor.tenantId,new Date()));const resourceIds=new Set([...operations.map(op=>op.resourceId),...Object.values(resources).flatMap(value=>value&&typeof value==='object'&&'id' in value?[String(value.id)]:[])]);const baseline={capturedAt:new Date().toISOString(),resources,snapshot:{units:current.units.filter((row:any)=>resourceIds.has(row.id)),positions:current.positions.filter((row:any)=>resourceIds.has(row.id))}};
      const data={name:input.name.trim(),reason:input.reason.trim(),effectiveAt,operations:json(operations),baseline:json(baseline),preview:Prisma.DbNull};
      let plan;if(old){const claimed=await tx.organizationPlan.updateMany({where:{id:old.id,tenantId:actor.tenantId,version:old.version,status:'DRAFT',requestedById:actor.userId},data:{...data,version:{increment:1}}});if(!claimed.count)throw new ConflictException('Plan changed concurrently');plan=await tx.organizationPlan.findUniqueOrThrow({where:{id:old.id}});}else plan=await tx.organizationPlan.create({data:{...data,tenantId:actor.tenantId,requestedById:actor.userId}});
      await this.audit(tx,actor,'save',plan.id,{before:old,after:plan});return plan;});
  }
  async preview(actor:ActorContext,id:string,input:OrganizationPlanDecisionInput) {this.grant(actor,'organization.update');const plan=await this.getForMutation(actor,id,input.expectedVersion);this.createGrant(actor,plan.operations as unknown as PlanOperation[]);const preview=await this.simulate(actor,id,input.expectedVersion);return this.transaction(async tx=>{const current=await this.load(tx,actor,id,input.expectedVersion);await tx.organizationPlan.updateMany({where:{id,tenantId:actor.tenantId,version:input.expectedVersion},data:{preview:json(preview)}});return{...current,preview};});}
  private async getForMutation(actor:ActorContext,id:string,version:number){return this.transaction(tx=>this.load(tx,actor,id,version));}
  private async authorStillAuthorized(tx:Prisma.TransactionClient,plan:OrganizationPlan) {
    const author=await tx.user.findFirst({where:{tenantId:plan.tenantId,id:plan.requestedById,status:'ACTIVE',OR:[{employee:null},{employee:{status:{notIn:['SUSPENDED','SEPARATED','CANCELLED']}}}]},include:{roleAssignments:{include:{role:{include:{permissions:true}}}}}});
    const actions=['organization.update',...((plan.operations as unknown as PlanOperation[]).some(op=>op.kind.endsWith('_CREATE'))?['organization.create']:[])];
    if(!author||!actions.every(action=>author.roleAssignments.some(link=>link.role.active!==false&&link.role.dataScope==='TENANT'&&link.role.permissions.some(permission=>permission.permissionCode===action))))throw new ConflictException('The requester no longer has the permissions required for this plan; reject it and create a new authorized request');
  }
  async decide(actor:ActorContext,id:string,action:'submit'|'approve'|'reject'|'withdraw',input:OrganizationPlanDecisionInput) {
    const review=action==='approve'||action==='reject';this.grant(actor,review?'organization.changes.approve':'organization.update');
    let preview:any=null;
    if(action==='submit'){const plan=await this.getForMutation(actor,id,input.expectedVersion);if(plan.requestedById!==actor.userId)throw new ForbiddenException('Only the requester may submit');this.createGrant(actor,plan.operations as unknown as PlanOperation[]);preview=await this.simulate(actor,id,input.expectedVersion);if(!preview.valid)throw new ConflictException(preview.risks[0]?.message??'Plan cannot be submitted');}
    return this.transaction(async tx=>{const plan=await this.load(tx,actor,id,input.expectedVersion);if(review&&plan.requestedById===actor.userId)throw new ForbiddenException('You cannot review your own plan');if(!review&&plan.requestedById!==actor.userId)throw new ForbiddenException('Only the requester may submit or withdraw');if(action==='submit'?plan.status!=='DRAFT':action==='withdraw'?!['DRAFT','PENDING'].includes(plan.status):plan.status!=='PENDING')throw new ConflictException('Plan state does not allow this action');
      let effectiveAt=plan.effectiveAt;
      if(action==='submit'||action==='approve')await this.checkBaseline(tx,plan);
      if(action==='approve'){await this.authorStillAuthorized(tx,plan);effectiveAt=plan.effectiveAt>new Date()?plan.effectiveAt:new Date();const operations=normalizePlanOperations(plan.operations,plan.operations as unknown as PlanOperation[]);if(!operations.length)throw new ConflictException('Empty plans cannot be published');const publisher:ActorContext={...actor,roles:[...actor.roles,{code:'approved_organization_plan',source:'DIRECT',sourceId:plan.id,dataScope:'TENANT',orgUnitIds:[],permissionCodes:['organization.update','organization.create']}]};const before=this.project(await this.snapshots.read(tx,actor.tenantId,effectiveAt));const impacts=await this.impacts(tx,actor.tenantId,operations);const versions=await this.apply(tx,publisher,plan,effectiveAt);preview=this.comparison(before,this.project(await this.snapshots.read(tx,actor.tenantId,effectiveAt)),effectiveAt,false,impacts,versions);for(const operation of operations)await tx.organizationEvent.create({data:{tenantId:actor.tenantId,type:operation.kind.startsWith('ORG')?'ORG_PUBLISHED':'POSITION_PUBLISHED',resourceId:operation.resourceId,effectiveAt,payload:json({...operation.payload,planId:plan.id,operation:operation.kind,impacts:['PERMISSION_SCOPE','WORKFLOW_ROUTING','HEADCOUNT','DIRECTORY']})}});}
      if(action==='submit') {
        const reviewers=await tx.user.findMany({where:{tenantId:actor.tenantId,id:{not:actor.userId},status:'ACTIVE',OR:[{employee:null},{employee:{status:{notIn:['SUSPENDED','SEPARATED','CANCELLED']}}}],roleAssignments:{some:{role:{active:true,dataScope:'TENANT',permissions:{some:{permissionCode:'organization.changes.approve'}}}}}},select:{id:true}});
        if(!reviewers.length)preview.risks.push({severity:'INFO',code:'NO_REVIEWER',message:'当前没有其他有效审核人，方案保持待审核；配置审核权限后可继续处理'});
        if(reviewers.length)await writeLocalizedNotifications(tx,reviewers.map(user=>({tenantId:actor.tenantId,recipientUserId:user.id,eventType:'ORGANIZATION_PLAN_REVIEW_REQUIRED',businessType:'ORGANIZATION_PLAN',businessId:id})));
      }else await writeLocalizedNotifications(tx,[{tenantId:actor.tenantId,recipientUserId:plan.requestedById,eventType:`ORGANIZATION_PLAN_${action.toUpperCase()}`,variant:action.toUpperCase(),businessType:'ORGANIZATION_PLAN',businessId:id}]);
      const status=action==='submit'?'PENDING':action==='approve'?'PUBLISHED':action==='reject'?'REJECTED':'WITHDRAWN';const claimed=await tx.organizationPlan.updateMany({where:{id,tenantId:actor.tenantId,version:input.expectedVersion,status:plan.status},data:{status,version:{increment:1},...(preview?{preview:json(preview)}:{}),...(review?{reviewerId:actor.userId,decisionNote:input.note?.trim()??null}:{}),...(action==='approve'?{publishedAt:new Date(),effectiveAt}:{})}});if(!claimed.count)throw new ConflictException('Plan changed concurrently');const updated=await tx.organizationPlan.findUniqueOrThrow({where:{id}});await this.audit(tx,actor,action,id,{before:plan,after:updated});return updated;});
  }
  private audit(tx:Prisma.TransactionClient,actor:ActorContext,action:string,id:string,summary:unknown){return tx.auditLog.create({data:{tenantId:actor.tenantId,actorUserId:actor.userId,action:`organization.plan.${action}`,resourceType:'organization_plan',resourceId:id,summary:JSON.stringify(summary)}});}
}
