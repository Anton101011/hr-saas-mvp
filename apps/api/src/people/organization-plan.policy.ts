import { BadRequestException } from '@nestjs/common';
import { OrgUnitType } from '@northstar/database';
import { isUUID } from 'class-validator';
import { randomUUID } from 'node:crypto';
export const planOperationKinds = ['ORG_CREATE','ORG_UPDATE','POSITION_CREATE','POSITION_UPDATE','POSITION_CAPACITY','ORG_CAPACITY'] as const;
export type PlanOperation = { kind: typeof planOperationKinds[number]; resourceId: string; clientKey?: string; payload: Record<string, unknown> };
const fields: Record<string,string[]> = {
  ORG_CREATE:['code','name','type','parentOrgUnitId','active','legalEntityId','operatingUnitId'], ORG_UPDATE:['name','type','parentOrgUnitId','active','legalEntityId','operatingUnitId'],
  POSITION_CREATE:['code','title','orgUnitId','jobId','gradeId','active','allowMultipleHolders','approvedHc','approvedFte'],
  POSITION_UPDATE:['title','orgUnitId','jobId','gradeId','active','allowMultipleHolders'], POSITION_CAPACITY:['approvedHc','approvedFte'], ORG_CAPACITY:['scope','approvedHc','approvedFte'],
};
export function normalizePlanOperations(input: unknown, existing: PlanOperation[] = []): PlanOperation[] {
  if (!Array.isArray(input) || input.length > 100) throw new BadRequestException('A plan accepts at most 100 operations');
  const keys = new Map<string,string>();
  const operations: PlanOperation[] = input.map(value => {
    if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key=>!['kind','resourceId','clientKey','payload'].includes(key)) || !planOperationKinds.includes(value.kind)) throw new BadRequestException('Unknown plan operation');
    const creating = value.kind.endsWith('_CREATE');
    if (value.clientKey !== undefined && (!creating || typeof value.clientKey !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]{0,39}$/.test(value.clientKey) || keys.has(value.clientKey))) throw new BadRequestException('Create clientKey must be unique text up to 40 characters');
    if (creating && value.resourceId && !existing.some(old=>old.kind===value.kind && old.resourceId===value.resourceId)) throw new BadRequestException('Create resource IDs are assigned by the server');
    const resourceId = creating ? value.resourceId || randomUUID() : value.resourceId;
    if (value.clientKey) keys.set(value.clientKey,resourceId);
    const payload=value.payload;
    if (!payload || typeof payload!=='object' || Array.isArray(payload) || !Object.keys(payload).length || Object.keys(payload).some(key=>!fields[value.kind].includes(key))) throw new BadRequestException('Unknown or empty operation payload');
    return {kind:value.kind,resourceId,...(value.clientKey?{clientKey:value.clientKey}:{}),payload:{...payload}};
  });
  const resolve=(value:unknown)=>typeof value==='string'&&value.startsWith('$')?keys.get(value.slice(1))??value:value;
  const seen=new Set<string>();
  for(const operation of operations) {
    operation.resourceId=resolve(operation.resourceId) as string;
    if(!isUUID(operation.resourceId??'','4')) throw new BadRequestException('Operation resourceId must be a UUID or resolved create reference');
    const p=operation.payload,creating=operation.kind.endsWith('_CREATE');
    for(const key of ['orgUnitId','parentOrgUnitId','jobId','gradeId']) if(p[key]!==undefined&&p[key]!==null) {p[key]=resolve(p[key]);if(typeof p[key]!=='string'||!isUUID(p[key] as string,'4')) throw new BadRequestException(`${key} must be a UUID, null or known create reference`);}
    for(const key of ['legalEntityId','operatingUnitId']) if(p[key]!==undefined&&p[key]!==null&&(typeof p[key]!=='string'||!isUUID(p[key] as string,'4'))) throw new BadRequestException(`${key} must be an existing identity UUID or null`);
    for(const key of ['code','name','title']) if(p[key]!==undefined&&(typeof p[key]!=='string'||!(p[key] as string).trim()||(p[key] as string).length>(key==='code'?40:120))) throw new BadRequestException(`${key} must be nonempty text within its length limit`);
    for(const key of ['active','allowMultipleHolders']) if(p[key]!==undefined&&typeof p[key]!=='boolean') throw new BadRequestException(`${key} must be boolean`);
    if(p.type!==undefined&&!Object.values(OrgUnitType).includes(p.type as OrgUnitType)) throw new BadRequestException('Unknown organization type');
    if(creating&&(!p.code||(operation.kind==='ORG_CREATE'?(!p.name||!p.type):(!p.title||!p.orgUnitId)))) throw new BadRequestException('Create operation is missing its code, name/type or title/organization');
    if((operation.kind==='POSITION_CREATE'||operation.kind==='POSITION_CAPACITY'||operation.kind==='ORG_CAPACITY')&&(!Number.isInteger(p.approvedHc)||Number(p.approvedHc)<0||Number(p.approvedHc)>10000||typeof p.approvedFte!=='number'||!Number.isFinite(p.approvedFte)||p.approvedFte<0||p.approvedFte>10000||Math.abs(p.approvedFte*1000-Math.round(p.approvedFte*1000))>0.000001)) throw new BadRequestException('Capacity requires nonnegative HC and FTE together, with up to three FTE decimal places');
    if(operation.kind==='ORG_CAPACITY'&&!['DIRECT','SUBTREE'].includes(String(p.scope))) throw new BadRequestException('Organization capacity requires DIRECT or SUBTREE scope');
    if((operation.kind==='POSITION_UPDATE'&&p.orgUnitId===null)) throw new BadRequestException('Position organization cannot be null');
    const category=operation.kind.startsWith('ORG_')&&operation.kind!=='ORG_CAPACITY'?'ORG':operation.kind.startsWith('POSITION_')&&operation.kind!=='POSITION_CAPACITY'?'POSITION':operation.kind;
    const identity=`${category}:${operation.resourceId}:${operation.kind==='ORG_CAPACITY'?p.scope:''}`;
    if(seen.has(identity)) throw new BadRequestException('Use one definition/capacity operation per resource and scope');seen.add(identity);
  }
  return operations;
}
