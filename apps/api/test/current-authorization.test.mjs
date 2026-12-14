import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
const build = process.env.HR_API_BUILD || path.resolve(import.meta.dirname, '../dist');
const require = createRequire(path.join(build, 'check.js'));
require('reflect-metadata');
const { JwtAuthGuard } = require(path.join(build, 'auth/jwt-auth.guard.js'));
const role = { id: '00000000-0000-4000-8000-000000000003', code: 'reader', name: 'Reader', version: 3, active: true, dataScope: 'SELF', orgScopes: [], permissions: [{ permissionCode: 'employees.read' }], fieldPolicies: [{ resource: 'employee', field: 'email', readMode: 'MASKED', editable: false }] };
const user = { sessionVersion: 1, mustChangePassword: false, id: '00000000-0000-4000-8000-000000000001', tenantId: '00000000-0000-4000-8000-000000000002', displayName: 'User', email: 'secret', passwordHash: 'secret', employee: null, roleAssignments: [{ role }] };
const actor = { userId: '00000000-0000-4000-8000-000000000008', tenantId: '00000000-0000-4000-8000-000000000002', roles: [{ dataScope: 'TENANT', permissionCodes: ['rbac.users.read'] }] };
test('JWT grants load field policy and source version without exposing account secrets', async () => {
  const request = { headers: { authorization: 'Bearer token' } };
  await new JwtAuthGuard({ getAllAndOverride: () => false }, { verifyAsync: async () => ({ sub: '00000000-0000-4000-8000-000000000001', tenantId: '00000000-0000-4000-8000-000000000002' }) }, { user: { findFirst: async () => user }, $queryRaw: async () => [{ id: user.id, displayName: user.displayName, employeeId: null, orgUnitId: null, employeeStatus: null, roles: [{ ...role, orgUnitIds: [], permissionCodes: ['employees.read'] }], assignments: [] }] }).canActivate({ getHandler() {}, getClass() {}, switchToHttp: () => ({ getRequest: () => request }) });
  assert.deepEqual(request.actor.roles[0].fieldPolicies, role.fieldPolicies);
  assert.equal(request.actor.roles[0].roleVersion, 3);
  assert.equal(JSON.stringify(request.actor).includes('secret'), false);
});
test('account explanation refuses narrow RBAC plus unrelated tenant grant', async () => {
  const { CurrentAuthorizationService } = require(path.join(build, 'auth/current-authorization.service.js'));
  const service = new CurrentAuthorizationService({}, {});
  await assert.rejects(service.current({ ...actor, roles: [{ dataScope: 'SELF', permissionCodes: ['rbac.users.read'] }, { dataScope: 'TENANT', permissionCodes: ['payroll.read'] }] }, '00000000-0000-4000-8000-000000000001'), e => e.getStatus() === 403);
});
test('events constrain tenant and relevant resources and strip untrusted payload fields', async () => {
  const { CurrentAuthorizationService } = require(path.join(build, 'auth/current-authorization.service.js'));
  let query;
  const events = [
    { id: '00000000-0000-4000-8000-000000000010', action: 'user.roles.assign', resourceType: 'user', resourceId: '00000000-0000-4000-8000-000000000001', createdAt: new Date(), summary: JSON.stringify({ before: ['00000000-0000-4000-8000-000000000004'], after: ['00000000-0000-4000-8000-000000000003'], version: 2, email: 'secret' }) },
    { id: '00000000-0000-4000-8000-000000000011', action: 'role.update', resourceType: 'role', resourceId: '00000000-0000-4000-8000-000000000003', createdAt: new Date(), summary: 'sensitive legacy free text' },
    { id: '00000000-0000-4000-8000-000000000012', action: 'role.update', resourceType: 'role', resourceId: '00000000-0000-4000-8000-000000000007', createdAt: new Date(), summary: '{}' },
  ];
  const service = new CurrentAuthorizationService({ user: { findFirst: async () => ({ id: '00000000-0000-4000-8000-000000000001', roleAssignments: [{ roleId: '00000000-0000-4000-8000-000000000003' }] }) }, auditLog: { findMany: async args => { query = args; return events; } } }, { resolve: async () => ({ ...user, userId: '00000000-0000-4000-8000-000000000001', roles: [{ roleId: '00000000-0000-4000-8000-000000000003', source: 'DIRECT', sourceId: '00000000-0000-4000-8000-000000000003' }], permissionCodes: [] }) });
  const result = await service.events(actor, '00000000-0000-4000-8000-000000000001', 1, 20);
  assert.equal(query.where.tenantId, '00000000-0000-4000-8000-000000000002');
  assert.equal(query.take, 21);
  assert.equal(result.historicalReconstruction, false);
  assert.equal(result.coverage, 'UNKNOWN');
  assert.deepEqual(result.items.map(item => item.id), ['00000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000011']);
  assert.equal(result.items[1].verification, 'LEGACY_UNVERIFIED');
  assert.equal(JSON.stringify(result).includes('secret'), false);
  assert.equal(JSON.stringify(result).includes('sensitive'), false);
  assert.equal(JSON.stringify(result).includes('summary'), false);
});
test('a disabled target explains zero grants without treating the administrator token as invalid', async () => {
  const { CurrentAuthorizationService } = require(path.join(build, 'auth/current-authorization.service.js'));
  let resolved = false;
  const service = new CurrentAuthorizationService({ user: { findFirst: async () => ({ ...user, status: 'DISABLED' }) } }, { resolve: async () => { resolved = true; throw new Error('must not resolve inactive user'); } });
  const result = await service.current(actor, '00000000-0000-4000-8000-000000000001');
  assert.equal(result.availability.reason, 'ACCOUNT_INACTIVE');
  assert.deepEqual(result.grants, []);
  assert.equal(resolved, false);
});
test('end-source events use existing mapping and assignment audit action names', async () => {
  const { CurrentAuthorizationService } = require(path.join(build, 'auth/current-authorization.service.js'));
  const rows = [{ id: '00000000-0000-4000-8000-000000000013', action: 'mapping.end', resourceType: 'mapping', resourceId: '00000000-0000-4000-8000-000000000009', createdAt: new Date(), summary: JSON.stringify({ after: { validFrom: '2026-01-01', validTo: '2026-10-30' } }) }];
  const service = new CurrentAuthorizationService({ user: { findFirst: async () => ({ id: '00000000-0000-4000-8000-000000000001', roleAssignments: [] }) }, auditLog: { findMany: async args => args.where.action ? [] : rows } }, { resolve: async () => ({ roles: [{ mappingId: '00000000-0000-4000-8000-000000000009' }] }) });
  assert.equal((await service.events(actor, '00000000-0000-4000-8000-000000000001')).items[0]?.id, '00000000-0000-4000-8000-000000000013');
});
test('disabled account event lookup remains available and follows removed role ids', async () => {
  const { CurrentAuthorizationService } = require(path.join(build, 'auth/current-authorization.service.js'));
  let finalQuery;
  const service = new CurrentAuthorizationService({
    user: { findFirst: async () => ({ id: '00000000-0000-4000-8000-000000000001', status: 'DISABLED', roleAssignments: [] }) },
    auditLog: { findMany: async query => {
      if (query.where.action) return [{ summary: JSON.stringify({ before: ['00000000-0000-4000-8000-000000000005'], after: [], version: 4 }) }];
      finalQuery = query;
      return [{ id: '00000000-0000-4000-8000-000000000004', resourceType: 'role', resourceId: '00000000-0000-4000-8000-000000000005', action: 'role.update', createdAt: new Date(), summary: JSON.stringify({ after: { version: 2, permissionCodes: ['employees.read'], dataScope: 'SELF', orgUnitIds: [], fieldPolicies: [{ resource: 'employee', field: 'email', readMode: 'HIDDEN', editable: false, private: 'secret' }] } }) }];
    } },
  }, { resolve: async () => { throw new Error('inactive users must not resolve'); } });
  const result = await service.events(actor, '00000000-0000-4000-8000-000000000001');
  assert.deepEqual(finalQuery.where.OR[1].resourceId.in, ['00000000-0000-4000-8000-000000000005']);
  assert.equal(result.items[0].details.after.fieldPolicies[0].readMode, 'HIDDEN');
  assert.equal(JSON.stringify(result).includes('secret'), false);
});
test('invalid event pagination fails before any database read', async () => {
  const { CurrentAuthorizationService } = require(path.join(build, 'auth/current-authorization.service.js'));
  const service = new CurrentAuthorizationService({}, {});
  for (const [page, size] of [[NaN, 20], [0, 20], [1, 101], [1.5, 20]]) await assert.rejects(service.events(actor, '00000000-0000-4000-8000-000000000001', page, size), e => e.getStatus() === 400);
});
test('foreign account lookup uses tenant boundary and returns 404', async () => {
  const { CurrentAuthorizationService } = require(path.join(build, 'auth/current-authorization.service.js'));
  let query;
  const service = new CurrentAuthorizationService({ user: { findFirst: async args => { query = args; return null; } } }, {});
  await assert.rejects(service.current(actor, '00000000-0000-4000-8000-000000000006'), e => e.getStatus() === 404);
  assert.deepEqual(query.where, { tenantId: '00000000-0000-4000-8000-000000000002', id: '00000000-0000-4000-8000-000000000006' });
  assert.equal(JSON.stringify(query.select).includes('email'), false);
});
test('both account explanation routes reject malformed user UUIDs before their handlers', async () => {
  const { CurrentAuthorizationController } = require(path.join(build, 'auth/current-authorization.controller.js'));
  const { ROUTE_ARGS_METADATA } = require('@nestjs/common/constants');
  for (const method of ['user', 'userEvents']) {
    const args = Reflect.getMetadata(ROUTE_ARGS_METADATA, CurrentAuthorizationController, method);
    const param = Object.values(args).find(value => value.data === 'userId');
    assert.equal(param.pipes.length, 1, `${method} must validate its userId`);
    await assert.rejects(param.pipes[0].transform('not-a-uuid', { type: 'param' }), error => error.getStatus() === 400);
    assert.equal(await param.pipes[0].transform('00000000-0000-4000-8000-000000000001', { type: 'param' }), '00000000-0000-4000-8000-000000000001');
  }
});
test('legacy role codes never enter UUID resource filters or claim structured verification', async () => {
  const { CurrentAuthorizationService } = require(path.join(build, 'auth/current-authorization.service.js'));
  let finalQuery;
  const summary = JSON.stringify({ before: ['hr_admin'], after: ['00000000-0000-4000-8000-000000000003'], version: 2 });
  const service = new CurrentAuthorizationService({
    user: { findFirst: async () => ({ id: user.id, status: 'DISABLED', roleAssignments: [] }) },
    auditLog: { findMany: async query => {
      if (query.where.action) return [{ summary }];
      finalQuery = query;
      return [{ id: '00000000-0000-4000-8000-000000000010', resourceType: 'user', resourceId: user.id, action: 'user.roles.assign', createdAt: new Date(), summary }];
    } },
  }, {});
  const result = await service.events(actor, user.id);
  assert.deepEqual(finalQuery.where.OR[1].resourceId.in, []);
  assert.equal(result.items[0].verification, 'LEGACY_UNVERIFIED');
  assert.equal(result.items[0].details, undefined);
  assert.equal(JSON.stringify(result).includes('hr_admin'), false);
});
