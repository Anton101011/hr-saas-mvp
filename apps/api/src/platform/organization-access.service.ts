import { ForbiddenException } from '@nestjs/common';
import type { Prisma } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { allowedOrganizationIds } from './organization-policy';
import { OrgChartData, OrgChartOptions, projectOrgChart } from './org-chart-policy';

type Unit = { id: string; parentId: string | null };
export function requireOrganizationPermission(actor: ActorContext, action = 'organization.read') {
  if (!actor.roles.some(role => role.permissionCodes.includes(action) && (role.dataScope === 'TENANT' || (['ORG_SUBTREE','SELECTED_ORGS'].includes(role.dataScope) && role.orgUnitIds?.length > 0)))) throw new ForbiddenException(`Tenant-wide ${action} or explicit organization scope required`);
}
export function organizationReadScope(actor: ActorContext, units: Unit[]) {
  requireOrganizationPermission(actor);
  return allowedOrganizationIds(actor, 'organization.read', units);
}
export function tenantOrganizationRead(actor: ActorContext) {
  return actor.roles.some(role => role.permissionCodes.includes('organization.read') && role.dataScope === 'TENANT');
}
function descendants(units: Unit[], root: string) {
  const ids = new Set([root]);
  let changed = true;
  while (changed) { changed = false; for (const unit of units) if (unit.parentId && ids.has(unit.parentId) && !ids.has(unit.id)) { ids.add(unit.id); changed = true; } }
  return ids;
}
export function projectScopedOrgChart(actor: ActorContext, data: OrgChartData, options: OrgChartOptions) {
  const allowed = organizationReadScope(actor, data.orgs);
  if (options.rootId && !allowed.has(options.rootId)) throw new ForbiddenException('Organization root is outside your scope');
  if (tenantOrganizationRead(actor)) return projectOrgChart(data, options);
  const selected = options.rootId ? new Set([...descendants(data.orgs, options.rootId)].filter(id => allowed.has(id))) : allowed;
  const positions = data.positions.filter(p => selected.has(p.orgUnitId));
  const positionIds = new Set(positions.map(p => p.positionId));
  const filtered = {...data, positions, staffing:data.staffing.filter(s=>positionIds.has(s.positionId)),
    orgCapacities:data.orgCapacities.filter(c=>selected.has(c.orgUnitId)&&[...descendants(data.orgs,c.orgUnitId)].every(id=>selected.has(id)))};
  const scopeRoots = data.orgs.filter(o=>selected.has(o.id)&&(!o.parentId||!selected.has(o.parentId)));
  const projections = scopeRoots.map(root=>projectOrgChart(filtered,{...options,rootId:root.id}));
  const projectedIds = new Set(projections.flatMap(p=>p.nodes.map(n=>n.id)));
  const result = projectOrgChart(filtered,{...options,maxDepartmentDepth:undefined});
  result.nodes = result.nodes.filter(n=>projectedIds.has(n.id));
  const visible = new Set(selected), byId = new Map(data.orgs.map(o=>[o.id,o]));
  for (const id of selected) {
    let parent = byId.get(id)?.parentId; const seen = new Set([id]);
    while (parent && !seen.has(parent) && byId.has(parent)) { seen.add(parent); visible.add(parent); parent=byId.get(parent)?.parentId; }
  }
  // Aggregate a forest of only authorized units, so overlapping roots and people are counted once.
  const forest = {...filtered,orgs:data.orgs.filter(o=>selected.has(o.id)).map(o=>({...o,parentId:o.parentId&&selected.has(o.parentId)?o.parentId:null}))};
  const summary = projectOrgChart(forest,{...options,rootId:undefined,maxDepartmentDepth:undefined}).summary;
  return {...result,summary,warnings:[],nodes:result.nodes.filter(n=>visible.has(n.id)).map(n=>selected.has(n.id)?{...n,hasChildren:data.orgs.some(o=>o.parentId===n.id&&visible.has(o.id))}:{...n,contextOnly:true,costCenterId:null,costCenterCode:null,costCenterName:null,approvedHc:null,onPostCount:null,occupiedHc:null,reservedHc:null,pendingHc:null,overHc:null,budgetOverHc:null,gradeSummary:[],ungradedPositionCount:null,hasChildren:data.orgs.some(o=>o.parentId===n.id&&visible.has(o.id))})};
}

/** The snapshot and its authorization graph are evaluated at the same asOf/knownAt. */
export function projectScopedOrganizationSnapshot<T extends {units:any[];positions:any[];migrationIssues:any[];pendingRequestHc:unknown}>(actor:ActorContext, snapshot:T):T {
  const allowed=organizationReadScope(actor,snapshot.units);
  if(tenantOrganizationRead(actor)) return snapshot;
  const visible=new Set(allowed), byId=new Map(snapshot.units.map(u=>[u.id,u]));
  for(const id of allowed) {let parent=byId.get(id)?.parentId;const seen=new Set([id]);while(parent&&!seen.has(parent)&&byId.has(parent)){seen.add(parent);visible.add(parent);parent=byId.get(parent)?.parentId;}}
  const positions=snapshot.positions.filter(p=>allowed.has(p.orgUnitId));
  const positionIds=new Set(positions.map(p=>p.id));
  const units=snapshot.units.filter(u=>visible.has(u.id)).map(u=>{
    if(!allowed.has(u.id)) return {id:u.id,code:u.code,name:u.name,type:u.type,parentId:u.parentId,active:u.active,level:u.level,validFrom:null,validTo:null,versionId:null,revision:null,legalEntityId:null,operatingUnitId:null,legalEntity:null,operatingUnit:null,costCenterId:null,costCenter:null,contextOnly:true,directCount:null,subtreeCount:null,activeCount:null,suspendedCount:null,pendingExitCount:null,leadership:[],capacity:{direct:null,subtree:null}};
    const ids=descendants(snapshot.units,u.id), complete=[...ids].every(id=>allowed.has(id));
    const subtreeCount=snapshot.units.filter(v=>ids.has(v.id)&&allowed.has(v.id)).reduce((n,v)=>n+(v.directCount??0),0);
    return {...u,contextOnly:false,subtreeCount,leadership:u.leadership.filter((l:any)=>positionIds.has(l.positionId)),capacity:{direct:u.capacity.direct,subtree:complete?u.capacity.subtree:null}};
  });
  return {...snapshot,units,positions:positions.map(p=>({...p,reporting:p.reporting.filter((r:any)=>positionIds.has(r.sourcePositionId)&&positionIds.has(r.targetPositionId))})),migrationIssues:[],pendingRequestHc:null};
}

export function tenantOrganizationAction(actor: ActorContext, action: string) {
  return actor.roles.some(role => role.permissionCodes.includes(action) && role.dataScope === 'TENANT');
}
type WriteTargets = { at: Date; knownAt?: Date; until?: Date | null; orgUnitIds?: string[]; positionIds?: string[]; employeeIds?: string[]; descendants?: boolean; includeLeadership?: boolean; includePositionReferences?: boolean; creatingChild?: boolean; extraUnits?: {orgUnitId:string;parentOrgUnitId:string|null;validFrom:Date;validTo:Date|null}[]; move?: {orgUnitId:string;parentOrgUnitId:string|null} };
/** One action-bearing role must cover both sides throughout the affected interval. */
export async function assertOrganizationWriteScope(tx: Prisma.TransactionClient, actor: ActorContext, action: string, targets: WriteTargets) {
  requireOrganizationPermission(actor, action);
  if (tenantOrganizationAction(actor, action)) return;
  const [orgs, positions, assignments, leadership, reporting, overrides] = await Promise.all([
    tx.orgUnitVersion.findMany({where:{tenantId:actor.tenantId,...(targets.knownAt?{recordedFrom:{lte:targets.knownAt},OR:[{recordedTo:null},{recordedTo:{gt:targets.knownAt}}]}:{recordedTo:null})}}),
    tx.positionVersion.findMany({where:{tenantId:actor.tenantId}}),
    targets.employeeIds?.length ? tx.employmentAssignment.findMany({where:{tenantId:actor.tenantId,employeeId:{in:targets.employeeIds},cancelledAt:null}}) : [] as Prisma.EmploymentAssignmentGetPayload<object>[],
    (targets.includeLeadership||targets.includePositionReferences) ? tx.orgLeadershipBinding.findMany({where:{tenantId:actor.tenantId,cancelledAt:null}}) : [] as Prisma.OrgLeadershipBindingGetPayload<object>[],
    targets.includePositionReferences ? tx.positionReportingRelation.findMany({where:{tenantId:actor.tenantId,cancelledAt:null}}) : [] as Prisma.PositionReportingRelationGetPayload<object>[],
    targets.includePositionReferences ? tx.assignmentReportingOverride.findMany({where:{tenantId:actor.tenantId,cancelledAt:null},include:{sourceAssignment:{select:{positionId:true}}}}) : [],
  ]);
  const timeline=[...orgs,...(targets.extraUnits??[])];
  const boundaries=new Set([targets.at.getTime()]);
  const end=targets.until?.getTime()??Infinity;
  for(const row of [...timeline,...positions,...assignments,...leadership,...reporting,...overrides]) for(const date of [row.validFrom,row.validTo]) if(date && date>=targets.at && date.getTime()<end) boundaries.add(date.getTime());
  let candidates=actor.roles.filter(role=>role.permissionCodes.includes(action)&&['ORG_SUBTREE','SELECTED_ORGS'].includes(role.dataScope)&&(!targets.creatingChild||role.dataScope==='ORG_SUBTREE'));
  for(const time of [...boundaries].sort((a,b)=>a-b)) {
    const effective=(row:{validFrom:Date;validTo:Date|null})=>row.validFrom.getTime()<=time&&(!row.validTo||row.validTo.getTime()>time);
    const units=timeline.filter(effective).map(o=>({id:o.orgUnitId,parentId:o.parentOrgUnitId}));
    const required=new Set(targets.orgUnitIds??[]);
    const activePositions=positions.filter(effective);
    for(const id of targets.positionIds??[]) {
      const position=activePositions.find(p=>p.positionId===id&&p.active);
      if(!position) throw new ForbiddenException('Referenced position is outside the effective organization scope');
      required.add(position.orgUnitId);
    }
    for(const id of targets.employeeIds??[]) {
      const staff=assignments.filter(a=>a.employeeId===id&&effective(a));
      if(!staff.length) throw new ForbiddenException('Member has no effective authorized assignment');
      for(const assignment of staff) {
        const position=activePositions.find(p=>p.positionId===assignment.positionId&&p.active);
        if(!position) throw new ForbiddenException('Member assignment is outside the effective organization scope');
        required.add(position.orgUnitId);
      }
    }
    if(targets.descendants) for(const id of [...required]) for(const child of descendants(units,id)) required.add(child);
    for(const binding of leadership.filter(binding=>effective(binding)&&required.has(binding.orgUnitId))) {
      const position=activePositions.find(p=>p.positionId===binding.positionId&&p.active);
      if(!position) throw new ForbiddenException('Leadership anchor has no effective authorized position');
      required.add(position.orgUnitId);
    }
    if(targets.includePositionReferences) {
      const affected=new Set([...(targets.positionIds??[]),...(targets.descendants?activePositions.filter(p=>required.has(p.orgUnitId)).map(p=>p.positionId):[])]);
      for(const binding of leadership.filter(binding=>effective(binding)&&affected.has(binding.positionId))) required.add(binding.orgUnitId);
      const links=[...reporting,...overrides.map(row=>({...row,sourcePositionId:row.sourceAssignment.positionId}))];
      for(const link of links.filter(link=>effective(link)&&(affected.has(link.sourcePositionId)||affected.has(link.targetPositionId)))) for(const id of [link.sourcePositionId,link.targetPositionId]) {
        const position=activePositions.find(p=>p.positionId===id&&p.active);
        if(!position) throw new ForbiddenException('Reporting reference has no effective authorized position');
        required.add(position.orgUnitId);
      }
    }
    const after=targets.move?units.map(u=>u.id===targets.move!.orgUnitId?{...u,parentId:targets.move!.parentOrgUnitId}:u):units;
    if(targets.move) {
      if(!targets.move.parentOrgUnitId) throw new ForbiddenException('Scoped changes cannot create a tenant root');
      required.add(targets.move.parentOrgUnitId);
      for(const child of descendants(after,targets.move.orgUnitId)) required.add(child);
    }
    candidates=candidates.filter(role=>[units,after].every(graph=>{
      const allowed=allowedOrganizationIds({...actor,roles:[role]},action,graph);
      return [...required].every(id=>allowed.has(id));
    }));
    if(!candidates.length) throw new ForbiddenException('One role must authorize every source, target and descendant for the complete effective period');
  }
}
