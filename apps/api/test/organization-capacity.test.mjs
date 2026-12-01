import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire,Module} from 'node:module';
import {readFileSync} from 'node:fs';
import path from 'node:path';
const build=process.env.HR_API_BUILD||'/tmp/hr-org-tools/api-build';
const require=createRequire(path.join(build,'test-entry.js'));const ts=require('typescript');require('reflect-metadata');
const filename=path.join(build,'platform/organization-capacity.service.js');const compiled=new Module(filename);compiled.filename=filename;compiled.paths=Module._nodeModulePaths(path.dirname(filename));
compiled._compile(ts.transpileModule(readFileSync(new URL('../src/platform/organization-capacity.service.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,experimentalDecorators:true,emitDecoratorMetadata:true}}).outputText,filename);
const {OrganizationCapacityService}=compiled.exports;
const from=new Date('2026-01-01Z'),boundary=new Date('2026-01-15Z'),to=new Date('2026-02-01Z');
function fixture(events,peak){
 const checked=[];const tx={};for(const table of ['orgUnitVersion','positionVersion','employmentAssignment','positionReservation','employeeStatusPeriod'])tx[table]={findMany:async()=>[]};
 tx.orgCapacity={findMany:async()=>[{validFrom:from,validTo:null}]};
 tx.organizationEvent={findMany:async query=>{assert.equal(query.where.tenantId,'t');assert.deepEqual(query.where.type.in,['HC_REQUEST_STATE','OFFER_STATE']);return events;}};
 const snapshots={read:async(client,tenant,at)=>{checked.push(at.getTime());return {units:[{id:'org',code:'ORG',parentId:null,capacity:{direct:{scope:'DIRECT',approvedHc:1,approvedFte:1,occupancyHc:0,occupancyFte:0,reservedHc:0,reservedFte:0,pendingHc:peak(at)?2:0},subtree:null}}],positions:[]};}};
 return {service:new OrganizationCapacityService(snapshots),tx,checked};
}
test('organization capacity evaluates HC and offer event boundaries inside historical demand intervals',async()=>{
 const {service,tx,checked}=fixture([{effectiveAt:boundary,payload:{}}],at=>at>=boundary);
 await assert.rejects(service.assertTimeline(tx,'t',from,to),e=>e.getStatus()===409);assert.ok(checked.includes(boundary.getTime()));
});
test('capacity sweep excludes end boundary and includes request neededBy dates when applicable',async()=>{
 const neededBy=new Date('2026-01-20Z');const {service,tx,checked}=fixture([{effectiveAt:from,payload:{neededBy:'2026-01-20'}},{effectiveAt:to,payload:{}},{effectiveAt:new Date('2026-03-01Z'),payload:{}}],()=>false);
 await service.assertTimeline(tx,'t',from,to);assert.ok(checked.includes(neededBy.getTime()));assert.ok(!checked.includes(to.getTime()));assert.ok(!checked.includes(new Date('2026-03-01Z').getTime()));
});

test('an expired HC reservation cannot subsidize a future offer load',async()=>{
 const start=new Date('2026-12-01Z'),nextYear=new Date('2027-01-01Z');
 const tx={};for(const table of ['orgUnitVersion','positionVersion','employmentAssignment','positionReservation','employeeStatusPeriod'])tx[table]={findMany:async()=>[]};
 tx.orgCapacity={findMany:async()=>[{validFrom:start,validTo:null}]};
 tx.organizationEvent={findMany:async()=>[{effectiveAt:nextYear,payload:{}}]};
 tx.hCRequest={findFirst:async()=>({positionId:'p',requestedCount:1})};
 const snapshots={read:async(_tx,_tenant,at)=>({pendingRequestHc:at<nextYear?{request:1}:{},units:[{id:'org',code:'ORG',parentId:null,capacity:{direct:{scope:'DIRECT',approvedHc:1,approvedFte:1,occupancyHc:at>=nextYear?1:0,occupancyFte:at>=nextYear?1:0,reservedHc:0,reservedFte:0,pendingHc:at<nextYear?1:0},subtree:null}}],positions:[{id:'p',orgUnitId:'org'}]})};
 await assert.rejects(new OrganizationCapacityService(snapshots).assertTimeline(tx,'t',start,null,{positionId:'p',validFrom:start,validTo:null,hc:1,fteUnits:1000,holders:1},{consumedRequestId:'request'}),error=>error.getStatus?.()===409);
});
