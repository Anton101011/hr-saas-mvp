import test from 'node:test';import assert from 'node:assert/strict';import {createRequire,Module} from 'node:module';import {readFileSync,existsSync} from 'node:fs';import path from 'node:path';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist'),require=createRequire(path.join(build,'recruiting-tests.js'));require('reflect-metadata');
const cache=new Map();function load(relative){if(cache.has(relative))return cache.get(relative);const source=new URL(`../src/${relative}.ts`,import.meta.url);if(!existsSync(source))return {};const filename=path.join(build,relative+'.js'),mod=new Module(filename);mod.filename=filename;mod.paths=Module._nodeModulePaths(path.dirname(filename));const original=mod.require.bind(mod);mod.require=name=>name.startsWith('./recruiting-')||name==='./recruiting.service'?load('headcount/'+name.slice(2)):original(name);mod._compile(require('typescript').transpileModule(readFileSync(source,'utf8'),{compilerOptions:{module:1,target:9,experimentalDecorators:true,emitDecoratorMetadata:true}}).outputText,filename);cache.set(relative,mod.exports);return mod.exports;}
const {RecruitingService}=load('headcount/recruiting.service');
const actor={tenantId:'tenant',userId:'hr',roles:[{dataScope:'TENANT',permissionCodes:['recruiting.read','recruiting.create','recruiting.update','recruiting.offer']}]};
const candidate={id:'candidate',hcRequestId:'hc',tenantId:'tenant',recruiterUserId:'PRIVATE_RECRUITER',fullName:'Candidate',email:'candidate@example.invalid',phone:null,status:'NEW',version:1};
const offer={id:'offer',tenantId:'tenant',candidateId:'candidate',hcRequestId:'hc',plannedHireDate:new Date('2026-12-01Z'),employmentType:'FULL_TIME',workLocation:'Office',workloadFte:1,status:'DRAFT',employeeId:null,sentAt:null,acceptedAt:null,version:1,candidate:{id:'candidate',fullName:'Candidate',email:'PRIVATE_EXTRA'}};
function fixture(){assert.equal(typeof RecruitingService,'function');const calls=[];let options;const tx={candidate:{findMany:async q=>{calls.push(['candidates',q]);return [candidate];},count:async()=>1,findFirst:async()=>candidate,updateMany:async q=>{calls.push(['update',q]);return {count:1};},findFirstOrThrow:async()=>({...candidate,version:2})},offer:{findMany:async q=>{calls.push(['offers',q]);return [offer];},count:async()=>1},hCRequest:{findMany:async q=>{calls.push(['hc',q]);return [{id:'hc',requestNo:'HC1',requestedCount:2,neededBy:new Date('2026-12-01Z'),orgUnit:{id:'org',name:'Company'},position:{id:'position',title:'Position'},tenantId:'PRIVATE'}];},count:async()=>1},tenant:{findUnique:async()=>({businessTimeZone:'UTC'})},blacklistEntry:{findFirst:async()=>null},auditLog:{create:async q=>calls.push(['audit',q])}};const prisma={$transaction:async(fn,opts)=>{options=opts;return fn(tx);}};return {tx,calls,get options(){return options;},service:new RecruitingService(prisma,{})};}
test('recruiting endpoints require TENANT on the same action and HC options do not require hc.read',async()=>{
 const f=fixture();assert.equal((await f.service.hcOptions(actor,{})).total,1);
 const bad={...actor,roles:[{dataScope:'ORG_SUBTREE',permissionCodes:['recruiting.read']},{dataScope:'TENANT',permissionCodes:['hc.read']}]};await assert.rejects(f.service.candidates(bad,{}),e=>e.getStatus()===403);
});
test('canonical lists page/count one snapshot with tenant scope and fixed public projections',async()=>{
 const f=fixture();const candidates=await f.service.candidates(actor,{page:'2',pageSize:'10',status:'NEW',search:'Candidate'});assert.equal(f.options.isolationLevel,'RepeatableRead');assert.equal(candidates.page,2);assert.equal(candidates.total,1);assert.deepEqual(Object.keys(candidates.items[0]).sort(),['id','hcRequestId','fullName','email','phone','status','version'].sort());assert.equal(f.calls[0][1].where.tenantId,'tenant');assert.equal(f.calls[0][1].skip,10);assert.equal(f.calls[0][1].take,10);
 const offers=await f.service.offers(actor,{});assert.equal(offers.items[0].plannedHireDate,'2026-12-01');assert.deepEqual(offers.items[0].candidate,{id:'candidate',fullName:'Candidate'});assert.ok(!JSON.stringify(offers).includes('PRIVATE'));
 const hc=await f.service.hcOptions(actor,{});assert.deepEqual(Object.keys(hc.items[0]).sort(),['id','requestNo','requestedCount','neededBy','orgUnit','position'].sort());assert.equal(f.calls.find(c=>c[0]==='hc')[1].where.status,'APPROVED');
});
test('candidate identity is frozen by sent/accepted offers and stale version rejects before writes',async()=>{
 const f=fixture();f.tx.offer.count=async()=>1;await assert.rejects(f.service.updateCandidate(actor,'candidate',{expectedVersion:1,fullName:'Rewritten'}),e=>e.getStatus()===409);assert.equal(f.calls.length,0);
 const stale=fixture();await assert.rejects(stale.service.updateCandidate(actor,'candidate',{expectedVersion:2,status:'SCREENING'}),e=>e.getStatus()===409);assert.equal(stale.calls.length,0);
});
test('candidate updates use same tenant/version CAS and advance version with atomic audit',async()=>{
 const f=fixture();f.tx.offer.count=async()=>0;const result=await f.service.updateCandidate(actor,'candidate',{expectedVersion:1,status:'SCREENING'});const q=f.calls.find(c=>c[0]==='update')[1];assert.deepEqual(q.where,{id:'candidate',tenantId:'tenant',version:1});assert.deepEqual(q.data.version,{increment:1});assert.equal(q.data.status,'SCREENING');assert.equal(result.version,2);assert.ok(f.calls.some(c=>c[0]==='audit'));
 const conflict=fixture();conflict.tx.offer.count=async()=>0;conflict.tx.candidate.updateMany=async()=>({count:0});await assert.rejects(conflict.service.updateCandidate(actor,'candidate',{expectedVersion:1,status:'SCREENING'}),e=>e.getStatus()===409);
});
test('canonical Offer status DTO requires a positive expectedVersion while legacy preserves omission',()=>{
 const {RecruitingOfferStatusInput,OfferStatusInput}=load('headcount/headcount.dto'),{plainToInstance}=require('class-transformer'),{validateSync}=require('class-validator');assert.equal(typeof RecruitingOfferStatusInput,'function');
 assert.ok(validateSync(plainToInstance(RecruitingOfferStatusInput,{status:'SENT'})).length);assert.equal(validateSync(plainToInstance(OfferStatusInput,{status:'SENT'})).length,0);assert.equal(validateSync(plainToInstance(RecruitingOfferStatusInput,{status:'SENT',expectedVersion:1})).length,0);
});
test('Offer CAS rejects stale versions before sending or changing candidate facts',async()=>{
 const {HeadcountService}=load('headcount/headcount.service');let writes=0;const tx={offer:{findFirst:async()=>({...offer,version:2}),update:async()=>{writes++;}},candidate:{update:async()=>{writes++;}}};const service=new HeadcountService({$transaction:async fn=>fn(tx)}, {},{});
 await assert.rejects(service.updateOfferStatus(actor,'offer',{status:'SENT',expectedVersion:1}),e=>e.getStatus?.()===409);assert.equal(writes,0);
});
test('confirming arrival rechecks blacklist before modifying employment facts',async()=>{
 const {EmploymentService}=load('people/employment.service');let wrote=false,checked=false;const tx={employee:{findFirst:async()=>({id:'employee',status:'PRE_ONBOARDING',email:'blocked@example.invalid'}),update:async()=>{wrote=true;}},tenant:{findUnique:async()=>({businessTimeZone:'UTC'})},blacklistEntry:{findFirst:async()=>{checked=true;return {id:'block'};}},employmentAssignment:{findMany:async()=>[]}};
 const service=new EmploymentService({$transaction:async fn=>fn(tx)}, {},{});await assert.rejects(service.confirmArrival({...actor,roles:[{dataScope:'TENANT',permissionCodes:['employees.update']}]},'employee'),e=>e.getStatus?.()===409);assert.equal(wrote,false);assert.equal(checked,true);
});
test('Offer transition commits through tenant/status/version CAS and returns a fixed safe projection',async()=>{
 const {HeadcountService}=load('headcount/headcount.service');let claim;
 const original={...offer,candidate:{id:'candidate',fullName:'Candidate',email:null,phone:null}};
 const tx={offer:{findFirst:async()=>original,updateMany:async q=>{claim=q;return {count:1};},update:async({data})=>({...original,...data,version:2})},auditLog:{create:async()=>{}}};
 const result=await new HeadcountService({$transaction:async fn=>fn(tx)}, {},{}).updateOfferStatus(actor,'offer',{status:'SENT',expectedVersion:1});
 assert.deepEqual(claim.where,{id:'offer',tenantId:'tenant',status:'DRAFT',version:1});assert.deepEqual(claim.data.version,{increment:1});assert.equal(result.version,2);assert.equal(result.status,'SENT');assert.ok(!('tenantId'in result));
 tx.offer.updateMany=async()=>({count:0});await assert.rejects(new HeadcountService({$transaction:async fn=>fn(tx)}, {},{}).updateOfferStatus(actor,'offer',{status:'SENT',expectedVersion:1}),e=>e.getStatus()===409);
});
test('canonical list DTO validates bounds, UUID filters and disallows unknown internal filters',()=>{
 const dto=load('headcount/headcount.dto'),{plainToInstance}=require('class-transformer'),{validateSync}=require('class-validator');
 for(const [Type,query] of [[dto.RecruitingCandidateQuery,{hcRequestId:'invalid'}],[dto.RecruitingOfferQuery,{status:'NEW'}],[dto.RecruitingCandidateUpdate,{expectedVersion:1,fullName:null}],[dto.RecruitingOfferStatusInput,{expectedVersion:0,status:'SENT'}],[dto.RecruitingCandidateQuery,{tenantId:'foreign'}]])assert.ok(validateSync(plainToInstance(Type,query),{whitelist:true,forbidNonWhitelisted:true}).length>0);
});
