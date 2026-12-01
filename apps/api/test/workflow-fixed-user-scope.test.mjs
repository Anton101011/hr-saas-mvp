import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire, Module } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist');
const require=createRequire(path.join(build,'test-loader.js'));require('reflect-metadata');
const filename=path.join(build,'workflows/workflow.service.js'),mod=new Module(filename);mod.filename=filename;mod.paths=Module._nodeModulePaths(path.dirname(filename));
mod._compile(require('typescript').transpileModule(readFileSync(new URL('../src/workflows/workflow.service.ts',import.meta.url),'utf8'),{compilerOptions:{module:1,target:9,experimentalDecorators:true,emitDecoratorMetadata:true}}).outputText,filename);
const {WorkflowService}=mod.exports;
const direct=(scope='TENANT',roots=[],permissions=['leave.approve'])=>({userId:'reviewer',role:{id:'role',active:true,dataScope:scope,orgScopes:roots.map(orgUnitId=>({orgUnitId})),permissions:permissions.map(permissionCode=>({permissionCode}))}});
function fixture({directRoles=[direct()],derived=false}={}){
 const calls=[];
 const tx={
  user:{findFirst:async q=>{calls.push(['user',q]);return{id:'reviewer',status:'ACTIVE'};},findMany:async()=>[]},
  leaveRequest:{findFirst:async q=>q.select?.employee?{employee:{userId:'beneficiary',orgUnitId:'business'}}:{startAt:new Date('2026-11-01Z'),endAt:new Date('2026-11-02Z'),reason:'PRIVATE_SCOPE_REASON',leaveTypeNameSnapshot:'Frozen',leaveType:{name:'Current'}}},
  orgUnitVersion:{findMany:async()=>[{orgUnitId:'company',parentOrgUnitId:null},{orgUnitId:'allowed',parentOrgUnitId:'company'},{orgUnitId:'business',parentOrgUnitId:'company'}]},
  userRole:{findMany:async q=>{calls.push(['roles',q]);return directRoles;}},
  employmentAssignment:{findMany:async()=>derived?[{id:'assignment',employeeId:'reviewer-employee',positionId:'reviewer-position',kind:'PRIMARY',employee:{id:'reviewer-employee',userId:'reviewer'}}]:[]},
  employeeStatusPeriod:{findMany:async()=>derived?[{employeeId:'reviewer-employee',status:'ACTIVE'}]:[]},
  positionVersion:{findMany:async()=>derived?[{positionId:'reviewer-position',orgUnitId:'business',active:true}]:[]},
  positionRoleMapping:{findMany:async()=>derived?[{positionId:'reviewer-position',assignmentKinds:['PRIMARY'],role:{id:'derived-role',active:true,dataScope:'ORG_SUBTREE',permissions:[{permissionCode:'leave.approve'}]}}]:[]},
  workflowTask:{findFirst:async()=>({id:'task',assigneeUserId:'reviewer',instance:{templateId:'template',businessType:'LEAVE_REQUEST',businessId:'request',requesterUserId:'requester',requester:{displayName:'Requester'}}})},
  workflowTemplateStep:{findUnique:async()=>({approverUserId:'reviewer',approverRoleId:null,approverOrgLeader:false})},
 };
 return{tx,calls,service:new WorkflowService(tx,{})};
}
const resolve=f=>f.service.resolveAssignees(f.tx,'tenant','reviewer',null,'requester','LEAVE_REQUEST','request',false);
const denied=e=>typeof e.getStatus==='function'&&[400,403].includes(e.getStatus());
test('named approver outside the same-permission SELECTED_ORGS scope is rejected',async()=>{
 const f=fixture({directRoles:[direct('SELECTED_ORGS',['allowed'])]});await assert.rejects(resolve(f),denied);
});
test('named approver cannot borrow unrelated TENANT scope for a narrow approval grant',async()=>{
 const f=fixture({directRoles:[direct('ORG_SUBTREE',['allowed']),direct('TENANT',[],['hc.read'])]});await assert.rejects(resolve(f),denied);
});
test('named approver retains same-permission TENANT or matching selected-organization access',async()=>{
 for(const role of [direct(),direct('SELECTED_ORGS',['business']),direct('ORG_SUBTREE',['company'])])assert.deepEqual(await resolve(fixture({directRoles:[role]})),['reviewer']);
});
test('named approver may use an effective position-derived grant covering the business organization',async()=>{
 assert.deepEqual(await resolve(fixture({directRoles:[],derived:true})),['reviewer']);
 const f=fixture({directRoles:[],derived:true});f.tx.positionRoleMapping.findMany=async()=>[{positionId:'reviewer-position',assignmentKinds:['SECONDARY'],role:{active:true,dataScope:'ORG_SUBTREE',permissions:[{permissionCode:'leave.approve'}]}}];await assert.rejects(resolve(f),denied);
});
test('named task detail revalidates current grants instead of stale actor permission union',async()=>{
 const actor={tenantId:'tenant',userId:'reviewer',permissionCodes:['leave.approve'],roles:[{dataScope:'TENANT',permissionCodes:['leave.approve']}]};
 const removed=fixture({directRoles:[]});await assert.rejects(removed.service.getMyTask(actor,'task'),denied);
 const moved=fixture({directRoles:[direct('SELECTED_ORGS',['allowed']),direct('TENANT',[],['hc.read'])]});await assert.rejects(moved.service.getMyTask(actor,'task'),denied);
 const allowed=fixture();assert.equal((await allowed.service.getMyTask(actor,'task')).business.reason,'PRIVATE_SCOPE_REASON');
});
test('owned decided or withdrawn tasks return409 while unknown or foreign tasks remain404',async()=>{
 const actor={tenantId:'tenant',userId:'reviewer',permissionCodes:['leave.approve'],roles:[]};
 for(const status of ['SKIPPED','APPROVED','REJECTED']){
  let query;const service=new WorkflowService({workflowTask:{findFirst:async q=>{query=q;return q.where.status&&q.where.status!==status?null:{id:'task',status};}},$transaction:async()=>{throw new Error('No transaction for an already-decided task');}},{});
  await assert.rejects(service.decide(actor,'task',{decision:'APPROVED'}),e=>e.getStatus()===409);
  assert.deepEqual(query.where,{id:'task',tenantId:'tenant',assigneeUserId:'reviewer'});
 }
 const absent=new WorkflowService({workflowTask:{findFirst:async q=>{assert.equal(q.where.tenantId,'tenant');assert.equal(q.where.assigneeUserId,'reviewer');return null;}}},{});
 await assert.rejects(absent.decide(actor,'missing-or-foreign',{decision:'APPROVED'}),e=>e.getStatus()===404);
});
