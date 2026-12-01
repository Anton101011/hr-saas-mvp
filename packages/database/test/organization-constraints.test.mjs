import test from 'node:test';
import { createRequire } from 'node:module';
const require = createRequire(process.env.HR_DB_CHECK_ROOT ? `${process.env.HR_DB_CHECK_ROOT}/check.cjs` : import.meta.url);
const { PGlite } = require('@electric-sql/pglite');
const { btree_gist } = require('@electric-sql/pglite/contrib/btree_gist');
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
test('initial migration enforces effective periods, capacity and tenant isolation', async () => {
const db = new PGlite({ extensions: { btree_gist } });
const tenant = randomUUID(), otherTenant = randomUUID(), org = randomUUID(), otherOrg = randomUUID();
const position = randomUUID(), otherPosition = randomUUID(), employee = randomUUID(), role = randomUUID();
let checks = 0;
async function rejects(sql, values, code) { await assert.rejects(db.query(sql, values), error => error.code === code); checks++; }
try {
  await db.exec(await readFile(new URL('../prisma/migrations/20261027090000_initial/migration.sql', import.meta.url), 'utf8'));
  await db.query('INSERT INTO "Tenant" (id,slug,name) VALUES ($1,$2,$3),($4,$5,$6)', [tenant,'a','A',otherTenant,'b','B']);
  await db.query('INSERT INTO "OrgUnit" (id,"tenantId",type,code,name) VALUES ($1,$2,\'COMPANY\',\'A\',\'A\'),($3,$4,\'COMPANY\',\'B\',\'B\')',[org,tenant,otherOrg,otherTenant]);
  await db.query('INSERT INTO "Position" (id,"tenantId","orgUnitId",code,title) VALUES ($1,$2,$3,\'A\',\'A\'),($4,$5,$6,\'B\',\'B\')',[position,tenant,org,otherPosition,otherTenant,otherOrg]);
  await db.query('INSERT INTO "Employee" (id,"tenantId","employeeNo","fullName","orgUnitId","positionId") VALUES ($1,$2,\'1\',\'Test employee\',$3,$4)',[employee,tenant,org,position]);
  await db.query('INSERT INTO "Role" (id,"tenantId",code,name) VALUES ($1,$2,\'role\',\'role\')',[role,tenant]);
  const insert = 'INSERT INTO "EmploymentAssignment" (id,"tenantId","employeeId","positionId",kind,"validFrom","validTo",reason) VALUES ($1,$2,$3,$4,$5,$6,$7,\'test\')';
  const args = (kind,start,end,pos=position) => [randomUUID(),tenant,employee,pos,kind,`2026-11-${start}T00:00:00Z`,`2026-11-${end}T00:00:00Z`];
  await db.query(insert,args('PRIMARY','01','05'));
  await db.query(insert,args('PRIMARY','05','10')); checks++;
  await rejects(insert,args('PRIMARY','03','07'),'23P01');
  await rejects(insert,args('SECONDARY','02','04'),'23P01');
  await rejects(insert,args('SECONDARY','11','11'),'23514');
  await rejects(insert,args('SECONDARY','11','12',otherPosition),'23503');
  const mapping='INSERT INTO "PositionRoleMapping" (id,"tenantId","positionId","roleId","validFrom","validTo",reason) VALUES ($1,$2,$3,$4,$5,$6,\'test\')';
  await db.query(mapping,[randomUUID(),tenant,position,role,'2026-11-01Z','2026-11-05Z']);
  await rejects(mapping,[randomUUID(),tenant,position,role,'2026-11-03Z','2026-11-07Z'],'23P01');
  await db.query(mapping,[randomUUID(),tenant,position,role,'2026-11-05Z','2026-11-10Z']); checks++;
  await rejects('UPDATE "OrgUnit" SET "parentId"=$1 WHERE id=$2',[otherOrg,org],'23503');
  await rejects('UPDATE "Position" SET "maxOccupants"=0 WHERE id=$1',[position],'23514');
  assert.equal(checks, 9);
} finally { await db.close(); }

});
