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
const actor={tenantId:'tenant',userId:'user',employeeId:'employee',roles:[]};
function fixture(){
 const reads=[];const tx={employee:{findFirst:async q=>{reads.push(q);return{id:'employee',userId:'user',employeeNo:'E1',fullName:'Employee',email:'own@example.invalid',phone:null,status:'ACTIVE',profileVersion:1,hireDate:new Date('2026-01-01Z'),positionId:'old',passwordHash:'must never escape'};}},employmentAssignment:{findFirst:async()=>({positionId:'effective'})},grade:{findFirst:async()=>({id:'grade',code:'G1',name:'Level 1'})}};
 const prisma={$transaction:async(fn,o)=>{assert.equal(o.isolationLevel,'RepeatableRead');return fn(tx);}};
 const ledger={snapshot:async()=>({id:'effective',code:'P1',title:'Effective',gradeId:'grade',orgUnit:{id:'org',code:'O1',name:'Current organization',type:'DEPARTMENT'}})};
 return{reads,tx,service:new PeopleService(prisma,{}, {},ledger,{},{},{})};
}
test('self profile uses bound account and explicit safe fields with effective primary position',async()=>{
 const f=fixture(),result=await f.service.selfProfile(actor);assert.equal(result.linked,true);assert.deepEqual(f.reads[0].where,{tenantId:'tenant',id:'employee',userId:'user'});
 assert.deepEqual(Object.keys(result.profile).sort(),['id','employeeNo','fullName','email','phone','hireDate','status','profileVersion','organization','position'].sort());
 assert.equal(result.profile.position.id,'effective');assert.equal(result.profile.position.grade.name,'Level 1');assert.ok(!JSON.stringify(result).includes('must never escape'));
});
test('unlinked or stale account binding does not disclose another employee',async()=>{
 const f=fixture();assert.equal((await f.service.selfProfile({...actor,employeeId:null})).linked,false);assert.equal(f.reads.length,0);
 f.tx.employee.findFirst=async()=>null;assert.deepEqual((await f.service.selfProfile(actor)).profile,null);
});
test('self profile does not invent current organization when no effective assignment exists',async()=>{
 const f=fixture();f.tx.employmentAssignment.findFirst=async()=>null;const result=await f.service.selfProfile(actor);assert.equal(result.profile.position,null);assert.equal(result.profile.organization,null);
});
test('employee form options require create permission on the same tenant-wide grant',async()=>{
 const f=fixture();await assert.rejects(f.service.employeeFormOptions({...actor,roles:[{dataScope:'SELF',permissionCodes:['employees.create']},{dataScope:'TENANT',permissionCodes:['organization.read']}]}),e=>e.getStatus()===403);
});
