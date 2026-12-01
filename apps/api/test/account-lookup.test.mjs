import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist');
const require=createRequire(path.join(build,'test-entry.js'));require('reflect-metadata');
const {RoleService}=require(path.join(build,'roles/role.service.js'));
test('work account lookup stays within tenant and projects no password or private employee data',async()=>{
 let query;
 const prisma={user:{findMany:async args=>{query=args;return[{id:'u',displayName:'Approver',email:'a@example.test'}];}}};
 const rows=await new RoleService(prisma).listAccounts('tenant-a',{q:' Ann ',page:2,pageSize:20});
 assert.equal(query.where.tenantId,'tenant-a');assert.equal(query.where.status,'ACTIVE');
 assert.deepEqual(query.select,{id:true,displayName:true,email:true});
 assert.equal(query.skip,20);assert.equal(query.take,20);
 assert.ok(JSON.stringify(query.where).includes('SUSPENDED'));assert.ok(JSON.stringify(query.where).includes('Ann'));
 assert.equal(rows.length,1);
});
