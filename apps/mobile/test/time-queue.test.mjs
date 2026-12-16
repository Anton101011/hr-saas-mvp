import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire, Module } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
const require = createRequire(import.meta.url);
const ts = require('../../../node_modules/typescript');
const filename = path.resolve(import.meta.dirname, '../src/time-queue.ts');
const mod = new Module(filename); mod.filename = filename; mod.paths = Module._nodeModulePaths(path.dirname(filename));
mod._compile(ts.transpileModule(readFileSync(filename, 'utf8'), { compilerOptions: { module: 1, target: 9 } }).outputText, filename);
const Q = mod.exports;
const mark = (key, at) => ({ idempotencyKey: key, markedAt: at, source: 'MOBILE', latitude: -23.55, longitude: -46.63 });

test('device timestamps carry an explicit offset accepted by the API', () => {
  const value = Q.deviceTimestamp(new Date('2026-12-15T11:00:00Z'));
  assert.match(value, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/);
  assert.equal(new Date(value).toISOString(), '2026-12-15T11:00:00.000Z');
});

test('queue survives corrupt storage, dedupes by key and drops marks older than 7 days', () => {
  assert.deepEqual(Q.parseQueue('not json'), []);
  assert.deepEqual(Q.parseQueue('[{"foo":1}]'), []);
  const now = new Date('2026-12-15T12:00:00Z');
  let queue = Q.enqueue([], mark('a', '2026-12-15T08:00:00-03:00'), now);
  queue = Q.enqueue(queue, mark('a', '2026-12-15T08:00:00-03:00'), now);
  assert.equal(queue.length, 1);
  assert.equal(queue[0].offline, true); assert.equal(queue[0].attempts, 0);
  const stale = Q.enqueue([{ ...mark('old', '2026-12-01T08:00:00-03:00'), offline: true, queuedAt: '2026-12-01T11:00:00Z', attempts: 0 }], mark('b', '2026-12-15T09:00:00-03:00'), now);
  assert.deepEqual(stale.map(item => item.idempotencyKey), ['b']);
});

test('sync results remove accepted marks, surface rejected ones and keep unanswered ones', () => {
  const now = new Date('2026-12-15T12:00:00Z');
  let queue = Q.enqueue([], mark('ok', '2026-12-15T08:00:00-03:00'), now);
  queue = Q.enqueue(queue, mark('bad', '2026-12-15T08:01:00-03:00'), now);
  queue = Q.enqueue(queue, mark('later', '2026-12-15T08:02:00-03:00'), now);
  const result = Q.applySyncResult(queue, { accepted: 1, rejected: 1, results: [{ idempotencyKey: 'OK', ok: true }, { idempotencyKey: 'bad', ok: false, error: 'Offline marking is disabled' }] });
  assert.equal(result.accepted, 1);
  assert.deepEqual(result.queue.map(item => item.idempotencyKey), ['later']);
  assert.equal(result.rejected[0].lastError, 'Offline marking is disabled');
  assert.equal(result.rejected[0].attempts, 1);
});

test('load and save go through the injected storage', async () => {
  let stored = null;
  const storage = { read: async () => stored, write: async value => { stored = value; } };
  assert.deepEqual(await Q.loadQueue(storage), []);
  await Q.saveQueue(storage, Q.enqueue([], mark('x', '2026-12-15T08:00:00-03:00'), new Date('2026-12-15T12:00:00Z')));
  assert.equal((await Q.loadQueue(storage))[0].idempotencyKey, 'x');
});
