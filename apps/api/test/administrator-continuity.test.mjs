import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist');
const require=createRequire(path.join(build,'tests.js'));require('reflect-metadata');
const {RoleService}=require(path.join(build,'roles/role.service.js'));
const actor={tenantId:'tenant',userId:'actor'};
function fixture() {
 let writes=0;
 const role={id:'custom-admin',tenantId:'tenant',active:true,isSystem:false,version:1,dataScope:'TENANT',permissions:[{permissionCode:'rbac.users.assign_roles'}],orgScopes:[]};
 const tx={user:{findFirst:async()=>({id:'user',accessVersion:1}),count:async()=>0,updateMany:async()=>{writes++;return {count:1};}},role:{findFirst:async({where})=>where.code?null:role,count:async({where})=>where.dataScope?0:where.id.in.length,updateMany:async()=>{writes++;return {count:1};},findUniqueOrThrow:async()=>role},userRole:{count:async()=>1,findMany:async()=>[],deleteMany:async()=>{writes++;},createMany:async()=>{}},permission:{count:async()=>0},orgUnit:{count:async()=>0},positionRoleMapping:{count:async()=>0},rolePermission:{deleteMany:async()=>{}},roleOrgScope:{deleteMany:async()=>{}},auditLog:{create:async()=>{}}};
 return {tx,role,get writes(){return writes;},service:new RoleService({$transaction:async fn=>fn(tx)})};
}
test('removing the last custom tenant administrator is rejected before grant replacement',async()=>{
 const f=fixture();await assert.rejects(f.service.assign(actor,'user',{roleIds:[],expectedVersion:1}),e=>e.getStatus()===409);assert.equal(f.writes,0);
});
test('replacing a custom administrator with another effective admin role remains possible',async()=>{
 const f=fixture();f.tx.role.count=async()=>1;await f.service.assign(actor,'user',{roleIds:['replacement'],expectedVersion:1});assert.ok(f.writes>0);
});
test('editing away the only custom administrator permission is rejected before policy replacement',async()=>{
 const f=fixture();await assert.rejects(f.service.update(actor,'custom-admin',{expectedVersion:1,name:'HR',dataScope:'SELF',permissionCodes:[],orgUnitIds:[]}),e=>e.getStatus()===409);assert.equal(f.writes,0);
});
