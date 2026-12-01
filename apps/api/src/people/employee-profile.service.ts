import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import {Prisma} from '@northstar/database';
import {ActorContext} from '../auth/auth.types';
import {PrismaService} from '../prisma.service';
import {EmployeeScopeService} from '../platform/employee-scope.service';
import {employeeFieldAccess} from '../platform/employee-field-policy';
import {assertNotBlacklisted,normalizeEmail,normalizePhone} from '../platform/blacklist-policy';
import {EmployeeProfileInput} from './employee-profile.dto';
@Injectable()
export class EmployeeProfileService {
 constructor(private readonly prisma:PrismaService,private readonly scopes:EmployeeScopeService){}
 metadata(actor:ActorContext){
  const roles=actor.roles.filter(role=>role.dataScope==='TENANT'&&role.permissionCodes.includes('employees.create'));
  return {canCreate:roles.length>0,fields:{email:{editable:employeeFieldAccess('email',[],roles).editable},phone:{editable:employeeFieldAccess('phone',[],roles).editable}}};
 }
 async update(actor:ActorContext,id:string,input:EmployeeProfileInput){
  if(input.fullName===undefined&&input.email===undefined&&input.phone===undefined)throw new BadRequestException('Provide a changed profile field');
  const scope=await this.scopes.where(actor,'employees.update');
  return this.prisma.$transaction(async tx=>{
   const employee=await tx.employee.findFirst({where:{AND:[scope,{id}]}});
   if(!employee)throw new NotFoundException('Employee not found');
   if(employee.profileVersion!==input.expectedVersion)throw new ConflictException('Employee profile changed; refresh and retry');
   const writeRoles=[] as ActorContext['roles'];
   for(const role of actor.roles.filter(role=>role.permissionCodes.includes('employees.update'))){const roleScope=await this.scopes.where({...actor,roles:[role]},'employees.update');if(await tx.employee.count({where:{AND:[roleScope,{id}]}}))writeRoles.push(role);}
   const data:Prisma.EmployeeUncheckedUpdateManyInput={profileVersion:{increment:1}};
   if(input.fullName!==undefined){const name=input.fullName.trim();if(!name)throw new BadRequestException('Employee name is required');data.fullName=name;}
   for(const field of ['email','phone'] as const){if(input[field]===undefined)continue;if(!employeeFieldAccess(field,[],writeRoles).editable)throw new ForbiddenException(`Employee ${field} is not editable`);data[field]=field==='email'?normalizeEmail(input.email):normalizePhone(input.phone);}
   if(employee.status==='PRE_ONBOARDING')await assertNotBlacklisted(tx,actor.tenantId,input.email===undefined?employee.email:normalizeEmail(input.email),input.phone===undefined?employee.phone:normalizePhone(input.phone));
   const claimed=await tx.employee.updateMany({where:{tenantId:actor.tenantId,id,profileVersion:input.expectedVersion},data});
   if(!claimed.count)throw new ConflictException('Employee profile changed concurrently');
   await tx.auditLog.create({data:{tenantId:actor.tenantId,actorUserId:actor.userId,action:'employee.profile.update',resourceType:'employee',resourceId:id,summary:JSON.stringify({fields:Object.keys(data).filter(k=>k!=='profileVersion'),reason:input.reason,version:input.expectedVersion+1})}});
   return {id,profileVersion:input.expectedVersion+1};
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
 }
}
