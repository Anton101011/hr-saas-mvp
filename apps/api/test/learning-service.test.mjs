import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire, Module } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist');
const require=createRequire(path.join(build,'learning-test.js'));require('reflect-metadata');
function sourceModule(relative,overrides={}){
 const filename=path.join(build,relative.replace(/\.ts$/,'.js')),mod=new Module(filename);mod.filename=filename;mod.paths=Module._nodeModulePaths(path.dirname(filename));
 const original=mod.require.bind(mod);mod.require=id=>overrides[id]??original(id);
 const source=new URL(`../src/${relative}`,import.meta.url);if(!existsSync(source))return{};
 mod._compile(require('typescript').transpileModule(readFileSync(source,'utf8'),{compilerOptions:{module:1,target:9,experimentalDecorators:true,emitDecoratorMetadata:true}}).outputText,filename);return mod.exports;
}
const serviceExports=sourceModule('learning/learning.service.ts');
const employeeId='11111111-1111-4111-8111-111111111111',assignmentId='22222222-2222-4222-8222-222222222222';
const actor={tenantId:'tenant',userId:'self',employeeId,roles:[{dataScope:'TENANT',permissionCodes:['learning.read','learning.assign','learning.update_self']}],permissionCodes:['learning.read','learning.assign','learning.update_self']};
const employee={id:employeeId,employeeNo:'E1',fullName:'Employee',userId:'subject',phone:'PRIVATE_PHONE'};
function fixture(status='ASSIGNED'){
 assert.equal(typeof serviceExports.LearningService,'function');const calls=[],writes=[];
 const row={id:assignmentId,tenantId:'tenant',employeeId,assignedByUserId:'assigner',title:'Learning task',summary:null,dueDate:null,estimatedMinutes:null,status,completedAt:status==='COMPLETED'?new Date('2026-01-01Z'):null,assignedAt:null,version:1,progress:null,courseVersion:null,courseFeedback:null,employee};
 const tx={
  employee:{findFirst:async q=>{calls.push(['employee',q]);return employee;},findMany:async q=>{calls.push(['lookup',q]);return[employee];}},
  user:{findFirst:async q=>{calls.push(['recipient',q]);return{id:q.where.id};},findMany:async q=>[{id:'subject',uiLocale:'PT_BR'}]},
  learningAssignment:{findMany:async q=>{calls.push(['list',q]);return[row];},count:async q=>{calls.push(['count',q]);return 1;},findFirst:async q=>{calls.push(['assignment',q]);return row;},create:async q=>{writes.push(['create',q]);return{...row,...q.data};},updateMany:async q=>{writes.push(['claim',q]);return{count:1};}},
  learningAssignmentReminder:{createMany:async q=>{writes.push(['reminders',q]);return{count:q.data.length};}},auditLog:{create:async q=>{writes.push(['audit',q]);return q.data;}},notification:{create:async q=>{writes.push(['notification',q]);return q.data;}},
 };
 const prisma={$transaction:async(fn,options)=>{calls.push(['transaction',options]);return fn(tx);}};
 const scopes={where:async(a,permission)=>{calls.push(['scope',{permission}]);return{tenantId:a.tenantId,OR:[{id:employeeId}]};}};
 return{row,tx,prisma,calls,writes,service:new serviceExports.LearningService(prisma,scopes)};
}
function safe(row,mine=false){assert.deepEqual(Object.keys(row).sort(),['id','title','summary','dueDate','estimatedMinutes','status','progress','courseVersion',...(mine?['feedbackSubmitted']:[]),'completedAt','assignedAt','version','employee'].sort());assert.deepEqual(Object.keys(row.employee).sort(),['id','employeeNo','fullName'].sort());assert.equal(JSON.stringify(row).includes('PRIVATE'),false);}
test('HR lists use learning.read scope with employee/status filters and preserve legacy nullable fields',async()=>{
 const f=fixture(), result=await f.service.list(actor,{page:'2',pageSize:'10',employeeId,status:'ASSIGNED'});
 assert.equal(result.page,2);assert.equal(result.pageSize,10);assert.equal(result.total,1);safe(result.items[0]);assert.equal(result.items[0].assignedAt,null);assert.equal(result.items[0].dueDate,null);
 const q=f.calls.find(([k])=>k==='list')[1];assert.equal(q.where.tenantId,'tenant');assert.equal(q.where.status,'ASSIGNED');assert.deepEqual(q.where.employee.AND,[{tenantId:'tenant',OR:[{id:employeeId}]},{id:employeeId}]);assert.equal(q.skip,10);assert.equal(q.take,10);assert.equal(f.calls.find(([k])=>k==='scope')[1].permission,'learning.read');assert.equal(f.calls.find(([k])=>k==='transaction')[1].isolationLevel,'RepeatableRead');
});
test('mine derives employee from actor and unlinked accounts return explicit empty result without database access',async()=>{
 const f=fixture(), none=await f.service.mine({...actor,employeeId:null},{});assert.deepEqual(none,{linked:false,items:[],page:1,pageSize:20,total:0});assert.equal(f.calls.length,0);
 const own=await f.service.mine(actor,{});assert.equal(own.linked,true);assert.deepEqual(f.calls.find(([k])=>k==='list')[1].where,{tenantId:'tenant',employeeId});safe(own.items[0],true);assert.equal(own.items[0].feedbackSubmitted,false);
});
test('eligible employee lookup is bounded, empty-safe and uses assign scope rather than read scope',async()=>{
 const f=fixture();assert.deepEqual(await f.service.eligibleEmployees(actor,{search:'   '}),[]);assert.equal(f.calls.length,0);
 await assert.rejects(f.service.eligibleEmployees(actor,{search:'x'.repeat(101)}),e=>e.getStatus()===400);
 const rows=await f.service.eligibleEmployees(actor,{search:' E1 '});assert.deepEqual(rows,[{id:employeeId,employeeNo:'E1',fullName:'Employee'}]);assert.equal(f.calls.find(([k])=>k==='scope')[1].permission,'learning.assign');const q=f.calls.find(([k])=>k==='lookup')[1];assert.equal(q.take,20);assert.deepEqual(q.orderBy,[{employeeNo:'asc'},{id:'asc'}]);assert.ok(JSON.stringify(q.where).includes('ACTIVE'));assert.ok(JSON.stringify(q.where).includes('PENDING_EXIT'));
});
test('assignment creates normalized task, audit and recipient notification within Serializable transaction',async()=>{
 const f=fixture(), before=Date.now(), result=await f.service.assign(actor,{employeeId,title:'  New task  ',summary:null,dueDate:'2028-02-29',estimatedMinutes:30});safe(result);
 const data=f.writes.find(([k])=>k==='create')[1].data;assert.equal(data.title,'New task');assert.equal(data.assignedByUserId,'self');assert.ok(data.assignedAt.getTime()>=before);assert.equal(data.dueDate.toISOString(),'2028-02-29T00:00:00.000Z');assert.equal(result.dueDate,'2028-02-29');assert.equal(f.calls.find(([k])=>k==='scope')[1].permission,'learning.assign');assert.equal(f.calls.find(([k])=>k==='transaction')[1].isolationLevel,'Serializable');assert.equal(f.writes.filter(([k])=>k==='audit').length,1);const note=f.writes.find(([k])=>k==='notification')[1].data;assert.equal(note.recipientUserId,'subject');assert.equal(note.businessId,assignmentId);
 const plans=f.writes.find(([k])=>k==='reminders')[1].data;assert.deepEqual(plans.map(p=>p.offsetDays),[7,3,1,0,-1,-3,-7]);for(const plan of plans){assert.equal(plan.assignmentId,assignmentId);assert.equal(data.dueDate.getTime()-plan.scheduledOn.getTime(),plan.offsetDays*86400000);}
});
test('unavailable or out-of-scope assignment targets are404 and unlinked targets still save without notification',async()=>{
 const f=fixture();f.tx.employee.findFirst=async()=>null;await assert.rejects(f.service.assign(actor,{employeeId,title:'Task'}),e=>e.getStatus()===404);assert.equal(f.writes.length,0);
 const g=fixture();g.tx.employee.findFirst=async()=>({...employee,userId:null});await g.service.assign(actor,{employeeId,title:'Task'});assert.equal(g.writes.some(([k])=>k==='create'),true);assert.equal(g.writes.some(([k])=>k==='notification'),false);
});
test('self updates require currently active linked employee then match own assignment before checking version',async()=>{
 const f=fixture();f.tx.employee.findFirst=async()=>null;await assert.rejects(f.service.updateSelf(actor,assignmentId,{expectedVersion:1,status:'IN_PROGRESS'}),e=>e.getStatus()===403);assert.equal(f.writes.length,0);
 const g=fixture();g.tx.learningAssignment.findFirst=async()=>null;await assert.rejects(g.service.updateSelf(actor,assignmentId,{expectedVersion:1,status:'IN_PROGRESS'}),e=>e.getStatus()===404);assert.equal(g.calls.find(([k])=>k==='employee')[1].where.userId,'self');
});
test('self status progression is sequential and version-CAS, completing notifies the active assigner',async()=>{
 const f=fixture();await f.service.updateSelf(actor,assignmentId,{expectedVersion:1,status:'IN_PROGRESS'});let q=f.writes.find(([k])=>k==='claim')[1];assert.deepEqual(q.where,{tenantId:'tenant',id:assignmentId,employeeId,version:1,status:'ASSIGNED'});assert.equal(q.data.version.increment,1);assert.equal(q.data.completedAt,undefined);
 const g=fixture('IN_PROGRESS'), result=await g.service.updateSelf(actor,assignmentId,{expectedVersion:1,status:'COMPLETED'});assert.equal(result.status,'COMPLETED');assert.ok(result.completedAt);assert.equal(result.version,2);assert.equal(g.writes.find(([k])=>k==='notification')[1].data.recipientUserId,'assigner');
 for(const [status,target] of [['ASSIGNED','COMPLETED'],['COMPLETED','IN_PROGRESS'],['CANCELLED','IN_PROGRESS']]){const h=fixture(status);await assert.rejects(h.service.updateSelf(actor,assignmentId,{expectedVersion:1,status:target}),e=>e.getStatus()===409);assert.equal(h.writes.length,0);}
});
test('same status is no-op only for matching baseline and preserves original completion timestamp',async()=>{
 const f=fixture('COMPLETED'), original=f.row.completedAt.toISOString(), result=await f.service.updateSelf(actor,assignmentId,{expectedVersion:1,status:'COMPLETED'});assert.equal(result.completedAt,original);assert.equal(result.version,1);assert.equal(f.writes.length,0);
 await assert.rejects(f.service.updateSelf(actor,assignmentId,{expectedVersion:0,status:'COMPLETED'}),e=>e.getStatus()===409);assert.equal(f.writes.length,0);
 const legacy=fixture('COMPLETED');legacy.row.completedAt=null;assert.equal((await legacy.service.updateSelf(actor,assignmentId,{expectedVersion:1,status:'COMPLETED'})).completedAt,null);
});
test('inactive assigner does not receive completion notification and failed CAS produces no audit/notification',async()=>{
 const f=fixture('IN_PROGRESS');f.tx.user.findFirst=async()=>null;await f.service.updateSelf(actor,assignmentId,{expectedVersion:1,status:'COMPLETED'});assert.equal(f.writes.some(([k])=>k==='notification'),false);assert.equal(f.writes.some(([k])=>k==='audit'),true);
 const g=fixture();g.tx.learningAssignment.updateMany=async()=>({count:0});await assert.rejects(g.service.updateSelf(actor,assignmentId,{expectedVersion:1,status:'IN_PROGRESS'}),e=>e.getStatus()===409);assert.equal(g.writes.length,0);
});
test('cancel uses assign scope, rejects terminal tasks and claims status/version before notifying subject',async()=>{
 const f=fixture('IN_PROGRESS'), result=await f.service.cancel(actor,assignmentId,{expectedVersion:1});assert.equal(result.status,'CANCELLED');assert.equal(result.version,2);assert.equal(f.calls.find(([k])=>k==='scope')[1].permission,'learning.assign');assert.equal(f.writes.find(([k])=>k==='notification')[1].data.recipientUserId,'subject');const q=f.calls.find(([k])=>k==='assignment')[1];assert.equal(q.where.tenantId,'tenant');assert.ok(q.where.employee);
 for(const status of ['COMPLETED','CANCELLED']){const g=fixture(status);await assert.rejects(g.service.cancel(actor,assignmentId,{expectedVersion:1}),e=>e.getStatus()===409);assert.equal(g.writes.length,0);}
 const h=fixture();h.tx.learningAssignment.findFirst=async()=>null;await assert.rejects(h.service.cancel(actor,assignmentId,{expectedVersion:1}),e=>e.getStatus()===404);
});
test('invalid filters and pagination are400 and assignment date must be strict calendar date',async()=>{
 for(const query of [{page:'0'},{pageSize:'101'},{page:'2.5'},{status:'INVALID'},{employeeId:'bad'}]){const f=fixture();await assert.rejects(f.service.list(actor,query),e=>e.getStatus()===400);assert.equal(f.calls.some(([k])=>k==='list'),false);}
 const f=fixture();await assert.rejects(f.service.assign(actor,{employeeId,title:'Task',dueDate:'2027-02-29'}),e=>e.getStatus()===400);assert.equal(f.writes.length,0);
});
test('DTOs reject identity/state overrides, invalid durations and versions while allowing nullable optional content',async()=>{
 const dto=sourceModule('learning/learning.dto.ts'),{plainToInstance}=require('class-transformer'),{validate}=require('class-validator');
 for(const [Type,input] of [[dto.AssignLearningInput,{employeeId,title:'   '}],[dto.AssignLearningInput,{employeeId,title:'Task',estimatedMinutes:0}],[dto.AssignLearningInput,{employeeId,title:'Task',estimatedMinutes:1.5}],[dto.AssignLearningInput,{employeeId,title:'Task',estimatedMinutes:100001}],[dto.AssignLearningInput,{employeeId,title:'Task',summary:'x'.repeat(2001)}],[dto.AssignLearningInput,{employeeId,title:'Task',assignedByUserId:'other'}],[dto.AssignLearningInput,{employeeId,title:'Task',status:'COMPLETED'}],[dto.UpdateLearningInput,{expectedVersion:0,status:'IN_PROGRESS'}],[dto.UpdateLearningInput,{expectedVersion:1,status:'CANCELLED'}],[dto.UpdateLearningInput,{expectedVersion:1,status:'COMPLETED',employeeId}],[dto.CancelLearningInput,{expectedVersion:null}]])assert.ok((await validate(plainToInstance(Type,input),{whitelist:true,forbidNonWhitelisted:true})).length,JSON.stringify(input));
 const valid=plainToInstance(dto.AssignLearningInput,{employeeId,title:'  Task  ',summary:null,dueDate:null,estimatedMinutes:null});assert.equal(valid.title,'Task');assert.equal((await validate(valid,{whitelist:true,forbidNonWhitelisted:true})).length,0);
});
test('controller routes keep read, self-update and assign permission boundaries, UUIDv4 and200 cancel',async()=>{
 const dto=sourceModule('learning/learning.dto.ts'),controllerExports=sourceModule('learning/learning.controller.ts',{'./learning.service':serviceExports,'./learning.dto':dto}),Controller=controllerExports.LearningController,proto=Controller.prototype;
 for(const [method,permission] of [['list','learning.read'],['mine','learning.read'],['eligibleEmployees','learning.assign'],['assign','learning.assign'],['updateSelf','learning.update_self'],['cancel','learning.assign']])assert.deepEqual(Reflect.getMetadata('northstar:required-permissions',proto[method]),[permission]);
 assert.equal(Reflect.getMetadata('path',Controller),'v1/learning-assignments');assert.equal(Reflect.getMetadata('path',proto.mine),'mine');assert.equal(Reflect.getMetadata('path',proto.eligibleEmployees),'eligible-employees');assert.equal(Reflect.getMetadata('__httpCode__',proto.cancel),200);
 for(const method of ['updateSelf','cancel']){const params=Reflect.getMetadata('__routeArguments__',Controller,method),param=Object.values(params).find(p=>p.data==='id');await assert.rejects(param.pipes[0].transform('bad',{type:'param'}),e=>e.getStatus()===400);}
 const trainingServiceExports=sourceModule('learning/training.service.ts'),trainingControllerExports=sourceModule('learning/training.controller.ts',{'./training.service':trainingServiceExports}),{LearningModule}=sourceModule('learning/learning.module.ts',{'./learning.service':serviceExports,'./learning.controller':controllerExports,'./training.service':trainingServiceExports,'./training.controller':trainingControllerExports});const controllers=Reflect.getMetadata('controllers',LearningModule),providers=Reflect.getMetadata('providers',LearningModule);assert.deepEqual(controllers.slice(0,2),[Controller,trainingControllerExports.TrainingController]);assert.deepEqual(controllers.map(c=>c.name),['LearningController','TrainingController','LearningModuleController']);assert.deepEqual(providers.slice(0,2),[serviceExports.LearningService,trainingServiceExports.TrainingService]);assert.deepEqual(providers.map(p=>p.name),['LearningService','TrainingService','LearningModuleService','LearningStorageService','LearningCampaignScheduler']);
});
