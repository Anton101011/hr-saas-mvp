import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(path.join(process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist'),'test-loader.cjs'));
const {WorkflowService}=require('./workflows/workflow.service.js');
const actor={tenantId:'t',userId:'viewer'};
const grant={dataScope:'TENANT',permissions:[{permissionCode:'hc.approve'}],orgScopes:[]};
function fixture({granted=true,suspended=false,parent=false}={}) {
 return {
  hCRequest:{findFirst:async()=>({orgUnitId:'department',requesterUserId:'requester'})},
  orgUnitVersion:{findMany:async()=>[{orgUnitId:'department',parentOrgUnitId:'company',active:true},{orgUnitId:'company',parentOrgUnitId:null,active:true}]},
  orgLeadershipBinding:{findMany:async()=>[{id:'binding',orgUnitId:parent?'company':'department',positionId:'leader',kind:'PRIMARY',selection:'ANY_ONE'}]},
  positionVersion:{findMany:async()=>[{positionId:'leader',orgUnitId:'company',active:true}]},
  employmentAssignment:{findMany:async()=>[{employeeId:'e1',kind:'PRIMARY',positionId:'leader',employee:{id:'e1',userId:'approver',user:{id:'approver',status:'ACTIVE'}}}]},
  employeeStatusPeriod:{findMany:async()=>[{employeeId:'e1',status:suspended?'SUSPENDED':'ACTIVE'}]},
  userRole:{findMany:async()=>granted?[{userId:'approver',role:grant}]:[]},
  positionRoleMapping:{findMany:async()=>[]},
 };
}
test('organization leader routing follows ancestor bindings and real scoped permission',async()=>{
 const service=new WorkflowService({},{});
 const ids=await service.resolveAssignees(fixture({parent:true}),'t',null,null,'requester','HC_REQUEST','hc',true);
 assert.deepEqual(ids,['approver']);
});
test('a leadership binding alone grants no approval permission',async()=>{
 await assert.rejects(new WorkflowService({},{}).resolveAssignees(fixture({granted:false}),'t',null,null,'requester','HC_REQUEST','hc',true),/eligible organization leader/);
});
test('suspended leaders cannot approve even with a grant',async()=>{
 await assert.rejects(new WorkflowService({},{}).resolveAssignees(fixture({suspended:true}),'t',null,null,'requester','HC_REQUEST','hc',true),/eligible organization leader/);
});
test('requester cannot be routed to own organization leader approval',async()=>{
 await assert.rejects(new WorkflowService({},{}).resolveAssignees(fixture(),'t',null,null,'approver','HC_REQUEST','hc',true),/eligible organization leader/);
});
test('workflow templates reject simultaneous leader and named-user selectors',async()=>{
 await assert.rejects(new WorkflowService({},{}).upsertTemplate(actor,{businessType:'HC_REQUEST',name:'Mixed',steps:[{stepOrder:1,approverOrgLeader:true,approverUserId:'user'}]}),/exactly one/);
});
test('ANY_ONE returns all permitted holders and ACTING takes precedence over PRIMARY',async()=>{
 const tx=fixture();
 tx.orgLeadershipBinding.findMany=async()=>[{orgUnitId:'department',positionId:'leader',kind:'PRIMARY',selection:'ANY_ONE'},{orgUnitId:'department',positionId:'acting',kind:'ACTING',selection:'ANY_ONE'}];
 tx.positionVersion.findMany=async()=>[{positionId:'leader',orgUnitId:'department',active:true},{positionId:'acting',orgUnitId:'department',active:true}];
 tx.employmentAssignment.findMany=async()=>['old','new1','new2'].map((userId,i)=>({employeeId:userId,positionId:i?'acting':'leader',kind:i===2?'SECONDARY':'PRIMARY',employee:{id:userId,userId}}));
 tx.employeeStatusPeriod.findMany=async()=>['old','new1','new2'].map(employeeId=>({employeeId,status:'ACTIVE'}));
 tx.userRole.findMany=async()=>['old','new1','new2'].map(userId=>({userId,role:grant}));
 assert.deepEqual(await new WorkflowService({},{}).resolveAssignees(tx,'t',null,null,'requester','HC_REQUEST','hc',true),['new1','new2']);
});
test('permission scope cannot be borrowed from a different role or unrelated org root',async()=>{
 const tx=fixture();
 tx.userRole.findMany=async()=>[{userId:'approver',role:{...grant,dataScope:'ORG_SUBTREE',orgScopes:[{orgUnitId:'unrelated'}]}},{userId:'approver',role:{...grant,permissions:[{permissionCode:'payroll.read'}]}}];
 await assert.rejects(new WorkflowService({},{}).resolveAssignees(tx,'t',null,null,'requester','HC_REQUEST','hc',true),/eligible organization leader/);
});
test('effective position template grants support scoped leader routing and honor assignment kinds',async()=>{
 const tx=fixture({granted:false});
 tx.positionRoleMapping.findMany=async()=>[{positionId:'leader',assignmentKinds:['PRIMARY'],role:{...grant,dataScope:'ORG_SUBTREE'}}];
 assert.deepEqual(await new WorkflowService({},{}).resolveAssignees(tx,'t',null,null,'requester','HC_REQUEST','hc',true),['approver']);
 tx.positionRoleMapping.findMany=async()=>[{positionId:'leader',assignmentKinds:['SECONDARY'],role:{...grant,dataScope:'ORG_SUBTREE'}}];
 await assert.rejects(new WorkflowService({},{}).resolveAssignees(tx,'t',null,null,'requester','HC_REQUEST','hc',true),/eligible organization leader/);
});
test('position-derived security administration roles never authorize a leader approval',async()=>{
 const tx=fixture({granted:false});
 tx.positionRoleMapping.findMany=async()=>[{positionId:'leader',assignmentKinds:['PRIMARY'],role:{...grant,dataScope:'ORG_SUBTREE',permissions:[...grant.permissions,{permissionCode:'rbac.roles.manage'}]}}];
 await assert.rejects(new WorkflowService({},{}).resolveAssignees(tx,'t',null,null,'requester','HC_REQUEST','hc',true),/eligible organization leader/);
});
function routingFixture() {
 const tx=fixture(); const events=[],notifications=[],audits=[];
 tx.user={findMany:async()=>[{id:'approver',uiLocale:'PT_BR'}]};
 const tasks=[{id:'old-task',stepOrder:1,assigneeUserId:'old',status:'PENDING'}];
 const instance={id:'wf',currentStep:1,requesterUserId:'requester',businessType:'HC_REQUEST',businessId:'hc',template:{steps:[{stepOrder:1,approverOrgLeader:true,approverUserId:null,approverRoleId:null}]},tasks};
 tx.workflowInstance={findMany:async()=>[{...instance,tasks:tasks.filter(t=>t.status==='PENDING')}]};
 tx.workflowTask={findMany:async()=>tasks.filter(t=>t.status==='PENDING'),updateMany:async({where,data})=>{for(const task of tasks)if(where.id.in.includes(task.id))Object.assign(task,data);return {count:1};},createMany:async({data})=>{tasks.push(...data.map((d,i)=>({id:`new-${i}`,status:'PENDING',...d})));return {count:data.length};}};
 tx.organizationEvent={findFirst:async()=>events.at(-1)||null,create:async({data})=>{events.push(data);return data;}};
 tx.notification={create:async({data})=>{notifications.push(data);return data;},createMany:async({data})=>{notifications.push(...data);return {count:data.length};}};
 tx.auditLog={create:async({data})=>{audits.push(data);return data;}};
 const prisma={...tx,$transaction:async(fn,options)=>{assert.equal(options.isolationLevel,'Serializable');return fn(tx);}};
 return {service:new WorkflowService(prisma,{}),tx,tasks,events,notifications,audits};
}
test('pending leader tasks reroute to the new holder when task lists refresh',async()=>{
 const state=routingFixture();
 await state.service.listMyTasks(actor);
 assert.equal(state.tasks[0].status,'SKIPPED');
 assert.deepEqual(state.tasks.filter(t=>t.status==='PENDING').map(t=>t.assigneeUserId),['approver']);
 assert.equal(state.notifications.length,1);assert.equal(state.events[0].type,'ROUTING_UPDATED');assert.equal(state.audits.length,1);
 await state.service.listMyTasks(actor);
 assert.equal(state.notifications.length,1);assert.equal(state.events.length,1);
});
test('unavailable leader routing skips old tasks, stays pending, dedupes blocks and recovers',async()=>{
 const state=routingFixture();
 const statuses=state.tx.employeeStatusPeriod.findMany;
 state.tx.employeeStatusPeriod.findMany=async()=>[{employeeId:'e1',status:'SUSPENDED'}];
 await state.service.listMyTasks(actor);await state.service.listMyTasks(actor);
 assert.equal(state.tasks[0].status,'SKIPPED');assert.equal(state.events.length,1);assert.equal(state.events[0].type,'APPROVAL_ROUTING_BLOCKED');assert.equal(state.notifications.length,0);
 state.tx.employeeStatusPeriod.findMany=statuses;
 await state.service.listMyTasks(actor);
 assert.equal(state.events.length,2);assert.equal(state.events[1].type,'ROUTING_UPDATED');assert.equal(state.notifications.length,1);
});
