import { OrganizationHcEvent, organizationPendingHc } from './organization-pending-hc';
export type OrgChartCapacityMode = 'ORG_APPROVED_SUBTREE' | 'POSITION_ROLLUP';
type ChartOrg = {id:string;parentId:string|null;name:string;code:string;orgType:string;costCenterId?:string|null;costCenterCode?:string|null;costCenterName?:string|null};
export type OrgChartData = {
  orgs:ChartOrg[];
  positions:{positionId:string;orgUnitId:string;code:string;title:string;gradeId:string|null;grade:{code:string;name:string;rank:number}|null}[];
  reservations?:{positionId:string;reservedHc:number}[];
  events?:OrganizationHcEvent[];
  positionCapacities:{positionId:string;approvedHc:number}[];
  orgCapacities:{orgUnitId:string;scope:string;approvedHc:number}[];
  assignments:{employeeId:string;positionId:string;kind:string;hcUnits:number}[];
  statuses:{employeeId:string;status:string}[];
};
export type OrgChartOptions = {rootId?:string;capacityMode:OrgChartCapacityMode;maxDepartmentDepth?:number;asOf:Date};
const containers=new Set(['GROUP','COMPANY','BUSINESS_UNIT','BUSINESS_DIVISION']);
const labels:Record<string,string>={GROUP:'集团',COMPANY:'公司',BUSINESS_UNIT:'BU',BUSINESS_DIVISION:'事业部',TEAM:'团队',OTHER:'其他组织'};
const departmentLabel=(depth:number)=>`${['','一级','二级','三级','四级','五级','六级','七级','八级','九级','十级'][depth]??`第${depth}级`}部门`;

/** Inputs are tenant-scoped, effective rows from one transaction timestamp. */
export function projectOrgChart(data:OrgChartData,options:OrgChartOptions) {
  const orgMap=new Map(data.orgs.map(o=>[o.id,o]));
  const children=new Map<string,ChartOrg[]>();
  for(const org of data.orgs) if(org.parentId) children.set(org.parentId,[...(children.get(org.parentId)??[]),org]);
  const warnings=new Set<string>();
  type Hierarchy={treeDepth:number;band:number|null;hasDepartmentOrTeam:boolean};
  const hierarchy=new Map<string,Hierarchy>(), visiting=new Set<string>();
  const derive=(org:ChartOrg):Hierarchy=>{
    const cached=hierarchy.get(org.id); if(cached) return cached;
    if(visiting.has(org.id)) throw new Error('Organization cycle in effective chart');
    visiting.add(org.id);
    const parent=org.parentId?orgMap.get(org.parentId):undefined;
    const inherited=parent?derive(parent):{treeDepth:0,band:org.parentId?null:0,hasDepartmentOrTeam:false};
    if(org.parentId&&!parent) warnings.add(`组织 ${org.code} 缺少有效祖先，层级待确认`);
    if(containers.has(org.orgType)&&inherited.hasDepartmentOrTeam) warnings.add(`业务容器 ${org.code} 位于部门或团队之下，按该容器重新计算部门级次`);
    const band=inherited.band===null?null:containers.has(org.orgType)?0:inherited.band+(org.orgType==='DEPARTMENT'?1:0);
    const value={treeDepth:inherited.treeDepth+1,band,hasDepartmentOrTeam:inherited.hasDepartmentOrTeam||org.orgType==='DEPARTMENT'||org.orgType==='TEAM'};
    hierarchy.set(org.id,value); visiting.delete(org.id); return value;
  };
  for(const org of data.orgs) derive(org);
  const descendants=(root:string)=>{
    const ids=new Set<string>(), pending=[root];
    while(pending.length) {const id=pending.pop()!;ids.add(id);for(const child of children.get(id)??[]) pending.push(child.id);}
    return ids;
  };
  const roots=options.rootId?[orgMap.get(options.rootId)!]:data.orgs.filter(o=>!o.parentId||!orgMap.has(o.parentId));
  if(roots.some(o=>!o)) throw new Error('Organization root not found');
  const scope=new Set<string>(); for(const root of roots) for(const id of descendants(root.id)) scope.add(id);
  const states=new Map(data.statuses.map(s=>[s.employeeId,s.status]));
  const positions=new Map(data.positions.map(p=>[p.positionId,p]));
  const capacities=new Map(data.positionCapacities.map(c=>[c.positionId,c.approvedHc]));
  const approvedOrg=new Map(data.orgCapacities.filter(c=>c.scope==='SUBTREE').map(c=>[c.orgUnitId,c.approvedHc]));
  const {pending}=organizationPendingHc(data.events??[],options.asOf);
  const metrics=(ids:Set<string>,orgRoots:ChartOrg[])=>{
    const selected=[...positions.values()].filter(p=>ids.has(p.orgUnitId));
    const selectedIds=new Set(selected.map(p=>p.positionId));
    const staff=data.assignments.filter(a=>selectedIds.has(a.positionId));
    const onPostCount=new Set(staff.filter(a=>a.kind==='PRIMARY'&&['ACTIVE','PENDING_EXIT'].includes(states.get(a.employeeId)??'')).map(a=>a.employeeId)).size;
    const occupiedHc=staff.filter(a=>['ACTIVE','SUSPENDED','PENDING_EXIT'].includes(states.get(a.employeeId)??'')).reduce((sum,a)=>sum+a.hcUnits,0);
    const values=options.capacityMode==='POSITION_ROLLUP'?selected.map(p=>capacities.get(p.positionId)):orgRoots.map(o=>approvedOrg.get(o.id));
    const approvedHc=values.some(v=>v===undefined)?null:values.reduce<number>((sum,v)=>sum+v!,0);
    const reservedHc=(data.reservations??[]).filter(r=>selectedIds.has(r.positionId)).reduce((sum,r)=>sum+r.reservedHc,0);
    const pendingHc=selected.reduce((sum,p)=>sum+(pending.get(p.positionId)??0),0);
    return {approvedHc,onPostCount,occupiedHc,reservedHc,pendingHc,
      overHc:approvedHc===null?null:Math.max(occupiedHc-approvedHc,0),
      budgetOverHc:approvedHc===null?null:Math.max(occupiedHc+reservedHc+pendingHc-approvedHc,0)};
  };
  const grades=(ids:Set<string>)=>{
    const selected=[...positions.values()].filter(p=>ids.has(p.orgUnitId));
    const groups=new Map<string,{gradeId:string;code:string;name:string;rank:number;positionCount:number}>();
    for(const p of selected) if(p.gradeId&&p.grade) {
      const group=groups.get(p.gradeId);
      if(group) group.positionCount++; else groups.set(p.gradeId,{gradeId:p.gradeId,...p.grade,positionCount:1});
    }
    return {gradeSummary:[...groups.values()].sort((a,b)=>a.rank-b.rank||a.code.localeCompare(b.code)),ungradedPositionCount:selected.filter(p=>!p.gradeId).length};
  };
  const visible=new Set<string>(), context=new Set<string>();
  const include=(org:ChartOrg,selectedRoot=false)=>{
    const band=hierarchy.get(org.id)!.band;
    const exceeds=options.maxDepartmentDepth!==undefined&&(band===null||band>options.maxDepartmentDepth);
    if(exceeds&&!selectedRoot) return;
    visible.add(org.id);
    if(exceeds) {warnings.add(band===null?'所选范围根的部门级次未知，限制展开时仅保留范围根与祖先路径':'所选范围根的部门级次高于展开上限，仅保留范围根与祖先路径');return;}
    for(const child of children.get(org.id)??[]) include(child);
  };
  for(const root of roots) include(root,true);
  if(options.rootId) {
    let parent=orgMap.get(options.rootId)!.parentId;
    while(parent&&orgMap.has(parent)) {visible.add(parent);context.add(parent);parent=orgMap.get(parent)!.parentId;}
  }
  const nodes=data.orgs.filter(o=>visible.has(o.id)).map(org=>{
    const h=hierarchy.get(org.id)!;
    return {...org,treeDepth:h.treeDepth,departmentDepth:org.orgType==='DEPARTMENT'?h.band:null,departmentBandDepth:h.band,
      hierarchyLabel:h.band===null?'待确认':org.orgType==='DEPARTMENT'?departmentLabel(h.band):labels[org.orgType]??'其他组织',
      ...(context.has(org.id)?{approvedHc:null,onPostCount:null,occupiedHc:null,reservedHc:null,pendingHc:null,overHc:null,budgetOverHc:null}:metrics(descendants(org.id),[org])),
      ...(context.has(org.id)?{gradeSummary:[],ungradedPositionCount:null}:grades(descendants(org.id))),
      hasChildren:!!children.get(org.id)?.length,contextOnly:context.has(org.id)};
  });
  const positionRows=[...positions.values()].filter(p=>scope.has(p.orgUnitId)).map(p=>{
    const staff=data.assignments.filter(a=>a.positionId===p.positionId);
    const onPostCount=new Set(staff.filter(a=>a.kind==='PRIMARY'&&['ACTIVE','PENDING_EXIT'].includes(states.get(a.employeeId)??'')).map(a=>a.employeeId)).size;
    const occupiedHc=staff.filter(a=>['ACTIVE','SUSPENDED','PENDING_EXIT'].includes(states.get(a.employeeId)??'')).reduce((sum,a)=>sum+a.hcUnits,0);
    const approvedHc=capacities.get(p.positionId)??null;
    const reservedHc=(data.reservations??[]).filter(r=>r.positionId===p.positionId).reduce((sum,r)=>sum+r.reservedHc,0);
    const pendingHc=pending.get(p.positionId)??0;
    return {id:p.positionId,orgUnitId:p.orgUnitId,code:p.code,title:p.title,gradeId:p.gradeId??null,gradeCode:p.grade?.code??null,gradeName:p.grade?.name??null,gradeRank:p.grade?.rank??null,
      approvedHc,onPostCount,occupiedHc,reservedHc,pendingHc,overHc:approvedHc===null?null:Math.max(occupiedHc-approvedHc,0),budgetOverHc:approvedHc===null?null:Math.max(occupiedHc+reservedHc+pendingHc-approvedHc,0)};
  });
  return {nodes,positions:positionRows,warnings:[...warnings],summary:metrics(scope,roots)};
}
