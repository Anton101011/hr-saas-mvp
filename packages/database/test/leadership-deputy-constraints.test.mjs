import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,readdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
const require=createRequire(process.env.HR_DB_CHECK_ROOT?`${process.env.HR_DB_CHECK_ROOT}/check.cjs`:import.meta.url);
const {PGlite}=require('@electric-sql/pglite');const {btree_gist}=require('@electric-sql/pglite/contrib/btree_gist');
test('different deputy positions may coexist; duplicate deputy and competing primary cannot overlap',async()=>{
 const db=new PGlite({extensions:{btree_gist}});
 try {
  for(const name of (await readdir(new URL('../prisma/migrations/',import.meta.url))).filter(n=>/^\d/.test(n)).sort()) await db.exec(await readFile(new URL(`../prisma/migrations/${name}/migration.sql`,import.meta.url),'utf8'));
  const tenant=randomUUID(),org=randomUUID(),a=randomUUID(),b=randomUUID();
  await db.query('INSERT INTO "Tenant"(id,slug,name) VALUES($1,\'deputy-test\',\'Test\')',[tenant]);
  await db.query('INSERT INTO "OrgUnit"(id,"tenantId",type,code,name) VALUES($1,$2,\'COMPANY\',\'HQ\',\'HQ\')',[org,tenant]);
  for(const [id,code] of [[a,'A'],[b,'B']]) await db.query('INSERT INTO "Position"(id,"tenantId","orgUnitId",code,title) VALUES($1,$2,$3,$4,$4)',[id,tenant,org,code]);
  const add=(position,kind)=>db.query('INSERT INTO "OrgLeadershipBinding"(id,"tenantId","orgUnitId","positionId",kind,"validFrom",reason) VALUES($1,$2,$3,$4,$5,\'2026-01-01Z\',\'test\')',[randomUUID(),tenant,org,position,kind]);
  await add(a,'DEPUTY');await add(b,'DEPUTY');
  await assert.rejects(add(a,'DEPUTY'),e=>e.code==='23P01');
  await add(a,'PRIMARY');await assert.rejects(add(b,'PRIMARY'),e=>e.code==='23P01');
 } finally {await db.close();}
});
