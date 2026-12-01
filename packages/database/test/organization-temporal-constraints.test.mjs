import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
const require = createRequire(process.env.HR_DB_CHECK_ROOT ? `${process.env.HR_DB_CHECK_ROOT}/check.cjs` : import.meta.url);
const { PGlite } = require('@electric-sql/pglite');
const { btree_gist } = require('@electric-sql/pglite/contrib/btree_gist');
test('organization temporal schema preserves migration-time history and enforces tenant and interval integrity', async () => {
 const db = new PGlite({ extensions: { btree_gist } });
 try {
  for (const name of (await readdir(new URL('../prisma/migrations/', import.meta.url))).filter(n => /^\d/.test(n)).sort()) {
   await db.exec(await readFile(new URL(`../prisma/migrations/${name}/migration.sql`, import.meta.url), 'utf8'));
  }
  const expected = ['OrgUnitVersion','OrgCapacity','EmployeeStatusPeriod','OrgLeadershipBinding','OrganizationMigrationIssue','JobFamily','JobCategory','CareerSequence','Grade','JobDescription','JDVersion','PositionJDAssignment','VirtualOrg','VirtualOrgMembership','OrganizationChange','OrganizationEvent','SalaryBand'];
  const tables = (await db.query("SELECT tablename FROM pg_tables WHERE schemaname='public'")).rows.map(r => r.tablename);
  for (const name of expected) assert.ok(tables.includes(name), `missing ${name}`);
  const t=randomUUID(), foreign=randomUUID(), org=randomUUID(), pos=randomUUID(), emp=randomUUID(), cc=randomUUID();
  await db.query('INSERT INTO "Tenant" (id,slug,name) VALUES ($1,\'temporal\',\'T\'),($2,\'foreign\',\'F\')',[t,foreign]);
  await db.query('INSERT INTO "OrgUnit" (id,"tenantId",type,code,name) VALUES ($1,$2,\'COMPANY\',\'HQ\',\'HQ\')',[org,t]);
  await db.query('INSERT INTO "Position" (id,"tenantId","orgUnitId",code,title) VALUES ($1,$2,$3,\'P\',\'P\')',[pos,t,org]);
  await db.query('INSERT INTO "Employee" (id,"tenantId","employeeNo","fullName","orgUnitId","positionId",status) VALUES ($1,$2,\'E\',\'Employee\',$3,$4,\'ACTIVE\')',[emp,t,org,pos]);
  assert.equal((await db.query('SELECT status FROM "EmployeeStatusPeriod" WHERE "employeeId"=$1',[emp])).rows[0].status,'ACTIVE');
  await db.query('UPDATE "Employee" SET status=\'SUSPENDED\' WHERE id=$1',[emp]);
  const periods=(await db.query('SELECT * FROM "EmployeeStatusPeriod" WHERE "employeeId"=$1 ORDER BY "validFrom"',[emp])).rows;
  assert.equal(periods.length,2);assert.equal(periods[0].validTo.getTime(),periods[1].validFrom.getTime());assert.equal(periods[1].status,'SUSPENDED');
  await db.query('INSERT INTO "CostCenter" (id,"tenantId",code,name) VALUES ($1,$2,\'CC\',\'CC\')',[cc,foreign]);
  const version='INSERT INTO "OrgUnitVersion" (id,"tenantId","orgUnitId",name,type,"validFrom","validTo",reason,"costCenterId") VALUES ($1,$2,$3,\'HQ\',\'COMPANY\',\'2099-01-01Z\',$4,\'test\',$5)';
  await assert.rejects(db.query(version,[randomUUID(),t,org,null,cc]),e=>e.code==='23503');
  await db.query(version,[randomUUID(),t,org,null,null]);
  await assert.rejects(db.query(version,[randomUUID(),t,org,null,null]),e=>e.code==='23P01');
  await assert.rejects(db.query(version,[randomUUID(),foreign,org,null,null]),e=>e.code==='23503');
  const capacity='INSERT INTO "OrgCapacity" (id,"tenantId","orgUnitId",scope,"approvedHc","approvedFte","validFrom",reason) VALUES ($1,$2,$3,$4,2,2,\'2099-01-01Z\',\'test\')';
  await db.query(capacity,[randomUUID(),t,org,'DIRECT']);await db.query(capacity,[randomUUID(),t,org,'SUBTREE']);
  await assert.rejects(db.query(capacity,[randomUUID(),t,org,'DIRECT']),e=>e.code==='23P01');
  const leader='INSERT INTO "OrgLeadershipBinding" (id,"tenantId","orgUnitId","positionId",kind,"validFrom","validTo",reason) VALUES ($1,$2,$3,$4,$5,\'2099-01-01Z\',$6,\'test\')';
  await assert.rejects(db.query(leader,[randomUUID(),t,org,pos,'ACTING',null]),e=>e.code==='23514');
  await db.query(leader,[randomUUID(),t,org,pos,'PRIMARY',null]);
  await assert.rejects(db.query(leader,[randomUUID(),t,org,pos,'PRIMARY',null]),e=>e.code==='23P01');
  const group=randomUUID();await db.query('INSERT INTO "VirtualOrg" (id,"tenantId",code,name,type) VALUES ($1,$2,\'V\',\'V\',\'PROJECT\')',[group,t]);
  const member='INSERT INTO "VirtualOrgMembership" (id,"tenantId","virtualOrgId","employeeId","memberRole","validFrom",reason) VALUES ($1,$2,$3,$4,\'member\',\'2099-01-01Z\',\'test\')';
  await db.query(member,[randomUUID(),t,group,emp]);await assert.rejects(db.query(member,[randomUUID(),t,group,emp]),e=>e.code==='23P01');
  await assert.rejects(db.query(member,[randomUUID(),foreign,group,emp]),e=>e.code==='23503');
 } finally { await db.close(); }
});

test('organization migration backfills only known snapshots and maps unambiguous legacy leadership', async () => {
 const db = new PGlite({ extensions: { btree_gist } });
 try {
  const migrations=(await readdir(new URL('../prisma/migrations/',import.meta.url))).filter(n=>/^\d/.test(n)).sort();
  for(const name of migrations.filter(n=>n<'20261028050000_organization_temporal'))await db.exec(await readFile(new URL(`../prisma/migrations/${name}/migration.sql`,import.meta.url),'utf8'));
  const t=randomUUID(),org=randomUUID(),pos=randomUUID(),emp=randomUUID(),unknown=randomUUID(),matched=randomUUID(),unmatched=randomUUID();
  await db.query('INSERT INTO "Tenant" (id,slug,name) VALUES ($1,\'migration\',\'T\')',[t]);
  await db.query('INSERT INTO "OrgUnit" (id,"tenantId",type,code,name) VALUES ($1,$2,\'COMPANY\',\'HQ\',\'HQ\')',[org,t]);
  await db.query('INSERT INTO "Position" (id,"tenantId","orgUnitId",code,title) VALUES ($1,$2,$3,\'P\',\'P\')',[pos,t,org]);
  for(const [id,no]of [[emp,'E1'],[unknown,'E2']])await db.query('INSERT INTO "Employee" (id,"tenantId","employeeNo","fullName","orgUnitId","positionId",status,"hireDate") VALUES ($1,$2,$3,\'Employee\',$4,$5,\'ACTIVE\',\'2000-01-01\')',[id,t,no,org,pos]);
  await db.query('INSERT INTO "EmploymentAssignment" (id,"tenantId","employeeId","positionId",kind,"validFrom",reason) VALUES ($1,$2,$3,$4,\'PRIMARY\',\'2020-01-01Z\',\'fixture\')',[randomUUID(),t,emp,pos]);
  for(const [id,employee,from,to]of [[matched,emp,'2021-01-01','2022-01-01'],[unmatched,unknown,'2022-01-01','2023-01-01']])await db.query('INSERT INTO "OrgLeadership" (id,"tenantId","orgUnitId","employeeId",kind,"validFrom","validTo",reason) VALUES ($1,$2,$3,$4,\'PRIMARY\',$5,$6,\'legacy\')',[id,t,org,employee,from,to]);
  const actor=randomUUID(),budget=randomUUID(),request=randomUUID(),candidate=randomUUID(),offer=randomUUID(),role=randomUUID();
  await db.query('INSERT INTO "User" (id,"tenantId",email,"displayName","passwordHash") VALUES ($1,$2,\'migration@test\',\'Actor\',\'fixture\')',[actor,t]);
  await db.query('INSERT INTO "Role" (id,"tenantId",code,name) VALUES ($1,$2,\'workspace_admin\',\'Admin\')',[role,t]);
  await db.query('INSERT INTO "HCBudget" (id,"tenantId","orgUnitId","positionId","fiscalYear","plannedCount") VALUES ($1,$2,$3,$4,2026,10)',[budget,t,org,pos]);
  await db.query('INSERT INTO "HCRequest" (id,"tenantId","requestNo","budgetId","orgUnitId","positionId","requesterUserId","requestedCount",reason,"neededBy",status) VALUES ($1,$2,\'R\',$3,$4,$5,$6,2,\'fixture\',\'2026-12-01\',\'PENDING\')',[request,t,budget,org,pos,actor]);
  await db.query('INSERT INTO "Candidate" (id,"tenantId","hcRequestId","recruiterUserId","fullName") VALUES ($1,$2,$3,$4,\'Candidate\')',[candidate,t,request,actor]);
  await db.query('INSERT INTO "Offer" (id,"tenantId","candidateId","hcRequestId","plannedHireDate","employmentType","workLocation") VALUES ($1,$2,$3,$4,\'2026-12-01\',\'FULL_TIME\',\'HQ\')',[offer,t,candidate,request]);
  const before=Date.now();
  await db.exec(await readFile(new URL('../prisma/migrations/20261028050000_organization_temporal/migration.sql',import.meta.url),'utf8'));
  assert.equal((await db.query('SELECT count(*) FROM "OrgLeadership"')).rows[0].count,2);
  const versions=(await db.query('SELECT * FROM "OrgUnitVersion"')).rows;
  assert.equal(versions.length,1);assert.ok(versions[0].validFrom.getTime()>=before);assert.equal(versions[0].validFrom.getTime(),versions[0].recordedFrom.getTime());
  const history=(await db.query('SELECT * FROM "EmployeeStatusPeriod"')).rows;
  assert.equal(history.length,2);assert.ok(history.every(r=>r.validFrom.getTime()>=before));
  const bindings=(await db.query('SELECT * FROM "OrgLeadershipBinding"')).rows;
  assert.equal(bindings.length,1);assert.equal(bindings[0].positionId,pos);assert.equal(bindings[0].validFrom.toISOString(),'2021-01-01T00:00:00.000Z');
  const issues=(await db.query('SELECT * FROM "OrganizationMigrationIssue"')).rows;
  assert.equal(issues.length,1);assert.equal(issues[0].resourceId,unmatched);
  assert.equal((await db.query('SELECT * FROM "RolePermission" WHERE "roleId"=$1 AND "permissionCode"=\'organization.changes.approve\'',[role])).rows.length,1);
  const baseline=(await db.query('SELECT * FROM "OrganizationEvent" ORDER BY type')).rows;
  assert.equal(baseline.length,2);assert.ok(baseline.every(r=>r.effectiveAt.getTime()>=before));assert.equal(baseline[0].effectiveAt.getTime(),versions[0].validFrom.getTime());
  await db.query('UPDATE "HCRequest" SET status=\'APPROVED\',"requestedCount"=3 WHERE id=$1',[request]);
  await db.query('UPDATE "Offer" SET status=\'ACCEPTED\',"employeeId"=$1 WHERE id=$2',[emp,offer]);
  const requests=(await db.query('SELECT * FROM "OrganizationEvent" WHERE "resourceId"=$1 ORDER BY "effectiveAt"',[request])).rows;
  assert.equal(requests.length,2);assert.equal(requests[0].payload.status,'PENDING');assert.equal(requests[1].payload.status,'APPROVED');assert.equal(requests[1].payload.requestedCount,3);assert.ok(requests[1].effectiveAt>requests[0].effectiveAt);
  const offers=(await db.query('SELECT * FROM "OrganizationEvent" WHERE "resourceId"=$1 ORDER BY "effectiveAt"',[offer])).rows;
  assert.equal(offers.length,2);assert.equal(offers[1].payload.status,'ACCEPTED');assert.equal(offers[1].payload.employeeId,emp);
  await db.query('UPDATE "Offer" SET status=\'ACCEPTED\' WHERE id=$1',[offer]);
  assert.equal((await db.query('SELECT count(*) FROM "OrganizationEvent" WHERE "resourceId"=$1',[offer])).rows[0].count,2);
  await assert.rejects(db.query('INSERT INTO "OrganizationChange" (id,"tenantId","requestedById","reviewerId",kind,payload,"effectiveAt",reason,"updatedAt") VALUES ($1,$2,$3,$3,\'ORG\',\'{}\',now(),\'test\',now())',[randomUUID(),t,actor]),e=>e.code==='23514');

 } finally { await db.close(); }
});

test('dictionary, JD and virtual organization references are tenant-bound and temporal rows are half-open', async () => {
 const db = new PGlite({ extensions: { btree_gist } });
 try {
  for(const name of (await readdir(new URL('../prisma/migrations/',import.meta.url))).filter(n=>/^\d/.test(n)).sort())await db.exec(await readFile(new URL(`../prisma/migrations/${name}/migration.sql`,import.meta.url),'utf8'));
  const t=randomUUID(),foreign=randomUUID(),org=randomUUID(),pos=randomUUID(),family=randomUUID(),category=randomUUID(),sequence=randomUUID(),grade=randomUUID(),job=randomUUID(),jd=randomUUID(),version=randomUUID(),user=randomUUID();
  await db.query('INSERT INTO "Tenant" (id,slug,name) VALUES ($1,\'dict\',\'T\'),($2,\'other\',\'F\')',[t,foreign]);
  await db.query('INSERT INTO "OrgUnit" (id,"tenantId",type,code,name) VALUES ($1,$2,\'COMPANY\',\'HQ\',\'HQ\')',[org,t]);
  await db.query('INSERT INTO "Position" (id,"tenantId","orgUnitId",code,title) VALUES ($1,$2,$3,\'P\',\'P\')',[pos,t,org]);
  for(const [table,id]of [['JobFamily',family],['CareerSequence',sequence]])await db.query(`INSERT INTO "${table}" (id,"tenantId",code,name) VALUES ($1,$2,'D','D')`,[id,t]);
  await db.query('INSERT INTO "JobCategory" (id,"tenantId",code,name,"familyId") VALUES ($1,$2,\'C\',\'C\',$3)',[category,t,family]);
  await assert.rejects(db.query('INSERT INTO "JobCategory" (id,"tenantId",code,name,"familyId") VALUES ($1,$2,\'C\',\'C\',$3)',[randomUUID(),foreign,family]),e=>e.code==='23503');
  await db.query('INSERT INTO "Grade" (id,"tenantId",code,name,rank,"sequenceId") VALUES ($1,$2,\'G\',\'G\',1,$3)',[grade,t,sequence]);
  await db.query('INSERT INTO "Job" (id,"tenantId",code,title) VALUES ($1,$2,\'J\',\'J\')',[job,t]);
  const jobVersion='INSERT INTO "JobVersion" (id,"tenantId","jobId",title,"validFrom",reason,"familyId","categoryId","sequenceId") VALUES ($1,$2,$3,\'J\',\'2099-01-01Z\',\'test\',$4,$5,$6)';
  await db.query(jobVersion,[randomUUID(),t,job,family,category,sequence]);
  await db.query('DELETE FROM "JobVersion" WHERE "jobId"=$1',[job]);
  const foreignFamily=randomUUID();await db.query('INSERT INTO "JobFamily" (id,"tenantId",code,name) VALUES ($1,$2,\'F\',\'F\')',[foreignFamily,foreign]);
  await assert.rejects(db.query(jobVersion,[randomUUID(),t,job,foreignFamily,category,sequence]),e=>e.code==='23503');
  await db.query('INSERT INTO "JobDescription" (id,"tenantId",code,name) VALUES ($1,$2,\'JD\',\'JD\')',[jd,t]);
  await db.query('INSERT INTO "JDVersion" (id,"tenantId","jdId","versionNo",content) VALUES ($1,$2,$3,1,\'{}\')',[version,t,jd]);
  await assert.rejects(db.query('INSERT INTO "JDVersion" (id,"tenantId","jdId","versionNo",content) VALUES ($1,$2,$3,2,\'{}\')',[randomUUID(),foreign,jd]),e=>e.code==='23503');
  const bind='INSERT INTO "PositionJDAssignment" (id,"tenantId","positionId","jdVersionId","validFrom","validTo",reason) VALUES ($1,$2,$3,$4,$5,$6,\'test\')';
  await db.query(bind,[randomUUID(),t,pos,version,'2099-01-01Z','2099-02-01Z']);await db.query(bind,[randomUUID(),t,pos,version,'2099-02-01Z',null]);
  await assert.rejects(db.query(bind,[randomUUID(),t,pos,version,'2099-01-15Z',null]),e=>e.code==='23P01');
  await assert.rejects(db.query(bind,[randomUUID(),foreign,pos,version,'2099-01-15Z',null]),e=>e.code==='23503');
  await db.query('INSERT INTO "User" (id,"tenantId",email,"displayName","passwordHash") VALUES ($1,$2,\'u@e.test\',\'U\',\'fixture\')',[user,t]);
  await assert.rejects(db.query('INSERT INTO "OrganizationChange" (id,"tenantId","requestedById",kind,payload,"effectiveAt",reason,"updatedAt") VALUES ($1,$2,$3,\'ORG\',\'{}\',now(),\'test\',now())',[randomUUID(),foreign,user]),e=>e.code==='23503');
  const template=randomUUID();await db.query('INSERT INTO "WorkflowTemplate" (id,"tenantId","businessType",name) VALUES ($1,$2,\'HC_REQUEST\',\'Org leader approval\')',[template,t]);
  const step='INSERT INTO "WorkflowTemplateStep" (id,"templateId","stepOrder","approverOrgLeader","approverUserId") VALUES ($1,$2,$3,$4,$5)';
  await db.query(step,[randomUUID(),template,1,true,null]);
  await db.query(step,[randomUUID(),template,2,false,user]);
  await assert.rejects(db.query(step,[randomUUID(),template,3,false,null]),e=>e.code==='23514');
  await assert.rejects(db.query(step,[randomUUID(),template,3,true,user]),e=>e.code==='23514');

 } finally { await db.close(); }
});
