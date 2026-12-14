import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist');
const require=createRequire(path.join(build,'test-entry.js'));require('reflect-metadata');
const {RoleService}=require(path.join(build,'roles/role.service.js'));
const {JwtAuthGuard}=require(path.join(build,'auth/jwt-auth.guard.js'));
const actor={tenantId:'t',userId:'admin'};
function fixture(){
 const role={id:'r',tenantId:'t',name:'Reviewer',code:'reviewer',version:1,active:true,isSystem:false,dataScope:'ORG_SUBTREE',permissions:[{permissionCode:'leave.approve'}],orgScopes:[],_count:{assignments:1,positionMappings:0,workflowSteps:0}};
 const users=[{id:'u',displayName:'Ann',status:'ACTIVE',employee:{employeeNo:'E01'}}];let audited;
 const tx={role:{findFirst:async()=>role,updateMany:async({where,data})=>{if(where.version!==role.version)return {count:0};role.active=data.active;role.version++;return {count:1}},findUniqueOrThrow:async()=>role},user:{findMany:async()=>users},employmentAssignment:{findMany:async()=>[]},orgUnitVersion:{findMany:async()=>[]},workflowTemplateStep:{findMany:async()=>[]},workflowTask:{findMany:async()=>[]},auditLog:{create:async args=>{audited=args;}}};
 return {role,users,tx,service:new RoleService({ ...tx,$transaction:async fn=>fn(tx)}),audit:()=>audited};
}
test('disable previews identities, retains associations and audits a versioned state change',async()=>{
 const f=fixture();const impact=await f.service.impact('t','r');assert.equal(impact.directUsers[0].employeeNo,'E01');assert.ok(impact.impactToken);
 const result=await f.service.setState(actor,'r',{active:false,expectedVersion:1,impactToken:impact.impactToken,reason:'Retired reviewer'});
 assert.equal(result.active,false);assert.equal(result.version,2);assert.equal(f.role._count.assignments,1);assert.ok(f.audit().data.summary.includes('Retired reviewer'));
});
test('changed impact requires a fresh preview even if role version is unchanged',async()=>{
 const f=fixture();const impact=await f.service.impact('t','r');f.users.push({id:'other',displayName:'Other',status:'ACTIVE',employee:null});
 await assert.rejects(f.service.setState(actor,'r',{active:false,expectedVersion:1,impactToken:impact.impactToken,reason:'Retire'}),e=>e.getStatus()===409);assert.equal(f.role.active,true);
});
test('system role cannot be disabled and stale version cannot enable',async()=>{
 const f=fixture();f.role.isSystem=true;await assert.rejects(f.service.setState(actor,'r',{active:false,expectedVersion:1,impactToken:'x',reason:'Retire'}),e=>e.getStatus()===409);
 f.role.isSystem=false;await assert.rejects(f.service.setState(actor,'r',{active:true,expectedVersion:9,impactToken:'x',reason:'Restore'}),e=>e.getStatus()===409);
});
test('JWT drops disabled direct roles on every request while old mocks remain active',async()=>{
 const request={headers:{authorization:'Bearer signed'}};
 const role=active=>({id:'r',code:'r',active,dataScope:'TENANT',orgUnitIds:[],permissionCodes:['employees.read']});
 const user={sessionVersion:1,mustChangePassword:false,id:'u',tenantId:'t',displayName:'Ann',employee:null};
 const guard=new JwtAuthGuard({getAllAndOverride:()=>false},{verifyAsync:async()=>({sub:'u',tenantId:'t'})},{user:{findFirst:async()=>user},$queryRaw:async()=>[{id:'u',displayName:'Ann',employeeId:null,orgUnitId:null,employeeStatus:null,roles:[role(false),{...role(undefined),code:'legacy'}],assignments:[]}]});
 await guard.canActivate({getHandler(){},getClass(){},switchToHttp:()=>({getRequest:()=>request})});assert.deepEqual(request.actor.roles.map(r=>r.code),['legacy']);
});
test('impact exposes every user without silently limiting large populations',async()=>{
 const f=fixture();for(let i=0;i<250;i++)f.users.push({id:`u${i}`,displayName:`Person ${i}`,status:'ACTIVE',employee:{employeeNo:`E${i}`}});
 const impact=await f.service.impact('t','r');assert.equal(impact.directUsers.length,251);
});
test('last available tenant administrator cannot be disabled',async()=>{
 const f=fixture();f.role.dataScope='TENANT';f.role.permissions=[{permissionCode:'rbac.users.assign_roles'}];f.tx.user.count=async()=>0;
 const impact=await f.service.impact('t','r');await assert.rejects(f.service.setState(actor,'r',{active:false,expectedVersion:1,impactToken:impact.impactToken,reason:'Retire'}),e=>e.getStatus()===409);
});
test('reenable validates permission and scope references and audits',async()=>{
 const f=fixture();f.role.active=false;f.tx.permission={count:async()=>1};f.tx.orgUnit={count:async()=>0};
 const impact=await f.service.impact('t','r');const after=await f.service.setState(actor,'r',{active:true,expectedVersion:1,impactToken:impact.impactToken,reason:'Return'});assert.equal(after.active,true);assert.equal(f.audit().data.action,'role.enable');
});
test('assign refuses disabled roles before replacing any existing grants',async()=>{
 const f=fixture();f.tx.user.findFirst=async()=>({id:'u',accessVersion:1});let where;f.tx.role.count=async args=>{where=args.where;return args.where.active===true?0:1};
 await assert.rejects(f.service.assign(actor,'u',{roleIds:['r'],expectedVersion:1}),e=>e.getStatus()===400);assert.equal(where.active,true);
});
test('UI provides a reasoned confirmation and renders impact identities and role states',async()=>{
 const {readFile}=await import('node:fs/promises');const source=await readFile(path.resolve(import.meta.dirname,'../../web/components/RoleManagementScreen.tsx'),'utf8');
 assert.ok(source.includes('RoleStateDialog'));assert.ok(source.includes('impactToken'));assert.ok(source.includes('employeeNo'));assert.ok(source.includes('停用'));assert.ok(source.includes('reason'));
});
test('impact token changes when a same-size population changes identity',async()=>{
 const f=fixture();const impact=await f.service.impact('t','r');f.users[0]={...f.users[0],id:'replacement'};
 await assert.rejects(f.service.setState(actor,'r',{active:false,expectedVersion:1,impactToken:impact.impactToken,reason:'Retire'}),e=>e.getStatus()===409);
});
test('state update refuses concurrent version claims without audit',async()=>{
 const f=fixture();const impact=await f.service.impact('t','r');f.tx.role.updateMany=async()=>({count:0});
 await assert.rejects(f.service.setState(actor,'r',{active:false,expectedVersion:1,impactToken:impact.impactToken,reason:'Retire'}),e=>e.getStatus()===409);assert.equal(f.audit(),undefined);
});
test('impact lookup is tenant-scoped and rejects a missing or foreign role',async()=>{
 const f=fixture();let where;f.tx.role.findFirst=async args=>{where=args.where;return null};
 await assert.rejects(f.service.impact('other-tenant','r'),e=>e.getStatus()===404);assert.deepEqual(where,{tenantId:'other-tenant',id:'r'});
});
test('JWT excludes inactive position roles while keeping active position sources',async()=>{
 const request={headers:{authorization:'Bearer signed'}};const now=new Date('2020-01-01');
 const mapping=active=>({assignmentKinds:['PRIMARY'],validFrom:now,validTo:null,cancelledAt:null,role:{active,code:active?'enabled':'disabled',dataScope:'ORG_SUBTREE',orgUnitIds:[],permissionCodes:['employees.read']}});
 const user={sessionVersion:1,mustChangePassword:false,id:'u',tenantId:'t',displayName:'Ann',employee:{id:'e',orgUnitId:'o',status:'ACTIVE'}};
 const prisma={user:{findFirst:async()=>user},$queryRaw:async()=>[{id:'u',displayName:'Ann',employeeId:'e',orgUnitId:'o',employeeStatus:'ACTIVE',roles:[],assignments:[{id:'a',kind:'PRIMARY',positionId:'p',orgUnitId:'o',validFrom:now,validTo:null,mappings:[mapping(false),mapping(true)]}]}]};
 const guard=new JwtAuthGuard({getAllAndOverride:()=>false},{verifyAsync:async()=>({sub:'u',tenantId:'t'})},prisma);
 await guard.canActivate({getHandler(){},getClass(){},switchToHttp:()=>({getRequest:()=>request})});assert.deepEqual(request.actor.roles.map(r=>r.code),['enabled']);assert.equal(request.actor.roles[0].source,'POSITION');
});
test('login advertises only active direct role codes',async()=>{
 const {AuthService}=require(path.join(build,'auth/auth.service.js'));const {hashPassword}=require(path.join(build,'auth/password.js'));
 const hash=await hashPassword('test-password');const user={sessionVersion:1,mustChangePassword:false,id:'u',tenantId:'t',displayName:'Ann',email:'a@example.test',status:'ACTIVE',employee:null,passwordHash:hash,roleAssignments:[{role:{code:'inactive',active:false}},{role:{code:'active',active:true}}]};
 const service=new AuthService({tenant:{findUnique:async()=>({id:'t'})},user:{findUnique:async()=>user}},{signAsync:async()=> 'signed'});
 const result=await service.login('tenant','a@example.test','test-password');assert.deepEqual(result.user.roleCodes,['active']);
});
test('derived impact includes valid assignment kinds and excludes expired mappings or inactive organizations',async()=>{
 const f=fixture();const start=new Date('2020-01-01');const expired=new Date('2021-01-01');
 const assignment=(id,kind,mapping,org='o')=>({id,kind,positionId:`position-${id}`,validFrom:start,validTo:null,employee:{employeeNo:'E02',user:{id:'derived',displayName:'Derived'}},position:{versions:[{orgUnitId:org}],roleMappings:[mapping]}});
 const mapping={id:'m',assignmentKinds:['PRIMARY'],validFrom:start,validTo:null,cancelledAt:null};
 f.tx.employmentAssignment.findMany=async()=>[assignment('valid','PRIMARY',mapping),assignment('secondary','SECONDARY',mapping),assignment('expired','PRIMARY',{...mapping,validTo:expired}),assignment('inactive-org','PRIMARY',mapping,'outside')];
 f.tx.orgUnitVersion.findMany=async()=>[{orgUnitId:'o'}];
 const impact=await f.service.impact('t','r');assert.deepEqual(impact.derivedUsers.map(user=>user.assignmentId),['valid']);assert.equal(impact.derivedUsers[0].employeeNo,'E02');assert.equal(impact.derivedUsers[0].orgUnitId,'o');
});
test('mapping period changes invalidate confirmation even while population is identical',async()=>{
 const f=fixture();const mapping={id:'m',assignmentKinds:['PRIMARY'],validFrom:new Date('2020-01-01'),validTo:null,cancelledAt:null};
 f.tx.orgUnitVersion.findMany=async()=>[{orgUnitId:'o'}];f.tx.employmentAssignment.findMany=async()=>[{id:'a',kind:'PRIMARY',positionId:'p',validFrom:new Date('2020-01-01'),validTo:null,employee:{employeeNo:'E02',user:{id:'derived',displayName:'Derived'}},position:{versions:[{orgUnitId:'o'}],roleMappings:[mapping]}}];
 const impact=await f.service.impact('t','r');mapping.validTo=new Date('2099-01-01');
 await assert.rejects(f.service.setState(actor,'r',{active:false,expectedVersion:1,impactToken:impact.impactToken,reason:'Retire'}),e=>e.getStatus()===409);
});
