import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist');
const require=createRequire(path.join(build,'tests.js'));require('reflect-metadata');
const {WorkflowService}=require(path.join(build,'workflows/workflow.service.js'));
function setup(decision='APPROVED',stepCount=1) {
  const calls=[];
  const task={id:'task',status:'PENDING',instanceId:'wf',stepOrder:1,instance:{businessType:'EMPLOYEE_TRANSFER',businessId:'change',requesterUserId:'requester',status:'PENDING',currentStep:1,template:{steps:Array.from({length:stepCount},(_,i)=>({stepOrder:i+1,approverUserId:'reviewer'}))}}};
  const tx={user:{findMany:async()=>[]},workflowTask:{updateMany:async q=>{calls.push(['task',q]);return {count:1};},createMany:async()=>{},findUniqueOrThrow:async()=>({id:'task',status:decision})},workflowInstance:{updateMany:async q=>{calls.push(['instance',q]);return {count:1};},update:async q=>({id:'wf',...q.data})},workflowAction:{create:async()=>{}},auditLog:{create:async()=>{}},notification:{create:async()=>{},createMany:async()=>{}}};
  const prisma={workflowTask:{findFirst:async()=>task},$transaction:async fn=>fn(tx)};
  const changes={decideInTransaction:async(client,actor,changeId,workflowId,status)=>{assert.equal(client,tx);calls.push(['business',changeId,workflowId,status]);}};
  const service=new WorkflowService(prisma,{},changes);service.resolveAssignees=async()=>['reviewer'];
  const actor={tenantId:'tenant',userId:'reviewer',permissionCodes:['employees.transfer'],roles:[]};
  return {calls,service,actor,task};
}
test('employee transfer rejection records decision without executing a transfer',async()=>{
 const {service,actor,calls}=setup('REJECTED');const result=await service.decide(actor,'task',{decision:'REJECTED'});
 assert.equal(result.workflow.status,'REJECTED');assert.deepEqual(calls.find(x=>x[0]==='business'),['business','change','wf','REJECTED']);
});
test('final approval executes employee change within the workflow transaction',async()=>{
 const {service,actor,calls}=setup();const result=await service.decide(actor,'task',{decision:'APPROVED'});
 assert.equal(result.workflow.status,'APPROVED');assert.deepEqual(calls.find(x=>x[0]==='business'),['business','change','wf','APPROVED']);
});
test('intermediate employee change approval never applies final personnel changes',async()=>{
 const {service,actor,calls}=setup('APPROVED',2);await service.decide(actor,'task',{decision:'APPROVED'});
 assert.equal(calls.filter(x=>x[0]==='business').length,0);
});
