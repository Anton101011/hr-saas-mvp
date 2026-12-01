import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire, Module } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const build = process.env.HR_API_BUILD || path.resolve(import.meta.dirname, '../dist');
const require = createRequire(path.join(build, 'test-entry.js'));
require('reflect-metadata');
let Service;
const source = new URL('../src/people/project-allocation.service.ts', import.meta.url);
const checks = [];
if (existsSync(source)) {
  const filename = path.join(build, 'people/project-allocation.service.js');
  const module = new Module(filename);
  module.filename = filename;
  module.paths = Module._nodeModulePaths(path.dirname(filename));
  const actualRequire = module.require.bind(module);
  module.require = name => name === '../platform/project-allocation-policy'
    ? { assertProjectAllocationCapacity: async (...args) => checks.push(args) }
    : actualRequire(name);
  const typescript = require('typescript');
  module._compile(typescript.transpileModule(readFileSync(source, 'utf8'), {
    compilerOptions: { module: 1, target: 9, experimentalDecorators: true, emitDecoratorMetadata: true },
  }).outputText, filename);
  Service = module.exports.ProjectAllocationService;
}
const actor = { tenantId: 'tenant', userId: 'hr', roles: [{ dataScope: 'TENANT', permissionCodes: ['organization.update'] }] };
function fixture(overrides = {}) {
  assert.ok(Service, 'ProjectAllocationService must be implemented');
  const source = {
    id: 'membership', tenantId: 'tenant', virtualOrgId: 'project', employeeId: 'employee',
    memberRole: 'Engineer', validFrom: new Date('2020-01-01T00:00:00Z'), validTo: null,
    cancelledAt: null, plannedFte: null, version: 1, reason: 'Initial member',
    virtualOrg: { type: 'PROJECT', active: true }, employee: { status: 'ACTIVE' }, ...overrides,
  };
  const writes = [], audits = [];
  const tx = {
    virtualOrgMembership: {
      findFirst: async () => source,
      updateMany: async args => { writes.push({ action: 'update', ...args }); return { count: 1 }; },
      create: async ({ data }) => { writes.push({ action: 'create', data }); return { id: 'new-membership', version: 1, cancelledAt: null, ...data }; },
      findUniqueOrThrow: async () => source,
    },
    auditLog: { create: async args => { audits.push(args); } },
  };
  return { service: new Service({ $transaction: async work => work(tx) }), source, writes, audits, tx };
}
const input = { expectedVersion: 1, plannedFte: 0.4, reason: 'Plan contribution' };
test('active membership allocation splits the interval, preserves the old FTE and checks capacity', async () => {
  const fixtureData = fixture();
  const result = await fixtureData.service.update(actor, 'membership', input);
  assert.equal(result.id, 'new-membership');
  assert.equal(result.plannedFte, 0.4);
  assert.equal(fixtureData.writes.length, 2);
  const closed = fixtureData.writes[0];
  assert.equal(closed.where.version, 1);
  assert.equal('plannedFte' in closed.data, false);
  assert.deepEqual(closed.data.version, { increment: 1 });
  assert.equal(fixtureData.writes[1].data.validFrom.getTime(), closed.data.validTo.getTime());
  assert.equal(fixtureData.audits.length, 1);
  assert.equal(checks.at(-1)[2], 'employee');
});
test('a scheduled membership can be configured from its start without creating a zero-length predecessor', async () => {
  const fixtureData = fixture({ validFrom: new Date('2099-01-01T00:00:00Z') });
  await fixtureData.service.update(actor, 'membership', { ...input, plannedFte: 0 });
  assert.equal(fixtureData.writes.length, 1);
  assert.equal(fixtureData.writes[0].data.plannedFte, 0);
  assert.equal('validTo' in fixtureData.writes[0].data, false);
});
test('stale, ended, inactive and non-project records reject before writing', async () => {
  for (const overrides of [
    { version: 2 }, { cancelledAt: new Date() }, { validTo: new Date('2021-01-01') },
    { virtualOrg: { type: 'COMMITTEE', active: true } },
    { virtualOrg: { type: 'PROJECT', active: false } }, { employee: { status: 'SEPARATED' } },
  ]) {
    const fixtureData = fixture(overrides);
    await assert.rejects(fixtureData.service.update(actor, 'membership', input), error => [400, 409].includes(error.getStatus()));
    assert.equal(fixtureData.writes.length, 0);
  }
});
test('wrong scope and backdated requests reject without changing rows', async () => {
  const fixtureData = fixture();
  await assert.rejects(fixtureData.service.update({ ...actor, roles: [{ dataScope: 'SELF', permissionCodes: ['organization.update'] }] }, 'membership', input), error => error.getStatus() === 403);
  await assert.rejects(fixtureData.service.update(actor, 'membership', { ...input, effectiveAt: '2020-02-01T00:00:00Z' }), error => error.getStatus() === 400);
  assert.equal(fixtureData.writes.length, 0);
});
test('allocation DTO rejects a null effective time and missing FTE while accepting explicit zero and unknown', async () => {
  const { plainToInstance } = require('class-transformer');
  const { validate } = require('class-validator');
  const { ProjectAllocationDto } = require(path.join(build, 'people/project-allocation.dto.js'));
  const errorsFor = value => validate(plainToInstance(ProjectAllocationDto, value), { whitelist: true, forbidNonWhitelisted: true });
  assert.ok((await errorsFor({ ...input, effectiveAt: null })).length, 'Null time must not become an immediate write');
  const { plannedFte, ...withoutFte } = input;
  assert.ok((await errorsFor(withoutFte)).length);
  assert.equal((await errorsFor({ ...input, plannedFte: 0 })).length, 0);
  assert.equal((await errorsFor({ ...input, plannedFte: null })).length, 0);
});
