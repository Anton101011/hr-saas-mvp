import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

const require = createRequire(import.meta.url);
const { PGlite } = require('@electric-sql/pglite');
const { btree_gist } = require('@electric-sql/pglite/contrib/btree_gist');

test('leave policy versions are tenant-bound and balance ledger entries are append-only and idempotent', async () => {
  const db = new PGlite({ extensions: { btree_gist } });
  try {
    const policyUnitMigration = '20261129040000_leave_policy_unit';
    const applyMigration = async name => db.exec(await readFile(new URL(`../prisma/migrations/${name}/migration.sql`, import.meta.url), 'utf8'));
    const migrations = (await readdir(new URL('../prisma/migrations/', import.meta.url))).filter(value => /^\d/.test(value)).sort();
    for (const name of migrations.filter(name => name < policyUnitMigration)) await applyMigration(name);
    const tenant = randomUUID(), foreignTenant = randomUUID(), user = randomUUID(), employee = randomUUID(), type = randomUUID(), calendar = randomUUID(), calendarVersion = randomUUID(), policy = randomUUID(), org = randomUUID(), position = randomUUID();
    await db.query('INSERT INTO "Tenant" (id,slug,name) VALUES ($1,\'leave-a\',\'Leave A\'),($2,\'leave-b\',\'Leave B\')', [tenant, foreignTenant]);
    await db.query('INSERT INTO "User" (id,"tenantId",email,"displayName","passwordHash") VALUES ($1,$2,\'hr@leave.test\',\'HR\',\'fixture\')', [user, tenant]);
    await db.query('INSERT INTO "OrgUnit" (id,"tenantId",type,code,name) VALUES ($1,$2,\'COMPANY\',\'LEAVE-CO\',\'Leave Co\')', [org,tenant]);
    await db.query('INSERT INTO "Position" (id,"tenantId","orgUnitId",code,title) VALUES ($1,$2,$3,\'LEAVE-P\',\'Leave position\')', [position,tenant,org]);
    await db.query('INSERT INTO "Employee" (id,"tenantId","employeeNo","fullName","orgUnitId","positionId") VALUES ($1,$2,\'E1\',\'Employee\',$3,$4)', [employee, tenant, org, position]);
    await db.query('INSERT INTO "LeaveType" (id,"tenantId",code,name) VALUES ($1,$2,\'ANNUAL\',\'Annual\')', [type, tenant]);
    await db.query('INSERT INTO "WorkCalendar" (id,"tenantId",code,name) VALUES ($1,$2,\'BR-SP\',\'São Paulo\')', [calendar, tenant]);
    await db.query('INSERT INTO "WorkCalendarVersion" (id,"tenantId","calendarId",version,status,"effectiveFrom","timeZone","workWeekDays","dayStart","dayEnd","createdByUserId","publishedAt") VALUES ($1,$2,$3,1,\'PUBLISHED\',\'2026-01-01\',\'America/Sao_Paulo\',ARRAY[1,2,3,4,5],\'09:00\',\'18:00\',$4,CURRENT_TIMESTAMP)', [calendarVersion, tenant, calendar, user]);
    await db.query('INSERT INTO "LeavePolicyVersion" (id,"tenantId","leaveTypeId",version,status,"scopeType","calendarVersionId","effectiveFrom","createdByUserId","publishedAt") VALUES ($1,$2,$3,1,\'PUBLISHED\',\'TENANT\',$4,\'2026-01-01\',$5,CURRENT_TIMESTAMP)', [policy, tenant, type, calendarVersion, user]);
    await db.query('UPDATE "LeaveType" SET unit = $1 WHERE id = $2', ['HOUR', type]);
    for (const name of migrations.filter(name => name >= policyUnitMigration)) await applyMigration(name);
    const savedPolicy = await db.query('SELECT unit, status FROM "LeavePolicyVersion" WHERE id = $1', [policy]);
    assert.deepEqual(savedPolicy.rows, [{ unit: 'HOUR', status: 'PUBLISHED' }]);

    const entry = { id: randomUUID(), tenantId: tenant, employeeId: employee, leaveTypeId: type, unit: 'HOUR', kind: 'MANUAL_CREDIT', delta: 10, idempotencyKey: 'opening-2026-E1-ANNUAL', reason: 'Initial balance', sourceType: 'MANUAL', actorUserId: user };
    const insert = row => db.query('INSERT INTO "LeaveBalanceEntry" (id,"tenantId","employeeId","leaveTypeId",unit,kind,delta,"idempotencyKey",reason,"sourceType","actorUserId") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)', [row.id,row.tenantId,row.employeeId,row.leaveTypeId,row.unit,row.kind,row.delta,row.idempotencyKey,row.reason,row.sourceType,row.actorUserId]);
    await insert(entry);
    assert.equal((await db.query('SELECT unit FROM "LeaveBalanceEntry" WHERE id=$1', [entry.id])).rows[0].unit, 'HOUR');
    await assert.rejects(insert({ ...entry, id: randomUUID() }), error => error.code === '23505');
    await assert.rejects(db.query('UPDATE "LeaveBalanceEntry" SET delta=20 WHERE id=$1', [entry.id]));
    await assert.rejects(db.query('DELETE FROM "LeaveBalanceEntry" WHERE id=$1', [entry.id]));
    await assert.rejects(db.query('INSERT INTO "LeavePolicyVersion" (id,"tenantId","leaveTypeId",version,status,"scopeType","calendarVersionId","effectiveFrom","createdByUserId","publishedAt") VALUES ($1,$2,$3,2,\'PUBLISHED\',\'TENANT\',$4,\'2026-01-01\',$5,CURRENT_TIMESTAMP)', [randomUUID(), foreignTenant, type, calendarVersion, user]), error => error.code === '23503');
  } finally { await db.close(); }
});
