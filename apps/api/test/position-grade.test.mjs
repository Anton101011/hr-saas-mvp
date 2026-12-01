import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
const build = process.env.HR_API_BUILD || path.resolve(import.meta.dirname, '../dist');
const require = createRequire(path.join(build, 'test-entry.js'));
require('reflect-metadata');
const { PeopleService } = require(path.join(build, 'people/people.service.js'));
const actor = { tenantId: 'tenant', userId: 'admin', roles: [{dataScope:'TENANT',orgUnitIds:[],permissionCodes:['organization.create']}] };
const input = { orgUnitId: 'org', code: 'P1', title: 'Engineer', gradeId: 'grade' };
function setup(grade) {
  const writes = [];
  const tx = {
    orgUnitVersion: { findMany: async () => [{ orgUnitId: 'org', active: true, validFrom: new Date('2000-01-01Z'), validTo: null }] },
    grade: { findFirst: async ({ where }) => grade && Object.entries(where).every(([key, value]) => grade[key] === value) ? grade : null },
    position: { create: async ({ data }) => { writes.push(['position', data]); return { id: 'position', ...data }; } },
    positionVersion: { create: async ({ data }) => { writes.push(['version', data]); return data; } },
    positionCapacity: { create: async () => ({}) }, auditLog: { create: async () => ({}) },
  };
  const ledger = { snapshot: async () => ({ id: 'position', gradeId: writes.find(([kind]) => kind === 'version')[1].gradeId }) };
  return { writes, service: new PeopleService({ $transaction: fn => fn(tx) }, {}, {}, ledger, {}, {}, {}) };
}
for (const grade of [{ id: 'grade', tenantId: 'other-tenant', active: true }, { id: 'grade', tenantId: 'tenant', active: false }]) {
  test(`position creation rejects ${grade.active ? 'another tenant’s' : 'an inactive'} grade before writing`, async () => {
    const { service, writes } = setup(grade);
    await assert.rejects(service.createPosition(actor, input), error => error.getStatus?.() === 400);
    assert.equal(writes.length, 0);
  });
}
test('position creation stores an active tenant grade in the effective version and returns it', async () => {
  const { service, writes } = setup({ id: 'grade', tenantId: 'tenant', active: true });
  const result = await service.createPosition(actor, input);
  assert.equal(writes.find(([kind]) => kind === 'version')[1].gradeId, 'grade');
  assert.equal(result.gradeId, 'grade');
});
test('position creation keeps grade optional', async () => {
  const { service, writes } = setup(null);
  await service.createPosition(actor, { ...input, gradeId: undefined });
  assert.equal(writes.find(([kind]) => kind === 'version')[1].gradeId, undefined);
});
