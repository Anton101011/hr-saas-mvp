import test from 'node:test';import assert from 'node:assert/strict';import {createRequire,Module} from 'node:module';import {readFileSync,existsSync} from 'node:fs';import path from 'node:path';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist'),require=createRequire(path.join(build,'audit-tests.js'));require('reflect-metadata');
function load(relative){const source=new URL(`../src/${relative}.ts`,import.meta.url);if(!existsSync(source))return {};const filename=path.join(build,relative+'.js'),mod=new Module(filename);mod.filename=filename;mod.paths=Module._nodeModulePaths(path.dirname(filename));mod._compile(require('typescript').transpileModule(readFileSync(source,'utf8'),{compilerOptions:{module:1,target:9,experimentalDecorators:true,emitDecoratorMetadata:true}}).outputText,filename);return mod.exports;}
const {AuditQueryService}=load('audit/audit-query.service');
const actor={tenantId:'tenant',userId:'reader',permissionCodes:['audit.read'],roles:[{dataScope:'TENANT',permissionCodes:['audit.read']}]};
const resourceId='cd48c14a-dfbc-4564-8638-c181286e9fae',actorId='8915108c-ad0c-44d0-ae0e-ec2ada4fb92e';
function fixture(){assert.equal(typeof AuditQueryService,'function');const calls=[];let options;const row={id:'log',tenantId:'tenant',actorUserId:actorId,actor:{id:actorId,displayName:'Audit actor',email:'EMAIL_CANARY',employee:{phone:'PHONE_CANARY'}},action:'employee.create',resourceType:'employee',resourceId,summary:'SUMMARY_CANARY',ipAddress:'IP_CANARY',createdAt:new Date('2026-01-02Z')};const tx={auditLog:{findMany:async q=>{calls.push(['items',q]);return [row];},count:async q=>{calls.push(['count',q]);return 1;}}};return {calls,row,get options(){return options;},service:new AuditQueryService({$transaction:async(fn,opts)=>{options=opts;return fn(tx);}})};}
test('audit query requires TENANT from the same permission and never borrows unrelated grant',async()=>{
 for(const roles of [[],[{dataScope:'SELF',permissionCodes:['audit.read']}],[{dataScope:'ORG_SUBTREE',permissionCodes:['audit.read']},{dataScope:'TENANT',permissionCodes:['employees.read']}]]){const f=fixture();await assert.rejects(f.service.list({...actor,roles},{}),e=>e.getStatus()===403);assert.equal(f.calls.length,0);}
});
test('audit list and count share a read snapshot, tenant filters and stable descending order',async()=>{
 const f=fixture();const result=await f.service.list(actor,{page:'2',pageSize:'10',actorUserId:actorId,resourceType:'employee',resourceId,action:'employee.create',from:'2026-01-01T08:00:00+08:00',to:'2026-02-01T00:00:00Z'});
 assert.equal(f.options.isolationLevel,'RepeatableRead');assert.deepEqual(f.calls[0][1].where,f.calls[1][1].where);
 assert.deepEqual(f.calls[0][1].where,{tenantId:'tenant',actorUserId:actorId,resourceType:'employee',resourceId,action:'employee.create',createdAt:{gte:new Date('2026-01-01T00:00:00Z'),lt:new Date('2026-02-01T00:00:00Z')}});
 assert.deepEqual(f.calls[0][1].orderBy,[{createdAt:'desc'},{id:'desc'}]);assert.equal(f.calls[0][1].skip,10);assert.equal(f.calls[0][1].take,10);assert.equal(result.page,2);assert.equal(result.pageSize,10);assert.equal(result.total,1);
});
test('audit projections contain only safe metadata even if a delegate returns private columns',async()=>{
 const f=fixture(),result=await f.service.list(actor,{});assert.deepEqual(Object.keys(result).sort(),['items','page','pageSize','total']);assert.equal(result.page,1);assert.equal(result.pageSize,20);
 assert.deepEqual(result.items,[{id:'log',actor:{id:actorId,displayName:'Audit actor'},action:'employee.create',resourceType:'employee',resourceId,createdAt:'2026-01-02T00:00:00.000Z'}]);assert.ok(!JSON.stringify(result).includes('CANARY'));
 assert.deepEqual(f.calls[0][1].select,{id:true,actor:{select:{id:true,displayName:true}},action:true,resourceType:true,resourceId:true,createdAt:true});
});
test('invalid pagination, UUIDs, timestamps and reversed or empty intervals fail before database reads',async()=>{
 for(const query of [{page:'0'},{page:'1.5'},{pageSize:'101'},{page:'999999999999'},{actorUserId:'bad'},{resourceId:'bad'},{from:'2026-01-01T00:00:00'},{from:'2026-02-30T00:00:00Z'},{from:'2026-01-02T00:00:00Z',to:'2026-01-01T00:00:00Z'},{from:'2026-01-01T00:00:00Z',to:'2026-01-01T00:00:00Z'},{action:'a'.repeat(101)},{resourceType:'a'.repeat(101)}]){const f=fixture();await assert.rejects(f.service.list(actor,query),e=>e.getStatus()===400);assert.equal(f.calls.length,0);}
});
test('query DTO accepts 100-character filters and rejects excess, nonstrings and unknown search/identity fields',()=>{
 const {AuditQueryDto}=load('audit/audit-query.dto');assert.equal(typeof AuditQueryDto,'function');const {plainToInstance}=require('class-transformer'),{validateSync}=require('class-validator');
 const validate=query=>validateSync(plainToInstance(AuditQueryDto,query),{whitelist:true,forbidNonWhitelisted:true});
 assert.equal(validate({action:'a'.repeat(100),resourceType:'r'.repeat(100),actorUserId:actorId,resourceId}).length,0);
 for(const q of [{action:'a'.repeat(101)},{resourceType:'r'.repeat(101)},{action:['employee.create']},{actorUserId:'bad'},{summary:'CANARY'},{search:'CANARY'},{tenantId:'foreign'}])assert.ok(validate(q).length>0);
});
