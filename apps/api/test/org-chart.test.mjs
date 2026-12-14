import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
const build = process.env.HR_API_BUILD || path.resolve(import.meta.dirname, '../dist');
const require = createRequire(path.join(build, 'test-entry.js'));
require('reflect-metadata');
const policy = require(path.join(build, 'platform/org-chart-policy.js'));
// Same rows the service aggregates in SQL.
const staffingOf=d=>{const status=new Map(d.statuses.map(s=>[s.employeeId,s.status]));return d.positions.map(p=>{const held=d.assignments.filter(a=>a.positionId===p.positionId&&['ACTIVE','SUSPENDED','PENDING_EXIT'].includes(status.get(a.employeeId)));return{positionId:p.positionId,onPost:[...new Set(held.filter(a=>a.kind==='PRIMARY'&&status.get(a.employeeId)!=='SUSPENDED').map(a=>a.employeeId))],occupiedHc:held.reduce((n,a)=>n+a.hcUnits,0)};});};
const projectOrgChart=(d,options)=>policy.projectOrgChart({...d,staffing:staffingOf(d)},options);
const { OrgChartService } = require(path.join(build, 'people/org-chart.service.js'));
const org = (id, parentId, orgType) => ({ id, parentId, orgType, name:id, code:id });
const data = () => ({ orgs:[org('c',null,'COMPANY'),org('d1','c','DEPARTMENT'),org('team','d1','TEAM'),org('d2','team','DEPARTMENT'),org('deep','d2','TEAM'),org('bu','deep','BUSINESS_UNIT'),org('other',null,'COMPANY')], positions:[{positionId:'p',orgUnitId:'d2',code:'P',title:'Engineer',gradeId:'g',grade:{code:'G1',name:'Grade 1',rank:1}},{positionId:'q',orgUnitId:'other',code:'Q',title:'Other',gradeId:null,grade:null}], positionCapacities:[{positionId:'p',approvedHc:3}], orgCapacities:[{orgUnitId:'c',scope:'DIRECT',approvedHc:99},{orgUnitId:'d2',scope:'SUBTREE',approvedHc:4}], assignments:[{employeeId:'e',positionId:'p',kind:'PRIMARY',hcUnits:1},{employeeId:'e',positionId:'q',kind:'PRIMARY',hcUnits:1},{employeeId:'s',positionId:'p',kind:'PRIMARY',hcUnits:1},{employeeId:'e',positionId:'p',kind:'SECONDARY',hcUnits:0}], statuses:[{employeeId:'e',status:'ACTIVE'},{employeeId:'s',status:'SUSPENDED'}] });
test('complete paths retain D2 and redact context; full subtree metrics survive cutoff', () => {
 const result=projectOrgChart(data(),{rootId:'d2',maxDepartmentDepth:1,asOf:new Date(at),capacityMode:'ORG_APPROVED_SUBTREE'});
 assert.deepEqual(result.nodes.map(n=>n.id),['c','d1','team','d2']);
 const d=result.nodes.at(-1); assert.equal(d.departmentDepth,2); assert.equal(d.hasChildren,true); assert.equal(d.approvedHc,4); assert.equal(d.onPostCount,1); assert.equal(d.occupiedHc,2);
 assert.ok(result.nodes.slice(0,-1).every(n=>n.contextOnly&&n.approvedHc===null&&n.onPostCount===null&&n.occupiedHc===null));
 assert.deepEqual(result.summary,{approvedHc:4,onPostCount:1,occupiedHc:2,reservedHc:0,pendingHc:0,overHc:0,budgetOverHc:0});
});
test('cutoff stops whole branches and forest summary deduplicates employees', () => {
 const r=projectOrgChart(data(),{maxDepartmentDepth:1,asOf:new Date(at),capacityMode:'POSITION_ROLLUP'});
 assert.deepEqual(r.nodes.map(n=>n.id),['c','d1','team','other']);
 assert.deepEqual(r.summary,{approvedHc:null,onPostCount:1,occupiedHc:3,reservedHc:0,pendingHc:0,overHc:null,budgetOverHc:null});
 assert.equal(r.nodes[0].approvedHc,3); assert.equal(r.nodes[0].onPostCount,1);
 assert.ok(r.warnings.some(w=>w.includes('业务容器')));
 const ordinary=projectOrgChart(data(),{asOf:new Date(at),capacityMode:'ORG_APPROVED_SUBTREE'}); assert.equal(ordinary.nodes[0].approvedHc,null);
});
test('missing ancestors stay unknown and cycles fail', () => {
 const d={...data(),orgs:[org('orphan','missing','DEPARTMENT'),org('child','orphan','DEPARTMENT')]};
 const r=projectOrgChart(d,{asOf:new Date(at),capacityMode:'POSITION_ROLLUP'}); assert.equal(r.nodes[1].departmentDepth,null); assert.equal(r.nodes[1].hierarchyLabel,'待确认'); assert.ok(r.warnings.length);
 assert.throws(()=>projectOrgChart({...d,orgs:[org('a','b','TEAM'),org('b','a','TEAM')]},{asOf:new Date(at),capacityMode:'POSITION_ROLLUP'}),/cycle/i);
});
const actor={tenantId:'tenant',roles:[{dataScope:'TENANT',permissionCodes:['organization.read']}]};
const at='2026-04-01T00:00:00.000Z';
function fixture() {
 const calls=[],raw=[]; const fn=(model,result)=>async args=>{calls.push([model,args]);return result;};
 const d=data(); const tx={orgUnit:{findFirst:fn('orgUnit',null)},orgUnitVersion:{aggregate:fn('baseline',{_min:{validFrom:new Date('2026-01-01Z')}}),findMany:fn('orgs',d.orgs.map(o=>({orgUnitId:o.id,parentOrgUnitId:o.parentId,type:o.orgType,name:o.name,costCenterId:'center',costCenter:{code:'RD-001',name:'研发成本'},orgUnit:{code:o.code}})))},positionVersion:{findMany:fn('positions',d.positions.map(p=>({...p,position:{code:p.code}})))},positionCapacity:{findMany:fn('positionCapacities',d.positionCapacities)},orgCapacity:{findMany:fn('orgCapacities',d.orgCapacities)},$queryRaw:async(strings,...values)=>{raw.push({sql:strings.join('?'),values});return staffingOf(d);},positionReservation:{findMany:fn('reservations',[])},organizationEvent:{findMany:fn('events',[])}};
 const prisma={$transaction:async (f,opts)=>{assert.equal(opts.isolationLevel,'RepeatableRead');return f(tx);}};
 return {calls,raw,tx,service:new OrgChartService(prisma)};
}
test('service enforces same-action tenant permission before all data access',async()=>{
 const {service,calls}=fixture();
 await assert.rejects(service.chart({...actor,roles:[{dataScope:'ORG_SUBTREE',permissionCodes:['organization.read']},{dataScope:'TENANT',permissionCodes:['employees.read']}]},{asOf:at}),e=>e.getStatus()===403); assert.equal(calls.length,0);
});
test('service queries only temporal graph fields, tenant scope, same timestamp',async()=>{
 const {service,calls}=fixture(); const r=await service.chart(actor,{asOf:at}); assert.equal(r.asOf,at); assert.equal(r.capacityMode,'ORG_APPROVED_SUBTREE'); assert.equal(r.nodes[0].costCenterCode,'RD-001');
 for(const [model,args] of calls){assert.equal(args.where.tenantId,'tenant'); if(model!=='baseline') { const period=model==='reservations'?args.where.AND[0]:args.where; if(model==='events') assert.equal(period.effectiveAt.lte.toISOString(),at); else assert.equal(period.validFrom.lte.toISOString(),at); assert.ok(args.select); assert.ok(!JSON.stringify(args.select).match(/fullName|leadership|description|jdVersion/i)); }}
 assert.deepEqual(Object.keys(r).sort(),['asOf','capacityMode','historyStartsAt','nodes','positions','scopeRootId','summary','warnings']);
});
test('invalid options and foreign/missing selected roots do not fall back to all',async()=>{
 const {service}=fixture();
 for(const query of [{maxDepartmentDepth:'0'},{maxDepartmentDepth:'1.5'},{maxDepartmentDepth:'31'},{capacityMode:'DIRECT'},{rootId:'invalid'},{asOf:'2026-01-01'}]) await assert.rejects(service.chart(actor,query),e=>e.getStatus()===400);
 await assert.rejects(service.chart(actor,{rootId:'00000000-0000-4000-8000-000000000001',asOf:at}),e=>e.getStatus()===404);
});
test('prebaseline history is unavailable, empty tenants remain empty',async()=>{
 const {service,tx}=fixture(); const early=await service.chart(actor,{asOf:'2025-01-01T00:00:00Z'}); assert.deepEqual(early.nodes,[]);assert.deepEqual(early.summary,{approvedHc:null,onPostCount:null,occupiedHc:null,reservedHc:null,pendingHc:null,overHc:null,budgetOverHc:null});assert.ok(early.warnings.length);
 tx.orgUnitVersion.aggregate=async()=>({_min:{validFrom:null}});tx.orgUnitVersion.findMany=async()=>[];
 const empty=await service.chart(actor,{asOf:at});assert.deepEqual(empty.nodes,[]); assert.deepEqual(empty.summary,{approvedHc:0,onPostCount:0,occupiedHc:0,reservedHc:0,pendingHc:0,overHc:0,budgetOverHc:0});
});
test('containers reset department bands in either company/BU order; transparent roots cannot bypass cutoff',()=>{
 const d={...data(),orgs:[org('g',null,'GROUP'),org('bu','g','BUSINESS_UNIT'),org('c','bu','COMPANY'),org('d1','c','DEPARTMENT'),org('x','d1','OTHER'),org('d2','x','DEPARTMENT'),org('t','d2','TEAM'),org('newbu','t','BUSINESS_UNIT'),org('newd','newbu','DEPARTMENT')]};
 const r=projectOrgChart(d,{asOf:new Date(at),capacityMode:'POSITION_ROLLUP'});const byId=new Map(r.nodes.map(n=>[n.id,n]));
 assert.equal(byId.get('d2').departmentDepth,2);assert.equal(byId.get('newd').departmentDepth,1);assert.equal(byId.get('t').departmentBandDepth,2);assert.equal(byId.get('t').departmentDepth,null);
 const narrow=projectOrgChart(d,{rootId:'t',asOf:new Date(at),capacityMode:'POSITION_ROLLUP',maxDepartmentDepth:1}); assert.ok(narrow.nodes.some(n=>n.id==='t'));assert.ok(!narrow.nodes.some(n=>n.id==='newbu'));
 const bu=projectOrgChart(d,{rootId:'newbu',asOf:new Date(at),capacityMode:'POSITION_ROLLUP',maxDepartmentDepth:1});assert.ok(bu.nodes.some(n=>n.id==='newd'));
});
test('pending exit is on post, charged secondaries occupy HC; pre-onboarding and separated do neither',()=>{
 const d=data(); d.assignments.push({employeeId:'pending',positionId:'p',kind:'PRIMARY',hcUnits:1},{employeeId:'e',positionId:'p',kind:'SECONDARY',hcUnits:1},{employeeId:'pre',positionId:'p',kind:'PRIMARY',hcUnits:1},{employeeId:'left',positionId:'p',kind:'PRIMARY',hcUnits:1});
 d.statuses.push({employeeId:'pending',status:'PENDING_EXIT'},{employeeId:'pre',status:'PRE_ONBOARDING'},{employeeId:'left',status:'SEPARATED'});
 const r=projectOrgChart(d,{rootId:'d2',asOf:new Date(at),capacityMode:'POSITION_ROLLUP'});assert.deepEqual(r.summary,{approvedHc:3,onPostCount:2,occupiedHc:4,reservedHc:0,pendingHc:0,overHc:1,budgetOverHc:1});
 const zero=projectOrgChart({...d,positions:[]},{rootId:'d2',asOf:new Date(at),capacityMode:'POSITION_ROLLUP'});assert.equal(zero.summary.approvedHc,0);
});
test('controller declares organization.read and forwards all query options',()=>{
 const {OrgChartController}=require(path.join(build,'people/org-chart.controller.js'));
 assert.deepEqual(Reflect.getMetadata('northstar:required-permissions',OrgChartController.prototype.chart),['organization.read']);
 const controller=new OrgChartController({chart:(a,q)=>({a,q})});
 assert.deepEqual(controller.chart(actor,'id',at,'POSITION_ROLLUP','3'),{a:actor,q:{rootId:'id',asOf:at,capacityMode:'POSITION_ROLLUP',maxDepartmentDepth:'3'}});
});
test('temporal query predicates exclude future, expired and cancelled data; cycles map to conflict',async()=>{
 const {service,calls,raw,tx}=fixture();await service.chart(actor,{asOf:at});
 for(const [model,args] of calls.filter(([m])=>!['baseline','events','reservations'].includes(m))) assert.deepEqual(args.where.OR,[{validTo:null},{validTo:{gt:new Date(at)}}]);
 assert.equal(calls.find(([m])=>m==='orgs')[1].where.recordedTo,null);assert.equal(calls.find(([m])=>m==='orgs')[1].where.active,true);assert.equal(calls.find(([m])=>m==='positions')[1].where.active,true);assert.match(raw[0].sql,/a\."cancelledAt" IS NULL/);assert.deepEqual(raw[0].values.map(value=>value instanceof Date?value.toISOString():value),[at,at,'tenant',at,at]);assert.equal(calls.find(([m])=>m==='orgCapacities')[1].where.scope,'SUBTREE');
 tx.orgUnitVersion.findMany=async()=>[{orgUnitId:'a',parentOrgUnitId:'b',name:'a',type:'TEAM',orgUnit:{code:'a'}},{orgUnitId:'b',parentOrgUnitId:'a',name:'b',type:'TEAM',orgUnit:{code:'b'}}];
 await assert.rejects(service.chart(actor,{asOf:at}),e=>e.getStatus()===409);
});
test('depth-limited view preserves orphan root but stops its unknown-level branch',()=>{
 const d={...data(),orgs:[org('normal',null,'COMPANY'),org('n1','normal','DEPARTMENT'),org('orphan','missing','DEPARTMENT'),org('child','orphan','DEPARTMENT'),org('team','child','TEAM')]};
 const limited=projectOrgChart(d,{asOf:new Date(at),capacityMode:'POSITION_ROLLUP',maxDepartmentDepth:1});
 assert.deepEqual(limited.nodes.map(n=>n.id),['normal','n1','orphan']);
 assert.equal(limited.nodes.at(-1).hierarchyLabel,'待确认');
 assert.ok(limited.warnings.some(w=>w.includes('级次未知')));
 const full=projectOrgChart(d,{asOf:new Date(at),capacityMode:'POSITION_ROLLUP'});
 assert.equal(full.nodes.length,5);assert.deepEqual(limited.summary,full.summary);
});

test('grade groups and scoped position details use full subtree before cutoff and hide ancestor metrics',()=>{
 const d=data();d.positions.push({positionId:'u',orgUnitId:'deep',code:'U',title:'Ungraded',gradeId:null,grade:null});
 const r=projectOrgChart(d,{rootId:'d2',maxDepartmentDepth:1,asOf:new Date(at),capacityMode:'POSITION_ROLLUP'});
 assert.deepEqual(r.nodes.at(-1).gradeSummary,[{gradeId:'g',code:'G1',name:'Grade 1',rank:1,positionCount:1}]);
 assert.equal(r.nodes.at(-1).ungradedPositionCount,1);
 assert.ok(r.nodes.slice(0,-1).every(n=>n.gradeSummary.length===0&&n.ungradedPositionCount===null&&n.overHc===null&&n.budgetOverHc===null&&n.reservedHc===null&&n.pendingHc===null));
 assert.deepEqual(r.positions.map(p=>p.id),['p','u']);
 assert.deepEqual(r.positions[0],{id:'p',orgUnitId:'d2',code:'P',title:'Engineer',gradeId:'g',gradeCode:'G1',gradeName:'Grade 1',gradeRank:1,approvedHc:3,onPostCount:1,occupiedHc:2,reservedHc:0,pendingHc:0,overHc:0,budgetOverHc:0});
 assert.equal(r.positions[1].approvedHc,null); assert.equal(r.positions[1].budgetOverHc,null);
});
test('actual excess excludes pipeline; accepted offers consume pending requests without double counting reservations',()=>{
 const d=data(); d.reservations=[{positionId:'p',reservedHc:1}];
 d.events=[{type:'HC_REQUEST_STATE',resourceId:'r',payload:{status:'PENDING',positionId:'p',requestedCount:9,neededBy:'2026-05-01'}},{type:'HC_REQUEST_STATE',resourceId:'r',payload:{status:'APPROVED',positionId:'p',requestedCount:3,neededBy:'2026-05-01'}},{type:'OFFER_STATE',resourceId:'o',payload:{status:'ACCEPTED',hcRequestId:'r'}},{type:'HC_REQUEST_STATE',resourceId:'old',payload:{status:'PENDING',positionId:'p',requestedCount:8,neededBy:'2025-12-01'}},{type:'HC_REQUEST_STATE',resourceId:'cancelled',payload:{status:'CANCELLED',positionId:'p',requestedCount:5}}];
 const r=projectOrgChart(d,{rootId:'d2',asOf:new Date(at),capacityMode:'POSITION_ROLLUP'});
 assert.equal(r.summary.reservedHc,1);assert.equal(r.summary.pendingHc,2);assert.equal(r.summary.overHc,0);assert.equal(r.summary.budgetOverHc,2);
 assert.equal(r.positions[0].onPostCount,1);assert.equal(r.positions[0].occupiedHc,2);
});
test('service selects effective position grade and uses established reservation/event temporal predicates',async()=>{
 const {service,calls,tx}=fixture(); await service.chart(actor,{asOf:at});
 const pos=calls.find(([m])=>m==='positions')[1]; assert.deepEqual(pos.select.grade,{select:{code:true,name:true,rank:true}});assert.equal(pos.select.gradeId,true);
 const reservations=calls.find(([m])=>m==='reservations')[1];assert.deepEqual(reservations.where.AND[1],{OR:[{endedAt:null},{endedAt:{gt:new Date(at)}}]});
 const events=calls.find(([m])=>m==='events')[1];assert.deepEqual(events.orderBy,[{effectiveAt:'asc'},{createdAt:'asc'}]);
 tx.positionVersion.findMany=async args=>new Date(args.where.validFrom.lte)<new Date('2026-03-01')?[{positionId:'p',orgUnitId:'d2',code:'P',title:'Engineer',position:{code:'P'},gradeId:'old',grade:{code:'OLD',name:'Old grade',rank:0}}]:data().positions.map(p=>({...p,position:{code:p.code}}));
 const early=await service.chart(actor,{asOf:'2026-02-01T00:00:00Z'}); assert.equal(early.positions[0].gradeId,'old');
 const later=await service.chart(actor,{asOf:at}); assert.equal(later.positions[0].gradeId,'g');
});
