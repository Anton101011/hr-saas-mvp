import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';

const build = process.env.HR_API_BUILD || path.resolve(import.meta.dirname, '../dist');
const require = createRequire(path.join(build, 'test-entry.js'));
require('reflect-metadata');
const { PeopleService } = require(path.join(build, 'people/people.service.js'));
const { EmploymentService } = require(path.join(build, 'people/employment.service.js'));
const { EmployeeChangeExecutionService } = require(path.join(build, 'platform/employee-change-execution.service.js'));
const actor = { tenantId: 't', userId: 'hr', employeeId: null, roles: [{ dataScope: 'TENANT', permissionCodes: ['employees.create', 'employees.update', 'employees.transfer', 'employees.read_private'] }] };
const employee = { id: 'e', tenantId: 't', userId: 'employee-user', employeeNo: 'E01', fullName: 'Employee', status: 'ACTIVE', orgUnitId: 'old-org', positionId: 'old', supervisorUserId: null, hireDate: new Date('2020-01-01'), email: 'PRIVATE_EMAIL', phone: 'PRIVATE_PHONE', futurePrivateField: 'PRIVATE_FUTURE' };
const position = { id: 'new', orgUnitId: 'new-org', active: true, orgUnit: { id: 'new-org', active: true, name: 'New organization' } };
const primary = { id: 'a', positionId: 'old', kind: 'PRIMARY', validFrom: new Date('2020-01-01'), validTo: null, workloadFte: 1, hcUnits: 1 };
function assertPublic(value) {
  const serialized = JSON.stringify(value);
  for (const secret of ['PRIVATE_EMAIL', 'private_email', 'PRIVATE_PHONE', '5511999999999', 'PRIVATE_FUTURE']) assert.ok(!serialized.includes(secret), `Unexpected private value ${secret}`);
}
function fixture(type = 'TRANSFER') {
  const audits = [];
  let record;
  const tx = {
    employeeCostAllocation: { updateMany: async () => ({ count: 0 }) },
    employeeCostAllocationProfile: { updateMany: async () => ({ count: 0 }) },
    virtualOrgMembership: { findMany: async () => [], updateMany: async () => ({ count: 0 }) },
    employee: { findFirst: async () => employee, create: async ({ data }) => ({ ...employee, ...data }), update: async ({ data }) => ({ ...employee, ...data }) },
    orgUnitVersion: { findMany: async () => [{ orgUnitId: 'new-org', active: true, validFrom: new Date('2000-01-01'), validTo: null }] },
    employmentAssignment: { findFirst: async () => primary, count: async () => 0, findMany: async () => [], updateMany: async () => ({ count: 1 }), create: async ({ data }) => ({ id: 'new-a', ...data }) },
    assignmentReportingOverride: { updateMany: async () => ({ count: 1 }) },
    positionReservation: { findMany: async () => [], create: async () => ({}), updateMany: async () => ({ count: 1 }) },
    employeeChange: { findFirst: async () => record, updateMany: async () => ({ count: 1 }), create: async ({ data }) => ({ id: 'change', ...data }) },
    auditLog: { create: async ({ data }) => { audits.push(data); return data; } },
    userRole: { count: async () => 0 },
  };
  const ledger = { snapshot: async () => position, assertAvailable: async () => {} };
  const prisma = { $transaction: async fn => fn(tx) };
  const executor = new EmployeeChangeExecutionService(ledger);
  return { tx, audits, ledger, prisma, executor, async ready() {
    const request = { type, targetPositionId: 'new', reason: 'Approved change', status: 'PENDING', separationType: 'VOLUNTARY' };
    const context = await executor.prepareInTransaction(tx, actor, 'e', request);
    record = { id: 'change', tenantId: 't', employeeId: 'e', workflowId: 'wf', type, before: context.baseline, after: request };
  } };
}

test('employee creation writes supplied contacts but returns only work fields, even to private readers', async () => {
  const f = fixture();
  f.tx.tenant = { findUnique: async () => ({ businessTimeZone: 'UTC' }) };
  f.tx.blacklistEntry = { findFirst: async () => null };
  let written;
  const create = f.tx.employee.create;
  f.tx.employee.create = async args => { written = args.data; return create(args); };
  const service = new PeopleService(f.prisma, {}, {}, f.ledger, {}, {});
  const result = await service.createEmployee(actor, { employeeNo: 'E01', fullName: 'Employee', orgUnitId: 'new-org', positionId: 'new', email: 'PRIVATE_EMAIL@example.invalid', phone: '55 (11) 99999-9999' });
  assert.equal(written.email, 'private_email@example.invalid');
  assert.equal(written.phone, '5511999999999');
  assert.equal(result.id, 'e');
  assert.equal(result.employeeNo, 'E01');
  assert.equal(result.position.id, 'new');
  assert.equal(result.orgUnit.name, 'New organization');
  assertPublic(result);
  assert.equal('email' in result, false);
  assert.equal('phone' in result, false);
  assertPublic(f.audits);
});

test('arrival response and before/after audit contain only work fields', async () => {
  const f = fixture();
  f.tx.tenant = { findUnique: async () => ({ businessTimeZone: 'UTC' }) };
  f.tx.blacklistEntry = { findFirst: async () => null };
  f.tx.employee.findFirst = async () => ({ ...employee, status: 'PRE_ONBOARDING', email: 'private_email@example.invalid', phone: '5511999999999' });
  f.tx.employmentAssignment.findMany = async () => [primary];
  f.tx.employmentAssignment.update = async () => ({});
  const result = await new EmploymentService(f.prisma, f.ledger, {}).confirmArrival(actor, 'e');
  assert.equal(result.status, 'ACTIVE');
  assert.equal(result.positionId, 'new');
  assertPublic(result);
  assertPublic(f.audits);
  const summary = JSON.parse(f.audits[0].summary);
  assert.equal(summary.before.status, 'PRE_ONBOARDING');
  assert.equal(summary.after.status, 'ACTIVE');
  assert.deepEqual(summary.assignmentIds, ['a']);
  assert.equal('fullName' in summary.before, false);
  assert.equal('hireDate' in summary.after, false);
});

test('direct transfer response and execution audit never contain private employee fields', async () => {
  const f = fixture();
  const result = await new EmploymentService(f.prisma, f.ledger, {}, f.executor).transfer(actor, 'e', { targetPositionId: 'new', reason: 'Approved change' });
  assert.equal(result.employee.positionId, 'new');
  assert.equal(result.assignment.id, 'new-a');
  assert.equal(result.changeId, 'change');
  assert.deepEqual(result.endedAssignmentIds, ['a']);
  assertPublic(result);
  assertPublic(f.audits);
  assert.equal('fullName' in JSON.parse(f.audits[0].summary).employee, false);
});

for (const type of ['TRANSFER', 'SEPARATION']) test(`approved ${type} execution result and audit contain only work fields`, async () => {
  const f = fixture(type);
  await f.ready();
  const result = await f.executor.decideInTransaction(f.tx, actor, 'change', 'wf', 'APPROVED');
  assert.equal(result.employee.status, type === 'SEPARATION' ? 'SEPARATED' : 'ACTIVE');
  assertPublic(result);
  assertPublic(f.audits);
  const summary = JSON.parse(f.audits[0].summary);
  assert.equal(summary.workflowId, 'wf');
  assert.equal(summary.status, 'APPROVED');
  assert.equal('fullName' in summary.result.employee, false);
  assert.equal('hireDate' in summary.result.employee, false);
});

test('employee GET retains scoped private-read and self-read behavior', async () => {
  const f = fixture();
  let canReadPrivate = false;
  f.tx.employee.count = async () => canReadPrivate ? 1 : 0;
  const service = new PeopleService(f.prisma, { where: async () => ({ tenantId: 't' }) }, {}, f.ledger, {}, {});
  const work = await service.getEmployee(actor, 'e');
  assert.equal('email' in work, false);
  assert.equal('phone' in work, false);
  canReadPrivate = true;
  const privateProfile = await service.getEmployee(actor, 'e');
  assert.equal(privateProfile.email, employee.email);
  assert.equal(privateProfile.phone, employee.phone);
  canReadPrivate = false;
  const selfProfile = await service.getEmployee({ ...actor, employeeId: 'e' }, 'e');
  assert.equal(selfProfile.email, employee.email);
  assert.equal(selfProfile.phone, employee.phone);
});
