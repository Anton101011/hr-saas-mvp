import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,readdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
const require=createRequire(import.meta.url),{PGlite}=require('@electric-sql/pglite'),{btree_gist}=require('@electric-sql/pglite/contrib/btree_gist');
test('services and audit enforce tenant identity and message facts',async t=>{
 const db=new PGlite({extensions:{btree_gist}});
 try{
  for(const name of(await readdir(new URL('../prisma/migrations/',import.meta.url))).filter(n=>/^\d/.test(n)).sort())await db.exec(await readFile(new URL(`../prisma/migrations/${name}/migration.sql`,import.meta.url),'utf8'));
  const tenant=randomUUID(),other=randomUUID(),user=randomUUID(),foreign=randomUUID(),request=randomUUID();
  await db.query('INSERT INTO "Tenant" (id,slug,name) VALUES ($1,\'service-t\',\'Tenant\'),($2,\'service-o\',\'Other\')',[tenant,other]);
  for(const [id,tenantId] of[[user,tenant],[foreign,other]])await db.query('INSERT INTO "User" (id,"tenantId",email,"displayName","passwordHash") VALUES ($1,$2,\'user@test.invalid\',\'User\',\'fixture\')',[id,tenantId]);
  const create=async(id=request,tenantId=tenant,requester=user,assignee=null,version=1)=>db.query('INSERT INTO "ServiceRequest" (id,"tenantId","requestNo","requesterUserId","assigneeUserId",category,subject,"updatedAt",version) VALUES ($1,$2,$6,$3,$4,\'PEOPLE\',\'Question\',now(),$5)',[id,tenantId,requester,assignee,version,`SR-${id}`]);
  await t.test('requests have positive versions and tenant-bound requester and assignee',async()=>{
   await create();for(const args of[[randomUUID(),other,user],[randomUUID(),tenant,user,foreign]])await assert.rejects(create(...args),e=>e.code==='23503');await assert.rejects(create(randomUUID(),tenant,user,null,0),e=>e.code==='23514');
  });
  await t.test('message sender and parent are tenant-bound and message facts cannot be rewritten',async()=>{
   const message=randomUUID(),insert=(tenantId=tenant,sender=user,id=randomUUID())=>db.query('INSERT INTO "ServiceRequestMessage" (id,"tenantId","requestId","senderId",body) VALUES ($1,$2,$3,$4,\'Original\')',[id,tenantId,request,sender]);
   await insert(tenant,user,message);await assert.rejects(insert(other,foreign),e=>e.code==='23503');await assert.rejects(insert(tenant,foreign),e=>e.code==='23503');
   await assert.rejects(db.query('UPDATE "ServiceRequestMessage" SET body=\'Rewritten\' WHERE id=$1',[message]),e=>e.code==='23514');
   await db.query('DELETE FROM "ServiceRequestMessage" WHERE id=$1',[message]);assert.equal((await db.query('SELECT count(*)::int AS count FROM "ServiceRequestMessage"')).rows[0].count,0);
  });
  await t.test('audit actor must belong to the audit tenant',async()=>{
   const insert=(actor=user)=>db.query('INSERT INTO "AuditLog" (id,"tenantId","actorUserId",action,"resourceType","resourceId",summary) VALUES ($1,$2,$3,\'fixture.read\',\'service_request\',$4,\'Private details kept in storage\')',[randomUUID(),tenant,actor,request]);
   await insert();await assert.rejects(insert(foreign),e=>e.code==='23503');
  });
 }finally{await db.close();}
});
