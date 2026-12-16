import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
const require = createRequire(import.meta.url);
const { PGlite } = require('@electric-sql/pglite');
const { btree_gist } = require('@electric-sql/pglite/contrib/btree_gist');

test('time bank ledger, overtime decisions and REP-P clocks enforce their invariants', async t => {
  const db = new PGlite({ extensions: { btree_gist } });
  try {
    for (const name of (await readdir(new URL('../prisma/migrations/', import.meta.url))).filter(n => /^\d/.test(n)).sort()) await db.exec(await readFile(new URL(`../prisma/migrations/${name}/migration.sql`, import.meta.url), 'utf8'));
    const tenant = randomUUID(), other = randomUUID(), org = randomUUID(), position = randomUUID(), employee = randomUUID(), user = randomUUID();
    await db.query('INSERT INTO "Tenant" (id,slug,name) VALUES ($1,\'tb-t\',\'Tenant\'),($2,\'tb-o\',\'Other\')', [tenant, other]);
    await db.query('INSERT INTO "OrgUnit" (id,"tenantId",type,code,name) VALUES ($1,$2,\'COMPANY\',\'CO\',\'Company\')', [org, tenant]);
    await db.query('INSERT INTO "Position" (id,"tenantId","orgUnitId",code,title) VALUES ($1,$2,$3,\'P\',\'Position\')', [position, tenant, org]);
    await db.query('INSERT INTO "Employee" (id,"tenantId","employeeNo","fullName","orgUnitId","positionId") VALUES ($1,$2,\'E1\',\'Employee\',$3,$4)', [employee, tenant, org, position]);
    await db.query('INSERT INTO "User" (id,"tenantId",email,"displayName","passwordHash") VALUES ($1,$2,\'tb@test.invalid\',\'User\',\'fixture\')', [user, tenant]);
    const entry = (kind, minutes, expiresOn = null, tenantId = tenant) => db.query('INSERT INTO "TimeBankEntry" (id,"tenantId","employeeId","workDate",kind,minutes,"expiresOn") VALUES ($1,$2,$3,\'2026-12-01\',$4,$5,$6)', [randomUUID(), tenantId, employee, kind, minutes, expiresOn]);

    await t.test('credits are positive and expire; debits and payouts are negative and do not', async () => {
      await entry('CREDIT', 60, '2027-05-31');
      await entry('DEBIT', -30);
      await entry('PAYOUT', -30);
      await entry('ADJUST', 15, '2027-01-31');
      await entry('ADJUST', -15);
      for (const [kind, minutes, expiresOn] of [['CREDIT', 60, null], ['CREDIT', -60, null], ['DEBIT', 30, '2027-01-01'], ['DEBIT', -30, '2027-01-01'], ['PAYOUT', 10, '2027-01-01'], ['ADJUST', 0, null], ['ADJUST', -5, '2027-01-01']]) {
        await assert.rejects(entry(kind, minutes, expiresOn), e => e.code === '23514', `${kind} ${minutes} ${expiresOn}`);
      }
    });
    await t.test('ledger rows and decisions cannot point at another tenant\'s employee', async () => {
      await assert.rejects(entry('CREDIT', 60, '2027-05-31', other), e => e.code === '23503');
      await assert.rejects(db.query('INSERT INTO "OvertimeDecision" (id,"tenantId","employeeId","workDate",treatment,"decidedByUserId") VALUES ($1,$2,$3,\'2026-12-01\',\'BANK\',$4)', [randomUUID(), other, employee, user]), e => e.code === '23503');
    });
    await t.test('one overtime decision per employee and day', async () => {
      const decide = () => db.query('INSERT INTO "OvertimeDecision" (id,"tenantId","employeeId","workDate",treatment,"decidedByUserId") VALUES ($1,$2,$3,\'2026-12-02\',\'PAY\',$4)', [randomUUID(), tenant, employee, user]);
      await decide();
      await assert.rejects(decide(), e => e.code === '23505');
    });
    await t.test('time bank mode is one of the supported agreements', async () => {
      await db.query('INSERT INTO "EmployeeTimeProfile" (id,"tenantId","employeeId","updatedAt","timeBankMode") VALUES ($1,$2,$3,now(),\'INDIVIDUAL_6M\')', [randomUUID(), tenant, employee]);
      await assert.rejects(db.query('UPDATE "EmployeeTimeProfile" SET "timeBankMode"=\'YEARLY\' WHERE "employeeId"=$1', [employee]), e => e.code === '23514');
    });
    await t.test('one REP-P clock per employer CNPJ/CPF; clocks without a document may coexist', async () => {
      const clock = (code, document) => db.query('INSERT INTO "TimeClock" (id,"tenantId",code,name,"timeZone","employerDocument") VALUES ($1,$2,$3,$3,\'America/Sao_Paulo\',$4)', [randomUUID(), tenant, code, document]);
      await clock('A', '11222333000181');
      await assert.rejects(clock('B', '11222333000181'), e => e.code === '23505');
      await clock('C', null);
      await clock('D', null);
      await db.query('INSERT INTO "TimeClock" (id,"tenantId",code,name,"timeZone","employerDocument") VALUES ($1,$2,\'A\',\'A\',\'America/Sao_Paulo\',\'11222333000181\')', [randomUUID(), other]);
    });
    await t.test('a contractual break start is HH:mm when present', async () => {
      const shift = start => db.query('INSERT INTO "ShiftDefinition" (id,"tenantId",code,name,"startTime","endTime","breakStartTime") VALUES ($1,$2,$3,$3,\'08:00\',\'17:00\',$4)', [randomUUID(), tenant, `S${randomUUID().slice(0, 6)}`, start]);
      await shift('12:00');
      await shift(null);
      for (const bad of ['12', '24:00', '12:60', '1200']) await assert.rejects(shift(bad), e => e.code === '23514', bad);
    });
    await t.test('a CCT rule set term cannot end before it starts', async () => {
      const rules = (code, from, until) => db.query('INSERT INTO "AttendanceRuleSet" (id,"tenantId",code,"effectiveFrom",params,"agreementRef","validUntil") VALUES ($1,$2,$3,$4,\'{}\',\'SP000001/2026\',$5)', [randomUUID(), tenant, code, from, until]);
      await rules('CCT-A', '2026-01-01', '2026-12-31');
      await rules('CCT-B', '2026-01-01', null);
      await rules('CCT-C', '2026-01-01', '2026-01-01');
      await assert.rejects(rules('CCT-D', '2026-06-01', '2026-05-31'), e => e.code === '23514');
    });
    await t.test('the overtime permission exists for role grants', async () => {
      assert.equal((await db.query('SELECT count(*)::int AS n FROM "Permission" WHERE code=\'attendance.approve_overtime\'')).rows[0].n, 1);
    });
  } finally { await db.close(); }
});
