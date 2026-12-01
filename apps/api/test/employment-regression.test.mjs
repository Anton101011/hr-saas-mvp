import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';

const build = process.env.HR_API_BUILD || path.resolve(import.meta.dirname, '../dist');
const require = createRequire(path.join(build, 'test-entry.js'));
require('reflect-metadata');
const { EmployeeScopeService } = require(path.join(build, 'platform/employee-scope.service.js'));
const { EmploymentService } = require(path.join(build, 'people/employment.service.js'));
const { WorkflowService } = require(path.join(build, 'workflows/workflow.service.js'));
const { PermissionGuard } = require(path.join(build, 'auth/permission.guard.js'));

const grant = (permissionCodes, dataScope = 'TENANT') => ({ code: 'role', permissionCodes, dataScope, orgUnitIds: [], source: 'DIRECT', sourceId: 'role-id' });
const actor = { tenantId: 'tenant-a', userId: 'user-a', employeeId: 'employee-a', roles: [grant(['employees.update', 'rbac.position_templates.manage'])], permissionCodes: [] };
const period = { validFrom: '2026-11-01T00:00:00Z', validTo: '2027-01-01T00:00:00Z', reason: 'Approved staffing plan' };

test('employee query keeps SELF even when an unrelated payroll role has TENANT scope', async () => {
  const scopes = new EmployeeScopeService({});
  const where = await scopes.where({ ...actor, roles: [grant(['employees.read'], 'SELF'), grant(['payroll.import'])] }, 'employees.read');
  assert.deepEqual(where, { tenantId: 'tenant-a', OR: [{ id: 'employee-a' }] });
});

test('unscoped tenant endpoint refuses a narrow action combined with unrelated tenant role', () => {
  const guard = new PermissionGuard({ getAllAndOverride: key => key === 'northstar:required-permissions' ? ['organization.read'] : undefined });
  const request = { actor: { ...actor, permissionCodes: ['organization.read', 'payroll.import'], roles: [grant(['organization.read'], 'SELF'), grant(['payroll.import'])] } };
  assert.throws(() => guard.canActivate({ getHandler() {}, getClass() {}, switchToHttp: () => ({ getRequest: () => request }) }), error => error.getStatus() === 403);
});

test('requester cannot decide even a previously assigned task; no transaction starts', async () => {
  let started = false;
  const service = new WorkflowService({ workflowTask: { findFirst: async () => ({ status: 'PENDING', instance: { requesterUserId: actor.userId } }) }, $transaction: () => { started = true; } });
  await assert.rejects(service.decide(actor, 'task-a', { decision: 'APPROVED' }), error => error.getStatus() === 403);
  assert.equal(started, false);
});

test('primary assignment cannot silently move the employee without coordinated module changes', async () => {
  const tx = {
    employee: { findFirst: async () => ({ id: 'employee-a', orgUnitId: 'old-org', positionId: 'old-position', status: 'ACTIVE' }) },
    position: { findFirst: async () => ({ id: 'new-position', orgUnitId: 'new-org', maxOccupants: 1 }) },
  };
  const service = new EmploymentService({ $transaction: async fn => fn(tx) });
  await assert.rejects(service.createAssignment(actor, 'employee-a', { ...period, positionId: 'new-position', kind: 'PRIMARY' }), error => error.getStatus() === 409);
});

test('an HR action cannot be reused to maintain security templates', async () => {
  const service = new EmploymentService({});
  await assert.rejects(service.createPositionRole({ ...actor, roles: [grant(['employees.update'])] }, 'position-a', { ...period, roleId: 'role-a' }), error => error.getStatus() === 403);
});

test('tenant-wide default roles are refused before mapping is written', async () => {
  const tx = { position: { findFirst: async () => ({ id: 'position-a' }) }, role: { findFirst: async () => ({ id: 'role-a', dataScope: 'TENANT', permissions: [] }) } };
  const service = new EmploymentService({ $transaction: async fn => fn(tx) });
  await assert.rejects(service.createPositionRole(actor, 'position-a', { ...period, roleId: 'role-a' }), error => error.getStatus() === 400);
});

test('invalid periods are rejected before a write transaction', async () => {
  const service = new EmploymentService({});
  await assert.rejects(service.createAssignment(actor, 'employee-a', { ...period, validTo: period.validFrom, positionId: 'position-a', kind: 'PRIMARY' }), error => error.getStatus() === 400);
});

test('department reporting selects a qualified acting leader only within the effective period', async () => {
  const { PositionReportingService } = require(path.join(build, 'people/position-reporting.service.js'));
  const expires = new Date('2027-01-10T00:00:00Z');
  const bindings = [
    { kind: 'PRIMARY', positionId: 'primary', selection: 'PRIMARY_HOLDER' },
    { kind: 'ACTING', positionId: 'acting', selection: 'PRIMARY_HOLDER' },
  ];
  const tx = {
    positionReportingRelation: { findMany: async () => [] },
    assignmentReportingOverride: { findMany: async () => [] },
    orgLeadershipBinding: { findMany: async ({ where }) => {
      assert.equal(where.tenantId, 'tenant-a');
      assert.equal(where.orgUnitId, 'department-a');
      assert.deepEqual(where.OR, [{ validTo: null }, { validTo: { gt: where.validFrom.lte } }]);
      return where.validFrom.lte < expires ? bindings : [bindings[0]];
    } },
    positionVersion: { findFirst: async ({ where }) => ({ title: where.positionId }) },
    employmentAssignment: { findMany: async ({ where }) => [{ employee: { id: where.positionId, fullName: where.positionId } }] },
    employeeStatusPeriod: { findMany: async ({ where }) => where.employeeId.in.map(employeeId => ({ employeeId, status: 'ACTIVE' })) },
  };
  const reporting = new PositionReportingService({}, {});
  const forDate = date => reporting.forAssignment(tx, 'tenant-a', 'assignment-a', 'staff', date, { orgUnitId: 'department-a', employeeId: 'employee-a' });
  const [acting] = await forDate(new Date(expires.getTime() - 1));
  assert.equal(acting.source, 'DEPARTMENT');
  assert.equal(acting.holders[0].id, 'acting');
  const [primary] = await forDate(expires);
  assert.equal(primary.holders[0].id, 'primary');
});
