import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire,Module} from 'node:module';
import {readFileSync,existsSync} from 'node:fs';
import path from 'node:path';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist');
const require=createRequire(path.join(build,'effect-tests.js'));require('reflect-metadata');
const files={'../attendance/attendance-effects':'attendance/attendance-effects','./attendance-time':'attendance/attendance-time'};
const loaded=new Map();
function load(relative){
 if(loaded.has(relative))return loaded.get(relative);
 const source=new URL(`../src/${relative}.ts`,import.meta.url);if(!existsSync(source))return {};
 const filename=path.join(build,relative+'.js'),mod=new Module(filename);mod.filename=filename;mod.paths=Module._nodeModulePaths(path.dirname(filename));
 const original=mod.require.bind(mod);mod.require=name=>files[name]?load(files[name]):original(name);
 mod._compile(require('typescript').transpileModule(readFileSync(source,'utf8'),{compilerOptions:{module:1,target:9,experimentalDecorators:true,emitDecoratorMetadata:true}}).outputText,filename);loaded.set(relative,mod.exports);return mod.exports;
}
const effects=load('attendance/attendance-effects'),{WorkflowService}=load('workflows/workflow.service');
const actor={tenantId:'tenant',userId:'reviewer',permissionCodes:['leave.approve','attendance.approve_correction'],roles:[]};
function fixture(type='ATTENDANCE_CORRECTION',steps=1){
 const calls=[];
 const request={id:'request',tenantId:'tenant',employeeId:'employee',workflowId:'wf',status:'PENDING',employee:{status:'ACTIVE'},workDate:new Date('2020-01-02T00:00:00Z'),requestedAt:new Date('2020-01-01T18:00:00Z'),businessTimeZone:'Asia/Shanghai',punchType:'IN'};
 const task={id:'task',status:'PENDING',instanceId:'wf',stepOrder:1,instance:{id:'wf',templateId:'template',businessType:type,businessId:'request',requesterUserId:'requester',requester:{displayName:'Requester'},status:'PENDING',currentStep:1,template:{steps:Array.from({length:steps},(_,i)=>({stepOrder:i+1,approverUserId:'reviewer'}))}}};
 const tx={user:{findMany:async()=>[]},leaveRequest:{findFirst:async q=>{calls.push(['read-leave',q]);return request;},updateMany:async q=>{calls.push(['leave',q]);return {count:1};}},leaveBalanceEntry:{findFirst:async()=>null,create:async q=>calls.push(['balance',q])},attendanceCorrection:{findFirst:async q=>{calls.push(['read-correction',q]);return request;},updateMany:async q=>{calls.push(['correction',q]);return {count:1};}},attendancePunch:{findFirst:async()=>null,create:async q=>{calls.push(['punch',q]);return {id:'punch',...q.data};}},workflowTask:{updateMany:async q=>{calls.push(['task',q]);return {count:1};},createMany:async q=>calls.push(['tasks',q]),findUniqueOrThrow:async()=>({id:'task'})},workflowInstance:{findFirst:async()=>task.instance,updateMany:async q=>{calls.push(['claim',q]);return {count:1};},update:async q=>({id:'wf',...q.data}),findUniqueOrThrow:async()=>task.instance},workflowAction:{create:async q=>calls.push(['action',q])},notification:{create:async q=>calls.push(['notification',q]),createMany:async()=>{}},auditLog:{create:async q=>calls.push(['audit',q])}};
 const prisma={...tx,workflowTask:{findFirst:async()=>task},workflowTemplateStep:{findUnique:async()=>task.instance.template.steps[0]},$transaction:async fn=>fn(tx)};
 const service=new WorkflowService(prisma,{});service.resolveAssignees=async()=>['reviewer'];
 return {tx,prisma,service,calls,request,task};
}
const apply=async(f,status='APPROVED',type='ATTENDANCE_CORRECTION')=>{assert.equal(typeof effects.applyAttendanceDecision,'function');return effects.applyAttendanceDecision(f.tx,'tenant','reviewer',type,'request','wf',status);};
test('approved correction creates one derived fact using saved timezone/date and requested instant',async()=>{
 const f=fixture();const before=new Date();await apply(f);
 const data=f.calls.find(row=>row[0]==='punch')[1].data;
 assert.equal(data.source,'CORRECTION');assert.equal(data.idempotencyKey,'correction:request');assert.equal(data.tenantId,'tenant');assert.equal(data.employeeId,'employee');assert.equal(data.type,'IN');
 assert.equal(data.businessTimeZone,'Asia/Shanghai');assert.deepEqual(data.workDate,f.request.workDate);assert.deepEqual(data.occurredAt,f.request.requestedAt);assert.ok(data.recordedAt>=before&&data.recordedAt<=new Date());
 assert.deepEqual(f.calls.find(row=>row[0]==='correction')[1].where,{id:'request',tenantId:'tenant',workflowId:'wf',status:'PENDING'});
});
test('final approval rejects unavailable employees, missing legacy zone and stale business links',async()=>{
 for(const status of ['PRE_ONBOARDING','SUSPENDED','SEPARATED','CANCELLED']){const f=fixture();f.request.employee.status=status;await assert.rejects(apply(f),e=>e.getStatus()===409);assert.equal(f.calls.filter(c=>c[0]==='punch').length,0);}
 const legacy=fixture();legacy.request.businessTimeZone=null;await assert.rejects(apply(legacy),e=>e.getStatus()===409);
 const stale=fixture();stale.tx.attendanceCorrection.findFirst=async()=>null;await assert.rejects(apply(stale),e=>e.getStatus()===409);
 const changed=fixture();changed.tx.attendanceCorrection.updateMany=async()=>({count:0});await assert.rejects(apply(changed),e=>e.getStatus()===409);
});
test('rejection creates no punch and does not require active employment or legacy timezone',async()=>{
 const f=fixture();f.request.employee.status='SEPARATED';f.request.businessTimeZone=null;await apply(f,'REJECTED');assert.equal(f.calls.filter(c=>c[0]==='punch').length,0);
});
test('leave approval rechecks employee and matches exact workflow before terminal update',async()=>{
 const f=fixture('LEAVE_REQUEST');await apply(f,'APPROVED','LEAVE_REQUEST');assert.deepEqual(f.calls.find(c=>c[0]==='leave')[1].where,{id:'request',tenantId:'tenant',workflowId:'wf',status:'PENDING'});
 const unavailable=fixture('LEAVE_REQUEST');unavailable.request.employee.status='SUSPENDED';await assert.rejects(apply(unavailable,'APPROVED','LEAVE_REQUEST'),e=>e.getStatus()===409);
});
test('reserved leave releases the hold on rejection and converts it to consumption on approval',async()=>{
 const {Prisma}=require('@northstar/database');
 for(const status of ['APPROVED','REJECTED']){
  const f=fixture('LEAVE_REQUEST');f.request.leaveTypeId='type';f.request.policyVersionId='policy';f.request.leaveUnit='HOUR';f.request.employeeId='employee';
  f.tx.leaveRequest.findFirst=async()=>f.request;f.tx.leaveBalanceEntry.findFirst=async()=>({delta:new Prisma.Decimal(-2)});
  await apply(f,status,'LEAVE_REQUEST');const rows=f.calls.filter(c=>c[0]==='balance').map(c=>c[1].data);
  assert.equal(rows.length,status==='APPROVED'?2:1);assert.equal(rows[0].kind,'RELEASE');assert.equal(rows[0].unit,'HOUR');assert.equal(Number(rows[0].delta),2);assert.equal(rows[0].actorUserId,'reviewer');assert.equal(rows[0].sourceType,'LEAVE_DECISION');assert.equal(rows[0].sourceId,'request');
  if(status==='APPROVED'){assert.equal(rows[1].kind,'CONSUMPTION');assert.equal(rows[1].unit,'HOUR');assert.equal(Number(rows[1].delta),-2);assert.equal(rows[1].actorUserId,'reviewer');}
 }
});
test('task details require matching business permission even if the task remains assigned',async()=>{
 const f=fixture();await assert.rejects(f.service.getMyTask({...actor,permissionCodes:[]},'task'),e=>e.getStatus()===403);
 const allowed=fixture();await allowed.service.getMyTask(actor,'task');const query=allowed.calls.find(c=>c[0]==='read-correction')[1];assert.equal(query.select.workDate,true);assert.equal(query.select.punchType,true);assert.equal(query.select.businessTimeZone,true);
});
test('every approval node claims pending instance/currentStep before domain or task writes',async()=>{
 for(const steps of [1,2]){const f=fixture('ATTENDANCE_CORRECTION',steps);await f.service.decide(actor,'task',{decision:'APPROVED'});const claim=f.calls.find(c=>c[0]==='claim');assert.ok(claim);assert.deepEqual(claim[1].where,{id:'wf',tenantId:'tenant',status:'PENDING',currentStep:1});assert.ok(f.calls.indexOf(claim)<f.calls.findIndex(c=>c[0]==='task'));assert.equal(f.calls.filter(c=>c[0]==='punch').length,steps===1?1:0);}
});
test('withdrawn or advanced instance prevents even intermediate decisions',async()=>{
 const f=fixture('ATTENDANCE_CORRECTION',2);f.tx.workflowInstance.updateMany=async()=>({count:0});await assert.rejects(f.service.decide(actor,'task',{decision:'APPROVED'}),e=>e.getStatus()===409);assert.equal(f.calls.filter(c=>c[0]==='task'||c[0]==='punch').length,0);
});
test('duplicate daily punch and Serializable conflicts map to HTTP409',async()=>{
 const {Prisma}=require('@northstar/database');
 for(const code of ['P2002','P2034']){const f=fixture();f.tx.attendancePunch.create=async()=>{throw new Prisma.PrismaClientKnownRequestError('conflict',{code,clientVersion:'test'});};await assert.rejects(f.service.decide(actor,'task',{decision:'APPROVED'}),e=>e.getStatus()===409);}
});
test('withdraw helper atomically claims own pending instance then skips tasks and records effects',async()=>{
 const f=fixture('LEAVE_REQUEST');assert.equal(typeof f.service.withdrawInTransaction,'function');await f.service.withdrawInTransaction(f.tx,{...actor,userId:'requester'},'LEAVE_REQUEST','request','wf');
 const claim=f.calls.find(c=>c[0]==='claim')[1];assert.equal(claim.where.requesterUserId,'requester');assert.equal(claim.where.businessId,'request');assert.equal(claim.where.businessType,'LEAVE_REQUEST');assert.equal(claim.where.status,'PENDING');assert.equal(claim.data.status,'CANCELLED');
 assert.equal(f.calls.find(c=>c[0]==='task')[1].data.status,'SKIPPED');assert.equal(f.calls.find(c=>c[0]==='action')[1].data.action,'WITHDRAWN');assert.ok(f.calls.some(c=>c[0]==='notification'));assert.ok(f.calls.some(c=>c[0]==='audit'));
 const conflict=fixture();conflict.tx.workflowInstance.updateMany=async()=>({count:0});await assert.rejects(conflict.service.withdrawInTransaction(conflict.tx,actor,'ATTENDANCE_CORRECTION','request','wf'),e=>e.getStatus()===409);assert.equal(conflict.calls.length,0);
});

test('correction approval checks existing legacy and new punches by saved-zone day before deriving a fact',async()=>{
 for(const workDate of [null,new Date('2020-01-02T00:00:00Z')]){
  const f=fixture();let query;
  f.tx.attendancePunch.findFirst=async q=>{query=q;return {id:'existing-punch',workDate};};
  await assert.rejects(apply(f),e=>e.getStatus?.()===409);
  assert.deepEqual(query.where,{tenantId:'tenant',employeeId:'employee',type:'IN',occurredAt:{gte:new Date('2020-01-01T16:00:00Z'),lt:new Date('2020-01-02T16:00:00Z')}});
  assert.equal(f.calls.filter(c=>c[0]==='punch'||c[0]==='correction').length,0);
 }
});
