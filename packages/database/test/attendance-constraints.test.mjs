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
    const tenant = randomUUID(), other = randomUUID(), org = randomUUID(), position = randomUUID(), employee = randomUUID(), user = randomUUID(), leaveType = randomUUID(), workflow = randomUUID(), repC = randomUUID(), repP = randomUUID();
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
    await db.query('INSERT INTO "TimeClock" (id,"tenantId",code,name,"timeZone",kind,"serialNumber") VALUES ($1,$2,\'DEV1\',\'Hub device\',\'America/Sao_Paulo\',\'REP_C\',\'00004003650005678\')',[repC,tenant]);
    await db.query('INSERT INTO "TimeClock" (id,"tenantId",code,name,"timeZone") VALUES ($1,$2,\'MAIN\',\'REP-P\',\'America/Sao_Paulo\')',[repP,tenant]);
    const mark = async (changes={}) => {
      const row={id:randomUUID(),tenantId:tenant,employeeId:employee,timeClockId:repC,nsr:Math.floor(Math.random()*1e8)+1,markedAt:'2026-11-15T11:00:00Z',timeZone:'America/Sao_Paulo',source:'DEVICE',warnings:'{}',idempotencyKey:randomUUID(),prevHash:'',hash:randomUUID(),...changes};
      const keys=Object.keys(row);await db.query(`INSERT INTO "TimeMark" (${keys.map(k=>`"${k}"`).join(',')}) VALUES (${keys.map((_,i)=>`$${i+1}`).join(',')})`,Object.values(row));return row;
    };
    await t.test('a REP record carries an NSR unique per clock; a treatment mark carries none',async()=>{
      const first=await mark();
      await assert.rejects(mark({nsr:first.nsr}),e=>e.code==='23505');
      await mark({nsr:first.nsr,timeClockId:repP,source:'MOBILE'});
      await assert.rejects(mark({nsr:null}),e=>e.code==='23514');
      await mark({nsr:null,source:'ADJUSTMENT',reason:'Approved correction',timeClockId:repP});
      await assert.rejects(mark({source:'ADJUSTMENT',timeClockId:repP}),e=>e.code==='23514');
    });
    await t.test('an unmatched device mark keeps its CPF and may later attach to an employee, once',async()=>{
      await assert.rejects(mark({employeeId:null}),e=>e.code==='23514');
      const orphan=await mark({employeeId:null,document:'52998224725'});
      await db.query('UPDATE "TimeMark" SET "employeeId"=$1 WHERE id=$2',[employee,orphan.id]);
      await assert.rejects(db.query('UPDATE "TimeMark" SET "employeeId"=NULL WHERE id=$1',[orphan.id]),e=>e.code==='P0001');
      await assert.rejects(db.query('UPDATE "TimeMark" SET "document"=\'11144477735\' WHERE id=$1',[orphan.id]),e=>e.code==='P0001');
    });
    await t.test('original marks are append-only; only the disregard treatment may change',async()=>{
      const row=await mark();
      await assert.rejects(db.query('UPDATE "TimeMark" SET "markedAt"=\'2026-11-15T10:00:00Z\' WHERE id=$1',[row.id]),e=>e.code==='P0001');
      await assert.rejects(db.query('UPDATE "TimeMark" SET "nsr"=nsr+1 WHERE id=$1',[row.id]),e=>e.code==='P0001');
      await assert.rejects(db.query('DELETE FROM "TimeMark" WHERE id=$1',[row.id]),e=>e.code==='P0001');
      await db.query('UPDATE "TimeMark" SET status=\'DISREGARDED\',"disregardReason"=\'Duplicate\',"disregardedByUserId"=$2,"disregardedAt"=now() WHERE id=$1',[row.id,user]);
    });
    await t.test('REP-C clocks need a serial unique per tenant and may share the employer CNPJ',async()=>{
      const clock=(code,kind,serial,document=null)=>db.query('INSERT INTO "TimeClock" (id,"tenantId",code,name,"timeZone",kind,"serialNumber","employerDocument") VALUES ($1,$2,$3,$3,\'UTC\',$4,$5,$6)',[randomUUID(),tenant,code,kind,serial,document]);
      await assert.rejects(clock('DEV2','REP_C',null),e=>e.code==='23514');
      await assert.rejects(clock('DEV3','REP_C','00004003650005678'),e=>e.code==='23505');
      await assert.rejects(clock('DEV4','REP_X','X1'),e=>e.code==='23514');
      await clock('DEV5','REP_C','S-5','11222333000181');
      await clock('DEV6','REP_C','S-6','11222333000181');
    });
    await t.test('employee, leave type, workflow, mark and approver cannot cross tenant boundaries',async()=>{
      await assert.rejects(mark({tenantId:other}),e=>e.code==='23503');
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
      const correction=(status,markId=null,approver=null)=>db.query('INSERT INTO "AttendanceCorrection" (id,"tenantId","employeeId","approverUserId","workDate","requestedAt",reason,status,"markId") VALUES ($1,$2,$3,$4,\'2026-11-14\',\'2026-11-14T11:00:00Z\',\'Missed\',$5,$6)',[randomUUID(),tenant,employee,approver,status,markId]);
      await correction('WITHDRAWN');
      await assert.rejects(correction('PENDING',null,foreignUser),e=>e.code==='23503');
      // An approved correction always points at the treatment mark it included, and only then.
      const included=await mark({nsr:null,source:'ADJUSTMENT',reason:'Approved correction',timeClockId:repP});
      await assert.rejects(correction('APPROVED'),e=>e.code==='23514');
      await assert.rejects(correction('PENDING',included.id),e=>e.code==='23514');
      await correction('APPROVED',included.id);
      await assert.rejects(correction('APPROVED',included.id),e=>e.code==='23505');
      await assert.rejects(correction('APPROVED',randomUUID()),e=>e.code==='23503');
    });
  } finally {await db.close();}
});
