import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,readdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
const require=createRequire(import.meta.url),{PGlite}=require('@electric-sql/pglite'),{btree_gist}=require('@electric-sql/pglite/contrib/btree_gist');
test('learning and blacklist tenant-safe versions and facts',async t=>{
 const db=new PGlite({extensions:{btree_gist}});
 try{
  for(const name of(await readdir(new URL('../prisma/migrations/',import.meta.url))).filter(n=>/^\d/.test(n)).sort())await db.exec(await readFile(new URL(`../prisma/migrations/${name}/migration.sql`,import.meta.url),'utf8'));
  const tenant=randomUUID(),other=randomUUID(),user=randomUUID(),foreignUser=randomUUID(),org=randomUUID(),position=randomUUID(),employee=randomUUID();
  await db.query('INSERT INTO "Tenant" (id,slug,name) VALUES ($1,\'learn-t\',\'Tenant\'),($2,\'learn-o\',\'Other\')',[tenant,other]);
  for(const [id,tenantId] of [[user,tenant],[foreignUser,other]])await db.query('INSERT INTO "User" (id,"tenantId",email,"displayName","passwordHash") VALUES ($1,$2,\'hr@test.invalid\',\'HR\',\'fixture\')',[id,tenantId]);
  await db.query('INSERT INTO "OrgUnit" (id,"tenantId",type,code,name) VALUES ($1,$2,\'COMPANY\',\'CO\',\'Company\')',[org,tenant]);
  await db.query('INSERT INTO "Position" (id,"tenantId","orgUnitId",code,title) VALUES ($1,$2,$3,\'P\',\'Position\')',[position,tenant,org]);
  await db.query('INSERT INTO "Employee" (id,"tenantId","employeeNo","fullName","orgUnitId","positionId") VALUES ($1,$2,\'E1\',\'Employee\',$3,$4)',[employee,tenant,org,position]);
  const assignment=async(changes={})=>{const row={id:randomUUID(),tenantId:tenant,employeeId:employee,assignedByUserId:user,title:'Orientation',version:1,assignedAt:'2026-11-18T10:00:00Z',...changes};const keys=Object.keys(row);await db.query(`INSERT INTO "LearningAssignment" (${keys.map(k=>`"${k}"`).join(',')}) VALUES (${keys.map((_,i)=>`$${i+1}`).join(',')})`,Object.values(row));return row;};
  await t.test('learning keeps legacy assignment time unknown and supports cancelled state',async()=>{
   const old=await assignment({assignedAt:null,status:'COMPLETED'});assert.equal((await db.query('SELECT "assignedAt" FROM "LearningAssignment" WHERE id=$1',[old.id])).rows[0].assignedAt,null);
   await assignment({status:'CANCELLED'});
  });
  await t.test('learning enforces tenant employee and assigner, positive versions and new completion facts',async()=>{
   for(const changes of [{tenantId:other},{assignedByUserId:foreignUser}])await assert.rejects(assignment(changes),e=>e.code==='23503');
   for(const changes of [{version:0},{estimatedMinutes:0},{status:'COMPLETED'},{status:'ASSIGNED',completedAt:'2026-11-19T10:00:00Z'}])await assert.rejects(assignment(changes),e=>e.code==='23514');
   await assignment({status:'COMPLETED',completedAt:'2026-11-19T10:00:00Z',estimatedMinutes:30});
  });
  const blacklist=async(tenantId=tenant,creator=user,version=1)=>db.query('INSERT INTO "BlacklistEntry" (id,"tenantId","fullName","subjectType",reason,"createdById",version) VALUES ($1,$2,\'Explicit subject\',\'CANDIDATE\',\'Recorded reason\',$3,$4)',[randomUUID(),tenantId,creator,version]);
  await t.test('blacklist creator is tenant-bound and versions are positive',async()=>{
   await blacklist();await assert.rejects(blacklist(other),e=>e.code==='23503');await assert.rejects(blacklist(tenant,foreignUser),e=>e.code==='23503');await assert.rejects(blacklist(tenant,user,0),e=>e.code==='23514');
  });
 }finally{await db.close();}
});
