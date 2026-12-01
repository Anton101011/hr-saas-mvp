import test from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {readFile,readdir} from 'node:fs/promises';import {randomUUID} from 'node:crypto';
const require=createRequire(import.meta.url),{PGlite}=require('@electric-sql/pglite'),{btree_gist}=require('@electric-sql/pglite/contrib/btree_gist');
test('identity versions enforce tenant, semantic kind, immutable facts and both temporal axes',async()=>{
 const db=new PGlite({extensions:{btree_gist}});try{
  for(const name of(await readdir(new URL('../prisma/migrations/',import.meta.url))).filter(n=>/^\d/.test(n)).sort())await db.exec(await readFile(new URL(`../prisma/migrations/${name}/migration.sql`,import.meta.url),'utf8'));
  const t=randomUUID(),other=randomUUID(),legal=randomUUID(),operating=randomUUID(),old=randomUUID(),org=randomUUID();
  await db.query('INSERT INTO "Tenant" (id,slug,name) VALUES ($1,\'identity-t\',\'Tenant\'),($2,\'identity-f\',\'Other\')',[t,other]);
  await db.query('INSERT INTO "OrganizationIdentity" (id,"tenantId",kind,code) VALUES ($1,$2,\'LEGAL_ENTITY\',\'LE1\'),($3,$2,\'OPERATING_UNIT\',\'OP1\')',[legal,t,operating]);
  await assert.rejects(db.query('UPDATE "OrganizationIdentity" SET kind=\'OPERATING_UNIT\' WHERE id=$1',[legal]),e=>e.code==='23514');
  const insert='INSERT INTO "OrganizationIdentityVersion" (id,"tenantId","identityId","versionNo",name,"validFrom","validTo","recordedFrom",reason) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,\'Identity configuration\')';
  await assert.rejects(db.query(insert,[randomUUID(),other,legal,1,'Foreign','2025-01-01Z',null,'2026-01-01Z']),e=>e.code==='23503');
  await db.query(insert,[old,t,legal,1,'Old legal name','2025-01-01Z',null,'2026-01-01Z']);
  await assert.rejects(db.query('UPDATE "OrganizationIdentityVersion" SET name=\'Mutated\' WHERE id=$1',[old]),e=>e.code==='23514');
  await db.query('UPDATE "OrganizationIdentityVersion" SET "recordedTo"=\'2026-02-01Z\' WHERE id=$1',[old]);
  await db.query(insert,[randomUUID(),t,legal,1,'Old legal name','2025-01-01Z','2027-01-01Z','2026-02-01Z']);
  await db.query(insert,[randomUUID(),t,legal,2,'New legal name','2027-01-01Z',null,'2026-02-01Z']);
  await assert.rejects(db.query(insert,[randomUUID(),t,legal,3,'Overlaps','2026-01-01Z',null,'2026-02-01Z']),e=>e.code==='23P01');
  const asOf='SELECT name FROM "OrganizationIdentityVersion" WHERE "identityId"=$1 AND "validFrom"<=$2 AND ("validTo" IS NULL OR "validTo">$2) AND "recordedFrom"<=$3 AND ("recordedTo" IS NULL OR "recordedTo">$3)';
  assert.deepEqual((await db.query(asOf,[legal,'2028-01-01Z','2026-01-15Z'])).rows,[{name:'Old legal name'}]);
  assert.deepEqual((await db.query(asOf,[legal,'2028-01-01Z','2026-03-01Z'])).rows,[{name:'New legal name'}]);
  await db.query('INSERT INTO "OrgUnit" (id,"tenantId",type,code,name) VALUES ($1,$2,\'COMPANY\',\'CO\',\'Company\')',[org,t]);
  await assert.rejects(db.query('UPDATE "OrgUnit" SET "legalEntityId"=$2 WHERE id=$1',[org,operating]),e=>e.code==='23514');
  await db.query('UPDATE "OrgUnit" SET "legalEntityId"=$2,"operatingUnitId"=$3 WHERE id=$1',[org,legal,operating]);
  await assert.rejects(db.query('INSERT INTO "OrgUnitVersion" (id,"tenantId","orgUnitId",name,type,"validFrom",reason,"legalEntityId") VALUES ($1,$2,$3,\'Company\',\'COMPANY\',\'2026-01-01Z\',\'Invalid kind\',$4)',[randomUUID(),t,org,operating]),e=>e.code==='23514');
 }finally{await db.close();}
});
