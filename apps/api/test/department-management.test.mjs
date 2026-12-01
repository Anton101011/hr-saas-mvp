import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire,Module} from 'node:module';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
const build=process.env.HR_API_BUILD||'/tmp/hr-org-tools/api-build';
const require=createRequire(path.join(build,'test-entry.js'));require('reflect-metadata');const ts=require('typescript');
const file=path.join(build,'people/department-management.service.js'),mod=new Module(file);mod.filename=file;mod.paths=Module._nodeModulePaths(path.dirname(file));
mod._compile(ts.transpileModule(readFileSync(new URL('../src/people/department-management.service.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,experimentalDecorators:true,emitDecoratorMetadata:true}}).outputText,file);
const {DepartmentManagementService}=mod.exports;
const tenantId=randomUUID(),actor={tenantId,userId:randomUUID(),roles:[{dataScope:'TENANT',permissionCodes:['organization.create']}]};
const status=code=>error=>error.getStatus?.()===code;
function fixture(){
 const orgs=[],versions=[],bindings=[],audits=[],ranges=[];
 const tx={orgUnit:{findMany:async({where})=>{assert.equal(where.tenantId,tenantId);return orgs;},create:async({data})=>{const row={id:randomUUID(),...data};orgs.push(row);return row;}},orgUnitVersion:{findMany:async({where})=>{assert.equal(where.tenantId,tenantId);return versions;},create:async({data})=>{const row={id:randomUUID(),validTo:null,...data};versions.push(row);return row;}},costCenter:{findMany:async({where})=>{assert.equal(where.tenantId,tenantId);return[];}},orgLeadershipBinding:{create:async({data})=>{bindings.push(data);return data;}},auditLog:{create:async({data})=>audits.push(data)}};
 const service=new DepartmentManagementService({$transaction:async(fn,options)=>{assert.equal(options.isolationLevel,'Serializable');return fn(tx);}},{assertDefinitionRange:async(...args)=>ranges.push(args)});
 return {service,tx,orgs,versions,bindings,audits,ranges};
}
test('creates metadata, version and primary and acting position anchors together',async()=>{
 const f=fixture(),primaryPositionId=randomUUID(),actingPositionId=randomUUID();
 const result=await f.service.create(actor,{code:' ENG ',name:' Engineering ',type:'DEPARTMENT',primaryPositionId,actingPositionId,actingValidTo:'2099-02-01T00:00:00Z',effectiveAt:'2099-01-01T00:00:00Z',reason:' Launch '});
 assert.equal(result.code,'ENG');assert.equal(f.versions[0].code,undefined);assert.equal(f.versions.length,1);assert.equal(f.bindings.length,2);assert.equal(f.ranges.length,2);assert.equal(f.bindings[0].positionId,primaryPositionId);assert.equal(f.bindings[1].kind,'ACTING');assert.equal(f.audits.length,1);
});
test('create refuses unknown fields, expired acting role and foreign parent before writes',async()=>{
 for(const extra of [{rogue:true},{actingPositionId:randomUUID()},{parentId:randomUUID()}]){
  const f=fixture();await assert.rejects(f.service.create(actor,{code:'X',name:'X',type:'DEPARTMENT',reason:'test',...extra}),status(400));assert.equal(f.orgs.length,0);
 }
});
test('import sorts parent references and creates every row only after validation',async()=>{
 const f=fixture();const result=await f.service.import(actor,{rows:[{code:'CHILD',name:'Child',type:'DEPARTMENT',parentCode:'ROOT'},{code:'ROOT',name:'Root',type:'COMPANY'}],reason:'Import'});
 assert.equal(result.createdCount,2);assert.equal(f.orgs[0].code,'ROOT');assert.equal(f.orgs[1].parentId,f.orgs[0].id);assert.equal(f.versions.length,2);
});
test('invalid batch rejects duplicate codes, cycles, missing parents, inactive cost centers and parent date gaps without writes',async()=>{
 const base={name:'Test',type:'DEPARTMENT'};
 for(const rows of [[{...base,code:'X'},{...base,code:' X '}],[{...base,code:'X',parentCode:'Y'},{...base,code:'Y',parentCode:'X'}],[{...base,code:'X',parentCode:'missing'}],[{...base,code:'X',costCenterCode:'foreign'}],[{...base,code:'X',parentCode:'Y',effectiveAt:'2098-01-01T00:00:00Z'},{...base,code:'Y',effectiveAt:'2099-01-01T00:00:00Z'}]]){
  const f=fixture();await assert.rejects(f.service.import(actor,{rows,reason:'Import'}));assert.equal(f.orgs.length,0);assert.equal(f.versions.length,0);assert.equal(f.audits.length,0);
 }
});
test('create rejects parent coverage gaps across future versions',async()=>{
 const f=fixture(),parentId=randomUUID();f.orgs.push({id:parentId,code:'P'});f.versions.push({orgUnitId:parentId,parentOrgUnitId:null,active:true,validFrom:new Date('2020-01-01Z'),validTo:new Date('2099-02-01Z')});
 await assert.rejects(f.service.create(actor,{code:'C',name:'Child',type:'DEPARTMENT',parentId,effectiveAt:'2099-01-01T00:00:00Z',reason:'test'}));assert.equal(f.orgs.length,1);
});
test('tenant scope cannot be borrowed from another permission',async()=>{
 const f=fixture();await assert.rejects(f.service.create({...actor,roles:[{dataScope:'SELF',permissionCodes:['organization.create']},{dataScope:'TENANT',permissionCodes:['other']}]},{code:'X',name:'X',type:'DEPARTMENT',reason:'test'}),status(403));
});
test('create rejects a cross-tenant or inactive position without creating metadata',async()=>{
 const f=fixture();const service=new DepartmentManagementService({$transaction:fn=>fn(f.tx)},{assertDefinitionRange:async()=>{throw Object.assign(Error('Position reporting range: No active definition'),{getStatus:()=>409});}});
 await assert.rejects(service.create(actor,{code:'X',name:'X',type:'DEPARTMENT',primaryPositionId:randomUUID(),reason:'test'}),status(409));assert.equal(f.orgs.length,0);assert.equal(f.versions.length,0);
});
test('import refuses existing tenant codes and past-history dates',async()=>{
 const f=fixture();f.orgs.push({id:randomUUID(),code:'EXISTING'});
 await assert.rejects(f.service.import(actor,{rows:[{code:'EXISTING',name:'Existing',type:'DEPARTMENT'}],reason:'test'}),status(409));
 await assert.rejects(f.service.import(actor,{rows:[{code:'PAST',name:'Past',type:'DEPARTMENT',effectiveAt:'2020-01-01T00:00:00Z'}],reason:'test'}),status(400));assert.equal(f.orgs.length,1);assert.equal(f.versions.length,0);
});
test('DTO validation refuses unknown nested columns, missing timezone and batches above 200',async()=>{
 const {validate}=require('class-validator'),{plainToInstance}=require('class-transformer');
 const {DepartmentImportDto}=require('./people/department-management.dto.js');
 for(const data of [{rows:[{code:'X',name:'X',type:'DEPARTMENT',roleId:randomUUID()}],reason:'test'},{rows:[{code:'X',name:'X',type:'DEPARTMENT',effectiveAt:'2099-01-01T00:00:00'}],reason:'test'},{rows:Array.from({length:201},(_,i)=>({code:`D${i}`,name:'D',type:'DEPARTMENT'})),reason:'test'}]){
  const errors=await validate(plainToInstance(DepartmentImportDto,data),{whitelist:true,forbidNonWhitelisted:true});assert.ok(errors.length);
 }
});
