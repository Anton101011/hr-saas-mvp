import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {createRequire} from 'node:module';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist');
const require=createRequire(path.join(build,'test-entry.js'));
require('reflect-metadata');
const {OrgChartService}=require(path.join(build,'people/org-chart.service.js'));
const actor=(scope,roots=['a'])=>({tenantId:'tenant',orgUnitId:null,roles:[{dataScope:scope,orgUnitIds:roots,permissionCodes:['organization.read']},{dataScope:'TENANT',orgUnitIds:[],permissionCodes:['employees.read']}]});
function fixture(){
 const orgs=[['company',null],['a','company'],['child','a'],['b','company'],['other',null]].map(([id,parent])=>({orgUnitId:id,parentOrgUnitId:parent,type:'DEPARTMENT',name:id,costCenterId:'sensitive-'+id,costCenter:{code:'SECRET-CC',name:'Confidential budget'},orgUnit:{code:id}}));
 const positions=['a','child','b','other'].map(id=>({positionId:'p-'+id,orgUnitId:id,title:id,gradeId:null,grade:null,position:{code:id}}));
 const tx={orgUnitVersion:{aggregate:async()=>({_min:{validFrom:null}}),findMany:async()=>orgs},positionVersion:{findMany:async()=>positions},positionCapacity:{findMany:async()=>positions.map(p=>({positionId:p.positionId,approvedHc:1}))},orgCapacity:{findMany:async()=>orgs.map(o=>({orgUnitId:o.orgUnitId,scope:'SUBTREE',approvedHc:10}))},employmentAssignment:{findMany:async()=>positions.map(p=>({positionId:p.positionId,employeeId:'same-person',kind:'PRIMARY',hcUnits:1}))},employeeStatusPeriod:{findMany:async()=>[{employeeId:'same-person',status:'ACTIVE'}]},positionReservation:{findMany:async()=>[]},organizationEvent:{findMany:async()=>[]}};
 return new OrgChartService({$transaction:async f=>f(tx)});
}
test('ORG_SUBTREE read excludes siblings and redacts all ancestor metrics and grades',async()=>{
 const r=await fixture().chart(actor('ORG_SUBTREE'),{capacityMode:'POSITION_ROLLUP'});
 assert.deepEqual(r.positions.map(p=>p.orgUnitId),['a','child']);
 assert.deepEqual(r.nodes.map(n=>n.id),['company','a','child']);
 const c=r.nodes[0];assert.equal(c.contextOnly,true);assert.equal(c.approvedHc,null);assert.equal(c.onPostCount,null);assert.deepEqual(c.gradeSummary,[]);assert.equal(c.ungradedPositionCount,null);assert.equal(c.costCenterId,null);assert.equal(c.costCenterCode,null);assert.equal(c.costCenterName,null);
 assert.equal(r.summary.occupiedHc,2);assert.equal(r.summary.onPostCount,1);
});
test('SELECTED_ORGS read never expands descendants; multiple roots deduplicate employee summary',async()=>{
 const r=await fixture().chart(actor('SELECTED_ORGS',['a','b']),{capacityMode:'POSITION_ROLLUP'});
 assert.deepEqual(r.positions.map(p=>p.orgUnitId),['a','b']);assert.equal(r.summary.occupiedHc,2);assert.equal(r.summary.onPostCount,1);
});
test('TENANT read retains full forest',async()=>{assert.equal((await fixture().chart(actor('TENANT'))).positions.length,4);});
const {projectScopedOrganizationSnapshot}=require(path.join(build,'platform/organization-access.service.js'));
const {OrganizationCatalogService}=require(path.join(build,'people/organization-catalog.service.js'));
const {PermissionGuard}=require(path.join(build,'auth/permission.guard.js'));
test('scoped snapshot strips outside rows, external reporting and cross-boundary leader references',()=>{
 const units=[['company',null],['a','company'],['child','a'],['b','company']].map(([id,parentId])=>({id,parentId,code:id,name:id,type:'DEPARTMENT',directCount:1,subtreeCount:90,leadership:[{positionId:'pb',holders:[{fullName:'SECRET'}]}],capacity:{direct:{approvedHc:1},subtree:{approvedHc:100}}}));
 const r=projectScopedOrganizationSnapshot(actor('SELECTED_ORGS'),{units,positions:[{id:'pa',orgUnitId:'a',reporting:[{sourcePositionId:'pa',targetPositionId:'pb'}]},{id:'pb',orgUnitId:'b',reporting:[]}],migrationIssues:[{details:'SECRET'}],pendingRequestHc:99});
 assert.deepEqual(r.units.map(u=>u.id),['company','a']);assert.equal(r.units[0].subtreeCount,null);assert.equal(r.units[1].subtreeCount,1);assert.equal(r.units[1].capacity.subtree,null);assert.deepEqual(r.units[1].leadership,[]);assert.deepEqual(r.positions[0].reporting,[]);assert.deepEqual(r.migrationIssues,[]);assert.equal(r.pendingRequestHc,null);
});
test('scoped catalog exposes global dictionaries while withholding virtual organizations',async()=>{
 const p=Object.fromEntries(['jobFamily','jobCategory','careerSequence','grade','jobDescription','virtualOrg','salaryBand'].map(k=>[k,{findMany:async()=>[{id:k}]}]));
 const r=await new OrganizationCatalogService(p,{}).catalog(actor('ORG_SUBTREE'));
 assert.equal(r.grades.length,1);assert.deepEqual(r.virtualOrgs,[]);
});
test('guard allows individually scoped read handlers and keeps unprojected handlers tenant-only',()=>{
 const guard=new PermissionGuard({getAllAndOverride:key=>key==='northstar:required-permissions'?['organization.read']:undefined});
 const ctx=(name,handler)=>({getClass:()=>({name}),getHandler:()=>({name:handler}),switchToHttp:()=>({getRequest:()=>({actor:{...actor('ORG_SUBTREE'),permissionCodes:['organization.read']}})})});
 assert.equal(guard.canActivate(ctx('OrgChartController','chart')),true);
 assert.throws(()=>guard.canActivate(ctx('PositionLedgerController','positionVersions')),e=>e.getStatus()===403);
});
test('depth cutoff preserves scoped roots and ancestors while keeping complete scoped positions',async()=>{
 const r=await fixture().chart(actor('ORG_SUBTREE'),{capacityMode:'POSITION_ROLLUP',maxDepartmentDepth:1});
 assert.deepEqual(r.nodes.map(n=>n.id),['company','a']);assert.deepEqual(r.positions.map(p=>p.orgUnitId),['a','child']);assert.equal(r.summary.occupiedHc,2);
});
test('scoped leader reads validate the same asOf graph and withhold foreign position anchors',async()=>{
 const at=new Date('2026-04-01T00:00:00Z');const calls=[];
 const tx={orgUnitVersion:{findMany:async args=>{calls.push(args);return [{orgUnitId:'a',parentOrgUnitId:null},{orgUnitId:'b',parentOrgUnitId:null}];}},positionVersion:{findMany:async args=>{calls.push(args);return [{positionId:'pa',orgUnitId:'a'}];}},orgLeadershipBinding:{findMany:async()=>[{positionId:'pb'},{positionId:'pa',selection:'PRIMARY_HOLDER'}]},employmentAssignment:{findMany:async()=>[]},employeeStatusPeriod:{findMany:async()=>[]}};
 const service=new OrganizationCatalogService({$transaction:async f=>f(tx)},{});
 assert.equal((await service.leaders(actor('ORG_SUBTREE'),'a',at)).length,1);
 assert.ok(calls.every(c=>c.where.tenantId==='tenant'&&c.where.validFrom.lte===at));
 await assert.rejects(service.leaders(actor('ORG_SUBTREE'),'b',at),e=>e.getStatus()===403);
});
const {projectScopedOrgChart}=require(path.join(build,'platform/organization-access.service.js'));
const smallData=(parent='a')=>({orgs:[{id:'a',parentId:null,name:'A',code:'A',orgType:'COMPANY'},{id:'b',parentId:null,name:'B',code:'B',orgType:'COMPANY'},{id:'child',parentId:parent,name:'C',code:'C',orgType:'TEAM'}],positions:[{positionId:'p',orgUnitId:'child',code:'P',title:'P',gradeId:null,grade:null}],positionCapacities:[{positionId:'p',approvedHc:1}],orgCapacities:[],assignments:[],statuses:[]});
const opts={asOf:new Date('2026-04-01Z'),capacityMode:'POSITION_ROLLUP'};
test('static scope roots resolve against the supplied historical graph, including moved descendants',()=>{
 assert.equal(projectScopedOrgChart(actor('ORG_SUBTREE'),smallData('a'),opts).positions.length,1);
 assert.equal(projectScopedOrgChart(actor('ORG_SUBTREE'),smallData('b'),opts).positions.length,0);
});
test('a denied root is rejected and unrelated permission roots cannot enlarge read scope',()=>{
 const a=actor('SELECTED_ORGS');a.roles.push({dataScope:'ORG_SUBTREE',orgUnitIds:['b'],permissionCodes:['organization.update']});
 assert.throws(()=>projectScopedOrgChart(a,smallData('b'),{...opts,rootId:'b'}),e=>e.getStatus()===403);
 assert.deepEqual(projectScopedOrgChart(a,smallData('b'),opts).nodes.map(n=>n.id),['a']);
});
test('multiple organization trees and overlapping grants share one deduplicated forest summary',()=>{
 const a=actor('ORG_SUBTREE',['a','child','b']);const r=projectScopedOrgChart(a,smallData(),opts);
 assert.deepEqual(r.nodes.map(n=>n.id),['a','b','child']);assert.equal(r.summary.approvedHc,1);assert.equal(r.positions.length,1);
});
const {PeopleService}=require(path.join(build,'people/people.service.js'));
const {OrganizationWorkspaceService}=require(path.join(build,'people/organization-workspace.service.js'));
const {EmploymentService}=require(path.join(build,'people/employment.service.js'));
function bootstrapFixture(){
 const units=[{id:'a',parentId:null,directCount:0,leadership:[],capacity:{direct:null,subtree:null}},{id:'b',parentId:null,directCount:0,leadership:[],capacity:{direct:null,subtree:null}}];
 const versions=units.map(u=>({orgUnitId:u.id,parentOrgUnitId:u.parentId,costCenterId:'c-'+u.id,active:true}));
 const positions=units.map(u=>({id:'p-'+u.id,positionId:'p-'+u.id,orgUnitId:u.id,jobId:'j-'+u.id,costCenterId:null}));
 const tx={orgUnitVersion:{findMany:async()=>versions},positionVersion:{findMany:async()=>positions},position:{findMany:async()=>positions},costCenter:{findMany:async()=>[{id:'c-a'},{id:'c-b'},{id:'unused'}]},job:{findMany:async()=>[{id:'j-a',versions:[{title:'A',active:true,id:'va'}]},{id:'j-b',versions:[{title:'B',active:true,id:'vb'}]}]}};
 const prisma={$transaction:async fn=>fn(tx),...tx};
 const snapshots={read:async()=>({units,positions:positions.map(p=>({...p,reporting:[]})),migrationIssues:[],pendingRequestHc:0})};
 const people=new PeopleService(prisma,{}, {},{snapshot:async(tx,tenant,id)=>positions.find(p=>p.id===id)},{},snapshots,{});
 return {people,costs:new OrganizationWorkspaceService(prisma),jobs:new EmploymentService(prisma,{},{}),units};
}
test('session bootstrap organization, position, cost-center and job lists cannot expose sibling references',async()=>{
 const {people,costs,jobs}=bootstrapFixture(),a=actor('ORG_SUBTREE');
 assert.deepEqual((await people.listOrgUnits(a)).map(u=>u.id),['a']);
 assert.deepEqual((await people.listPositions(a)).map(p=>p.id),['p-a']);
 assert.deepEqual((await costs.listCostCenters(a)).map(c=>c.id),['c-a']);
 assert.deepEqual((await jobs.listJobs(a)).map(j=>j.id),['j-a']);
 await assert.rejects(people.listPositions(a,'b'),e=>e.getStatus()===403);
 await assert.rejects(people.listOrgUnits(a,'b'),e=>e.getStatus()===403);
});
