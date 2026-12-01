import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { PrismaService } from '../prisma.service';
import { effectiveAt, overlaps, parseSnapshotTime, PositionLedgerService } from '../platform/position-ledger.service';
import { organizationReadScope, tenantOrganizationRead } from '../platform/organization-access.service';
import { BindJobProfileDto, CreateJobProfileDto, JobProfileContentDto, JobStandardDecisionDto, JobStandardVersionDto, UpdateJobProfileDto } from './job-profile.dto';
import { profileAudit, profileCanWrite, profileRead, profileText, profileTransaction, profileVersion, profileWrite } from './job-profile-policy';

@Injectable()
export class JobProfileService {
  constructor(private readonly prisma:PrismaService,private readonly ledger:PositionLedgerService) {}
  private async content(tx:Prisma.TransactionClient,actor:ActorContext,input:JobProfileContentDto) {
    const title=profileText(input.title,'title',120),responsibilities=profileText(input.responsibilities,'responsibilities',4000),qualifications=profileText(input.qualifications,'qualifications',4000);
    if(!Array.isArray(input.requirements)||input.requirements.length>100) throw new BadRequestException('At most 100 requirements are allowed');
    const requirements=input.requirements.map(r=>({competencyId:r.competencyId,targetLevel:r.targetLevel,weight:r.weight,required:r.required??true}));
    if(new Set(requirements.map(r=>r.competencyId)).size!==requirements.length||requirements.some(r=>!Number.isInteger(r.targetLevel)||r.targetLevel<1||!Number.isInteger(r.weight)||r.weight<1||r.weight>100||typeof r.required!=='boolean')||(requirements.length&&requirements.reduce((n,r)=>n+r.weight,0)!==100)) throw new BadRequestException('Requirements must be unique, have positive levels and weights totaling 100');
    const competencies=await tx.competency.findMany({where:{tenantId:actor.tenantId,id:{in:requirements.map(r=>r.competencyId)},active:true}});
    if(requirements.some(r=>!competencies.some(c=>c.id===r.competencyId&&r.targetLevel<=c.maxLevel))) throw new BadRequestException('Every competency must be active in this tenant and its level within the scale');
    if(input.jobId&&!await tx.job.findFirst({where:{tenantId:actor.tenantId,id:input.jobId}})) throw new BadRequestException('Job not found in this tenant');
    if(input.jdVersionId) {
      if(!await tx.jDVersion.findFirst({where:{tenantId:actor.tenantId,id:input.jdVersionId}})||await tx.jDDraft.findFirst({where:{tenantId:actor.tenantId,publishedVersionId:input.jdVersionId,state:'RETIRED'}})) throw new BadRequestException('A non-retired published JD version in this tenant is required');
    }
    return {title,responsibilities,qualifications,jdVersionId:input.jdVersionId??null,requirements};
  }
  async list(actor:ActorContext) {
    profileRead(actor);
    const writer=profileCanWrite(actor);
    const profiles=await this.prisma.jobProfile.findMany({where:{tenantId:actor.tenantId,...(!writer?{versions:{some:{}}}:{})},include:{versions:{orderBy:{versionNo:'desc'},include:{requirements:{include:{competency:true}}}}},orderBy:{code:'asc'}});
    if(writer) return profiles;
    return profiles.filter(profile=>profile.versions.length>0).map(profile=>{
      const latest=profile.versions[0];
      return {id:profile.id,code:profile.code,name:latest.name||latest.title,state:'PUBLISHED',versions:profile.versions};
    });
  }
  async versions(actor:ActorContext,id:string) {profileRead(actor);return this.prisma.jobProfileVersion.findMany({where:{tenantId:actor.tenantId,profileId:id},include:{requirements:{include:{competency:true}},jdVersion:true},orderBy:{versionNo:'asc'}});}
  async create(actor:ActorContext,input:CreateJobProfileDto) {
    profileWrite(actor);
    return profileTransaction(this.prisma,async tx=>{
      const draft=await this.content(tx,actor,input);
      const item=await tx.jobProfile.create({data:{tenantId:actor.tenantId,code:profileText(input.code,'code',40),name:profileText(input.name,'name',120),jobId:input.jobId??null,reason:profileText(input.reason,'reason',500),draft: draft as Prisma.InputJsonObject,requestedById:actor.userId}});
      await profileAudit(tx,actor,'job_profile.create',item.id);return item;
    });
  }
  async update(actor:ActorContext,id:string,input:UpdateJobProfileDto) {
    profileWrite(actor);
    return profileTransaction(this.prisma,async tx=>{
      const item=await this.get(tx,actor,id);profileVersion(input.expectedVersion,item.version);
      if(item.state==='PENDING') throw new ConflictException('Submitted profiles cannot be edited');
      if(item.state!=='PUBLISHED'&&item.requestedById!==actor.userId) throw new ForbiddenException('Only the requester may edit this draft');
      const draft=await this.content(tx,actor,input);
      await this.advance(tx,actor,item,{name:profileText(input.name,'name',120),jobId:input.jobId??null,reason:profileText(input.reason,'reason',500),draft:draft as Prisma.InputJsonObject,state:'DRAFT',requestedById:actor.userId,reviewerId:null});
      await profileAudit(tx,actor,'job_profile.update',id);return this.get(tx,actor,id);
    });
  }
  async submit(actor:ActorContext,id:string,input:JobStandardVersionDto) {
    profileWrite(actor);
    return profileTransaction(this.prisma,async tx=>{
      const item=await this.get(tx,actor,id);profileVersion(input.expectedVersion,item.version);
      if(item.state!=='DRAFT') throw new ConflictException('Only a draft can be submitted');
      if(item.requestedById!==actor.userId) throw new ForbiddenException('Only the requester may submit');
      await this.content(tx,actor,{...(item.draft as any),jobId:item.jobId} as JobProfileContentDto);
      await this.advance(tx,actor,item,{state:'PENDING'});await profileAudit(tx,actor,'job_profile.submit',id);return this.get(tx,actor,id);
    });
  }
  async decide(actor:ActorContext,id:string,input:JobStandardDecisionDto) {
    profileWrite(actor);
    return profileTransaction(this.prisma,async tx=>{
      const item=await this.get(tx,actor,id);profileVersion(input.expectedVersion,item.version);
      if(item.state!=='PENDING') throw new ConflictException('Profile is not awaiting review');
      if(item.requestedById===actor.userId) throw new ForbiddenException('You cannot review your own profile');
      if(!['APPROVED','REJECTED'].includes(input.decision)) throw new BadRequestException('Unknown decision');
      if(input.decision==='APPROVED') {
        const draft=await this.content(tx,actor,{...(item.draft as any),jobId:item.jobId} as JobProfileContentDto);
        const latest=await tx.jobProfileVersion.findFirst({where:{tenantId:actor.tenantId,profileId:id},orderBy:{versionNo:'desc'}});
        const {requirements,...values}=draft;
        const version=await tx.jobProfileVersion.create({data:{tenantId:actor.tenantId,profileId:id,versionNo:(latest?.versionNo??0)+1,name:item.name,...values}});
        if(requirements.length) await tx.profileRequirement.createMany({data:requirements.map(r=>({...r,tenantId:actor.tenantId,profileVersionId:version.id}))});
      }
      await this.advance(tx,actor,item,{state:input.decision==='APPROVED'?'PUBLISHED':'REJECTED',reviewerId:actor.userId});await profileAudit(tx,actor,`job_profile.${input.decision.toLowerCase()}`,id,input.note);return this.get(tx,actor,id);
    });
  }
  async bindings(actor:ActorContext,positionId:string,at=new Date()) {
    profileRead(actor);
    return this.prisma.$transaction(async tx=>{
      await this.visiblePosition(tx,actor,positionId,at);
      return tx.positionProfileBinding.findMany({where:{tenantId:actor.tenantId,positionId,cancelledAt:null,...effectiveAt(at)},include:{profileVersion:{include:{requirements:{include:{competency:true}},jdVersion:true}}}});
    },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  }
  async bind(actor:ActorContext,positionId:string,input:BindJobProfileDto) {
    profileWrite(actor);const at=parseSnapshotTime(input.validFrom),until=input.validTo?parseSnapshotTime(input.validTo):null;
    if(until&&until<=at) throw new BadRequestException('Binding end must follow its start');
    return profileTransaction(this.prisma,async tx=>{
      await this.ledger.assertDefinitionRange(tx,actor.tenantId,positionId,at,until);
      const version=await tx.jobProfileVersion.findFirst({where:{tenantId:actor.tenantId,id:input.profileVersionId},include:{profile:true}});
      if(!version) throw new BadRequestException('Published profile version not found in this tenant');
      if(version.profile.state==='RETIRED') throw new ConflictException('Retired profiles cannot be newly bound');
      if(version.jdVersionId&&await tx.jDDraft.findFirst({where:{tenantId:actor.tenantId,publishedVersionId:version.jdVersionId,state:'RETIRED'}})) throw new ConflictException('A retired JD cannot be used in a new binding');
      if(await tx.positionProfileBinding.count({where:{tenantId:actor.tenantId,positionId,cancelledAt:null,...overlaps(at,until)}})) throw new ConflictException('Position profile periods cannot overlap');
      const binding=await tx.positionProfileBinding.create({data:{tenantId:actor.tenantId,positionId,profileVersionId:version.id,validFrom:at,validTo:until,reason:profileText(input.reason,'reason',500)}});await profileAudit(tx,actor,'position_profile.bind',binding.id);return binding;
    });
  }
  async self(actor:ActorContext) {
    if(!actor.employeeId) throw new ForbiddenException('No employee profile is linked to this account');
    const at=new Date();
    return this.prisma.$transaction(async tx=>{
      if(!await tx.employee.findFirst({where:{tenantId:actor.tenantId,id:actor.employeeId!,userId:actor.userId},select:{id:true}})) throw new NotFoundException('Your employee profile was not found');
      const assignment=await tx.employmentAssignment.findFirst({where:{tenantId:actor.tenantId,employeeId:actor.employeeId!,kind:'PRIMARY',cancelledAt:null,...effectiveAt(at)},orderBy:{validFrom:'desc'},select:{positionId:true}});
      if(!assignment) return {asOf:at.toISOString(),position:null,binding:null};
      const position=await tx.positionVersion.findFirst({where:{tenantId:actor.tenantId,positionId:assignment.positionId,active:true,...effectiveAt(at)},select:{positionId:true,title:true,orgUnitId:true}});
      if(!position||!await tx.orgUnitVersion.findFirst({where:{tenantId:actor.tenantId,orgUnitId:position.orgUnitId,active:true,recordedTo:null,...effectiveAt(at)},select:{orgUnitId:true}})) return {asOf:at.toISOString(),position:null,binding:null};
      const binding=await tx.positionProfileBinding.findFirst({where:{tenantId:actor.tenantId,positionId:position.positionId,cancelledAt:null,...effectiveAt(at)},include:{profileVersion:{include:{requirements:{include:{competency:true}},jdVersion:true}}}});
      return {asOf:at.toISOString(),position:{id:position.positionId,title:position.title,orgUnitId:position.orgUnitId},binding};
    },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  }
  private async visiblePosition(tx:Prisma.TransactionClient,actor:ActorContext,id:string,at:Date) {
    const position=await tx.positionVersion.findFirst({where:{tenantId:actor.tenantId,positionId:id,...effectiveAt(at)}});
    if(!position) throw new NotFoundException('Position is not effective');
    if(!tenantOrganizationRead(actor)) {
      const units=await tx.orgUnitVersion.findMany({where:{tenantId:actor.tenantId,recordedTo:null,...effectiveAt(at)},select:{orgUnitId:true,parentOrgUnitId:true}});
      if(!organizationReadScope(actor,units.map(u=>({id:u.orgUnitId,parentId:u.parentOrgUnitId}))).has(position.orgUnitId)) throw new ForbiddenException('Position is outside your organization scope');
    }
  }
  private async get(tx:Prisma.TransactionClient,actor:ActorContext,id:string) {const item=await tx.jobProfile.findFirst({where:{tenantId:actor.tenantId,id}});if(!item) throw new NotFoundException('Profile not found');return item;}
  private async advance(tx:Prisma.TransactionClient,actor:ActorContext,item:{id:string;version:number;state:string},data:Prisma.JobProfileUncheckedUpdateManyInput) {
    if((await tx.jobProfile.updateMany({where:{tenantId:actor.tenantId,id:item.id,version:item.version,state:item.state},data:{...data,version:{increment:1}}})).count!==1) throw new ConflictException('Profile changed concurrently');
  }
}
