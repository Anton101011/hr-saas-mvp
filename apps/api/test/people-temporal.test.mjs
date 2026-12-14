import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire, Module } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
const build=process.env.HR_API_BUILD||'/tmp/hr-org-tools/api-build';
const require=createRequire(path.join(build,'test-entry.js'));
const ts=require('typescript');require('reflect-metadata');
const filename=path.join(build,'people/people.service.js');
const serviceModule=new Module(filename);serviceModule.filename=filename;serviceModule.paths=Module._nodeModulePaths(path.dirname(filename));
serviceModule._compile(ts.transpileModule(readFileSync(new URL('../src/people/people.service.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,experimentalDecorators:true,emitDecoratorMetadata:true}}).outputText,filename);
const {PeopleService}=serviceModule.exports;
const actor={tenantId:'t',userId:'u',employeeId:'other',roles:[{dataScope:'TENANT',orgUnitIds:[],permissionCodes:['organization.create']}]};
const scope={where:async()=>({tenantId:'t'})};
const version=(active=true)=>({orgUnitId:'org',name:'Effective name',active,validFrom:new Date('2020-01-01Z'),validTo:null});
const position={id:'p',title:'Effective title',orgUnitId:'org',active:true,maxOccupants:1,orgUnit:{id:'org',name:'Effective name',active:true}};
const employee={id:'e',employeeNo:'1',fullName:'E',positionId:'stale',orgUnitId:'old',status:'ACTIVE',orgUnit:{name:'Stale name'},position:{id:'stale',title:'Stale title'},email:'private',phone:'private'};
function reads(){
 const tx={employee:{findMany:async()=>[employee],count:async()=>1,findFirst:async()=>employee},employmentAssignment:{findFirst:async()=>({positionId:'p'}),findMany:async()=>[{employeeId:'e',positionId:'p'}]}};
 const prisma={$transaction:async fn=>typeof fn==='function'?fn(tx):Promise.all(fn),employee:tx.employee};
 const seen=[];const ledger={snapshot:async(client,tenant,id,at)=>{seen.push({client,id,at});return position;},snapshotMany:async(client,tenant,ids,at)=>new Map(ids.map(id=>{seen.push({client,id,at});return [id,position];}))};
 return {service:new PeopleService(prisma,scope,{},ledger,{},{}),tx,seen};
}
test('directory uses effective primary assignment and organization metadata inside one transaction',async()=>{
 const {service,tx,seen}=reads();const result=await service.directory(actor,{page:1,pageSize:20});
 assert.equal(result.items[0].organizationName,'Effective name');assert.equal(result.items[0].orgUnitId,'org');assert.equal(result.items[0].positionTitle,'Effective title');assert.equal(seen[0].client,tx);assert.equal(seen[0].id,'p');
});
test('employee list and detail replace stale organization and position projections',async()=>{
 const {service,tx,seen}=reads();const list=await service.listEmployees(actor,{page:1,pageSize:20});
 assert.equal(list.items[0].orgUnit.name,'Effective name');assert.equal(list.items[0].positionId,'p');
 const detail=await service.getEmployee(actor,'e');assert.equal(detail.orgUnit.name,'Effective name');assert.equal(detail.orgUnitId,'org');assert.ok(seen.every(x=>x.client===tx&&x.id==='p'));
});
test('new position refuses organization deactivation later in its open-ended period',async()=>{
 let writes=0;const tx={orgUnitVersion:{findMany:async()=>[{...version(),validTo:new Date('2099-02-01Z')},{...version(false),validFrom:new Date('2099-02-01Z')}]},position:{create:async()=>{writes++;}}};
 const service=new PeopleService({$transaction:async fn=>fn(tx)},scope,{}, {},{},{});
 await assert.rejects(service.createPosition(actor,{orgUnitId:'org',code:'P',title:'P',effectiveAt:'2099-01-01T00:00:00Z'}),e=>e.getStatus()===400);assert.equal(writes,0);
});
test('manual employee creation validates the selected organization inside its write transaction',async()=>{
 let writes=0;const tx={orgUnitVersion:{findMany:async()=>[version(false)]},employee:{create:async()=>{writes++;}}};
 const service=new PeopleService({$transaction:async fn=>fn(tx)},scope,{}, {snapshot:async()=>position},{},{});
 await assert.rejects(service.createEmployee(actor,{orgUnitId:'org',positionId:'p',employeeNo:'E',fullName:'E'}),e=>e.getStatus()===400);assert.equal(writes,0);
});
test('new position accepts contiguous active versions and performs every context read inside its transaction',async()=>{
 const at=new Date('2099-01-01Z'),boundary=new Date('2099-02-01Z');let checked=false,written=false;
 const tx={orgUnitVersion:{findMany:async query=>{checked=true;assert.equal(query.where.tenantId,'t');return [{...version(),validTo:boundary},{...version(),validFrom:boundary}];}},position:{create:async({data})=>{assert.ok(checked);written=true;return {...data,id:'new'};}},positionVersion:{create:async()=>{}},positionCapacity:{create:async()=>{}},auditLog:{create:async()=>{}}};
 const ledger={snapshot:async(client,tenant,id,when)=>{assert.equal(client,tx);assert.equal(when.getTime(),at.getTime());return position;}};
 const service=new PeopleService({$transaction:async(fn,options)=>{assert.equal(options.isolationLevel,'Serializable');return fn(tx);}},scope,{},ledger,{},{});
 await service.createPosition(actor,{orgUnitId:'org',code:'P',title:'P',effectiveAt:at.toISOString()});assert.ok(written);
});
test('manual employee context is validated at the planned assignment start with no outer reads',async()=>{
 const start=new Date('2099-01-01Z');const calls=[];
 const tx={orgUnitVersion:{findMany:async()=>[version()]},employee:{create:async({data})=>{calls.push('employee');assert.equal(data.orgUnitId,'org');return {...data,id:'new'};}},employmentAssignment:{create:async({data})=>{assert.equal(data.validFrom.getTime(),start.getTime());return {...data,id:'assignment'};}},positionReservation:{create:async()=>{}},auditLog:{create:async()=>{}}};
 const ledger={snapshot:async(client,tenant,id,at)=>{assert.equal(client,tx);assert.equal(at.getTime(),start.getTime());calls.push('snapshot');return position;},assertAvailable:async(client)=>{assert.equal(client,tx);calls.push('capacity');}};
 const service=new PeopleService({$transaction:async fn=>fn(tx)},scope,{},ledger,{},{});
 const result=await service.createEmployee(actor,{orgUnitId:'org',positionId:'p',employeeNo:'E',fullName:'E',hireDate:'2099-01-01'});
 assert.deepEqual(calls,['snapshot','capacity','employee']);assert.equal(result.orgUnit.name,'Effective name');
});
test('future prehire identity remains readable without inventing a current position or organization',async()=>{
 const {service,tx,seen}=reads();tx.employmentAssignment.findFirst=async()=>null;tx.employmentAssignment.findMany=async()=>[];
 const list=await service.listEmployees(actor,{page:1,pageSize:20});const detail=await service.getEmployee(actor,'e');
 for(const row of [list.items[0],detail]){assert.equal(row.id,'e');assert.equal(row.position,null);assert.equal(row.orgUnit,null);assert.equal(row.positionHistoryAvailable,false);}
 assert.equal(seen.length,0);
});
test('missing effective definition yields explicit unavailable history, while other ledger failures surface',async()=>{
 const {service,tx}=reads();const {NotFoundException}=require('@nestjs/common');
 service.ledger.snapshot=async()=>{throw new NotFoundException('No position definition covers this date');};
 const result=await service.getEmployee(actor,'e');assert.equal(result.position,null);assert.equal(result.positionHistoryAvailable,false);
 service.ledger.snapshot=async()=>{throw new Error('database unavailable');};
 await assert.rejects(service.getEmployee(actor,'e'),/database unavailable/);
});
