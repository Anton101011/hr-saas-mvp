import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ActorContext } from '../auth/auth.types';
import { PrismaService } from '../prisma.service';
import { parseSnapshotTime } from '../platform/position-ledger.service';
import { CreateCompetencyAssessmentDto, CreateCompetencyDto, UpdateCompetencyDto } from './competency.dto';
import { profileAudit, profileRead, profileText, profileTransaction, profileWrite } from './job-profile-policy';
@Injectable()
export class CompetencyService {
  constructor(private readonly prisma:PrismaService) {}
  async list(actor:ActorContext) {profileRead(actor);return this.prisma.competency.findMany({where:{tenantId:actor.tenantId},orderBy:{code:'asc'}});}
  async create(actor:ActorContext,input:CreateCompetencyDto) {
    profileWrite(actor);this.scale(input.maxLevel??5);
    return profileTransaction(this.prisma,async tx=>{const item=await tx.competency.create({data:{tenantId:actor.tenantId,code:profileText(input.code,'code',40),name:profileText(input.name,'name',120),description:input.description?.trim()??'',maxLevel:input.maxLevel??5}});await profileAudit(tx,actor,'competency.create',item.id);return item;});
  }
  async update(actor:ActorContext,id:string,input:UpdateCompetencyDto) {
    profileWrite(actor);if(input.maxLevel!==undefined)this.scale(input.maxLevel);
    return profileTransaction(this.prisma,async tx=>{
      const old=await tx.competency.findFirst({where:{tenantId:actor.tenantId,id}});if(!old)throw new NotFoundException('Competency not found');
      const changesScale=(input.name!==undefined&&input.name.trim()!==old.name)||(input.description!==undefined&&input.description.trim()!==old.description)||(input.maxLevel!==undefined&&input.maxLevel!==old.maxLevel);
      if(changesScale&&(await tx.profileRequirement.count({where:{tenantId:actor.tenantId,competencyId:id}})||await tx.competencyAssessment.count({where:{tenantId:actor.tenantId,competencyId:id}})))throw new ConflictException('Referenced competency names and scales are immutable; create a new competency instead');
      const item=await tx.competency.update({where:{id,tenantId:actor.tenantId},data:{...(input.name!==undefined?{name:profileText(input.name,'name',120)}:{}),...(input.description!==undefined?{description:input.description.trim()}:{}),...(input.maxLevel!==undefined?{maxLevel:input.maxLevel}:{}),...(input.active!==undefined?{active:input.active}:{})}});await profileAudit(tx,actor,'competency.update',id);return item;
    });
  }
  async assessments(actor:ActorContext,employeeId:string) {
    this.privateRead(actor,employeeId);
    if(!employeeId) throw new ForbiddenException('No employee profile is linked to this account');
    return this.prisma.$transaction(async tx=>{
      if(!await tx.employee.findFirst({where:{tenantId:actor.tenantId,id:employeeId},select:{id:true}}))throw new NotFoundException('Employee not found');
      const rows=await tx.competencyAssessment.findMany({where:{tenantId:actor.tenantId,employeeId},include:{competency:true},orderBy:[{assessedAt:'desc'},{recordedAt:'desc'}]});
      return rows.map(row=>({...row,competencyMetadataScope:'CURRENT_DICTIONARY' as const}));
    });
  }
  async assess(actor:ActorContext,employeeId:string,input:CreateCompetencyAssessmentDto) {
    profileWrite(actor);if(!this.privateTenant(actor))throw new ForbiddenException('Tenant-wide employees.read_private required to record assessments');
    const assessedAt=input.assessedAt?parseSnapshotTime(input.assessedAt):new Date(),validUntil=input.validUntil?parseSnapshotTime(input.validUntil):null;
    const evidence=profileText(input.evidence,'evidence',2000);if(evidence.length<3)throw new BadRequestException('Evidence must contain at least three characters');
    if(validUntil&&validUntil<=assessedAt)throw new BadRequestException('Evidence expiry must follow assessment');
    if(assessedAt>new Date())throw new BadRequestException('Assessment cannot be recorded in the future');
    return profileTransaction(this.prisma,async tx=>{
      if(!await tx.employee.findFirst({where:{tenantId:actor.tenantId,id:employeeId},select:{id:true}}))throw new NotFoundException('Employee not found');
      const competency=await tx.competency.findFirst({where:{tenantId:actor.tenantId,id:input.competencyId,active:true}});
      if(!competency||!Number.isInteger(input.level)||input.level<1||input.level>competency.maxLevel)throw new BadRequestException('Level must be within an active tenant competency scale');
      const assessment=await tx.competencyAssessment.create({data:{tenantId:actor.tenantId,employeeId,competencyId:input.competencyId,level:input.level,evidence,assessorUserId:actor.userId,assessedAt,validUntil}});await profileAudit(tx,actor,'competency.assessment.record',assessment.id);return assessment;
    });
  }
  private privateTenant(actor:ActorContext) {return actor.roles.some(role=>role.dataScope==='TENANT'&&role.permissionCodes.includes('employees.read_private'));}
  private privateRead(actor:ActorContext,employeeId:string) {if(actor.employeeId!==employeeId&&!this.privateTenant(actor))throw new ForbiddenException('Assessment evidence is restricted to the employee or authorized HR');}
  private scale(value:number) {if(!Number.isInteger(value)||value<1||value>100)throw new BadRequestException('Scale must contain 1 to 100 levels');}
}
