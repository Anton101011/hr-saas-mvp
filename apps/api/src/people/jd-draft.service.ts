import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { PrismaService } from '../prisma.service';
import { JobStandardDecisionDto, JobStandardVersionDto } from './job-profile.dto';
import { profileAudit, profileCanWrite, profileRead, profileText, profileTransaction, profileVersion, profileWrite } from './job-profile-policy';
import { CreateJdDraftDto, UpdateJdDraftDto, RetireJdDraftDto } from './jd-draft.dto';
@Injectable()
export class JdDraftService {
  constructor(private readonly prisma:PrismaService) {}
  async list(actor:ActorContext) {
    profileRead(actor);const writer=profileCanWrite(actor);
    const drafts=await this.prisma.jDDraft.findMany({where:{tenantId:actor.tenantId,...(!writer?{state:{in:['PUBLISHED','RETIRED']}}:{})},include:{jd:true,publishedVersion:true},orderBy:{updatedAt:'desc'}});
    if(writer) return drafts;
    return drafts.filter(draft=>['PUBLISHED','RETIRED'].includes(draft.state)).map(draft=>({id:draft.id,jdId:draft.jdId,language:draft.language,content:draft.content,state:draft.state,publishedVersionId:draft.publishedVersionId,jd:draft.jd,publishedVersion:draft.publishedVersion}));
  }
  async create(actor:ActorContext,input:CreateJdDraftDto) {
    profileWrite(actor);const content=profileText(input.content,'content',20000),reason=profileText(input.reason,'reason',500),language=this.language(input.language);
    return profileTransaction(this.prisma,async tx=>{
      if(!await tx.jobDescription.findFirst({where:{tenantId:actor.tenantId,id:input.jdId}}))throw new BadRequestException('JD identity not found in this tenant');
      const draft=await tx.jDDraft.create({data:{tenantId:actor.tenantId,jdId:input.jdId,content,reason,language,requestedById:actor.userId}});await profileAudit(tx,actor,'jd_draft.create',draft.id);return draft;
    });
  }
  async update(actor:ActorContext,id:string,input:UpdateJdDraftDto) {
    profileWrite(actor);
    return profileTransaction(this.prisma,async tx=>{
      const draft=await this.get(tx,actor,id);profileVersion(input.expectedVersion,draft.version);
      if(['PENDING','PUBLISHED','RETIRED'].includes(draft.state))throw new ConflictException('Submitted or published JD drafts cannot be edited; POST a new draft for the same jdId to revise');
      if(draft.requestedById!==actor.userId)throw new ForbiddenException('Only the author may edit this draft');
      await this.advance(tx,actor,draft,{content:profileText(input.content,'content',20000),reason:profileText(input.reason,'reason',500),language:this.language(input.language??draft.language),state:'DRAFT',requestedById:actor.userId,reviewerId:null,publishedVersionId:null});await profileAudit(tx,actor,'jd_draft.update',id);return this.get(tx,actor,id);
    });
  }
  async submit(actor:ActorContext,id:string,input:JobStandardVersionDto) {
    profileWrite(actor);
    return profileTransaction(this.prisma,async tx=>{
      const draft=await this.get(tx,actor,id);profileVersion(input.expectedVersion,draft.version);
      if(draft.state!=='DRAFT')throw new ConflictException('Only a draft can be submitted');
      if(draft.requestedById!==actor.userId)throw new ForbiddenException('Only the author may submit');
      profileText(draft.content,'content',20000);await this.advance(tx,actor,draft,{state:'PENDING'});await profileAudit(tx,actor,'jd_draft.submit',id);return this.get(tx,actor,id);
    });
  }
  async decide(actor:ActorContext,id:string,input:JobStandardDecisionDto) {
    profileWrite(actor);
    return profileTransaction(this.prisma,async tx=>{
      const draft=await this.get(tx,actor,id);profileVersion(input.expectedVersion,draft.version);
      if(draft.state!=='PENDING')throw new ConflictException('JD is not awaiting review');
      if(draft.requestedById===actor.userId)throw new ForbiddenException('You cannot review your own JD');
      if(!['APPROVED','REJECTED'].includes(input.decision))throw new BadRequestException('Unknown decision');
      let publishedVersionId:string|null=null;
      if(input.decision==='APPROVED') {
        const latest=await tx.jDVersion.findFirst({where:{tenantId:actor.tenantId,jdId:draft.jdId},orderBy:{versionNo:'desc'}});
        const version=await tx.jDVersion.create({data:{tenantId:actor.tenantId,jdId:draft.jdId,versionNo:(latest?.versionNo??0)+1,content:profileText(draft.content,'content',20000)}});publishedVersionId=version.id;
      }
      await this.advance(tx,actor,draft,{state:input.decision==='APPROVED'?'PUBLISHED':'REJECTED',reviewerId:actor.userId,publishedVersionId});await profileAudit(tx,actor,`jd_draft.${input.decision.toLowerCase()}`,id,input.note);return this.get(tx,actor,id);
    });
  }
  async retire(actor:ActorContext,id:string,input:RetireJdDraftDto) {
    profileWrite(actor);const reason=profileText(input.reason,'reason',500);
    return profileTransaction(this.prisma,async tx=>{
      const draft=await this.get(tx,actor,id);profileVersion(input.expectedVersion,draft.version);
      if(draft.state!=='PUBLISHED'||!draft.publishedVersionId)throw new ConflictException('Only a published JD can be retired');
      await this.advance(tx,actor,draft,{state:'RETIRED'});await profileAudit(tx,actor,'jd_draft.retire',id,reason);return this.get(tx,actor,id);
    });
  }
  private language(value='zh-CN') {if(!/^[a-z]{2}(?:-[A-Z]{2})?$/.test(value))throw new BadRequestException('Language must use a language or language-region code');return value;}
  private async get(tx:Prisma.TransactionClient,actor:ActorContext,id:string) {const item=await tx.jDDraft.findFirst({where:{tenantId:actor.tenantId,id}});if(!item)throw new NotFoundException('JD draft not found');return item;}
  private async advance(tx:Prisma.TransactionClient,actor:ActorContext,item:{id:string;version:number;state:string},data:Prisma.JDDraftUncheckedUpdateManyInput) {if((await tx.jDDraft.updateMany({where:{tenantId:actor.tenantId,id:item.id,version:item.version,state:item.state},data:{...data,version:{increment:1}}})).count!==1)throw new ConflictException('JD draft changed concurrently');}
}
