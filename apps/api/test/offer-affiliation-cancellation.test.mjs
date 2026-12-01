import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire, Module } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
const build = process.env.HR_API_BUILD || path.resolve(import.meta.dirname, '../dist');
const require = createRequire(path.join(build, 'test-loader.js'));
require('reflect-metadata');
function sourceModule(relative, overrides = {}) {
  const filename = path.join(build, relative.replace(/\.ts$/, '.js')), mod = new Module(filename);
  mod.filename = filename; mod.paths = Module._nodeModulePaths(path.dirname(filename));
  const original = mod.require.bind(mod); mod.require = id => overrides[id] ?? original(id);
  mod._compile(require('typescript').transpileModule(readFileSync(new URL(`../src/${relative}`, import.meta.url), 'utf8'), { compilerOptions: { module: 1, target: 9, experimentalDecorators: true, emitDecoratorMetadata: true } }).outputText, filename);
  return mod.exports;
}
const affiliations = sourceModule('platform/employee-affiliations.ts');
const { HeadcountService } = sourceModule('headcount/headcount.service.ts', { '../platform/employee-affiliations': affiliations });
const actor = { tenantId: 'tenant', userId: 'hr', roles: [], permissionCodes: [] };
function fixture(available = true) {
  const writes = [], save = kind => async q => { writes.push([kind, q]); return { count: 1, id: kind, ...q.data }; };
  const offer = { id: 'offer', status: 'ACCEPTED', employeeId: 'employee', candidateId: 'candidate', hcRequestId: 'hc', version: 1, plannedHireDate: new Date('2026-01-01Z'), employmentType: 'FULL_TIME', workLocation: 'Office', workloadFte: 1, sentAt: null, acceptedAt: null, candidate: { id: 'candidate', fullName: 'Candidate' }, hcRequest: {} };
  const tx = {
    offer: { findFirst: async () => offer, updateMany: async () => ({ count: 1 }), update: async q => ({ ...offer, ...await save('offer')(q), version: 2 }) },
    employee: { findFirst: async q => { assert.deepEqual(q.where, { tenantId: 'tenant', id: 'employee', status: 'PRE_ONBOARDING' }); return available ? { id: 'employee', userId: 'subject' } : null; }, update: save('employee') },
    employmentAssignment: { findMany: async () => [{ id: 'assignment' }], updateMany: save('assignment') },
    assignmentReportingOverride: { updateMany: save('reporting') }, positionReservation: { updateMany: save('reservation') },
    virtualOrgMembership: { updateMany: save('membership') },
    employeeCostAllocation: { updateMany: save('cost') }, employeeCostAllocationProfile: { updateMany: save('revision') },
    user: { updateMany: save('user') }, candidate: { update: save('candidate') }, auditLog: { create: save('audit') },
  };
  const prisma = { $transaction: async (fn, options) => { assert.equal(options.isolationLevel, 'Serializable'); return fn(tx); } };
  return { writes, service: new HeadcountService(prisma, {}, {}, {}, {}) };
}
test('accepted Offer cancellation closes current and cancels future employee affiliations before cancellation in the same transaction', async () => {
  const f = fixture(); await f.service.updateOfferStatus(actor, 'offer', { status: 'CANCELLED', reason: 'Candidate withdrew before arrival' });
  for (const kind of ['membership', 'cost']) {
    const updates = f.writes.filter(([name]) => name === kind).map(([, q]) => q);
    assert.equal(updates.length, 2, `${kind} current and future cleanup`);
    assert.ok(updates.every(q => q.where.tenantId === 'tenant' && q.where.employeeId === 'employee' && q.where.cancelledAt === null));
    const cancel = updates.find(q => q.data.cancelledAt), end = updates.find(q => q.data.validTo);
    assert.equal(cancel.where.validFrom.gte, cancel.data.cancelledAt);
    assert.equal(end.where.validFrom.lt, end.data.validTo);
    assert.equal(cancel.data.cancelledAt, end.data.validTo);
    assert.deepEqual(end.where.OR, [{ validTo: null }, { validTo: { gt: end.data.validTo } }]);
    assert.ok(f.writes.findIndex(([name]) => name === kind) < f.writes.findIndex(([name]) => name === 'employee'));
  }
  const revision = f.writes.find(([name]) => name === 'revision')[1];
  assert.deepEqual(revision.where, { tenantId: 'tenant', employeeId: 'employee' }); assert.deepEqual(revision.data, { revision: { increment: 1 } });
  assert.equal(f.writes.find(([name]) => name === 'employee')[1].data.status, 'CANCELLED');
  assert.equal(f.writes.find(([name]) => name === 'reservation')[1].data.status, 'RELEASED');
  assert.equal(f.writes.find(([name]) => name === 'user')[1].data.status, 'DISABLED');
});
test('accepted Offer for an already-arrived employee still rejects cancellation before affiliation or other writes', async () => {
  const f = fixture(false);
  await assert.rejects(f.service.updateOfferStatus(actor, 'offer', { status: 'CANCELLED', reason: 'Too late to cancel' }), e => e.getStatus() === 409);
  assert.equal(f.writes.length, 0);
});
