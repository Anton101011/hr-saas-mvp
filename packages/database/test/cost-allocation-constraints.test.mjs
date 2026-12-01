import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
const require = createRequire(import.meta.url);
const { PGlite } = require('@electric-sql/pglite');
const { btree_gist } = require('@electric-sql/pglite/contrib/btree_gist');

test('cost allocations enforce complete immutable tenant-safe effective groups', async t => {
  const db = new PGlite({ extensions: { btree_gist } });
  try {
    for (const name of (await readdir(new URL('../prisma/migrations/', import.meta.url))).filter(n => /^\d/.test(n)).sort()) {
      await db.exec(await readFile(new URL(`../prisma/migrations/${name}/migration.sql`, import.meta.url), 'utf8'));
    }
    const tenant=randomUUID(), other=randomUUID(), org=randomUUID(), position=randomUUID(), user=randomUUID(), change=randomUUID();
    const centers=[randomUUID(),randomUUID(),randomUUID()];
    await db.query('INSERT INTO "Tenant" (id,slug,name) VALUES ($1,\'cost-t\',\'Tenant\'),($2,\'cost-f\',\'Other\')',[tenant,other]);
    await db.query('INSERT INTO "OrgUnit" (id,"tenantId",type,code,name) VALUES ($1,$2,\'COMPANY\',\'CO\',\'Company\')',[org,tenant]);
    await db.query('INSERT INTO "Position" (id,"tenantId","orgUnitId",code,title) VALUES ($1,$2,$3,\'P1\',\'Position\')',[position,tenant,org]);
    await db.query('INSERT INTO "User" (id,"tenantId",email,"displayName","passwordHash") VALUES ($1,$2,\'cost@test.invalid\',\'HR\',\'fixture\')',[user,tenant]);
    await db.query('INSERT INTO "OrganizationChange" (id,"tenantId","requestedById",kind,payload,"effectiveAt",reason,"updatedAt") VALUES ($1,$2,$3,\'COST_ALLOCATION\',\'{}\',\'2026-01-01Z\',\'Cost approval\',now())',[change,tenant,user]);
    for (let i=0;i<centers.length;i++) await db.query('INSERT INTO "CostCenter" (id,"tenantId",code,name) VALUES ($1,$2,$3,$4)',[centers[i],i===2?other:tenant,`CC${i}`,`Center ${i}`]);
    const transaction=async fn=>{await db.exec('BEGIN');try{const result=await fn();await db.exec('COMMIT');return result;}catch(error){await db.exec('ROLLBACK');throw error;}};
    const rejected=async(fn,code='23514')=>assert.rejects(transaction(fn),e=>e.code===code);
    const fixture=async()=>{
      const employee=randomUUID(),profile=randomUUID();
      await db.query('INSERT INTO "Employee" (id,"tenantId","employeeNo","fullName","orgUnitId","positionId") VALUES ($1,$2,$3,\'Employee\',$4,$5)',[employee,tenant,employee,org,position]);
      await db.query('INSERT INTO "EmployeeCostAllocationProfile" (id,"tenantId","employeeId") VALUES ($1,$2,$3)',[profile,tenant,employee]);
      const header=async({from='2026-01-01Z',to=null,version=1,reason='Approved allocation',headerTenant=tenant,headerChange=change}={})=>{
        const id=randomUUID();await db.query('INSERT INTO "EmployeeCostAllocation" (id,"tenantId","profileId","employeeId","versionNo","changeId","validFrom","validTo",reason) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',[id,headerTenant,profile,employee,version,headerChange,from,to,reason]);return id;
      };
      return {employee,profile,header};
    };
    const line=async(id,basisPoints,center=centers[0],code='CC',name='Published center',lineTenant=tenant)=>{
      const lineId=randomUUID();await db.query('INSERT INTO "EmployeeCostAllocationLine" (id,"tenantId","allocationId","costCenterId","basisPoints","codeSnapshot","nameSnapshot") VALUES ($1,$2,$3,$4,$5,$6,$7)',[lineId,lineTenant,id,center,basisPoints,code,name]);return lineId;
    };
    await t.test('deferred totals reject empty, incomplete and excessive groups at COMMIT',async()=>{
      const f=await fixture();
      for(const amounts of [[],[6000],[6000,5000]]) await rejected(async()=>{const id=await f.header();for(let i=0;i<amounts.length;i++)await line(id,amounts[i],centers[i]);});
      assert.equal((await db.query('SELECT count(*)::int AS count FROM "EmployeeCostAllocation" WHERE "profileId"=$1',[f.profile])).rows[0].count,0);
    });
    await t.test('deferred totals permit temporary imbalance repaired by later inserts',async()=>{
      const f=await fixture();let id;
      await transaction(async()=>{id=await f.header();await line(id,6000);assert.equal((await db.query('SELECT sum("basisPoints")::int AS total FROM "EmployeeCostAllocationLine" WHERE "allocationId"=$1',[id])).rows[0].total,6000);await line(id,4000,centers[1]);});
      assert.equal((await db.query('SELECT sum("basisPoints")::int AS total FROM "EmployeeCostAllocationLine" WHERE "allocationId"=$1',[id])).rows[0].total,10000);
    });
    await t.test('checks reject invalid revisions, versions, periods, reasons, basis and snapshots',async()=>{
      const f=await fixture();
      await assert.rejects(db.query('UPDATE "EmployeeCostAllocationProfile" SET revision=-1 WHERE id=$1',[f.profile]),e=>e.code==='23514');
      for(const options of [{version:0},{to:'2026-01-01Z'},{to:'2025-01-01Z'},{reason:'   '}]) await rejected(async()=>{const id=await f.header(options);await line(id,10000);});
      for(const [basis,code,name] of [[0,'CC','Name'],[10001,'CC','Name'],[10000,' ','Name'],[10000,'CC',' ']]) await rejected(async()=>{const id=await f.header();await line(id,basis,centers[0],code,name);});
    });
    await t.test('center uniqueness and composite tenant references hold',async()=>{
      const f=await fixture();
      await rejected(async()=>{const id=await f.header();await line(id,6000);await line(id,4000);},'23505');
      await rejected(async()=>{const id=await f.header();await line(id,10000,centers[2]);},'23503');
      await rejected(async()=>{const id=await f.header();await line(id,10000,centers[2],'CC','Name',other);},'23503');
      await rejected(async()=>{await f.header({headerTenant:other});},'23503');
    });
    await t.test('noncancelled employee periods reject overlap and accept exact adjacency',async()=>{
      const f=await fixture();await transaction(async()=>{await line(await f.header({to:'2026-02-01Z'}),10000);});
      await rejected(async()=>{await line(await f.header({from:'2026-01-15Z',version:2}),10000);},'23P01');
      await transaction(async()=>{await line(await f.header({from:'2026-02-01Z',version:2}),10000);});
    });
    await t.test('published headers freeze facts and allow only shortening and irreversible cancellation',async()=>{
      const f=await fixture();let id;await transaction(async()=>{id=await f.header();await line(id,10000);});
      const changes=[['id',randomUUID()],['tenantId',other],['profileId',randomUUID()],['employeeId',randomUUID()],['versionNo',2],['changeId',randomUUID()],['validFrom','2026-01-02Z'],['reason','Rewritten'],['recordedAt','2027-01-01Z']];
      for(const [field,value] of changes) await assert.rejects(db.query(`UPDATE "EmployeeCostAllocation" SET "${field}"=$2 WHERE id=$1`,[id,value]),e=>e.code==='23514');
      await db.query('UPDATE "EmployeeCostAllocation" SET "validTo"=\'2026-03-01Z\' WHERE id=$1',[id]);
      await assert.rejects(db.query('UPDATE "EmployeeCostAllocation" SET "validTo"=\'2026-04-01Z\' WHERE id=$1',[id]),e=>e.code==='23514');
      await assert.rejects(db.query('UPDATE "EmployeeCostAllocation" SET "validTo"=NULL WHERE id=$1',[id]),e=>e.code==='23514');
      await db.query('UPDATE "EmployeeCostAllocation" SET "validTo"=\'2026-02-01Z\',"cancelledAt"=\'2026-01-15Z\' WHERE id=$1',[id]);
      await assert.rejects(db.query('UPDATE "EmployeeCostAllocation" SET "cancelledAt"=NULL WHERE id=$1',[id]),e=>e.code==='23514');
      await assert.rejects(db.query('UPDATE "EmployeeCostAllocation" SET "cancelledAt"=\'2026-01-16Z\' WHERE id=$1',[id]),e=>e.code==='23514');
      await transaction(async()=>{await line(await f.header({version:2}),10000);});
    });
    await t.test('published line fields cannot change, including frozen snapshot labels',async()=>{
      const f=await fixture();let id,lineId;await transaction(async()=>{id=await f.header();lineId=await line(id,10000);});
      for(const [field,value] of [['id',randomUUID()],['tenantId',other],['allocationId',randomUUID()],['costCenterId',centers[1]],['basisPoints',5000],['codeSnapshot','New code'],['nameSnapshot','New name']]) {
        await assert.rejects(db.query(`UPDATE "EmployeeCostAllocationLine" SET "${field}"=$2 WHERE id=$1`,[lineId,value]),e=>e.code==='23514');
      }
      await db.query('UPDATE "CostCenter" SET code=\'RENAMED\',name=\'Renamed center\' WHERE id=$1',[centers[0]]);
      assert.deepEqual((await db.query('SELECT "codeSnapshot","nameSnapshot" FROM "EmployeeCostAllocationLine" WHERE id=$1',[lineId])).rows,[{codeSnapshot:'CC',nameSnapshot:'Published center'}]);
    });
    await t.test('direct line deletion is blocked while header cascade and queued checks permit cleanup',async()=>{
      const f=await fixture();let id,lineId;await transaction(async()=>{id=await f.header();lineId=await line(id,10000);});
      await assert.rejects(db.query('DELETE FROM "EmployeeCostAllocationLine" WHERE id=$1',[lineId]),e=>e.code==='23514');
      await transaction(async()=>{await db.query('DELETE FROM "EmployeeCostAllocation" WHERE id=$1',[id]);});
      assert.equal((await db.query('SELECT count(*)::int AS count FROM "EmployeeCostAllocationLine" WHERE id=$1',[lineId])).rows[0].count,0);
      await transaction(async()=>{const temporary=await f.header({version:2});await line(temporary,6000);await db.query('DELETE FROM "EmployeeCostAllocation" WHERE id=$1',[temporary]);});
      await db.query('DELETE FROM "EmployeeCostAllocationProfile" WHERE id=$1',[f.profile]);
    });
  } finally { await db.close(); }
});
