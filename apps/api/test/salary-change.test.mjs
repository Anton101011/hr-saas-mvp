import test from 'node:test';import assert from 'node:assert/strict';import {createRequire,Module} from 'node:module';import {readFileSync,existsSync} from 'node:fs';import path from 'node:path';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist'),require=createRequire(path.join(build,'salary-tests.js'));require('reflect-metadata');const {Prisma}=require('@northstar/database');
function load(relative){const source=new URL(`../src/${relative}.ts`,import.meta.url);if(!existsSync(source))return {};const filename=path.join(build,relative+'.js'),mod=new Module(filename);mod.filename=filename;mod.paths=Module._nodeModulePaths(path.dirname(filename));mod._compile(require('typescript').transpileModule(readFileSync(source,'utf8'),{compilerOptions:{module:1,target:9,experimentalDecorators:true,emitDecoratorMetadata:true}}).outputText,filename);return mod.exports;}
const {SalaryChangeService}=load('payroll/salary-change.service'),{WorkflowService}=load('workflows/workflow.service');
const employeeId='8e2438b8-664a-4801-8dda-c079cd8881bb',actor={tenantId:'tenant',userId:'hr',roles:[{dataScope:'SELECTED_ORGS',permissionCodes:['payroll.salary_change'],orgUnitIds:['org']}],permissionCodes:['payroll.salary_change']};
const row={id:'salary',tenantId:'tenant',employeeId,requesterUserId:'hr',employee:{id:employeeId,employeeNo:'E1',fullName:'Employee',status:'ACTIVE',userId:'beneficiary',orgUnitId:'org',email:'NEVER_EMAIL'},oldAmount:new Prisma.Decimal('999123.4'),newAmount:new Prisma.Decimal('1000123.45'),currency:'USD',effectiveOn:new Date('2026-12-01Z'),reason:'PRIVATE_SALARY_REASON',status:'PENDING',workflowId:'wf',version:1,createdAt:new Date('2026-11-01Z')};
const input={employeeId,oldAmount:'999123.4',newAmount:'1000123.45',currency:'USD',effectiveOn:'2026-12-01',reason:'PRIVATE_SALARY_REASON'};
function fixture(){assert.equal(typeof SalaryChangeService,'function');const calls=[];let options;const tx={employee:{findFirst:async q=>{calls.push(['employee',q]);return row.employee;},findMany:async q=>{calls.push(['options',q]);return [row.employee];}},salaryChange:{findMany:async q=>{calls.push(['list',q]);return [row];},count:async q=>{calls.push(['count',q]);return 1;},findFirst:async()=>row,findFirstOrThrow:async()=>row,create:async q=>{calls.push(['create',q]);return {...row,...q.data};},update:async()=>row,updateMany:async q=>{calls.push(['business',q]);return {count:1};}},auditLog:{create:async q=>calls.push(['audit',q])}};const scope={tenantId:'tenant',id:employeeId};const scopes={where:async(a,p)=>{assert.equal(a,actor);assert.equal(p,'payroll.salary_change');return scope;}};const workflows={startInTransaction:async(client,a,type,id)=>{assert.equal(client,tx);assert.equal(type,'SALARY_CHANGE');calls.push(['start',id]);return {id:'wf'};},withdrawInTransaction:async(client,a,type,id,wf)=>{assert.equal(client,tx);assert.equal(type,'SALARY_CHANGE');calls.push(['withdraw',id,wf]);}};const prisma={$transaction:async(fn,opts)=>{options=opts;const start=calls.length;try{return await fn(tx);}catch(error){calls.splice(start);throw error;}}};return {tx,calls,scopes,workflows,scope,get options(){return options;},service:new SalaryChangeService(prisma,scopes,workflows)};}
test('salary list and employee options use their own employee permission scope and safe projections',async()=>{
 const f=fixture();const page=await f.service.list(actor,{page:'2',pageSize:'10',employeeId,status:'PENDING'});assert.equal(f.options.isolationLevel,'RepeatableRead');assert.equal(page.page,2);assert.equal(page.items[0].oldAmount,'999123.40');assert.deepEqual(Object.keys(page.items[0]).sort(),['id','employee','requesterUserId','oldAmount','newAmount','currency','effectiveOn','reason','status','workflowId','version','createdAt'].sort());assert.deepEqual(page.items[0].employee,{id:employeeId,employeeNo:'E1',fullName:'Employee'});assert.equal(f.calls.find(c=>c[0]==='list')[1].where.tenantId,'tenant');
 const options=await f.service.employeeOptions(actor,{search:'E1'});assert.deepEqual(options,[{id:employeeId,employeeNo:'E1',fullName:'Employee'}]);assert.equal(f.calls.find(c=>c[0]==='options')[1].take,20);
 const bad={...actor,roles:[{dataScope:'TENANT',permissionCodes:['employees.read']}],permissionCodes:['payroll.salary_change']};await assert.rejects(f.service.list(bad,{}),e=>e.getStatus()===403);
});
test('create persists decimal strings exactly and starts workflow/audit in one transaction without sensitive audit content',async()=>{
 const f=fixture();const result=await f.service.create(actor,input);assert.equal(result.oldAmount,'999123.40');assert.equal(result.newAmount,'1000123.45');assert.equal(f.options.isolationLevel,'Serializable');assert.ok(f.calls.some(c=>c[0]==='start'));
 const data=f.calls.find(c=>c[0]==='create')[1].data;assert.equal(data.oldAmount.toFixed(2),'999123.40');assert.equal(data.requesterUserId,'hr');assert.ok(!JSON.stringify(f.calls.filter(c=>c[0]==='audit')).includes('PRIVATE_SALARY_REASON'));assert.ok(!JSON.stringify(f.calls.filter(c=>c[0]==='audit')).includes('999123'));
});
test('missing approval template rolls back request, audit and workflow intent',async()=>{
 const f=fixture();f.workflows.startInTransaction=async()=>{throw Error('No active workflow template');};await assert.rejects(f.service.create(actor,input),/No active workflow template/);assert.equal(f.calls.length,0);
});
test('a serialization conflict during salary request creation is reported as HTTP 409',async()=>{
 const f=fixture();f.workflows.startInTransaction=async()=>{throw new Prisma.PrismaClientKnownRequestError('Concurrent change',{code:'P2034',clientVersion:'test'});};
 await assert.rejects(f.service.create(actor,input),e=>e.getStatus?.()===409);assert.deepEqual(f.calls,[]);
});
test('money/date/currency inputs reject invalid precision, overflow, signs and exponents before writes',async()=>{
 for(const invalid of [{oldAmount:'-1'},{newAmount:'1.001'},{newAmount:'1000000000000.00'},{oldAmount:'1e3'},{oldAmount:1},{currency:'usd'},{effectiveOn:'2026-02-30'},{reason:' '}]){const f=fixture();await assert.rejects(f.service.create(actor,{...input,...invalid}),e=>e.getStatus()===400);assert.equal(f.calls.length,0);}
 const f=fixture();await f.service.create(actor,{...input,oldAmount:'0',newAmount:'999999999999.99'});assert.equal(f.calls.find(c=>c[0]==='create')[1].data.newAmount.toFixed(2),'999999999999.99');
});
test('withdraw locks workflow and tasks before claiming requester-owned scoped pending business version',async()=>{
 const f=fixture();await f.service.withdraw(actor,'salary',{expectedVersion:1});assert.ok(f.calls.findIndex(c=>c[0]==='withdraw')<f.calls.findIndex(c=>c[0]==='business'));const q=f.calls.find(c=>c[0]==='business')[1];assert.equal(q.where.requesterUserId,'hr');assert.equal(q.where.version,1);assert.equal(q.where.status,'PENDING');assert.equal(q.where.workflowId,'wf');assert.equal(q.data.status,'CANCELLED');assert.deepEqual(q.data.version,{increment:1});
 const stale=fixture();await assert.rejects(stale.service.withdraw(actor,'salary',{expectedVersion:2}),e=>e.getStatus()===409);assert.equal(stale.calls.length,0);
});
test('new requests reject unavailable or out-of-scope employees and withdrawn requests remain immutable',async()=>{
 for(const status of ['PRE_ONBOARDING','SUSPENDED','SEPARATED','CANCELLED','ACTIVE','PENDING_EXIT']){
  const f=fixture();f.tx.employee.findFirst=async q=>q.where.AND[1].status.in.includes(status)?{id:employeeId}:null;
  if(['ACTIVE','PENDING_EXIT'].includes(status))await f.service.create(actor,input);
  else {await assert.rejects(f.service.create(actor,input),e=>e.getStatus()===404);assert.equal(f.calls.length,0);}
 }
 const foreign=fixture();foreign.tx.salaryChange.findFirst=async()=>null;await assert.rejects(foreign.service.withdraw(actor,'salary',{expectedVersion:1}),e=>e.getStatus()===404);
});
function workflowFixture(employeeStatus='ACTIVE'){
 const calls=[],order=[],compensation=[],task={id:'task',status:'PENDING',instanceId:'wf',stepOrder:1,instance:{id:'wf',requesterUserId:'requester',businessType:'SALARY_CHANGE',businessId:'salary',status:'PENDING',currentStep:1,template:{steps:[{stepOrder:1,approverUserId:'reviewer'}]}}};
 const tx={user:{findMany:async()=>[]},workflowInstance:{updateMany:async()=>{order.push('instance');return {count:1};},update:async({data})=>data},workflowTask:{updateMany:async()=>{order.push('task');return {count:1};},findUniqueOrThrow:async()=>({id:'task'})},workflowAction:{create:async()=>{}},auditLog:{create:async()=>{}},notification:{create:async()=>{}},salaryChange:{findFirst:async()=>({...row,employee:{...row.employee,status:employeeStatus}}),updateMany:async q=>{order.push('business');calls.push(q);return {count:1};}},employeeCompensation:{findFirst:async()=>null,upsert:async q=>{compensation.push(q);return q.create;}}};
 const employeeScopes={where:async()=>({id:employeeId})};
 const service=new WorkflowService({workflowTask:{findFirst:async()=>task},$transaction:async fn=>fn(tx)}, {}, undefined, employeeScopes);service.resolveAssignees=async()=>['reviewer'];return {service,calls,order,task,tx,compensation};
}
test('salary final approval advances the request and records the new contractual salary; rejection writes no salary',async()=>{
 const f=workflowFixture();await f.service.decide({...actor,userId:'reviewer'},'task',{decision:'APPROVED'});assert.deepEqual(f.calls[0].data,{status:'APPROVED',version:{increment:1}});assert.equal(f.calls[0].where.workflowId,'wf');assert.equal(f.calls[0].where.version,1);
 assert.equal(f.compensation.length,1);assert.equal(String(f.compensation[0].create.amount),'1000123.45');assert.equal(f.compensation[0].create.salaryChangeId,'salary');assert.equal(f.compensation[0].create.createdByUserId,'reviewer');
 const r=workflowFixture();await r.service.decide({...actor,userId:'reviewer'},'task',{decision:'REJECTED'});assert.equal(r.compensation.length,0);
});
test('salary final approval rechecks active employment while rejection can close unavailable subjects',async()=>{
 for(const status of ['PRE_ONBOARDING','SUSPENDED','SEPARATED','CANCELLED']){const f=workflowFixture(status);await assert.rejects(f.service.decide({...actor,userId:'reviewer'},'task',{decision:'APPROVED'}),e=>e.getStatus()===409);assert.equal(f.calls.length,0);}
 const pendingExit=workflowFixture('PENDING_EXIT');await pendingExit.service.decide({...actor,userId:'reviewer'},'task',{decision:'APPROVED'});assert.equal(pendingExit.calls[0].data.status,'APPROVED');
 const rejected=workflowFixture('SEPARATED');await rejected.service.decide({...actor,userId:'reviewer'},'task',{decision:'REJECTED'});assert.equal(rejected.calls[0].data.status,'REJECTED');
});
test('workflow decisions claim the instance and tasks before updating the salary request',async()=>{
 const reviewer={...actor,userId:'reviewer'};
 const approved=workflowFixture();await approved.service.decide(reviewer,'task',{decision:'APPROVED'});assert.deepEqual(approved.order,['instance','task','task','business']);
 const lost=workflowFixture();lost.tx.workflowInstance.updateMany=async()=>({count:0});await assert.rejects(lost.service.decide(reviewer,'task',{decision:'APPROVED'}),e=>e.getStatus()===409);assert.deepEqual(lost.calls,[]);
});
test('salary workflow prevents decisions by the requester or beneficiary',async()=>{
 const requester=workflowFixture();await assert.rejects(requester.service.decide({...actor,userId:'requester'},'task',{decision:'APPROVED'}),e=>e.getStatus()===403);assert.deepEqual(requester.order,[]);
 const beneficiary=workflowFixture();beneficiary.task.instance.template.steps[0].approverUserId='beneficiary';beneficiary.tx.user={findFirst:async()=>({id:'beneficiary'})};beneficiary.tx.employmentAssignment={findFirst:async()=>({position:{versions:[{orgUnitId:'org'}]}})};delete beneficiary.service.resolveAssignees;
 await assert.rejects(beneficiary.service.decide({...actor,userId:'beneficiary'},'task',{decision:'APPROVED'}),/Requester or beneficiary cannot be their own approver/);assert.deepEqual(beneficiary.order,[]);
});
test('withdraw rolls back its workflow claim if the scoped business version cannot be claimed',async()=>{
 const f=fixture();f.tx.salaryChange.updateMany=async()=>({count:0});await assert.rejects(f.service.withdraw(actor,'salary',{expectedVersion:1}),e=>e.getStatus()===409);assert.deepEqual(f.calls,[]);
});
test('salary task detail and decision recheck the current primary position organization in their transaction',async()=>{
 const f=workflowFixture();delete f.service.resolveAssignees;
 const reviewer={...actor,userId:'reviewer'};
 f.task.instance.templateId='template';f.task.instance.requester={displayName:'Requester'};
 Object.assign(f.tx,{
  user:{findFirst:async()=>({id:'reviewer'}),findMany:async()=>[]},
  workflowTemplateStep:{findUnique:async()=>f.task.instance.template.steps[0]},
  userRole:{findMany:async()=>[{userId:'reviewer',role:{active:true,dataScope:'SELECTED_ORGS',permissions:[{permissionCode:'payroll.salary_change'}],orgScopes:[{orgUnitId:'org'}]}}]},
  orgUnitVersion:{findMany:async()=>[{orgUnitId:'org',parentOrgUnitId:null},{orgUnitId:'moved',parentOrgUnitId:null}]},
  employeeStatusPeriod:{findMany:async()=>[]},positionVersion:{findMany:async()=>[]},positionRoleMapping:{findMany:async()=>[]},
 });
 Object.assign(f.service.prisma,f.tx,{workflowTask:{...f.tx.workflowTask,findFirst:async()=>f.task}});
 f.tx.workflowTask.findFirst=async()=>f.task;
 let currentOrg='moved', readsInTransaction=0;
 f.tx.employmentAssignment={findMany:async()=>[],findFirst:async q=>{
  readsInTransaction++;assert.equal(q.where.kind,'PRIMARY');assert.equal(q.where.cancelledAt,null);assert.equal(q.where.employeeId,employeeId);
  assert.ok(q.where.validFrom.lte instanceof Date);assert.equal(q.select.position.select.versions.where.active,true);
  return {position:{versions:currentOrg?[{orgUnitId:currentOrg}]:[]}};
 }};
 f.service.prisma.employmentAssignment={findMany:async()=>[],findFirst:async()=>assert.fail('Authorization must be read in the task transaction')};
 for(const organization of ['moved',null]){
  currentOrg=organization;
  await assert.rejects(f.service.getMyTask(reviewer,'task'),e=>e.getStatus?.()===403);
  await assert.rejects(f.service.decide(reviewer,'task',{decision:'APPROVED'}),e=>e.getStatus?.()===403);
 }
 assert.deepEqual(f.order,[]);
 currentOrg='org';assert.ok((await f.service.getMyTask(reviewer,'task')).business);
 await f.service.decide(reviewer,'task',{decision:'APPROVED'});assert.equal(f.calls[0].data.status,'APPROVED');
 assert.equal(readsInTransaction,6);
});
