import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire, Module } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const build = process.env.HR_API_BUILD || path.resolve(import.meta.dirname, '../dist');
const require = createRequire(path.join(build, 'training-tests.js'));
require('reflect-metadata');
function load(relative) {
  const source = new URL(`../src/${relative}.ts`, import.meta.url), filename = path.join(build, `${relative}.js`);
  const mod = new Module(filename); mod.filename = filename; mod.paths = Module._nodeModulePaths(path.dirname(filename));
  mod._compile(require('typescript').transpileModule(readFileSync(source, 'utf8'), { compilerOptions: { module: 1, target: 9, experimentalDecorators: true, emitDecoratorMetadata: true } }).outputText, filename);
  return mod.exports;
}
const { TrainingService } = load('learning/training.service');
const tenantId = 'tenant', employeeId = 'employee', userId = 'user';
const self = { tenantId, userId, employeeId, permissionCodes: ['training.enroll_self', 'training.feedback_self'], roles: [] };
const manager = { tenantId, userId: 'hr', employeeId: null, permissionCodes: ['training.attendance_manage'], roles: [{ dataScope: 'TENANT', orgUnitIds: [], permissionCodes: ['training.attendance_manage'] }] };

test('self enrollment binds the signed-in user and claims a seat inside one serializable transaction', async () => {
  const calls = [], session = { id: 'session', status: 'SCHEDULED', startsAt: new Date('2099-01-01Z'), course: { status: 'PUBLISHED' }, capacity: 2 };
  const tx = {
    employee: { findFirst: async q => { calls.push(['employee', q]); return { id: employeeId }; } },
    trainingSession: { findFirst: async q => { calls.push(['session', q]); return session; } },
    trainingParticipation: { findFirst: async () => null, count: async q => { calls.push(['count', q]); return 1; }, create: async q => { calls.push(['create', q]); return { id: 'participation', status: 'ENROLLED', version: 1 }; } },
    auditLog: { create: async q => calls.push(['audit', q]) },
  };
  let options;
  const service = new TrainingService({ $transaction: async (fn, opts) => { options = opts; return fn(tx); } });
  await service.enroll(self, 'session');
  assert.equal(calls.find(([key]) => key === 'employee')[1].where.userId, userId);
  assert.equal(calls.find(([key]) => key === 'create')[1].data.employeeId, employeeId);
  assert.equal(calls.find(([key]) => key === 'count')[1].where.sessionId, 'session');
  assert.equal(options.isolationLevel, 'Serializable');
});

test('full training session refuses enrollment without creating participation', async () => {
  let created = false;
  const tx = { employee: { findFirst: async () => ({ id: employeeId }) }, trainingSession: { findFirst: async () => ({ id: 'session', status: 'SCHEDULED', startsAt: new Date('2099-01-01Z'), course: { status: 'PUBLISHED' }, capacity: 1 }) }, trainingParticipation: { findFirst: async () => null, count: async () => 1, create: async () => { created = true; } } };
  const service = new TrainingService({ $transaction: async fn => fn(tx) });
  await assert.rejects(service.enroll(self, 'session'), error => error.getStatus?.() === 409);
  assert.equal(created, false);
});

test('stale attendance version is a conflict and does not create a completion record', async () => {
  let recorded = false;
  const tx = { trainingParticipation: { findFirst: async () => ({ id: 'participation', status: 'ENROLLED', version: 1, session: { status: 'COMPLETED' } }), updateMany: async () => ({ count: 0 }) }, auditLog: { create: async () => { recorded = true; } } };
  const service = new TrainingService({ $transaction: async fn => fn(tx) });
  await assert.rejects(service.recordAttendance(manager, 'participation', { expectedVersion: 2, status: 'ATTENDED' }), error => error.getStatus?.() === 409);
  assert.equal(recorded, false);
});

test('training feedback is tied to the authenticated employee attendance record', async () => {
  const calls = [], tx = {
    employee: { findFirst: async q => { calls.push(['employee', q]); return { id: employeeId }; } },
    trainingParticipation: { findFirst: async q => { calls.push(['participation', q]); return { id: 'participation' }; } },
    trainingFeedback: { create: async q => { calls.push(['feedback', q]); return { id: 'feedback', rating: 4, submittedAt: new Date('2026-11-28Z') }; } },
    auditLog: { create: async q => calls.push(['audit', q]) },
  };
  const service = new TrainingService({ $transaction: async fn => fn(tx) });
  const result = await service.submitFeedback(self, 'session', { rating: 4, comments: 'Useful' });
  assert.equal(calls.find(([key]) => key === 'participation')[1].where.employeeId, employeeId);
  assert.equal(calls.find(([key]) => key === 'feedback')[1].data.employeeId, employeeId);
  assert.equal(calls.find(([key]) => key === 'feedback')[1].data.rating, 4);
  assert.equal(result.id, 'feedback');
});
