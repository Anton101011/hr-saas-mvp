import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire, Module } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist');
const require=createRequire(path.join(build,'accounts-test.js'));require('reflect-metadata');
function sourceModule(relative,overrides={}){
 const filename=path.join(build,relative.replace(/\.ts$/,'.js')),mod=new Module(filename);mod.filename=filename;mod.paths=Module._nodeModulePaths(path.dirname(filename));const original=mod.require.bind(mod);mod.require=id=>overrides[id]??original(id);const source=new URL(`../src/${relative}`,import.meta.url);if(!existsSync(source))return{};mod._compile(require('typescript').transpileModule(readFileSync(source,'utf8'),{compilerOptions:{module:1,target:9,experimentalDecorators:true,emitDecoratorMetadata:true}}).outputText,filename);return mod.exports;
}
const authTypes=sourceModule('auth/auth.types.ts'),{AuthService}=sourceModule('auth/auth.service.ts'),{JwtAuthGuard}=sourceModule('auth/jwt-auth.guard.ts',{'./auth.types':authTypes}),accountExports=sourceModule('accounts/accounts.service.ts');
const {hashPassword,verifyPassword}=require(path.join(build,'auth/password.js'));
const employeeId='11111111-1111-4111-8111-111111111111',userId='22222222-2222-4222-8222-222222222222';
const actor={tenantId:'tenant',userId:'admin',employeeId:null,displayName:'Admin',permissionCodes:['rbac.users.assign_roles','employees.update'],roles:[{dataScope:'TENANT',permissionCodes:['rbac.users.assign_roles']},{dataScope:'SELECTED_ORGS',orgUnitIds:['org'],permissionCodes:['employees.update']}],sessionVersion:1};
function fixture(linked=false){
 assert.equal(typeof accountExports.AccountsService,'function');const calls=[],writes=[];
 const account={id:userId,tenantId:'tenant',displayName:'Employee',email:'employee@example.invalid',status:'ACTIVE',sessionVersion:1,mustChangePassword:false,passwordHash:'PRIVATE_HASH'};
 const employee={id:employeeId,userId:linked?userId:null,fullName:'Employee',status:'ACTIVE'};
 const tx={employee:{findFirst:async q=>{calls.push(['employee',q]);return employee;},updateMany:async q=>{writes.push(['employeeCAS',q]);return{count:1};}},user:{findFirst:async q=>{calls.push(['user',q]);return q.where.email?null:account;},create:async q=>{writes.push(['create',q]);return{...account,...q.data};},updateMany:async q=>{writes.push(['userCAS',q]);return{count:1};}},auditLog:{create:async q=>{writes.push(['audit',q]);return q.data;}}};
 const prisma={$transaction:async(fn,options)=>{calls.push(['transaction',options]);assert.equal(options.isolationLevel,'Serializable');return fn(tx);}};
 const scopes={where:async(a,permission)=>{calls.push(['scope',permission]);return{tenantId:a.tenantId,OR:[{id:employeeId}]};}};
 return{calls,writes,tx,prisma,account,employee,service:new accountExports.AccountsService(prisma,scopes)};
}
const publicKeys=['id','displayName','email','status','sessionVersion','mustChangePassword'].sort();
test('provision enforces both permission sources and employee update scope without creating roles',async()=>{
 const f=fixture(), result=await f.service.provision(actor,employeeId,{email:' EMPLOYEE@EXAMPLE.INVALID '});
 assert.deepEqual(Object.keys(result.account).sort(),publicKeys);assert.equal(result.account.email,'employee@example.invalid');assert.equal(result.account.mustChangePassword,true);assert.ok(result.temporaryPassword.length>=24);
 const create=f.writes.find(([k])=>k==='create')[1].data;assert.equal(create.tenantId,'tenant');assert.equal(create.displayName,'Employee');assert.equal(create.roleAssignments,undefined);assert.equal(await verifyPassword(result.temporaryPassword,create.passwordHash),true);assert.equal(JSON.stringify(f.writes.filter(([k])=>k==='audit')).includes(result.temporaryPassword),false);assert.equal(f.calls.find(([k])=>k==='scope')[1],'employees.update');
 const cas=f.writes.find(([k])=>k==='employeeCAS')[1];assert.equal(cas.where.userId,null);assert.equal(cas.where.tenantId,'tenant');assert.equal(cas.data.userId,userId);
 const g=fixture();await assert.rejects(g.service.provision({...actor,roles:[{dataScope:'SELF',permissionCodes:['rbac.users.assign_roles']},{dataScope:'TENANT',permissionCodes:['employees.update']}]},employeeId,{email:'a@b.test'}),e=>e.getStatus()===403);assert.equal(g.writes.length,0);
});
test('account metadata is scoped and never exposes hashes or recoverable temporary passwords',async()=>{
 const f=fixture(true), result=await f.service.get(actor,employeeId);assert.equal(result.linked,true);assert.deepEqual(Object.keys(result.account).sort(),publicKeys);assert.equal(JSON.stringify(result).includes('PRIVATE'),false);
 const g=fixture();assert.deepEqual(await g.service.get(actor,employeeId),{linked:false,account:null});g.tx.employee.findFirst=async()=>null;await assert.rejects(g.service.get(actor,employeeId),e=>e.getStatus()===404);
});
test('link requires empty employee and same-tenant active unbound account, claims user generation then binding',async()=>{
 const f=fixture(), result=await f.service.link(actor,employeeId,{userId,expectedSessionVersion:1});assert.equal(result.account.sessionVersion,2);assert.equal(f.writes[0][0],'userCAS');const q=f.writes[0][1];assert.equal(q.where.tenantId,'tenant');assert.equal(q.where.sessionVersion,1);assert.equal(q.where.employee,null);assert.equal(q.data.sessionVersion.increment,1);assert.equal(f.writes[1][0],'employeeCAS');assert.equal(f.writes.some(([k])=>k==='create'),false);
 const g=fixture();g.tx.user.findFirst=async()=>null;await assert.rejects(g.service.link(actor,employeeId,{userId,expectedSessionVersion:1}),e=>e.getStatus()===404);
 const h=fixture(true);await assert.rejects(h.service.link(actor,employeeId,{userId,expectedSessionVersion:1}),e=>e.getStatus()===409);assert.equal(h.writes.length,0);
});
test('reset generates a new credential generation but never reactivates disabled account or changes roles',async()=>{
 const f=fixture(true);f.account.status='DISABLED';const result=await f.service.resetPassword(actor,employeeId,{expectedSessionVersion:1,reason:'Local credential recovery'});assert.equal(result.account.status,'DISABLED');assert.equal(result.account.sessionVersion,2);assert.equal(result.account.mustChangePassword,true);const data=f.writes.find(([k])=>k==='userCAS')[1].data;assert.equal(data.status,undefined);assert.equal(data.accessVersion,undefined);assert.equal(await verifyPassword(result.temporaryPassword,data.passwordHash),true);assert.equal(JSON.stringify(f.writes.filter(([k])=>k==='audit')).includes(result.temporaryPassword),false);
 const g=fixture(true);await assert.rejects(g.service.resetPassword(actor,employeeId,{expectedSessionVersion:2,reason:'Stale reset'}),e=>e.getStatus()===409);assert.equal(g.writes.length,0);
});
test('login signs the credential snapshot version and explicit purpose without using accessVersion',async()=>{
 const hash=await hashPassword('old-password'),user={id:userId,tenantId:'tenant',email:'employee@example.invalid',displayName:'Employee',passwordHash:hash,status:'ACTIVE',sessionVersion:3,accessVersion:99,mustChangePassword:true,employee:null,roleAssignments:[]};let signed;
 const service=new AuthService({tenant:{findUnique:async()=>({id:'tenant'})},user:{findUnique:async()=>user}},{signAsync:async claims=>{signed=claims;return'token';}});
 const result=await service.login('local','employee@example.invalid','old-password');assert.deepEqual(signed,{sub:userId,tenantId:'tenant',ver:3,purpose:'PASSWORD_CHANGE'});assert.equal(result.passwordChangeRequired,true);
 user.mustChangePassword=false;const normal=await service.login('local','employee@example.invalid','old-password');assert.equal(normal.passwordChangeRequired,false);assert.equal(signed.purpose,'ACCESS');assert.equal(signed.ver,3);
});
function guarded({claims={},version=1,mustChange=false,passwordRoute=false}={}){
 const request={headers:{authorization:'Bearer token'}};const user={id:userId,tenantId:'tenant',displayName:'Employee',status:'ACTIVE',sessionVersion:version,mustChangePassword:mustChange,employee:null};let resolved=0;
 const guard=new JwtAuthGuard({getAllAndOverride:key=>key==='northstar:password-change-allowed'?passwordRoute:false},{verifyAsync:async()=>({sub:userId,tenantId:'tenant',...claims})},{user:{findFirst:async()=>user}},{resolve:async()=>{resolved++;return{...actor,userId,roles:[],permissionCodes:[]};}});
 const context={getHandler(){return()=>{};},getClass(){return class{};},switchToHttp:()=>({getRequest:()=>request})};return{request,user,guard,context,resolved:()=>resolved};
}
test('legacy token means only generation one, explicit invalid versions are rejected and current token carries checked version',async()=>{
 const legacy=guarded();assert.equal(await legacy.guard.canActivate(legacy.context),true);assert.equal(legacy.request.actor.sessionVersion,1);
 const stale=guarded({version:2});await assert.rejects(stale.guard.canActivate(stale.context),e=>e.getStatus()===401);
 for(const ver of [null,'1',0,-1,1.5]){const f=guarded({claims:{ver}});await assert.rejects(f.guard.canActivate(f.context),e=>e.getStatus()===401);}
 const next=guarded({claims:{ver:2,purpose:'ACCESS'},version:2});assert.equal(await next.guard.canActivate(next.context),true);
});
test('password-change purpose and must-change state cannot enter any ordinary AuthenticatedOnly route',async()=>{
 for(const options of [{claims:{ver:1,purpose:'PASSWORD_CHANGE'},mustChange:true},{claims:{ver:1,purpose:'ACCESS'},mustChange:true}]){const f=guarded(options);await assert.rejects(f.guard.canActivate(f.context),e=>e.getStatus()===401);assert.equal(f.resolved(),0);}
 const allowed=guarded({claims:{ver:1,purpose:'PASSWORD_CHANGE'},mustChange:true,passwordRoute:true});assert.equal(await allowed.guard.canActivate(allowed.context),true);assert.equal(allowed.request.actor.sessionVersion,1);assert.equal(allowed.resolved(),0);
 const bad=guarded({claims:{ver:1,purpose:null}});await assert.rejects(bad.guard.canActivate(bad.context),e=>e.getStatus()===401);
});
test('password change verifies old password and CAS increments only sessionVersion then forces reauthentication',async()=>{
 const f=fixture(true);f.account.passwordHash=await hashPassword('current-password');const result=await f.service.changePassword({...actor,userId,sessionVersion:1},{currentPassword:'current-password',newPassword:'replacement-password'});assert.deepEqual(result,{changed:true,reauthenticate:true});const q=f.writes.find(([k])=>k==='userCAS')[1];assert.equal(q.where.sessionVersion,1);assert.equal(q.data.sessionVersion.increment,1);assert.equal(q.data.mustChangePassword,false);assert.equal(q.data.accessVersion,undefined);assert.equal(await verifyPassword('replacement-password',q.data.passwordHash),true);
 const g=fixture(true);g.account.passwordHash=await hashPassword('current-password');await assert.rejects(g.service.changePassword({...actor,userId,sessionVersion:1},{currentPassword:'wrong-password',newPassword:'replacement-password'}),e=>e.getStatus()===400);assert.equal(g.writes.length,0);
 await assert.rejects(g.service.changePassword({...actor,userId,sessionVersion:undefined},{currentPassword:'current-password',newPassword:'replacement-password'}),e=>e.getStatus()===401);
});
test('account DTOs reject identity/role/password overrides and enforce locked password policy without trimming secrets',async()=>{
 const dto=sourceModule('accounts/accounts.dto.ts'),{plainToInstance}=require('class-transformer'),{validate}=require('class-validator');
 for(const [Type,input] of [[dto.ProvisionAccountInput,{email:'employee@example.invalid',roleIds:[]}],[dto.ProvisionAccountInput,{email:'employee@example.invalid',password:'not allowed'}],[dto.LinkAccountInput,{userId,expectedSessionVersion:0}],[dto.ResetPasswordInput,{expectedSessionVersion:1,reason:' '}],[dto.ChangePasswordInput,{currentPassword:'old',newPassword:'x'.repeat(8)}],[dto.ChangePasswordInput,{currentPassword:'old',newPassword:'x'.repeat(129)}],[dto.ChangePasswordInput,{currentPassword:'old',newPassword:' '.repeat(9)}],[dto.ChangePasswordInput,{currentPassword:'',newPassword:'valid-replacement'}],[dto.ChangePasswordInput,{currentPassword:'old',newPassword:'valid-replacement',userId}]])assert.ok((await validate(plainToInstance(Type,input),{whitelist:true,forbidNonWhitelisted:true})).length);
 const value=plainToInstance(dto.ChangePasswordInput,{currentPassword:'old',newPassword:'  123456789  '});assert.equal((await validate(value)).length,0);assert.equal(value.newPassword,'  123456789  ');
 const nine=plainToInstance(dto.ChangePasswordInput,{currentPassword:'old',newPassword:'123456789'});assert.equal((await validate(nine)).length,0);
});
test('password handler is the sole restricted-token route and account routes require both permissions',async()=>{
 const dto=sourceModule('accounts/accounts.dto.ts'),controller=sourceModule('accounts/accounts.controller.ts',{'./accounts.service':accountExports,'./accounts.dto':dto,'../auth/auth.types':authTypes});
 for(const method of ['get','provision','link','resetPassword'])assert.deepEqual(Reflect.getMetadata('northstar:required-permissions',controller.AccountsController.prototype[method]),['rbac.users.assign_roles','employees.update']);
 assert.equal(Reflect.getMetadata('path',controller.PasswordController),'v1/auth');assert.equal(Reflect.getMetadata('path',controller.PasswordController.prototype.change),'password');assert.equal(Reflect.getMetadata('northstar:password-change-allowed',controller.PasswordController.prototype.change),true);assert.equal(Reflect.getMetadata('__httpCode__',controller.PasswordController.prototype.change),200);
 assert.equal(Reflect.getMetadata('northstar:password-change-allowed',controller.AccountsController.prototype.get),undefined);
});
test('same password and stale checked session cannot change a credential',async()=>{
 const f=fixture(true);await assert.rejects(f.service.changePassword({...actor,userId},{currentPassword:'same-password',newPassword:'same-password'}),e=>e.getStatus()===400);assert.equal(f.writes.length,0);
 f.account.sessionVersion=2;await assert.rejects(f.service.changePassword({...actor,userId,sessionVersion:1},{currentPassword:'old-password',newPassword:'different-password'}),e=>e.getStatus()===401);assert.equal(f.writes.length,0);
});
test('eligible accounts authorize the target before empty search and bound lookup is capped/whitelisted',async()=>{
 const f=fixture();let queries=0;f.tx.user.findMany=async q=>{queries++;assert.equal(q.where.tenantId,'tenant');assert.equal(q.where.status,'ACTIVE');assert.equal(q.where.employee,null);assert.equal(q.take,20);return[f.account];};assert.deepEqual(await f.service.eligible(actor,{employeeId,search:' '}),[]);assert.equal(queries,0);assert.ok(f.calls.some(([k])=>k==='employee'));
 const rows=await f.service.eligible(actor,{employeeId,search:'Employee'});assert.deepEqual(Object.keys(rows[0]).sort(),publicKeys);assert.equal(queries,1);assert.equal(JSON.stringify(rows).includes('PRIVATE'),false);
 const g=fixture();g.tx.employee.findFirst=async()=>null;await assert.rejects(g.service.eligible(actor,{employeeId,search:''}),e=>e.getStatus()===404);
});
test('non-object verified JWT payload is rejected as401 rather than causing an internal error',async()=>{
 const f=guarded();f.guard.jwt.verifyAsync=async()=>null;await assert.rejects(f.guard.canActivate(f.context),e=>e.getStatus?.()===401);
});
test('administrator cannot reset their own linked account and must use current-password change',async()=>{
 const f=fixture(true);
 await assert.rejects(f.service.resetPassword({...actor,userId},employeeId,{expectedSessionVersion:1,reason:'Self reset'}),e=>e.getStatus()===400&&/current password/i.test(e.message));
 assert.equal(f.writes.length,0);
});
