import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
const build = process.env.HR_API_BUILD || path.resolve(import.meta.dirname, '../dist');
const require = createRequire(path.join(build, 'test-entry.js'));
require('reflect-metadata');
const { EmploymentService } = require(path.join(build, 'people/employment.service.js'));
const { PositionDefinitionService } = require(path.join(build, 'people/position-definition.service.js'));
const { PositionReportingService } = require(path.join(build, 'people/position-reporting.service.js'));
const { WorkflowService } = require(path.join(build, 'workflows/workflow.service.js'));
const { HeadcountService } = require(path.join(build, 'headcount/headcount.service.js'));
const { ConflictException } = require('@nestjs/common');
const { parseSnapshotTime, PositionLedgerService } = require(path.join(build, 'platform/position-ledger.service.js'));
const actor = { tenantId: 't', userId: 'admin', roles: [{ code: 'admin', permissionCodes: ['employees.update', 'employees.transfer', 'organization.update'], dataScope: 'TENANT', orgUnitIds: [] }] };
const noop = async () => ({ count: 0 });

test('arrival excludes its own reservation then converts it, rather than charging twice', async () => {
  const events = [];
  const tx = {
    virtualOrgMembership: { findMany: async () => [] },
    employee: { findFirst: async () => ({ id: 'e', status: 'PRE_ONBOARDING' }), update: async args => { events.push(['employee', args.data]); return args.data; } },
    employmentAssignment: { findMany: async () => [{ id: 'a', positionId: 'p', kind: 'PRIMARY', validFrom: new Date('2026-01-01Z'), validTo: null, hcUnits: 1, workloadFte: 1 }], update: async args => { events.push(['assignment', args.data]); return args.data; } },
    positionReservation: { findMany: async () => [{ id: 'r', plannedAssignmentId: 'a' }], update: async args => { events.push(['reservation', args.data]); return args.data; } },
    assignmentReportingOverride: { updateMany: noop }, auditLog: { create: noop },
  };
  let isolation;
  const prisma = { $transaction: async (fn, options) => { isolation = options.isolationLevel; return fn(tx); } };
  const ledger = { assertAvailable: async (...args) => { assert.deepEqual(args[6].excludeReservationIds, ['r']); assert.equal(args[3].hc, 1); assert.equal(args[3].fteUnits, 1000); }, snapshot: async () => ({ id: 'p', orgUnitId: 'org' }) };
  const result = await new EmploymentService(prisma, ledger, {}).confirmArrival(actor, 'e');
  assert.equal(isolation, 'Serializable');
  assert.equal(result.status, 'ACTIVE');
  assert.equal(events.find(([type]) => type === 'reservation')[1].convertedAssignmentId, 'a');
});

test('failed arrival capacity validation performs no activation or conversion', async () => {
  let writes = 0;
  const write = async () => { writes++; };
  const tx = {
    virtualOrgMembership: { findMany: async () => [] },
    employee: { findFirst: async () => ({ id: 'e', status: 'PRE_ONBOARDING' }), update: write },
    employmentAssignment: { findMany: async () => [{ id: 'a', positionId: 'p', kind: 'PRIMARY', validFrom: new Date('2026-01-01Z'), validTo: null, hcUnits: 1, workloadFte: 1 }], update: write },
    positionReservation: { findMany: async () => [{ id: 'r', plannedAssignmentId: 'a' }], update: write },
  };
  const service = new EmploymentService({ $transaction: fn => fn(tx) }, { assertAvailable: async () => { throw new ConflictException('FTE_EXCEEDED'); } }, {});
  await assert.rejects(service.confirmArrival(actor, 'e'), error => error.getStatus() === 409);
  assert.equal(writes, 0);
});

test('immediate transfer closes the old primary and creates the new primary at the same instant', async () => {
  let endedAt, created, profile;
  const tx = {
    virtualOrgMembership: { findMany: async () => [] },
    employee: { findFirst: async () => ({ id: 'e', status: 'ACTIVE', positionId: 'old', orgUnitId: 'old-org' }), update: async ({ data }) => { profile = data; return { id: 'e', ...data }; } },
    employmentAssignment: {
      findFirst: async () => ({ id: 'a', validFrom: new Date('2026-01-01Z'), validTo: null, workloadFte: 0.6, hcUnits: 1 }), count: async () => 0, findMany: async () => [],
      updateMany: async ({ data }) => { endedAt = data.validTo; return { count: 1 }; },
      create: async ({ data }) => { created = data; return { id: 'new-a', ...data }; },
    },
    hCBudget: { findFirst: async () => null }, assignmentReportingOverride: { updateMany: noop }, employeeChange: { create: async () => ({ id: 'change' }) }, auditLog: { create: noop },
  };
  const ledger = { snapshot: async () => ({ id: 'new', orgUnitId: 'new-org', orgUnit: { active: true } }), assertAvailable: async () => {} };
  const result = await new EmploymentService({ $transaction: fn => fn(tx) }, ledger, {}).transfer(actor, 'e', { targetPositionId: 'new', reason: 'Approved department transfer' });
  assert.equal(created.validFrom.getTime(), endedAt.getTime());
  assert.equal(created.workloadFte, 0.6);
  assert.equal(profile.positionId, 'new'); assert.equal(profile.supervisorUserId, null);
  assert.equal(result.changeId, 'change');
});

test('version publication refuses backdating before a transaction is opened', async () => {
  const service = new PositionDefinitionService({}, {});
  await assert.rejects(service.publishPosition(actor, 'p', { effectiveAt: '2020-01-01T00:00:00Z', reason: 'historical edit' }), error => error.getStatus() === 400);
});

test('accepted Offer cancellation refuses employees who have already arrived', async () => {
  const tx = { offer: { findFirst: async () => ({ id: 'o', status: 'ACCEPTED', employeeId: 'e' }) }, employee: { findFirst: async () => null } };
  const service = new HeadcountService({ $transaction: fn => fn(tx) }, {}, {});
  await assert.rejects(service.updateOfferStatus(actor, 'o', { status: 'CANCELLED', reason: 'Withdrawal' }), error => error.getStatus() === 409);
});

test('cancelling accepted onboarding releases bookings and disables its linked account', async () => {
  const writes = {};
  const save = key => async ({ data }) => { writes[key] = data; return { id: key, ...data }; };
  const offer = { id: 'o', candidateId: 'c', hcRequestId: 'hc', status: 'ACCEPTED', employeeId: 'e', version: 1, plannedHireDate: new Date('2026-01-01Z'), employmentType: 'FULL_TIME', workLocation: 'Office', workloadFte: 1, sentAt: null, acceptedAt: null, candidate: { id: 'c', fullName: 'Candidate' } };
  const tx = {
    virtualOrgMembership: { updateMany: async () => ({ count: 0 }) },
    employeeCostAllocation: { updateMany: async () => ({ count: 0 }) },
    employeeCostAllocationProfile: { updateMany: async () => ({ count: 0 }) },
    offer: { findFirst: async () => offer, updateMany: async () => ({ count: 1 }), update: async q => ({ ...offer, ...await save('offer')(q), version: 2 }) },
    employee: { findFirst: async () => ({ id: 'e', userId: 'u', status: 'PRE_ONBOARDING' }), update: save('employee') },
    employmentAssignment: { findMany: async () => [{ id: 'a' }], updateMany: save('assignment') },
    positionReservation: { updateMany: save('reservation') }, assignmentReportingOverride: { updateMany: save('override') },
    user: { updateMany: save('user') }, candidate: { update: save('candidate') }, auditLog: { create: noop },
  };
  await new HeadcountService({ $transaction: fn => fn(tx) }, {}, {}).updateOfferStatus(actor, 'o', { status: 'CANCELLED', reason: 'Candidate withdrew before arrival' });
  assert.equal(writes.employee.status, 'CANCELLED');
  assert.equal(writes.reservation.status, 'RELEASED');
  assert.ok(writes.reservation.endedAt);
  assert.ok(writes.assignment.cancelledAt);
  assert.equal(writes.user.status, 'DISABLED');
  assert.equal(writes.candidate.status, 'NEW');
});

test('snapshot queries reject impossible dates and timezone-free input', () => {
  assert.throws(() => parseSnapshotTime('2027-02-30T10:00:00Z'), error => error.getStatus() === 400);
  assert.throws(() => parseSnapshotTime('2027-02-01T10:00:00'), error => error.getStatus() === 400);
  assert.equal(parseSnapshotTime('2027-02-01T10:00:00+08:00').toISOString(), '2027-02-01T02:00:00.000Z');
});

test('accepting an Offer consumes its HC request reservation instead of counting both', async () => {
  const ledger = new PositionLedgerService();
  ledger.loads = async () => [];
  const tx = { hCRequest: { findMany: async () => [{ id: 'hc', requestedCount: 1, offers: [] }] } };
  const from = new Date('2027-01-01Z'), to = new Date('2028-01-01Z');
  const demand = { validFrom: from, validTo: null, hc: 1, fteUnits: 1000, holders: 1 };
  const budget = { id: 'budget', tenantId: 't', positionId: 'p' };
  assert.equal(await ledger.budgetUsage(tx, budget, from, to, { consumedRequestId: 'hc' }, demand), 1);
  assert.equal(await ledger.budgetUsage(tx, budget, from, to, {}, demand), 2);
});

test('ending an employed primary cannot leave the employee projection and HC ledger inconsistent', async () => {
  const tx = { employmentAssignment: { findFirst: async () => ({ id: 'a', employeeId: 'e', kind: 'PRIMARY', validFrom: new Date('2026-01-01Z'), validTo: null, cancelledAt: null }) }, employee: { findFirst: async () => ({ id: 'e' }) } };
  await assert.rejects(new EmploymentService({ $transaction: fn => fn(tx) }, {}, {}).endSource(actor, 'assignment', 'a'), error => error.getStatus() === 409);
});

test('a new default solid line cannot form a cycle with an existing personal override', async () => {
  const start = new Date('2099-01-01T00:00:00Z');
  const tx = {
    positionReportingRelation: { findMany: async () => [] },
    assignmentReportingOverride: { findMany: async () => [{ targetPositionId: 'A', sourceAssignment: { positionId: 'B' }, validFrom: start, validTo: null }] },
  };
  const service = new PositionReportingService({ $transaction: fn => fn(tx) }, { assertDefinitionRange: async () => {} });
  await assert.rejects(service.createRelation(actor, 'A', { targetPositionId: 'B', type: 'SOLID', validFrom: start.toISOString(), reason: 'New reporting line' }), error => error.getStatus() === 409);
});

test('HR cannot appoint themselves to another position to gain its derived roles', async () => {
  const tx = {
    employee: { findFirst: async () => ({ id: 'e', userId: actor.userId, status: 'ACTIVE', positionId: 'old', orgUnitId: 'org' }) },
    position: { findFirst: async () => ({ id: 'manager', orgUnitId: 'org' }) },
  };
  const service = new EmploymentService({ $transaction: fn => fn(tx) }, {}, {});
  await assert.rejects(service.createAssignment(actor, 'e', { positionId: 'manager', kind: 'SECONDARY', validFrom: '2099-01-01T00:00:00Z', reason: 'Self appointment' }), error => error.getStatus() === 403);
});

test('proxy submission does not let the original HC requester approve their own request', async () => {
  const task = { id: 'task', status: 'PENDING', stepOrder: 1, instance: { requesterUserId: 'proxy', status: 'PENDING', businessType: 'HC_REQUEST', businessId: 'hc', template: { steps: [{ stepOrder: 1, approverUserId: actor.userId, approverRoleId: null }] } } };
  const tx = { hCRequest: { findFirst: async () => ({ orgUnitId: 'org', requesterUserId: actor.userId }) }, user: { findFirst: async () => ({ id: actor.userId }) } };
  const service = new WorkflowService({ workflowTask: { findFirst: async () => task }, $transaction: fn => fn(tx) }, {});
  await assert.rejects(service.decide({ ...actor, permissionCodes: ['hc.approve'] }, 'task', { decision: 'APPROVED' }), error => error.getStatus() === 400);
});

test('HC draft refuses exhausted position capacity before creating a record', async () => {
  let wrote=false;
  const now=new Date(), year=now.getUTCFullYear();
  const budget={id:'budget',tenantId:'t',orgUnitId:'o',positionId:'p',fiscalYear:year,plannedCount:10};
  const tx={positionCapacity:{findMany:async()=>[{approvedHc:2,approvedFte:2,validFrom:new Date('2000-01-01Z'),validTo:null}]},positionVersion:{findMany:async()=>[{active:true,allowMultipleHolders:true,validFrom:new Date('2000-01-01Z'),validTo:null}]},hCRequest:{create:async()=>{wrote=true;}},};
  const prisma={hCBudget:{findFirst:async()=>budget},$transaction:async fn=>fn(tx)};
  const ledger={snapshot:async()=>({active:true,orgUnit:{active:true},approvedHc:2}),budgetUsage:async()=>2};
  const scope={assert:async()=>{}};
  await assert.rejects(new HeadcountService(prisma,{},ledger,scope).createRequest(actor,{budgetId:'budget',orgUnitId:'o',positionId:'p',requestedCount:1,neededBy:`${year}-12-01`,reason:'new hire'}),error=>error.getStatus()===409);
  assert.equal(wrote,false);
});
test('HC create rejects another organization before reading or writing budget',async()=>{
 let touched=false;
 const prisma={hCBudget:{findFirst:async()=>{touched=true;}}};
 const scopes={assert:async()=>{throw new (require('@nestjs/common').ForbiddenException)('outside scope');}};
 await assert.rejects(new HeadcountService(prisma,{}, {},scopes).createRequest(actor,{orgUnitId:'foreign'}),error=>error.getStatus()===403);
 assert.equal(touched,false);
});
test('suspended employee assignments remain in capacity occupancy queries',async()=>{
 const statuses=[];
 const tx={employmentAssignment:{findMany:async input=>{statuses.push(input.where.employee.status.in);return[];}},positionReservation:{findMany:async()=>[]},employee:{count:async input=>{statuses.push(input.where.status.in);return 0;}}};
 await new PositionLedgerService({}).loads(tx,'t','p',new Date(),null);
 assert.ok(statuses.every(values=>values.includes('SUSPENDED')));
});

test('suspended staff cannot sign in or reuse a previously issued access token',async()=>{
 const {AuthService}=require(path.join(build,'auth/auth.service.js'));
 const {JwtAuthGuard}=require(path.join(build,'auth/jwt-auth.guard.js'));
 const passwordHash=await require(path.join(build,'auth/password.js')).hashPassword('secret');
 const user={id:'u',tenantId:'t',passwordHash,status:'ACTIVE',employee:{id:'e',orgUnitId:'o',status:'SUSPENDED'},roleAssignments:[]};
 const prisma={tenant:{findUnique:async()=>({id:'t'})},user:{findUnique:async()=>user,findFirst:async()=>user}};
 await assert.rejects(new AuthService(prisma,{signAsync:async()=> 'token'}).login('tenant','x@y.z','secret'),e=>e.getStatus()===401);
 const guard=new JwtAuthGuard({getAllAndOverride:()=>false},{verifyAsync:async()=>({sub:'u',tenantId:'t'})},prisma);
 await assert.rejects(guard.canActivate({getHandler(){},getClass(){},switchToHttp:()=>({getRequest:()=>({headers:{authorization:'Bearer existing'}})})}),e=>e.getStatus()===401);
});

test('capacity decrease cannot invalidate already submitted recruitment reservations',async()=>{
 const now=new Date(),at=new Date(now.getTime()+60000);let projected=false;
 const tx={positionCapacity:{findFirst:async()=>({id:'old',validFrom:new Date('2000-01-01Z')}),update:async()=>{},create:async args=>({id:'new',...args.data})},hCBudget:{findMany:async()=>[{id:'b',tenantId:'t',positionId:'p',fiscalYear:at.getUTCFullYear()}]},position:{update:async()=>{projected=true;}},auditLog:{create:async()=>{}}};
 const ledger={assertAvailable:async()=>{},budgetUsage:async()=>3};
 const service=new PositionDefinitionService({$transaction:async fn=>fn(tx)},ledger);
 await assert.rejects(service.publishCapacity(actor,'p',{effectiveAt:at.toISOString(),approvedHc:1,approvedFte:1,reason:'shrink capacity'}),error=>error.getStatus()===409);
 assert.equal(projected,false);
});

test('HC submit rechecks budget and does not start approval when another request exhausted it',async()=>{
 let started=false;
 const now=new Date(),year=now.getUTCFullYear();
 const budget={id:'b',tenantId:'t',orgUnitId:'o',positionId:'p',fiscalYear:year,plannedCount:2};
 const request={id:'r',budgetId:'b',orgUnitId:'o',positionId:'p',requesterUserId:actor.userId,requestedCount:1,neededBy:new Date(`${year}-12-01Z`)};
 const tx={hCRequest:{findFirst:async()=>request},hCBudget:{findFirst:async()=>budget},positionCapacity:{findMany:async()=>[{approvedHc:2,approvedFte:2,validFrom:new Date('2000-01-01Z'),validTo:null}]},positionVersion:{findMany:async()=>[{active:true,allowMultipleHolders:true,validFrom:new Date('2000-01-01Z'),validTo:null}]}};
 const prisma={$transaction:async(fn,options)=>{assert.equal(options.isolationLevel,'Serializable');return fn(tx);}};
 const ledger={snapshot:async()=>({active:true,orgUnit:{active:true},approvedHc:2}),budgetUsage:async()=>2};
 const workflow={startInTransaction:async()=>{started=true;}};
 await assert.rejects(new HeadcountService(prisma,workflow,ledger,{assert:async()=>{}}).submitRequest(actor,'r'),e=>e.getStatus()===409);
 assert.equal(started,false);
});

test('creating a first annual budget uses a valid UUID when checking existing staffing',async()=>{
 const year=new Date().getUTCFullYear();
 const tx={hCBudget:{findUnique:async()=>null,upsert:async()=>({id:'11111111-1111-4111-8111-111111111111',tenantId:'t',positionId:'p',fiscalYear:year})},auditLog:{create:async()=>{}}};
 const prisma={orgUnit:{findFirst:async()=>({id:'o'})},position:{findFirst:async()=>({id:'p',orgUnitId:'o'})},$transaction:async fn=>fn(tx)};
 const ledger={snapshot:async()=>({active:true,approvedHc:3,orgUnitId:'o',orgUnit:{active:true}}),budgetUsage:async(_tx,budget)=>{assert.match(budget.id,/^[0-9a-f-]{36}$/i);return 0;}};
 const admin={...actor,roles:[{permissionCodes:['hc.create'],dataScope:'TENANT'}]};
 const result=await new HeadcountService(prisma,{},ledger,{}).upsertBudget(admin,{orgUnitId:'o',positionId:'p',fiscalYear:year,plannedCount:3});
 assert.equal(result.id,'11111111-1111-4111-8111-111111111111');
});

test('suspended primary assignment stays protected until coordinated separation or transfer',async()=>{
 const source={id:'a',employeeId:'e',kind:'PRIMARY',validFrom:new Date('2020-01-01Z'),validTo:null,cancelledAt:null};let wrote=false;
 const tx={employmentAssignment:{findFirst:async()=>source,update:async()=>{wrote=true;return source;}},employee:{findFirst:async({where})=>where.status.in.includes('SUSPENDED')?{id:'e'}:null},positionReservation:{updateMany:async()=>({count:0})},assignmentReportingOverride:{updateMany:async()=>({count:0})},auditLog:{create:async()=>({})}};
 await assert.rejects(new EmploymentService({$transaction:fn=>fn(tx)},{},{}).endSource(actor,'assignment','a'),error=>error.getStatus?.()===409);
 assert.equal(wrote,false);
});
