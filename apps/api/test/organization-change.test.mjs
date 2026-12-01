import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire,Module} from 'node:module';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
const build=process.env.HR_API_BUILD||'/tmp/hr-org-tools/api-build';
const require=createRequire(path.join(build,'test-entry.js'));require('reflect-metadata');const ts=require('typescript');
const filename=path.join(build,'people/organization-temporal.service.js');const mod=new Module(filename);mod.filename=filename;mod.paths=Module._nodeModulePaths(path.dirname(filename));
mod._compile(ts.transpileModule(readFileSync(new URL('../src/people/organization-temporal.service.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,experimentalDecorators:true,emitDecoratorMetadata:true}}).outputText,filename);
const {OrganizationTemporalService}=mod.exports;
const tenantId=randomUUID(),resourceId=randomUUID(),requesterId=randomUUID(),reviewerId=randomUUID();
const grant=permissionCodes=>({code:'test',dataScope:'TENANT',permissionCodes,orgUnitIds:[]});
const requester={tenantId,userId:requesterId,roles:[grant(['organization.read','organization.update','organization.changes.approve'])]};
const reviewer={tenantId,userId:reviewerId,roles:[grant(['organization.changes.approve'])]};
const effectiveAt=new Date('2099-01-01T00:00:00Z');
const status=code=>error=>error.getStatus?.()===code;
function fixture(){
 const versions=[{id:randomUUID(),tenantId,orgUnitId:resourceId,parentOrgUnitId:null,name:'Before',type:'COMPANY',active:true,costCenterId:null,validFrom:new Date('2020-01-01Z'),validTo:null,recordedFrom:new Date('2020-01-01Z'),recordedTo:null,revision:1,reason:'baseline'}];
 let change={id:randomUUID(),tenantId,requestedById:requesterId,reviewerId:null,status:'DRAFT',kind:'ORG',payload:{resourceId,name:'After'},effectiveAt,reason:'Approved plan',version:1};
 const events=[],audits=[],masterWrites=[],notifications=[],bindings=[];let transactions=0;
 const tx={user:{findMany:async()=>[{id:reviewerId,uiLocale:'PT_BR'}]},notification:{create:async({data})=>{notifications.push(data);return data;},createMany:async({data})=>{notifications.push(...data);return{count:data.length};}},orgUnit:{findFirst:async()=>({id:resourceId}),update:async args=>masterWrites.push(args)},orgUnitVersion:{
  findFirst:async({where})=>versions.filter(v=>v.recordedTo===null&&(!where.id||v.id===where.id)).sort((a,b)=>b.validFrom-a.validFrom)[0]??null,
  update:async({where,data})=>{const row=versions.find(v=>v.id===where.id);Object.assign(row,data);return row;},
  create:async({data})=>{const row={id:randomUUID(),recordedTo:null,validTo:null,...data};versions.push(row);return row;},
  findMany:async()=>versions.filter(v=>v.recordedTo===null)},
  organizationChange:{findFirst:async({where})=>{assert.equal(where.tenantId,tenantId);return structuredClone(change);},update:async({data})=>{change={...change,...data,version:change.version+1};return structuredClone(change);},create:async({data})=>{change={...change,...data};return structuredClone(change);}},
  organizationEvent:{create:async({data})=>events.push(data)},auditLog:{create:async({data})=>audits.push(data)},positionVersion:{count:async()=>0},orgLeadershipBinding:{count:async()=>0,findMany:async()=>bindings.filter(b=>!b.cancelledAt),update:async({where,data})=>Object.assign(bindings.find(b=>b.id===where.id),data),create:async({data})=>{const row={id:randomUUID(),cancelledAt:null,...data};bindings.push(row);return row;}},costCenter:{findFirst:async()=>null}};
 const service=new OrganizationTemporalService({$transaction:async(fn,options)=>{transactions++;assert.equal(options.isolationLevel,'Serializable');return fn(tx);}}, {}, {assertTimeline:async()=>{}},{},{assertDefinitionRange:async()=>{}});
 return {service,tx,bindings,versions,events,audits,masterWrites,notifications,get change(){return change;},set change(value){change=value;},get transactions(){return transactions;}};
}
test('organization draft submits with a base version and another reviewer publishes atomically',async()=>{
 const f=fixture();const submitted=await f.service.decide(requester,f.change.id,'submit',{expectedVersion:1});
 assert.equal(submitted.status,'PENDING');assert.equal(submitted.version,2);assert.equal(submitted.payload._baseVersionId,f.versions[0].id);
 const result=await f.service.decide(reviewer,f.change.id,'approve',{expectedVersion:2,note:'Reviewed'});
 assert.equal(result.status,'PUBLISHED');assert.equal(result.version,3);assert.equal(result.reviewerId,reviewerId);assert.equal(result.decisionNote,'Reviewed');assert.equal(f.events.length,1);assert.equal(f.events[0].resourceId,resourceId);assert.equal(f.audits.length,2);
});
test('stale submit or review versions are refused before publication',async()=>{
 const f=fixture();await assert.rejects(f.service.decide(requester,f.change.id,'submit',{expectedVersion:2}),status(409));
 await f.service.decide(requester,f.change.id,'submit',{expectedVersion:1});
 await assert.rejects(f.service.decide(reviewer,f.change.id,'approve',{expectedVersion:1}),status(409));assert.equal(f.events.length,0);
});
test('requester cannot approve or reject their own pending change',async()=>{
 const f=fixture();await f.service.decide(requester,f.change.id,'submit',{expectedVersion:1});
 for(const action of ['approve','reject'])await assert.rejects(f.service.decide(requester,f.change.id,action,{expectedVersion:2}),status(403));assert.equal(f.change.status,'PENDING');assert.equal(f.events.length,0);
});
test('underlying configuration revision after submission invalidates approval',async()=>{
 const f=fixture();await f.service.decide(requester,f.change.id,'submit',{expectedVersion:1});
 f.versions[0].id=randomUUID();await assert.rejects(f.service.decide(reviewer,f.change.id,'approve',{expectedVersion:2}),status(409));assert.equal(f.events.length,0);
});
test('unknown payload and injected base-version markers are refused before opening a transaction',async()=>{
 const f=fixture();for(const payload of [{name:'OK',unexpected:true},{name:'OK',_baseVersionId:randomUUID()}])await assert.rejects(f.service.save(requester,{kind:'ORG',resourceId,reason:'test',payload}),status(400));assert.equal(f.transactions,0);
});
test('approval permission cannot borrow tenant scope from an unrelated role',async()=>{
 const f=fixture();const actor={...reviewer,roles:[{...grant(['organization.changes.approve']),dataScope:'SELF'},grant(['payroll.import'])]};
 await assert.rejects(f.service.decide(actor,f.change.id,'approve',{expectedVersion:1}),status(403));assert.equal(f.transactions,0);
});
test('future publication archives original unbounded knowledge and adds a truncated current-knowledge copy',async()=>{
 const f=fixture();const original=f.versions[0];await f.service.decide(requester,f.change.id,'submit',{expectedVersion:1});await f.service.decide(reviewer,f.change.id,'approve',{expectedVersion:2});
 assert.equal(original.validTo,null);assert.ok(original.recordedTo instanceof Date);
 const copies=f.versions.filter(v=>v.recordedTo===null);assert.equal(copies.length,2);
 const before=copies.find(v=>v.name==='Before'),after=copies.find(v=>v.name==='After');assert.equal(before.validTo.getTime(),effectiveAt.getTime());assert.equal(after.validFrom.getTime(),effectiveAt.getTime());assert.equal(before.recordedFrom.getTime(),original.recordedTo.getTime());assert.equal(f.masterWrites.length,0);
});
test('correction preserves valid interval while superseding recorded history',async()=>{
 const f=fixture();const original=f.versions[0];original.validTo=new Date('2025-01-01Z');f.change={...f.change,payload:{resourceId,name:'Corrected',correctVersionId:original.id}};
 await f.service.decide(requester,f.change.id,'submit',{expectedVersion:1});await f.service.decide(reviewer,f.change.id,'approve',{expectedVersion:2});
 assert.equal(f.versions.length,2);assert.ok(original.recordedTo);const correction=f.versions[1];assert.equal(correction.validFrom.getTime(),original.validFrom.getTime());assert.equal(correction.validTo.getTime(),original.validTo.getTime());assert.equal(correction.revision,2);assert.equal(f.masterWrites.length,0);
});
test('timeline refuses cycle introduced only at future publication boundary',async()=>{
 const f=fixture(),parent=randomUUID();f.versions.push({...f.versions[0],id:randomUUID(),orgUnitId:parent,parentOrgUnitId:resourceId});f.change={...f.change,payload:{resourceId,parentOrgUnitId:parent}};
 // Match the requested resource; the other node is consulted by the timeline scan.
 f.tx.orgUnitVersion.findFirst=async({where})=>f.versions.find(v=>v.orgUnitId===resourceId&&v.recordedTo===null&&(!where.id||v.id===where.id));
 await f.service.decide(requester,f.change.id,'submit',{expectedVersion:1});await assert.rejects(f.service.decide(reviewer,f.change.id,'approve',{expectedVersion:2}),status(409));assert.equal(f.events.length,0);
});

test('organization change submission and review create local notifications atomically',async()=>{
 const f=fixture();await f.service.decide(requester,f.change.id,'submit',{expectedVersion:1});
 assert.equal(f.notifications.length,1);assert.equal(f.notifications[0].recipientUserId,reviewerId);assert.equal(f.notifications[0].eventType,'ORGANIZATION_REVIEW_REQUIRED');
 await f.service.decide(reviewer,f.change.id,'approve',{expectedVersion:2});
 assert.equal(f.notifications.length,2);assert.equal(f.notifications[1].recipientUserId,requesterId);assert.equal(f.notifications[1].eventType,'ORGANIZATION_PUBLISHED');
});

test('drawer accepts leader anchors but refuses correction mixed with leadership',async()=>{
 const f=fixture();await f.service.save(requester,{kind:'ORG',resourceId,reason:'test',payload:{name:'New',primaryPositionId:randomUUID(),actingPositionId:null,actingValidTo:null}});
 await assert.rejects(f.service.save(requester,{kind:'ORG',resourceId,reason:'test',payload:{correctVersionId:randomUUID(),primaryPositionId:null}}),status(400));
});
test('approval rejects leadership altered after submission',async()=>{
 const f=fixture();f.change={...f.change,payload:{resourceId,primaryPositionId:randomUUID()}};
 await f.service.decide(requester,f.change.id,'submit',{expectedVersion:1});
 f.bindings.push({id:randomUUID(),kind:'PRIMARY',positionId:randomUUID(),validFrom:new Date('2020-01-01Z'),validTo:null});
 await assert.rejects(f.service.decide(reviewer,f.change.id,'approve',{expectedVersion:2}),status(409));assert.equal(f.events.length,0);
});
test('approval ends current and cancels future anchors without inverted periods',async()=>{
 const f=fixture(),target=randomUUID();f.bindings.push({id:randomUUID(),kind:'PRIMARY',positionId:randomUUID(),validFrom:new Date('2020-01-01Z'),validTo:null},{id:randomUUID(),kind:'PRIMARY',positionId:randomUUID(),validFrom:effectiveAt,validTo:null});
 f.change={...f.change,payload:{resourceId,name:'New',primaryPositionId:target}};
 await f.service.decide(requester,f.change.id,'submit',{expectedVersion:1});await f.service.decide(reviewer,f.change.id,'approve',{expectedVersion:2});
 assert.equal(f.bindings[0].validTo.getTime(),effectiveAt.getTime());assert.ok(f.bindings[1].cancelledAt);assert.equal(f.bindings[1].validTo,null);assert.equal(f.bindings[2].positionId,target);
});
test('same anchor is retained and unchanged role does not invalidate submission',async()=>{
 const f=fixture(),target=randomUUID();f.bindings.push({id:randomUUID(),kind:'PRIMARY',positionId:target,validFrom:new Date('2020-01-01Z'),validTo:null});
 f.change={...f.change,payload:{resourceId,primaryPositionId:target}};await f.service.decide(requester,f.change.id,'submit',{expectedVersion:1});
 f.bindings.push({id:randomUUID(),kind:'ACTING',positionId:randomUUID(),validFrom:new Date('2020-01-01Z'),validTo:new Date('2099-02-01Z')});
 await f.service.decide(reviewer,f.change.id,'approve',{expectedVersion:2});assert.equal(f.bindings.length,2);assert.equal(f.bindings[0].validTo,null);
});
test('acting expiry is mandatory and must follow publication before metadata is written',async()=>{
 const f=fixture();await assert.rejects(f.service.save(requester,{kind:'ORG',resourceId,reason:'test',payload:{actingPositionId:randomUUID()}}),status(400));
 f.change={...f.change,payload:{resourceId,actingPositionId:randomUUID(),actingValidTo:'2098-01-01T00:00:00Z'}};await f.service.decide(requester,f.change.id,'submit',{expectedVersion:1});
 await assert.rejects(f.service.decide(reviewer,f.change.id,'approve',{expectedVersion:2}),status(400));assert.equal(f.versions.length,1);
});
