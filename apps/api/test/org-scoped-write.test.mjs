import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {createRequire} from 'node:module';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist');
const require=createRequire(path.join(build,'test-entry.js'));require('reflect-metadata');
const {OrganizationTemporalService}=require(path.join(build,'people/organization-temporal.service.js'));
const role=(scope,roots,permission='organization.update')=>({dataScope:scope,orgUnitIds:roots,permissionCodes:[permission]});
const actor=(roles=[role('ORG_SUBTREE',['a'])])=>({tenantId:'t',userId:'requester',orgUnitId:null,roles});
const at=new Date('2099-01-01Z'),base=new Date('2020-01-01Z');
const v=(id,parent=null,from=base,to=null)=>({id:'v-'+id,tenantId:'t',orgUnitId:id,parentOrgUnitId:parent,active:true,name:id,type:'DEPARTMENT',validFrom:from,validTo:to,recordedTo:null,revision:1,costCenterId:null});
function fixture(){
 const versions=[v('a'),v('child','a'),v('b')],writes=[],events=[];
 let change={id:'change',tenantId:'t',kind:'ORG',payload:{resourceId:'child',name:'After'},effectiveAt:at,reason:'test',requestedById:'requester',status:'DRAFT',version:1};
 const tx={positionReportingRelation:{findMany:async()=>[]},assignmentReportingOverride:{findMany:async()=>[]},orgUnit:{findFirst:async()=>({id:'child'})},orgUnitVersion:{findMany:async()=>versions.filter(v=>!v.recordedTo),findFirst:async({where})=>versions.filter(v=>v.orgUnitId===where.orgUnitId&&!v.recordedTo).at(-1),update:async({where,data})=>Object.assign(versions.find(v=>v.id===where.id),data),create:async({data})=>{const row={id:'new-'+versions.length,recordedTo:null,validTo:null,...data};versions.push(row);return row;}},positionVersion:{findMany:async()=>[]},orgLeadershipBinding:{findMany:async()=>[]},organizationChange:{findFirst:async()=>structuredClone(change),create:async({data})=>{writes.push(data);change={...change,...data};return change;},update:async({data})=>{writes.push(data);change={...change,...data,version:change.version+1};return change;}},auditLog:{create:async()=>{}},organizationEvent:{create:async({data})=>events.push(data)},user:{findMany:async()=>[]},notification:{create:async()=>{},createMany:async()=>{}},costCenter:{findFirst:async()=>null}};
 const service=new OrganizationTemporalService({$transaction:async f=>f(tx)}, {},{assertTimeline:async()=>{}},{},{});
 return {versions,writes,events,tx,service,get change(){return change;}};
}
test('scoped organization metadata draft, submit and independent approve publish atomically',async()=>{
 const f=fixture();await f.service.save(actor(),{kind:'ORG',resourceId:'child',reason:'test',effectiveAt:at.toISOString(),payload:{name:'After'}});
 await f.service.decide(actor(),'change','submit',{expectedVersion:1});
 const result=await f.service.decide({...actor([role('ORG_SUBTREE',['a'],'organization.changes.approve')]),userId:'reviewer'},'change','approve',{expectedVersion:2});
 assert.equal(result.status,'PUBLISHED');assert.equal(f.events.length,1);
});
test('migration target and descendants cannot borrow another role or action scope',async()=>{
 const f=fixture();const target='00000000-0000-4000-8000-000000000001';f.versions[2].orgUnitId=target;const a=actor([role('ORG_SUBTREE',['a']),role('ORG_SUBTREE',[target]),role('TENANT',[],'employees.read')]);
 await assert.rejects(f.service.save(a,{kind:'ORG',resourceId:'child',reason:'test',effectiveAt:at.toISOString(),payload:{parentOrgUnitId:'00000000-0000-4000-8000-000000000001'}}),e=>e.getStatus()===403);assert.equal(f.writes.length,0);
});
test('a scheduled source move outside the grant causes rejection before any draft write',async()=>{
 const f=fixture();f.versions[1].validTo=new Date('2100-01-01Z');f.versions.push(v('child','b',new Date('2100-01-01Z')));
 await assert.rejects(f.service.save(actor(),{kind:'ORG',resourceId:'child',reason:'test',effectiveAt:at.toISOString(),payload:{name:'After'}}),e=>e.getStatus()===403);assert.equal(f.writes.length,0);
});
test('SELECTED_ORGS must cover every affected descendant, including future descendants',async()=>{
 const f=fixture();await assert.rejects(f.service.save(actor([role('SELECTED_ORGS',['a'])]),{kind:'ORG',resourceId:'a',reason:'test',effectiveAt:at.toISOString(),payload:{name:'After'}}),e=>e.getStatus()===403);assert.equal(f.writes.length,0);
});
const {DepartmentManagementService}=require(path.join(build,'people/department-management.service.js'));
test('scoped department creation requires a subtree parent and performs no writes for a tenant root',async()=>{
 const f=fixture();f.tx.orgUnit.findMany=async()=>[{id:'a',code:'A'}];f.tx.costCenter.findMany=async()=>[];
 f.tx.orgUnit.create=async({data})=>{f.writes.push(data);return data;};
 const service=new DepartmentManagementService({$transaction:async fn=>fn(f.tx)},{assertDefinitionRange:async()=>{}});
 const creator=actor([role('ORG_SUBTREE',['a'],'organization.create')]);
 await assert.rejects(service.create(creator,{code:'ROOT',name:'Root',type:'DEPARTMENT',reason:'test'}),e=>e.getStatus()===403);assert.equal(f.writes.length,0);
 // UUID validation uses a real root id for this endpoint.
 const root='00000000-0000-4000-8000-00000000000a';f.versions[0].orgUnitId=root;f.versions[1].parentOrgUnitId=root;f.tx.orgUnit.findMany=async()=>[{id:root,code:'A'}];
 const result=await service.create(actor([role('ORG_SUBTREE',[root],'organization.create')]),{parentId:root,code:'NEW',name:'New',type:'DEPARTMENT',reason:'test'});assert.equal(result.parentId,root);
});
test('mixed authorized and foreign department import is rejected before any row write',async()=>{
 const f=fixture();f.tx.orgUnit.findMany=async()=>[{id:'a',code:'A'},{id:'b',code:'B'}];f.tx.costCenter.findMany=async()=>[];f.tx.orgUnit.create=async({data})=>{f.writes.push(data);return data;};
 const service=new DepartmentManagementService({$transaction:async fn=>fn(f.tx)},{});
 await assert.rejects(service.import(actor([role('ORG_SUBTREE',['a'],'organization.create')]),{reason:'test',rows:[{code:'ONE',name:'One',type:'DEPARTMENT',parentCode:'A'},{code:'TWO',name:'Two',type:'DEPARTMENT',parentCode:'B'}]}),e=>e.getStatus()===403);assert.equal(f.writes.length,0);
});
const {OrganizationCatalogService}=require(path.join(build,'people/organization-catalog.service.js'));
test('scoped leadership binding authorizes both organization and position throughout the binding',async()=>{
 const f=fixture();f.tx.positionVersion.findMany=async()=>[{positionId:'pa',orgUnitId:'a',active:true,validFrom:base,validTo:null},{positionId:'pb',orgUnitId:'b',active:true,validFrom:base,validTo:null}];
 f.tx.orgLeadershipBinding.count=async()=>0;f.tx.orgLeadershipBinding.create=async({data})=>{f.writes.push(data);return data;};
 const service=new OrganizationCatalogService({$transaction:async fn=>fn(f.tx)},{assertDefinitionRange:async()=>{}});
 const input={positionId:'pa',kind:'PRIMARY',selection:'PRIMARY_HOLDER',validFrom:at.toISOString(),reason:'test'};
 await service.bindLeader(actor(),'a',input);assert.equal(f.writes.length,1);
 await assert.rejects(service.bindLeader(actor(),'a',{...input,positionId:'pb'}),e=>e.getStatus()===403);assert.equal(f.writes.length,1);
});
test('scoped virtual member writes require every employee assignment organization',async()=>{
 const f=fixture();f.tx.positionVersion.findMany=async()=>[{positionId:'pa',orgUnitId:'a',active:true,validFrom:base,validTo:null},{positionId:'pb',orgUnitId:'b',active:true,validFrom:base,validTo:null}];
 const assignments=[{employeeId:'e',positionId:'pa',validFrom:base,validTo:null}];f.tx.employmentAssignment={findMany:async()=>assignments};
 f.tx.virtualOrg={findFirst:async()=>({id:'virtual'})};f.tx.employee={findFirst:async()=>({id:'e'})};f.tx.virtualOrgMembership={count:async()=>0,create:async({data})=>{f.writes.push(data);return data;}};
 const service=new OrganizationCatalogService({$transaction:async fn=>fn(f.tx)},{});
 const input={employeeId:'e',memberRole:'Member',validFrom:at.toISOString(),reason:'test'};
 await service.addMember(actor(),'virtual',input);assert.equal(f.writes.length,1);
 assignments.push({employeeId:'e',positionId:'pb',validFrom:new Date('2100-01-01Z'),validTo:null});
 await assert.rejects(service.addMember(actor(),'virtual',input),e=>e.getStatus()===403);assert.equal(f.writes.length,1);
});
test('one role covering both trees may save a migration; review rechecks a newly introduced future boundary',async()=>{
 const f=fixture(),target='00000000-0000-4000-8000-000000000001';f.versions[2].orgUnitId=target;
 await f.service.save(actor([role('ORG_SUBTREE',['a',target])]),{kind:'ORG',resourceId:'child',reason:'test',effectiveAt:at.toISOString(),payload:{parentOrgUnitId:target}});assert.equal(f.writes.length,1);
 const g=fixture();await g.service.decide(actor(),'change','submit',{expectedVersion:1});
 g.versions[1].validTo=new Date('2100-01-01Z');g.versions.push(v('child','b',new Date('2100-01-01Z')));
 await assert.rejects(g.service.decide({...actor([role('ORG_SUBTREE',['a'],'organization.changes.approve')]),userId:'reviewer'},'change','approve',{expectedVersion:2}),e=>e.getStatus()===403);assert.equal(g.events.length,0);assert.equal(g.writes.length,1);
});
test('scoped position metadata and capacity changes authorize original and future target organizations',async()=>{
 const f=fixture(),target='00000000-0000-4000-8000-000000000001';f.versions[2].orgUnitId=target;
 f.tx.position={findFirst:async()=>({id:'position'})};f.tx.positionVersion.findMany=async()=>[{positionId:'position',orgUnitId:'child',active:true,validFrom:base,validTo:null}];
 await f.service.save(actor(),{kind:'POSITION',resourceId:'position',reason:'test',effectiveAt:at.toISOString(),payload:{approvedHc:2,approvedFte:2}});assert.equal(f.writes.length,1);
 await assert.rejects(f.service.save(actor(),{kind:'POSITION',resourceId:'position',reason:'test',effectiveAt:at.toISOString(),payload:{orgUnitId:target}}),e=>e.getStatus()===403);assert.equal(f.writes.length,1);
});
test('source-wide budget changes require the entire subtree and global cost center or historical corrections remain tenant-only',async()=>{
 const f=fixture();await f.service.save(actor(),{kind:'ORG_CAPACITY',resourceId:'a',reason:'test',effectiveAt:at.toISOString(),payload:{scope:'SUBTREE',approvedHc:2,approvedFte:2}});assert.equal(f.writes.length,1);
 const id='00000000-0000-4000-8000-000000000001';
 for(const payload of [{costCenterId:id},{correctVersionId:id,name:'Historical'}]) await assert.rejects(f.service.save(actor(),{kind:'ORG',resourceId:'child',reason:'test',effectiveAt:at.toISOString(),payload}),e=>e.getStatus()===403);
 assert.equal(f.writes.length,1);
});
test('future cross-scope leadership on a descendant blocks organization maintenance',async()=>{
 const f=fixture();f.tx.orgLeadershipBinding.findMany=async()=>[{orgUnitId:'child',positionId:'outside',validFrom:new Date('2100-01-01Z'),validTo:null}];
 f.tx.positionVersion.findMany=async()=>[{positionId:'outside',orgUnitId:'b',active:true,validFrom:base,validTo:null}];
 await assert.rejects(f.service.save(actor(),{kind:'ORG',resourceId:'a',reason:'test',effectiveAt:at.toISOString(),payload:{name:'After'}}),e=>e.getStatus()===403);assert.equal(f.writes.length,0);
});
test('scoped end of leader and JD bindings cannot end another organization reference',async()=>{
 const f=fixture();f.tx.positionVersion.findMany=async()=>[{positionId:'pa',orgUnitId:'a',active:true,validFrom:base,validTo:null}];
 f.tx.positionJDAssignment={findFirst:async()=>({positionId:'pa',validFrom:base,validTo:null}),update:async({data})=>{f.writes.push(data);return data;}};
 const service=new OrganizationCatalogService({$transaction:async fn=>fn(f.tx)},{});
 await service.end(actor(),'jd','jd');assert.equal(f.writes.length,1);
 f.tx.orgLeadershipBinding.findFirst=async()=>({positionId:'pa',orgUnitId:'b',validFrom:base,validTo:null});
 await assert.rejects(service.end(actor(),'leader','binding'),e=>e.getStatus()===403);assert.equal(f.writes.length,1);
});
test('scoped changes list returns only changes whose complete payload and period are readable',async()=>{
 const f=fixture();f.tx.organizationChange.findMany=async()=>[{...f.change,id:'inside'}, {...f.change,id:'outside',payload:{resourceId:'b',name:'Secret'}}];
 const rows=await f.service.changes(actor([role('ORG_SUBTREE',['a'],'organization.read')]));assert.deepEqual(rows.map(r=>r.id),['inside']);
});
test('position maintenance cannot move a leadership anchor belonging to an outside organization',async()=>{
 const f=fixture();f.tx.position={findFirst:async()=>({id:'position'})};f.tx.positionVersion.findMany=async()=>[{positionId:'position',orgUnitId:'a',active:true,validFrom:base,validTo:null}];
 f.tx.orgLeadershipBinding.findMany=async()=>[{orgUnitId:'b',positionId:'position',validFrom:base,validTo:null}];
 await assert.rejects(f.service.save(actor(),{kind:'POSITION',resourceId:'position',reason:'test',effectiveAt:at.toISOString(),payload:{title:'Changed'}}),e=>e.getStatus()===403);assert.equal(f.writes.length,0);
});
test('position maintenance rejects an external reporting endpoint even when its own organization is allowed',async()=>{
 const f=fixture();f.tx.position={findFirst:async()=>({id:'position'})};f.tx.positionVersion.findMany=async()=>[{positionId:'position',orgUnitId:'a',active:true,validFrom:base,validTo:null},{positionId:'outside',orgUnitId:'b',active:true,validFrom:base,validTo:null}];
 f.tx.positionReportingRelation.findMany=async()=>[{sourcePositionId:'outside',targetPositionId:'position',validFrom:base,validTo:null}];
 await assert.rejects(f.service.save(actor(),{kind:'POSITION',resourceId:'position',reason:'test',effectiveAt:at.toISOString(),payload:{title:'Changed'}}),e=>e.getStatus()===403);assert.equal(f.writes.length,0);
});
test('scoped organization events omit foreign payloads and organization history omits foreign timelines',async()=>{
 const f=fixture();f.tx.organizationEvent.findMany=async()=>[{id:'inside',type:'ORG_PUBLISHED',resourceId:'child',effectiveAt:at,payload:{name:'After'}},{id:'outside',type:'ORG_PUBLISHED',resourceId:'b',effectiveAt:at,payload:{name:'Secret'}}];
 f.tx.orgUnitVersion.findMany=async({where})=>where.orgUnitId?f.versions.filter(v=>v.orgUnitId===where.orgUnitId):f.versions;
 const reader=actor([role('ORG_SUBTREE',['a'],'organization.read')]);
 assert.deepEqual((await f.service.events(reader)).map(e=>e.id),['inside']);
 assert.equal((await f.service.history(reader,'child')).length,1);assert.deepEqual(await f.service.history(reader,'b'),[]);
});
const {PeopleService}=require(path.join(build,'people/people.service.js'));
test('legacy organization and position creation cannot borrow a read grant or create an unscoped root',async()=>{
 const f=fixture();f.tx.position={create:async({data})=>{f.writes.push(data);return {id:'new-position',...data};}};
 f.tx.positionVersion.create=async({data})=>data;f.tx.positionCapacity={create:async({data})=>data};
 f.tx.orgUnitVersion.findMany=async({where})=>where.orgUnitId?f.versions.filter(v=>v.orgUnitId===where.orgUnitId):f.versions;
 const service=new PeopleService({$transaction:async fn=>fn(f.tx)},{},{},{snapshot:async()=>({id:'new-position'})},{},{},{});
 const creator=actor([role('ORG_SUBTREE',['a'],'organization.create'),role('TENANT',[],'organization.read')]);
 await assert.rejects(service.createOrgUnit(creator,{code:'ROOT',name:'Root',type:'DEPARTMENT'}),e=>e.getStatus()===403);
 await assert.rejects(service.createPosition(creator,{orgUnitId:'b',code:'BAD',title:'Bad'}),e=>e.getStatus()===403);assert.equal(f.writes.length,0);
 assert.equal((await service.createPosition(creator,{orgUnitId:'child',code:'OK',title:'Own'})).id,'new-position');assert.equal(f.writes.length,1);
});
test('scoped import validates and creates a parent-child batch entirely under one authorized subtree',async()=>{
 const f=fixture();f.tx.orgUnit.findMany=async()=>[{id:'a',code:'A'},{id:'b',code:'B'}];f.tx.costCenter.findMany=async()=>[];
 f.tx.orgUnit.create=async({data})=>{f.writes.push(data);return data;};
 const service=new DepartmentManagementService({$transaction:async fn=>fn(f.tx)},{});
 const result=await service.import(actor([role('ORG_SUBTREE',['a'],'organization.create')]),{reason:'test',rows:[{code:'LEAF',name:'Leaf',type:'TEAM',parentCode:'NEW'},{code:'NEW',name:'New',type:'DEPARTMENT',parentCode:'A'}]});
 assert.equal(result.createdCount,2);assert.equal(f.writes[0].parentId,'a');assert.equal(f.writes[1].parentId,f.writes[0].id);
});
