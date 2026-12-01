import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
const require = createRequire(import.meta.url);
const { PGlite } = require('@electric-sql/pglite');
const { btree_gist } = require('@electric-sql/pglite/contrib/btree_gist');
test('attendance facts and requests enforce tenant and business-day invariants', async t => {
  const db = new PGlite({ extensions: { btree_gist } });
  try {
    for (const name of (await readdir(new URL('../prisma/migrations/', import.meta.url))).filter(n => /^\d/.test(n)).sort()) await db.exec(await readFile(new URL(`../prisma/migrations/${name}/migration.sql`, import.meta.url), 'utf8'));
    const tenant = randomUUID(), other = randomUUID(), org = randomUUID(), position = randomUUID(), employee = randomUUID(), user = randomUUID(), leaveType = randomUUID(), workflow = randomUUID();
    await db.query('INSERT INTO "Tenant" (id,slug,name) VALUES ($1,\'att-t\',\'Tenant\'),($2,\'att-o\',\'Other\')', [tenant,other]);
    await t.test('tenant settings default explicitly to UTC and a positive version', async () => {
      assert.deepEqual((await db.query('SELECT "businessTimeZone","attendanceSettingsVersion" FROM "Tenant" WHERE id=$1',[tenant])).rows[0], {businessTimeZone:'UTC',attendanceSettingsVersion:1});
      await assert.rejects(db.query('UPDATE "Tenant" SET "attendanceSettingsVersion"=0 WHERE id=$1',[tenant]), e=>e.code==='23514');
    });
    await db.query('INSERT INTO "OrgUnit" (id,"tenantId",type,code,name) VALUES ($1,$2,\'COMPANY\',\'CO\',\'Company\')',[org,tenant]);
    await db.query('INSERT INTO "Position" (id,"tenantId","orgUnitId",code,title) VALUES ($1,$2,$3,\'P\',\'Position\')',[position,tenant,org]);
    await db.query('INSERT INTO "Employee" (id,"tenantId","employeeNo","fullName","orgUnitId","positionId") VALUES ($1,$2,\'E1\',\'Employee\',$3,$4)',[employee,tenant,org,position]);
    await db.query('INSERT INTO "User" (id,"tenantId",email,"displayName","passwordHash") VALUES ($1,$2,\'att@test.invalid\',\'User\',\'fixture\')',[user,tenant]);
    await db.query('INSERT INTO "LeaveType" (id,"tenantId",code,name) VALUES ($1,$2,\'ANNUAL\',\'Annual\')',[leaveType,tenant]);
    await db.query('INSERT INTO "WorkflowInstance" (id,"tenantId","businessType","businessId","requesterUserId") VALUES ($1,$2,\'LEAVE_REQUEST\',$3,$4)',[workflow,tenant,randomUUID(),user]);
    const punch = async (changes={}) => {
      const row={id:randomUUID(),tenantId:tenant,employeeId:employee,type:'IN',source:'SELF_SERVICE',idempotencyKey:randomUUID(),occurredAt:'2026-11-15T01:00:00Z',recordedAt:'2026-11-15T01:00:00Z',workDate:'2026-11-15',businessTimeZone:'Asia/Shanghai',...changes};
      const keys=Object.keys(row);await db.query(`INSERT INTO "AttendancePunch" (${keys.map(k=>`"${k}"`).join(',')}) VALUES (${keys.map((_,i)=>`$${i+1}`).join(',')})`,Object.values(row));return row;
    };
    await t.test('server and correction sources share the one-day one-type constraint and facts cannot be rewritten',async()=>{
      const row=await punch();
      await assert.rejects(punch({source:'CORRECTION',idempotencyKey:`correction:${randomUUID()}`}),e=>e.code==='23505');
      await punch({type:'OUT'});
      await assert.rejects(db.query('UPDATE "AttendancePunch" SET "occurredAt"=\'2026-11-15T00:00:00Z\' WHERE id=$1',[row.id]),e=>e.code==='23514');
      await assert.rejects(punch({workDate:'2026-11-16',recordedAt:null}),e=>e.code==='23514');
      await assert.rejects(punch({workDate:'2026-11-16',recordedAt:'2026-11-14T01:00:00Z'}),e=>e.code==='23514');
    });
    await t.test('legacy facts keep unknown business-day metadata and may coexist',async()=>{
      await punch({source:'IOS',workDate:null,businessTimeZone:null,recordedAt:null});
      await punch({source:'IOS',workDate:null,businessTimeZone:null,recordedAt:null});
      assert.equal((await db.query('SELECT count(*)::int AS count FROM "AttendancePunch" WHERE "workDate" IS NULL')).rows[0].count,2);
    });
    await t.test('employee, leave type, workflow and compatibility approver cannot cross tenant boundaries',async()=>{
      await assert.rejects(punch({tenantId:other,workDate:'2026-11-16'}),e=>e.code==='23503');
      const leave=async(tenantId=tenant,typeId=leaveType,flowId=workflow,end='2026-11-17T00:00:00Z')=>db.query('INSERT INTO "LeaveRequest" (id,"tenantId","employeeId","leaveTypeId","startAt","endAt",reason,"workflowId") VALUES ($1,$2,$3,$4,\'2026-11-16T00:00:00Z\',$5,\'Leave\',$6)',[randomUUID(),tenantId,employee,typeId,end,flowId]);
      await leave();
      await assert.rejects(leave(other),e=>e.code==='23503');
      const foreignType=randomUUID(),foreignFlow=randomUUID(),foreignUser=randomUUID();
      await db.query('INSERT INTO "User" (id,"tenantId",email,"displayName","passwordHash") VALUES ($1,$2,\'foreign@test.invalid\',\'Other\',\'fixture\')',[foreignUser,other]);
      await db.query('INSERT INTO "LeaveType" (id,"tenantId",code,name) VALUES ($1,$2,\'OTHER\',\'Other\')',[foreignType,other]);
      await db.query('INSERT INTO "WorkflowInstance" (id,"tenantId","businessType","businessId","requesterUserId") VALUES ($1,$2,\'LEAVE_REQUEST\',$3,$4)',[foreignFlow,other,randomUUID(),foreignUser]);
      await assert.rejects(leave(tenant,foreignType),e=>e.code==='23503');
      await assert.rejects(leave(tenant,leaveType,foreignFlow),e=>e.code==='23503');
      await assert.rejects(leave(tenant,leaveType,workflow,'2026-11-16T00:00:00Z'),e=>e.code==='23514');
      await db.query('INSERT INTO "AttendanceCorrection" (id,"tenantId","employeeId","workDate","punchType","requestedAt",reason,status) VALUES ($1,$2,$3,\'2026-11-14\',\'IN\',\'2026-11-14T01:00:00Z\',\'Missed\',\'WITHDRAWN\')',[randomUUID(),tenant,employee]);
      await assert.rejects(db.query('INSERT INTO "AttendanceCorrection" (id,"tenantId","employeeId","approverUserId","workDate","punchType","requestedAt",reason) VALUES ($1,$2,$3,$4,\'2026-11-14\',\'OUT\',\'2026-11-14T02:00:00Z\',\'Missed\')',[randomUUID(),tenant,employee,foreignUser]),e=>e.code==='23503');
    });
  } finally {await db.close();}
});
