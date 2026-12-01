import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { PrismaService } from '../prisma.service';
import { requireOrganizationPermission } from '../platform/organization-access.service';

export const profileRead = (actor: ActorContext) => requireOrganizationPermission(actor);
export const profileCanWrite = (actor: ActorContext) => actor.roles.some(role=>role.dataScope==='TENANT'&&role.permissionCodes.includes('organization.update'));
export function profileWrite(actor: ActorContext) {
  if(!profileCanWrite(actor)) throw new ForbiddenException('Tenant-wide organization.update required');
}
export function profileText(value: unknown, label: string, max: number) {
  if(typeof value!=='string'||!value.trim()||value.length>max) throw new BadRequestException(`${label} requires nonempty text up to ${max} characters`);
  return value.trim();
}
export function profileVersion(expected: number, actual: number) {
  if(!Number.isInteger(expected)||expected<1||expected!==actual) throw new ConflictException('Version is stale');
}
export async function profileTransaction<T>(prisma: PrismaService, work: (tx: Prisma.TransactionClient)=>Promise<T>): Promise<T> {
  try {return await prisma.$transaction(work,{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});}
  catch(error) {if(['P2034','P2002','P2025'].includes((error as {code?:string}).code??'')) throw new ConflictException('Concurrent change; reload before retrying');throw error;}
}
export function profileAudit(tx: Prisma.TransactionClient, actor: ActorContext, action: string, id: string, note?: string) {
  return tx.auditLog.create({data:{tenantId:actor.tenantId,actorUserId:actor.userId,action,resourceType:'job_standard',resourceId:id,summary:JSON.stringify({action,...(note?.trim()?{note:profileText(note,'note',500)}:{})})}});
}
