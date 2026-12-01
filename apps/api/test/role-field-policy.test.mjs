import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
const build = process.env.HR_API_BUILD || path.resolve(import.meta.dirname, '../dist');
const require = createRequire(path.join(build, 'test-entry.js'));
require('reflect-metadata');
const { RoleService } = require(path.join(build, 'roles/role.service.js'));
const actor = { tenantId: 't', userId: 'admin' };
const field = { resource: 'employee', field: 'email', readMode: 'MASKED', editable: false };
const policies = [field, { ...field, field: 'phone', readMode: 'HIDDEN' }];
const input = { code: 'custom', name: 'Custom', dataScope: 'SELF', permissionCodes: ['employees.read_private'], expectedVersion: 1 };
function fixture() {
  let current = { id: 'r', ...input, version: 1, isSystem: false, active: true, permissions: [{ permissionCode: 'employees.read_private' }], orgScopes: [], fieldPolicies: policies, _count: { assignments: 0, positionMappings: 0, workflowSteps: 0 } };
  const writes = [], audits = [];
  const tx = {
    role: { findFirst: async () => current, findUniqueOrThrow: async () => current, create: async ({ data }) => { writes.push('create'); current = { ...current, ...data, permissions: data.permissions.create, orgScopes: data.orgScopes.create, fieldPolicies: data.fieldPolicies?.create ?? [] }; return current; }, updateMany: async ({ data }) => { writes.push('update'); current = { ...current, ...data, version: 2 }; return { count: 1 }; }, deleteMany: async () => { writes.push('delete'); return { count: 1 }; } },
    permission: { count: async () => 1 }, orgUnit: { count: async () => 0 }, positionRoleMapping: { count: async () => 0 },
    rolePermission: { deleteMany: async () => {}, createMany: async () => {} }, roleOrgScope: { deleteMany: async () => {} },
    roleFieldPolicy: { deleteMany: async () => { writes.push('policies.delete'); current.fieldPolicies = []; }, createMany: async ({ data }) => { writes.push('policies.create'); current.fieldPolicies = data; } },
    auditLog: { create: async ({ data }) => audits.push(JSON.parse(data.summary)) },
  };
  return { service: new RoleService({ $transaction: async fn => fn(tx) }), writes, audits, tx };
}
test('role create returns and audits explicit field policies', async () => {
  const f = fixture();
  const result = await f.service.create(actor, { ...input, fieldPolicies: policies });
  assert.deepEqual(result.fieldPolicies, policies);
  assert.deepEqual(f.audits[0].after.fieldPolicies, policies);
});
test('role update omission preserves policies while explicit array replaces them', async () => {
  const f = fixture();
  assert.deepEqual((await f.service.update(actor, 'r', input)).fieldPolicies, policies);
  assert.equal(f.writes.includes('policies.delete'), false);
  const g = fixture();
  const replacement = policies.map(p => ({ ...p, readMode: 'FULL' }));
  assert.deepEqual((await g.service.update(actor, 'r', { ...input, fieldPolicies: replacement })).fieldPolicies, replacement);
  assert.ok(g.writes.includes('policies.delete'));
});
test('duplicate and invalid field policies reject before any writes', async () => {
  for (const candidate of [[], [field], [field, field], [{ ...field, field: 'salary' }, policies[1]], [{ ...field, resource: 'payroll' }, policies[1]], [{ ...field, readMode: 'RAW' }, policies[1]], [{ ...field, editable: 'true' }, policies[1]], null]) {
    const f = fixture();
    await assert.rejects(f.service.update(actor, 'r', { ...input, fieldPolicies: candidate }), e => e.getStatus() === 400);
    assert.deepEqual(f.writes, []);
  }
});
test('new roles and old unconfigured roles initialize explicit legacy-equivalent policies', async () => {
  const f = fixture();
  const result = await f.service.create(actor, input);
  assert.deepEqual(result.fieldPolicies, ['email', 'phone'].map(field => ({ resource: 'employee', field, readMode: 'FULL', editable: false })));
  const g = fixture();
  g.tx.role.findFirst = async () => ({ id: 'r', ...input, version: 1, isSystem: false, active: true, permissions: [{ permissionCode: 'employees.read_private' }], orgScopes: [], fieldPolicies: [], _count: {} });
  assert.equal((await g.service.update(actor, 'r', input)).fieldPolicies.length, 2);
  assert.ok(g.writes.includes('policies.create'));
});
test('stale role version cannot change field policies and delete clears policy references first', async () => {
  const f = fixture();
  await assert.rejects(f.service.update(actor, 'r', { ...input, expectedVersion: 9, fieldPolicies: [] }), e => e.getStatus() === 409);
  assert.deepEqual(f.writes, []);
  await f.service.remove(actor, 'r', { expectedVersion: 1 });
  assert.deepEqual(f.writes, ['policies.delete', 'delete']);
});
