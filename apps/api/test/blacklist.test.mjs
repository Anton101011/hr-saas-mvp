import test from 'node:test';import assert from 'node:assert/strict';import {createRequire,Module} from 'node:module';import {readFileSync,existsSync} from 'node:fs';import path from 'node:path';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist'),require=createRequire(path.join(build,'blacklist-tests.js'));require('reflect-metadata');
const cache=new Map();function load(relative){if(cache.has(relative))return cache.get(relative);const source=new URL(`../src/${relative}.ts`,import.meta.url);if(!existsSync(source))return {};const filename=path.join(build,relative+'.js'),mod=new Module(filename);mod.filename=filename;mod.paths=Module._nodeModulePaths(path.dirname(filename));const original=mod.require.bind(mod);mod.require=name=>name==='../platform/blacklist-policy'?load('platform/blacklist-policy'):original(name);mod._compile(require('typescript').transpileModule(readFileSync(source,'utf8'),{compilerOptions:{module:1,target:9,experimentalDecorators:true,emitDecoratorMetadata:true}}).outputText,filename);cache.set(relative,mod.exports);return mod.exports;}
const policy=load('platform/blacklist-policy'),serviceModule=load('blacklist/blacklist.service');
const call=(name,...args)=>{assert.equal(typeof policy[name],'function');return policy[name](...args);};
const actor=(read=true,manage=true)=>({tenantId:'tenant',userId:'hr',roles:[{dataScope:'TENANT',permissionCodes:[...(read?['blacklist.read']:[]),...(manage?['blacklist.manage']:[])]}],permissionCodes:[]});
const entry={id:'entry',tenantId:'tenant',createdById:'hr',fullName:'Fixture name',phone:'+551112345678',email:null,subjectType:'CANDIDATE',reason:'Explicit fixture reason',status:'ACTIVE',expiresOn:null,createdAt:new Date('2020-01-01Z'),revokedAt:null,version:1};
function fixture(){const calls=[];const tx={tenant:{findUnique:async()=>({businessTimeZone:'Asia/Shanghai'})},blacklistEntry:{findMany:async q=>{calls.push(['list',q]);return [entry];},count:async()=>1,findFirst:async q=>{calls.push(['check',q]);return entry;},create:async q=>{calls.push(['create',q]);return {...entry,...q.data};},updateMany:async q=>{calls.push(['revoke',q]);return {count:1};},findFirstOrThrow:async()=>({...entry,status:'REVOKED',version:2,revokedAt:new Date()})},auditLog:{create:async q=>calls.push(['audit',q])}};const prisma={$transaction:async fn=>fn(tx)};assert.equal(typeof serviceModule.BlacklistService,'function');return {tx,calls,prisma,service:new serviceModule.BlacklistService(prisma)};}
test('contact normalization trims email and removes phone formatting without guessing country code',()=>{
 assert.equal(call('normalizeEmail',' Person@Example.COM '),'person@example.com');assert.equal(call('normalizePhone',' +55 (11) 1234-5678 '),'+551112345678');assert.equal(call('normalizePhone','(011) 123.4567'),'0111234567');assert.equal(call('normalizeEmail',null),null);
 for(const phone of ['123abc','12','++1234','123+456'])assert.throws(()=>call('normalizePhone',phone),e=>e.getStatus?.()===400);
 assert.throws(()=>call('normalizeEmail','not-email'),e=>e.getStatus?.()===400);
});
test('expiry is inclusive on the company date, including non-UTC midnight boundaries',async()=>{
 assert.equal(call('blacklistEffective',{status:'ACTIVE',expiresOn:new Date('2026-01-01Z')},'America/Sao_Paulo',new Date('2026-01-02T02:00:00Z')),true);
 assert.equal(call('blacklistEffective',{status:'ACTIVE',expiresOn:new Date('2026-01-01Z')},'Asia/Shanghai',new Date('2026-01-01T18:00:00Z')),false);
 assert.equal(call('blacklistEffective',{status:'REVOKED',expiresOn:null},'UTC',new Date()),false);
 assert.throws(()=>call('parseBlacklistExpiry','2026-02-30'),e=>e.getStatus?.()===400);
});
test('shared matching is tenant/contact scoped and gives a generic conflict without reason',async()=>{
 let query;const tx={tenant:{findUnique:async()=>({businessTimeZone:'Asia/Shanghai'})},blacklistEntry:{findFirst:async q=>{query=q;return {id:'secret',reason:'NEVER EXPOSE'};}}};
 await assert.rejects(call('assertNotBlacklisted',tx,'tenant',' PERSON@EXAMPLE.COM ',null,new Date('2026-01-01T18:00:00Z')),e=>e.getStatus?.()===409&&!e.message.includes('NEVER EXPOSE'));
 assert.equal(query.where.tenantId,'tenant');assert.equal(query.where.status,'ACTIVE');assert.equal(query.where.AND[0].OR[1].expiresOn.gte.toISOString(),'2026-01-02T00:00:00.000Z');assert.deepEqual(query.where.AND[1].OR,[{email:'person@example.com'}]);
 await call('assertNotBlacklisted',{},'tenant',null,null);
});
test('headquarters authorization cannot borrow unrelated TENANT permission or another blacklist action',async()=>{
 const f=fixture(),bad={...actor(),roles:[{dataScope:'ORG_SUBTREE',permissionCodes:['blacklist.read','blacklist.manage']},{dataScope:'TENANT',permissionCodes:['employees.read']}]};
 await assert.rejects(f.service.list(bad,{}),e=>e.getStatus()===403);await assert.rejects(f.service.create(bad,{fullName:'Name',phone:'12345',subjectType:'OTHER',reason:'Reason'}),e=>e.getStatus()===403);
 await assert.rejects(f.service.revoke(actor(true,false),'entry',{expectedVersion:1}),e=>e.getStatus()===403);assert.equal(f.calls.length,0);
});
test('creation requires a valid identifier, audits atomically, and normalizes facts',async()=>{
 const f=fixture();await assert.rejects(f.service.create(actor(),{fullName:'Name',subjectType:'OTHER',reason:'Reason'}),e=>e.getStatus()===400);assert.equal(f.calls.length,0);
 const result=await f.service.create(actor(),{fullName:' Name ',phone:' +55 (11) 1234-5678 ',email:null,subjectType:'OTHER',reason:' Reason ',expiresOn:null});assert.equal(result.phone,'+551112345678');assert.equal(result.fullName,'Name');assert.equal(result.reason,'Reason');assert.equal(result.effective,true);assert.ok(f.calls.some(c=>c[0]==='audit'));assert.ok(!('tenantId'in result)&&!('createdById'in result));
});
test('list validates filters and returns whitelisted records scoped to own tenant',async()=>{
 const f=fixture();const result=await f.service.list(actor(),{page:'2',pageSize:'10',status:'ACTIVE',search:'Fixture'});assert.equal(result.page,2);assert.equal(result.total,1);const query=f.calls.find(c=>c[0]==='list')[1];assert.equal(query.where.tenantId,'tenant');assert.equal(query.where.status,'ACTIVE');assert.equal(query.skip,10);assert.deepEqual(Object.keys(result.items[0]).sort(),['id','fullName','phone','email','subjectType','reason','status','expiresOn','createdAt','revokedAt','version','effective'].sort());
 for(const q of [{page:'0'},{page:'1.5'},{pageSize:'101'},{status:'EXPIRED'}])await assert.rejects(f.service.list(actor(),q),e=>e.getStatus()===400);
});
test('revoke uses tenant ACTIVE/version CAS and refuses stale, already revoked or foreign records',async()=>{
 const f=fixture();await f.service.revoke(actor(),'entry',{expectedVersion:1});const query=f.calls.find(c=>c[0]==='revoke')[1];assert.deepEqual(query.where,{id:'entry',tenantId:'tenant',status:'ACTIVE',version:1});assert.equal(query.data.status,'REVOKED');assert.deepEqual(query.data.version,{increment:1});
 const stale=fixture();stale.tx.blacklistEntry.updateMany=async()=>({count:0});await assert.rejects(stale.service.revoke(actor(),'entry',{expectedVersion:1}),e=>e.getStatus()===409);assert.equal(stale.calls.filter(c=>c[0]==='audit').length,0);
});
test('candidate creation and manual employee creation perform contact checks inside the write transaction',async()=>{
 const {HeadcountService}=load('headcount/headcount.service'),{PeopleService}=load('people/people.service');let writes=0;
 const tx={tenant:{findUnique:async()=>({businessTimeZone:'UTC'})},blacklistEntry:{findFirst:async()=>({id:'blocked'})},hCRequest:{findFirst:async()=>({id:'hc'})},candidate:{create:async()=>{writes++;}},employee:{create:async()=>{writes++;}},orgUnitVersion:{findMany:async()=>[{orgUnitId:'org',active:true,validFrom:new Date('2000-01-01Z'),validTo:null}]} };
 const prisma={hCRequest:tx.hCRequest,$transaction:async fn=>fn(tx)};const h=new HeadcountService(prisma,{}, {},{},{});
 await assert.rejects(h.createCandidate(actor(),{hcRequestId:'hc',fullName:'Candidate',email:'blocked@example.com'}),e=>e.getStatus?.()===409);
 const p=new PeopleService(prisma,{}, {},{snapshot:async()=>({id:'position',active:true,orgUnitId:'org',orgUnit:{active:true}}),assertAvailable:async()=>{}},{},{},{});
 const hr={...actor(),roles:[{dataScope:'TENANT',permissionCodes:['employees.create']}]};await assert.rejects(p.createEmployee(hr,{employeeNo:'E1',fullName:'Employee',email:'blocked@example.com',orgUnitId:'org',positionId:'position'}),e=>e.getStatus?.()===409);assert.equal(writes,0);
});
test('Offer creation, sending and acceptance each recheck current contact restrictions before domain writes',async()=>{
 const {HeadcountService}=load('headcount/headcount.service');
 for(const action of ['CREATE','SENT','ACCEPTED']){
  let writes=0;const now=new Date(),candidate={id:'candidate',fullName:'Fixture',email:'blocked@example.com',phone:null,status:'NEW'},request={id:'hc',status:'APPROVED',positionId:'position',orgUnitId:'org',neededBy:now};
  const tx={tenant:{findUnique:async()=>({businessTimeZone:'UTC'})},blacklistEntry:{findFirst:async()=>({id:'block'})},hCRequest:{findFirst:async()=>request},candidate:{findFirst:async()=>candidate,update:async()=>{writes++;}},offer:{findFirst:async()=>({id:'offer',status:action==='SENT'?'DRAFT':'SENT',candidate,hcRequest:request,hcRequestId:'hc',plannedHireDate:now,workloadFte:1}),create:async()=>{writes++;},update:async()=>{writes++;}},position:{findFirst:async()=>({id:'position'})}};
  const service=new HeadcountService({$transaction:async fn=>fn(tx)}, {},{assertAvailable:async()=>{}},{},{});
  const operation=action==='CREATE'?service.createOffer(actor(),{candidateId:'candidate',hcRequestId:'hc',plannedHireDate:now.toISOString().slice(0,10)}):service.updateOfferStatus(actor(),'offer',{status:action});
  await assert.rejects(operation,e=>e.getStatus?.()===409);assert.equal(writes,0);
 }
});
test('blacklist query DTO accepts 100 search characters and rejects 101',()=>{
 const {BlacklistQuery}=load('blacklist/blacklist.dto'),{plainToInstance}=require('class-transformer'),{validateSync}=require('class-validator');
 assert.equal(validateSync(plainToInstance(BlacklistQuery,{search:'a'.repeat(100)})).length,0);
 assert.ok(validateSync(plainToInstance(BlacklistQuery,{search:'a'.repeat(101)})).some(error=>error.property==='search'&&error.constraints?.maxLength));
});
test('blacklist input DTO caps raw formatted phone at 64 characters while retaining null optionality',()=>{
 const {CreateBlacklistInput}=load('blacklist/blacklist.dto'),{plainToInstance}=require('class-transformer'),{validateSync}=require('class-validator');
 const body={fullName:'Name',reason:'Reason',subjectType:'OTHER',phone:'1'+' '.repeat(61)+'23'};
 assert.equal(body.phone.length,64);assert.equal(validateSync(plainToInstance(CreateBlacklistInput,body)).length,0);
 assert.ok(validateSync(plainToInstance(CreateBlacklistInput,{...body,phone:body.phone+' '})).some(error=>error.property==='phone'&&error.constraints?.maxLength));
 assert.equal(validateSync(plainToInstance(CreateBlacklistInput,{...body,phone:null,email:'valid@example.invalid'})).length,0);
});
