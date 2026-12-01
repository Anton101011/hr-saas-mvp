import {ConflictException,Controller,Get,Header,Param,ParseUUIDPipe,Patch,Body,Query} from '@nestjs/common';
import {AuthenticatedOnly,CurrentActor,RequirePermissions} from '../auth/auth.decorators';
import {ActorContext} from '../auth/auth.types';
import {PrismaService} from '../prisma.service';
import {parseSnapshotTime} from '../platform/position-ledger.service';
import {PeopleService} from './people.service';
import {EmployeeProfileService} from './employee-profile.service';
import {EmployeeProfileInput} from './employee-profile.dto';
@Controller('v1')
export class EmployeeProfileController{
 constructor(private readonly profiles:EmployeeProfileService,private readonly people:PeopleService,private readonly prisma:PrismaService){}
 @Get('employees/form-metadata') @AuthenticatedOnly() metadata(@CurrentActor() actor:ActorContext){return this.profiles.metadata(actor);}
 @Get('employees/form-options') @AuthenticatedOnly() options(@CurrentActor() actor:ActorContext,@Query('asOf') asOf?:string){return this.people.employeeFormOptions(actor,asOf?parseSnapshotTime(asOf):undefined);}
 @Patch('employees/:id/profile') @RequirePermissions('employees.update') update(@CurrentActor() actor:ActorContext,@Param('id',new ParseUUIDPipe({version:'4'})) id:string,@Body() input:EmployeeProfileInput){return this.profiles.update(actor,id,input);}
 @Get('me/profile') @AuthenticatedOnly() self(@CurrentActor() actor:ActorContext){return this.people.selfProfile(actor);}
 @Get('me/profile/download') @AuthenticatedOnly() @Header('Content-Disposition','attachment; filename="my-profile.json"') @Header('Content-Type','application/json')
 async download(@CurrentActor() actor:ActorContext){const result=await this.people.selfProfile(actor);if(!result.linked||!result.profile)throw new ConflictException('Account is not linked to an employee');await this.prisma.auditLog.create({data:{tenantId:actor.tenantId,actorUserId:actor.userId,action:'employee.profile.export',resourceType:'employee',resourceId:result.profile.id,summary:JSON.stringify({profileVersion:result.profile.profileVersion})}});return result;}
}
