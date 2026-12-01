import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
const require = createRequire(import.meta.url);
const { PGlite } = require('@electric-sql/pglite');
const { btree_gist } = require('@electric-sql/pglite/contrib/btree_gist');

test('project allocation preserves legacy defaults, valid ranges, temporal exclusion and tenant foreign keys', async () => {
  const db = new PGlite({ extensions: { btree_gist } });
  try {
    for (const name of (await readdir(new URL('../prisma/migrations/', import.meta.url))).filter(n => /^\d/.test(n)).sort()) {
      await db.exec(await readFile(new URL(`../prisma/migrations/${name}/migration.sql`, import.meta.url), 'utf8'));
    }
    const tenant = randomUUID(), other = randomUUID(), org = randomUUID(), position = randomUUID(), employee = randomUUID(), project = randomUUID(), legacy = randomUUID();
    await db.query('INSERT INTO "Tenant" (id,slug,name) VALUES ($1,\'allocation-t\',\'Tenant\'),($2,\'allocation-f\',\'Other\')', [tenant, other]);
    await db.query('INSERT INTO "OrgUnit" (id,"tenantId",type,code,name) VALUES ($1,$2,\'COMPANY\',\'CO\',\'Company\')', [org, tenant]);
    await db.query('INSERT INTO "Position" (id,"tenantId","orgUnitId",code,title) VALUES ($1,$2,$3,\'P1\',\'Position\')', [position, tenant, org]);
    await db.query('INSERT INTO "Employee" (id,"tenantId","employeeNo","fullName","orgUnitId","positionId") VALUES ($1,$2,\'E1\',\'Employee\',$3,$4)', [employee, tenant, org, position]);
    await db.query('INSERT INTO "VirtualOrg" (id,"tenantId",code,name,type) VALUES ($1,$2,\'PROJECT\',\'Project\',\'PROJECT\')', [project, tenant]);
    const insert = 'INSERT INTO "VirtualOrgMembership" (id,"tenantId","virtualOrgId","employeeId","memberRole","validFrom","validTo",reason) VALUES ($1,$2,$3,$4,\'Contributor\',$5,$6,\'Project staffing\')';
    await db.query(insert, [legacy, tenant, project, employee, '2026-01-01Z', '2027-01-01Z']);
    assert.deepEqual((await db.query('SELECT "plannedFte",version FROM "VirtualOrgMembership" WHERE id=$1', [legacy])).rows, [{ plannedFte: null, version: 1 }]);
    const zero = randomUUID();
    await db.query('INSERT INTO "VirtualOrgMembership" (id,"tenantId","virtualOrgId","employeeId","memberRole","validFrom",reason,"plannedFte") VALUES ($1,$2,$3,$4,\'Contributor\',\'2027-01-01Z\',\'Explicit zero\',0)', [zero, tenant, project, employee]);
    assert.equal(Number((await db.query('SELECT "plannedFte" FROM "VirtualOrgMembership" WHERE id=$1', [zero])).rows[0].plannedFte), 0);
    for (const plannedFte of [-0.001, 1.001]) {
      await assert.rejects(db.query('UPDATE "VirtualOrgMembership" SET "plannedFte"=$2 WHERE id=$1', [zero, plannedFte]), e => e.code === '23514');
    }
    await assert.rejects(db.query('UPDATE "VirtualOrgMembership" SET version=0 WHERE id=$1', [zero]), e => e.code === '23514');
    await assert.rejects(db.query(insert, [randomUUID(), tenant, project, employee, '2026-06-01Z', '2028-01-01Z']), e => e.code === '23P01');
    await assert.rejects(db.query(insert, [randomUUID(), other, project, employee, '2028-01-01Z', null]), e => e.code === '23503');
  } finally {
    await db.close();
  }
});
