import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire, Module } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
const build = process.env.HR_API_BUILD || path.resolve(import.meta.dirname, '../dist');
const require = createRequire(path.join(build, 'test-entry.js'));
require('reflect-metadata');
const source = new URL('../src/people/cost-allocation.service.ts', import.meta.url);
let api = {};
if (existsSync(source)) {
  const filename = path.join(build, 'people/cost-allocation.service.js'), mod = new Module(filename);
  mod.filename = filename; mod.paths = Module._nodeModulePaths(path.dirname(filename));
  mod._compile(require('typescript').transpileModule(readFileSync(source, 'utf8'), { compilerOptions: { module: 1, target: 9, experimentalDecorators: true, emitDecoratorMetadata: true } }).outputText, filename);
  api = mod.exports;
}
const first = '11111111-1111-4111-8111-111111111111', second = '22222222-2222-4222-8222-222222222222';
const actor = { tenantId: 'tenant', userId: 'user', employeeId: 'employee', permissionCodes: ['organization.read'], roles: [{ dataScope: 'TENANT', permissionCodes: ['organization.read'] }] };
const at = new Date('2099-02-01T00:00:00Z'), start = new Date('2099-01-01T00:00:00Z'), future = new Date('2099-03-01T00:00:00Z');
const payload = { items: [{ costCenterId: first, basisPoints: 6000 }, { costCenterId: second, basisPoints: 4000 }] };
function fixture(rows = [], profile = { id: 'profile', revision: 3 }) {
  const writes = [], queries = [];
  const tx = {
    employee: { findFirst: async q => { queries.push(['employee', q]); return { id: 'employee', status: 'ACTIVE' }; } },
    costCenter: { findMany: async q => { queries.push(['centers', q]); return [{ id: first, code: 'A', name: 'First' }, { id: second, code: 'B', name: 'Second' }]; } },
    employeeCostAllocationProfile: {
      findFirst: async q => { queries.push(['profile', q]); return profile; },
      upsert: async q => { writes.push(['profileUpsert', q]); return profile ?? { id: 'new-profile', revision: 0 }; },
      updateMany: async q => { writes.push(['profileRevision', q]); return { count: 1 }; },
    },
    employeeCostAllocation: {
      findMany: async q => { queries.push(['allocations', q]); return rows; },
      findFirst: async q => { queries.push(['current', q]); return rows.find(r => !r.cancelledAt && r.validFrom <= q.where.validFrom.lte && (!r.validTo || r.validTo > q.where.validFrom.lte)) ?? null; },
      updateMany: async q => { writes.push(['close', q]); return { count: 1 }; },
      create: async q => { writes.push(['create', q]); return { id: 'new', ...q.data }; },
    },
  };
  const prisma = { $transaction: async (fn, options) => { assert.equal(options.isolationLevel, 'RepeatableRead'); return fn(tx); } };
  return { tx, prisma, writes, queries };
}
const row = overrides => ({ id: 'old', versionNo: 3, validFrom: start, validTo: null, cancelledAt: null, reason: 'PRIVATE_REASON', employeeId: 'employee', lines: [{ costCenterId: first, basisPoints: 10000, codeSnapshot: 'OLD', nameSnapshot: 'Frozen name', privateField: 'PRIVATE_LINE' }], ...overrides });

test('cost payload accepts only a complete integer basis point set, without discarding unknown item fields', () => {
  assert.equal(typeof api.validateCostAllocationPayload, 'function');
  assert.doesNotThrow(() => api.validateCostAllocationPayload(payload));
  assert.doesNotThrow(() => api.validateCostAllocationPayload({ ...payload, resourceId: 'employee', _baseVersionId: 'profile:3' }));
  for (const p of [{}, { items: [] }, { items: Array(21).fill(payload.items[0]) }, { items: [{ costCenterId: first, basisPoints: 9999 }] }, { items: [{ costCenterId: first, basisPoints: 10000.1 }] }, { items: [{ costCenterId: first, basisPoints: 0 }] }, { items: [{ costCenterId: 'bad', basisPoints: 10000 }] }, { items: [{ costCenterId: first, basisPoints: 5000 }, { costCenterId: first, basisPoints: 5000 }] }, { items: [{ costCenterId: first, basisPoints: 10000, tenantId: 'foreign' }] }, { items: [null] }]) {
    assert.throws(() => api.validateCostAllocationPayload(p), e => e.getStatus() === 400);
  }
});
test('timeline baseline distinguishes absent profile and existing revision', async () => {
  assert.equal(typeof api.costAllocationBase, 'function');
  assert.deepEqual(await api.costAllocationBase(fixture([], null).tx, 'tenant', 'employee'), { id: 'none:0' });
  const f = fixture();
  assert.deepEqual(await api.costAllocationBase(f.tx, 'tenant', 'employee'), { id: 'profile:3' });
  assert.deepEqual(f.queries[0][1].where, { tenantId: 'tenant', employeeId: 'employee' });
});
test('approved publication splits the source, freezes labels, claims revision and preserves its existing end', async () => {
  assert.equal(typeof api.publishCostAllocation, 'function');
  const f = fixture([row({ validTo: future })]);
  await api.publishCostAllocation(f.tx, actor, 'employee', { ...payload, _baseVersionId: 'profile:3' }, at, 'Approved allocation', 'change');
  const close = f.writes.find(x => x[0] === 'close')[1], create = f.writes.find(x => x[0] === 'create')[1].data;
  assert.equal(close.data.validTo, at); assert.equal(close.data.cancelledAt, undefined);
  assert.equal(create.validFrom, at); assert.equal(create.validTo, future); assert.equal(create.changeId, 'change'); assert.equal(create.versionNo, 4);
  assert.deepEqual(create.lines.create.map(({ costCenterId, basisPoints, codeSnapshot, nameSnapshot }) => ({ costCenterId, basisPoints, codeSnapshot, nameSnapshot })), [{ costCenterId: first, basisPoints: 6000, codeSnapshot: 'A', nameSnapshot: 'First' }, { costCenterId: second, basisPoints: 4000, codeSnapshot: 'B', nameSnapshot: 'Second' }]);
  assert.deepEqual(f.writes.find(x => x[0] === 'profileRevision')[1].where, { tenantId: 'tenant', id: 'profile', revision: 3 });
  assert.equal(f.queries.find(x => x[0] === 'centers')[1].where.tenantId, 'tenant');
});
test('same-start publication cancels its source and a gap publication stops at the next schedule', async () => {
  const f = fixture([row({ validFrom: at, validTo: future })]);
  await api.publishCostAllocation(f.tx, actor, 'employee', payload, at, 'Replace scheduled', 'change');
  assert.ok(f.writes.find(x => x[0] === 'close')[1].data.cancelledAt instanceof Date);
  assert.equal(f.writes.find(x => x[0] === 'close')[1].data.validTo, undefined);
  const g = fixture([row({ validFrom: future })]);
  await api.publishCostAllocation(g.tx, actor, 'employee', payload, at, 'Configure gap', 'change');
  assert.equal(g.writes.some(x => x[0] === 'close'), false);
  assert.equal(g.writes.find(x => x[0] === 'create')[1].data.validTo, future);
});
test('publication refuses stale baseline, missing centers and separated employees before changes', async () => {
  for (const failure of ['baseline', 'center', 'employee']) {
    const f = fixture();
    if (failure === 'center') f.tx.costCenter.findMany = async () => [];
    if (failure === 'employee') f.tx.employee.findFirst = async () => ({ status: 'SEPARATED' });
    await assert.rejects(api.publishCostAllocation(f.tx, actor, 'employee', { ...payload, _baseVersionId: failure === 'baseline' ? 'profile:2' : 'profile:3' }, at, 'Approved allocation', 'change'), e => e.getStatus() === 409);
    assert.equal(f.writes.length, 0);
  }
});
test('concurrent revision claim fails before any allocation period is changed', async () => {
  const f = fixture([row({})]); f.tx.employeeCostAllocationProfile.updateMany = async () => ({ count: 0 });
  await assert.rejects(api.publishCostAllocation(f.tx, actor, 'employee', payload, at, 'Concurrent allocation', 'change'), e => e.getStatus() === 409);
  assert.equal(f.writes.some(x => ['close', 'create'].includes(x[0])), false);
});
test('offboarding cancels future, ends current and advances the existing profile revision', async () => {
  assert.equal(typeof api.endCostAllocations, 'function');
  const f = fixture(); await api.endCostAllocations(f.tx, 'tenant', 'employee', at);
  const updates = f.writes.filter(x => x[0] === 'close').map(x => x[1]);
  assert.equal(updates.length, 2);
  assert.ok(updates.some(q => q.where.validFrom.gte === at && q.data.cancelledAt === at));
  assert.ok(updates.some(q => q.where.validFrom.lt === at && q.data.validTo === at));
  assert.ok(updates.every(q => q.where.tenantId === 'tenant' && q.where.employeeId === 'employee' && q.where.cancelledAt === null));
  assert.equal(f.writes.find(x => x[0] === 'profileRevision')[1].data.revision.increment, 1);
});
test('self unlinked performs no queries and self linked exposes only frozen current configuration', async () => {
  assert.equal(typeof api.CostAllocationService, 'function');
  const f = fixture([row({ validFrom: new Date('2020-01-01Z') })]), service = new api.CostAllocationService(f.prisma);
  const unlinked = await service.self({ ...actor, employeeId: null });
  assert.equal(unlinked.linked, false); assert.equal(unlinked.state, 'UNCONFIGURED'); assert.equal(unlinked.allocation, null); assert.equal(f.queries.length, 0);
  const result = await service.self(actor);
  assert.equal(result.linked, true); assert.equal(result.metadataScope, 'CONFIGURATION_SNAPSHOT'); assert.equal(result.allocation.items[0].name, 'Frozen name');
  assert.deepEqual(Object.keys(result).sort(), ['allocation', 'asOf', 'linked', 'metadataScope', 'state']);
  assert.deepEqual(Object.keys(result.allocation).sort(), ['cancelledAt', 'id', 'items', 'validFrom', 'validTo', 'versionNo']);
  assert.deepEqual(Object.keys(result.allocation.items[0]).sort(), ['basisPoints', 'code', 'costCenterId', 'name']);
  assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
  const q = f.queries.find(x => x[0] === 'current')[1];
  assert.equal(q.where.tenantId, 'tenant'); assert.equal(q.where.employeeId, 'employee'); assert.equal(q.where.cancelledAt, null);
});
test('HQ history preserves cancelled sets, current selection and unknown gaps with tenant-only same-permission access', async () => {
  const f = fixture([row({ validTo: future }), row({ id: 'cancelled', cancelledAt: start })]), service = new api.CostAllocationService(f.prisma);
  const result = await service.list(actor, 'employee', at.toISOString());
  assert.equal(result.timelineVersion, 3); assert.equal(result.state, 'CONFIGURED'); assert.equal(result.history.length, 2);
  assert.equal(result.allocation.id, 'old'); assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
  assert.equal(f.queries.find(x => x[0] === 'allocations')[1].where.tenantId, 'tenant');
  const gap = await service.list(actor, 'employee', '2098-01-01T00:00:00Z'); assert.equal(gap.state, 'UNCONFIGURED'); assert.equal(gap.allocation, null);
  const before = f.queries.length;
  await assert.rejects(service.list({ ...actor, roles: [{ dataScope: 'SELF', permissionCodes: ['organization.read'] }, { dataScope: 'TENANT', permissionCodes: ['payroll.read'] }] }, 'employee'), e => e.getStatus() === 403);
  assert.equal(f.queries.length, before);
});

test('first approved configuration creates a profile at revision zero then publishes version one', async () => {
  const f = fixture([], null);
  await api.publishCostAllocation(f.tx, actor, 'employee', { ...payload, _baseVersionId: 'none:0' }, at, 'First distribution', 'change');
  const create = f.writes.find(x => x[0] === 'create')[1].data;
  assert.equal(create.profileId, 'new-profile'); assert.equal(create.versionNo, 1); assert.equal(create.validTo, null);
  assert.deepEqual(f.writes.find(x => x[0] === 'profileUpsert')[1].where, { tenantId_employeeId: { tenantId: 'tenant', employeeId: 'employee' } });
});
test('HQ rejects invalid snapshot dates before querying and foreign employees without reading distributions', async () => {
  const f = fixture(), service = new api.CostAllocationService(f.prisma);
  await assert.rejects(service.list(actor, 'employee', '2099-02-30T00:00:00Z'), e => e.getStatus() === 400);
  assert.equal(f.queries.length, 0);
  f.tx.employee.findFirst = async q => { assert.equal(q.where.tenantId, 'tenant'); return null; };
  await assert.rejects(service.list(actor, 'foreign', at.toISOString()), e => e.getStatus() === 404);
  assert.equal(f.queries.some(x => x[0] === 'allocations'), false);
});
test('cost allocation controller exposes only HQ read and authenticated self read routes', async () => {
  const filename = path.join(build, 'people/cost-allocation.controller.js'), mod = new Module(filename);
  mod.filename = filename; mod.paths = Module._nodeModulePaths(path.dirname(filename));
  const originalRequire = mod.require.bind(mod); mod.require = id => id === './cost-allocation.service' ? api : originalRequire(id);
  mod._compile(require('typescript').transpileModule(readFileSync(new URL('../src/people/cost-allocation.controller.ts', import.meta.url), 'utf8'), { compilerOptions: { module: 1, target: 9, experimentalDecorators: true, emitDecoratorMetadata: true } }).outputText, filename);
  const Controller = mod.exports.CostAllocationController, proto = Controller.prototype;
  assert.deepEqual(Object.getOwnPropertyNames(proto).sort(), ['constructor', 'list', 'self']);
  assert.equal(Reflect.getMetadata('path', Controller), 'v1');
  assert.equal(Reflect.getMetadata('method', proto.list), 0); assert.equal(Reflect.getMetadata('method', proto.self), 0);
  assert.equal(Reflect.getMetadata('path', proto.list), 'organization/employees/:id/cost-allocations');
  assert.equal(Reflect.getMetadata('path', proto.self), 'me/cost-allocations');
  assert.deepEqual(Reflect.getMetadata('northstar:required-permissions', proto.list), ['organization.read']);
  assert.equal(Reflect.getMetadata('northstar:authenticated-only', proto.self), true);
  const calls = [], controller = new Controller({ list: (...args) => calls.push(args), self: (...args) => calls.push(args) });
  controller.list(actor, 'employee', at.toISOString()); controller.self(actor);
  assert.deepEqual(calls, [[actor, 'employee', at.toISOString()], [actor]]);
});
