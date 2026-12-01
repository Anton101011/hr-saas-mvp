import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
const require=createRequire(process.env.HR_DB_CHECK_ROOT?`${process.env.HR_DB_CHECK_ROOT}/check.cjs`:import.meta.url);
const {PGlite}=require('@electric-sql/pglite');const {btree_gist}=require('@electric-sql/pglite/contrib/btree_gist');
test('organization migration enforces tenant cost centers, dated leaders and suspended staffing',async()=>{
 const db=new PGlite({extensions:{btree_gist}});
 try{
  for(const name of ['20261027090000_initial','20261027110000_position_ledger','20261027130000_organization_workspace'])await db.exec(await readFile(new URL(`../prisma/migrations/${name}/migration.sql`,import.meta.url),'utf8'));
  const t=randomUUID(),foreign=randomUUID(),org=randomUUID(),position=randomUUID(),employee=randomUUID(),cc=randomUUID();
  await db.query('INSERT INTO "Tenant" (id,slug,name) VALUES ($1,\'t\',\'Tenant\'),($2,\'f\',\'Foreign\')',[t,foreign]);
  await db.query('INSERT INTO "OrgUnit" (id,"tenantId",type,code,name) VALUES ($1,$2,\'COMPANY\',\'HQ\',\'HQ\')',[org,t]);
  await db.query('INSERT INTO "Position" (id,"tenantId","orgUnitId",code,title) VALUES ($1,$2,$3,\'P\',\'P\')',[position,t,org]);
  await db.query('INSERT INTO "Employee" (id,"tenantId","employeeNo","fullName","orgUnitId","positionId",status) VALUES ($1,$2,\'1\',\'Staff\',$3,$4,\'SUSPENDED\')',[employee,t,org,position]);
  assert.equal((await db.query('SELECT status FROM "Employee" WHERE id=$1',[employee])).rows[0].status,'SUSPENDED');
  await db.query('INSERT INTO "CostCenter" (id,"tenantId",code,name) VALUES ($1,$2,\'CC\',\'CC\')',[cc,foreign]);
  await assert.rejects(db.query('UPDATE "OrgUnit" SET "costCenterId"=$1 WHERE id=$2',[cc,org]),e=>e.code==='23503');
  const sql='INSERT INTO "OrgLeadership" (id,"tenantId","orgUnitId","employeeId",kind,"validFrom","validTo",reason) VALUES ($1,$2,$3,$4,$5,\'2099-01-01Z\',$6,\'test\')';
  await db.query(sql,[randomUUID(),t,org,employee,'PRIMARY',null]);
  await assert.rejects(db.query(sql,[randomUUID(),t,org,employee,'PRIMARY',null]),e=>e.code==='23P01');
  await assert.rejects(db.query(sql,[randomUUID(),t,org,employee,'ACTING',null]),e=>e.code==='23514');
  await db.query(sql,[randomUUID(),t,org,employee,'ACTING','2099-02-01Z']);
  await assert.rejects(db.query(sql,[randomUUID(),foreign,org,employee,'PRIMARY',null]),e=>e.code==='23503');
 }finally{await db.close();}
});
