import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,readdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
const require=createRequire(import.meta.url);
const {PGlite}=require('@electric-sql/pglite');const {btree_gist}=require('@electric-sql/pglite/contrib/btree_gist');
test('job standards enforce tenant identity, scale bounds, immutable versions and dated profile bindings',async()=>{
 const db=new PGlite({extensions:{btree_gist}});
 try {
  for(const name of (await readdir(new URL('../prisma/migrations/',import.meta.url))).filter(n=>/^\d/.test(n)).sort())await db.exec(await readFile(new URL(`../prisma/migrations/${name}/migration.sql`,import.meta.url),'utf8'));
  const t=randomUUID(),f=randomUUID(),c=randomUUID(),foreign=randomUUID(),profile=randomUUID(),version=randomUUID(),org=randomUUID(),pos=randomUUID();
  await db.query('INSERT INTO "Tenant" (id,slug,name) VALUES ($1,\'profile-t\',\'Tenant\'),($2,\'profile-f\',\'Foreign\')',[t,f]);
  await assert.rejects(db.query('INSERT INTO "Competency" (id,"tenantId",code,name,"maxLevel") VALUES ($1,$2,\'BAD\',\'Bad\',0)',[randomUUID(),t]),e=>e.code==='23514');
  await db.query('INSERT INTO "Competency" (id,"tenantId",code,name) VALUES ($1,$2,\'C\',\'Skill\'),($3,$4,\'F\',\'Foreign\')',[c,t,foreign,f]);
  await db.query('INSERT INTO "JobProfile" (id,"tenantId",code,name,draft,"updatedAt") VALUES ($1,$2,\'P\',\'Profile\',\'{}\',now())',[profile,t]);
  await db.query('INSERT INTO "JobProfileVersion" (id,"tenantId","profileId","versionNo",title,responsibilities,qualifications) VALUES ($1,$2,$3,1,\'Role\',\'Duties\',\'Qualifications\')',[version,t,profile]);
  await assert.rejects(db.query('UPDATE "JobProfileVersion" SET title=\'Changed\' WHERE id=$1',[version]),e=>e.code==='23514');
  const requirement='INSERT INTO "ProfileRequirement" (id,"tenantId","profileVersionId","competencyId","targetLevel",weight) VALUES ($1,$2,$3,$4,2,100)';
  await assert.rejects(db.query(requirement,[randomUUID(),t,version,foreign]),e=>e.code==='23503');
  await db.query(requirement,[randomUUID(),t,version,c]);
  await db.query('INSERT INTO "OrgUnit" (id,"tenantId",type,code,name) VALUES ($1,$2,\'COMPANY\',\'O\',\'O\')',[org,t]);
  await db.query('INSERT INTO "Position" (id,"tenantId","orgUnitId",code,title) VALUES ($1,$2,$3,\'POS\',\'Role\')',[pos,t,org]);
  const bind='INSERT INTO "PositionProfileBinding" (id,"tenantId","positionId","profileVersionId","validFrom","validTo",reason) VALUES ($1,$2,$3,$4,$5,$6,\'Approved standard\')';
  await db.query(bind,[randomUUID(),t,pos,version,'2099-01-01Z','2099-02-01Z']);
  await assert.rejects(db.query(bind,[randomUUID(),t,pos,version,'2099-01-15Z',null]),e=>e.code==='23P01');
  await db.query(bind,[randomUUID(),t,pos,version,'2099-02-01Z',null]);
 } finally {await db.close();}
});
