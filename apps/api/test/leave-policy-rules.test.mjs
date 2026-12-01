import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';

const build = process.env.HR_API_BUILD || path.resolve(import.meta.dirname, '../dist');
const require = createRequire(path.join(build, 'test-entry.js'));
require('reflect-metadata');
const { resolveLeavePolicy, countWorkingDays, countLeaveUnits, countRequestedLeaveUnits } = require(path.join(build, 'attendance/leave-policy-rules.js'));

test('policy resolution uses position then org unit then tenant default', () => {
  const policy = (scopeType, scopeId, id) => ({ id, scopeType, scopeId, status: 'PUBLISHED', effectiveFrom: '2026-01-01', effectiveTo: null });
  const rows = [policy('TENANT', null, 'tenant'), policy('ORG_UNIT', 'org-a', 'org'), policy('POSITION', 'position-a', 'position')];
  assert.equal(resolveLeavePolicy(rows, { orgUnitId: 'org-a', positionId: 'position-a', date: '2026-11-29' }).id, 'position');
  assert.equal(resolveLeavePolicy(rows.slice(0, 2), { orgUnitId: 'org-a', positionId: 'position-a', date: '2026-11-29' }).id, 'org');
  assert.equal(resolveLeavePolicy(rows.slice(0, 1), { orgUnitId: 'org-a', positionId: 'position-a', date: '2026-11-29' }).id, 'tenant');
});

test('policy resolution rejects equally specific active overlaps and does not select future versions', () => {
  const base = { scopeType: 'ORG_UNIT', scopeId: 'org-a', status: 'PUBLISHED', effectiveFrom: '2026-01-01', effectiveTo: null };
  assert.throws(() => resolveLeavePolicy([{ ...base, id: 'a' }, { ...base, id: 'b' }], { orgUnitId: 'org-a', positionId: null, date: '2026-11-29' }), error => error.getStatus?.() === 409);
  assert.throws(() => resolveLeavePolicy([{ ...base, id: 'future', effectiveFrom: '2027-01-01' }], { orgUnitId: 'org-a', positionId: null, date: '2026-11-29' }), error => error.getStatus?.() === 400);
});

test('working-day calculation excludes non-workdays and administrator-maintained holidays', () => {
  assert.equal(countWorkingDays('2026-11-27', '2026-12-02', { workWeekDays: [1, 2, 3, 4, 5], holidays: ['2026-11-30'] }), 3);
  assert.throws(() => countWorkingDays('2026-12-02', '2026-12-01', { workWeekDays: [1, 2, 3, 4, 5], holidays: [] }), error => error.getStatus?.() === 400);
  assert.throws(() => countWorkingDays('2026-02-30', '2026-03-01', { workWeekDays: [1, 2, 3, 4, 5], holidays: [] }), error => error.getStatus?.() === 400);
});

test('leave units follow the policy and the calendar work duration', () => {
  const calendar = { workWeekDays: [1, 2, 3, 4, 5], holidays: ['2026-11-30'], dayStart: '09:00', dayEnd: '18:00', breakStart: '12:00', breakEnd: '13:00' };
  assert.equal(countLeaveUnits('2026-11-27', '2026-12-02', { ...calendar, unit: 'WORKDAY' }), 3);
  assert.equal(countLeaveUnits('2026-11-27', '2026-12-02', { ...calendar, unit: 'HALF_DAY' }), 6);
  assert.equal(countLeaveUnits('2026-11-27', '2026-12-02', { ...calendar, unit: 'HOUR' }), 24);
});

test('hourly leave only counts scheduled work time in the calendar time zone', () => {
  const policy = { unit: 'HOUR', workWeekDays: [1, 2, 3, 4, 5], holidays: [], dayStart: '09:00', dayEnd: '18:00', breakStart: '12:00', breakEnd: '13:00' };
  assert.equal(countRequestedLeaveUnits(new Date('2026-12-01T12:00:00Z'), new Date('2026-12-01T15:00:00Z'), '2026-12-01', '2026-12-01', 'America/Sao_Paulo', policy), 3);
  assert.equal(countRequestedLeaveUnits(new Date('2026-12-01T15:00:00Z'), new Date('2026-12-01T16:00:00Z'), '2026-12-01', '2026-12-01', 'America/Sao_Paulo', policy), 0);
  assert.equal(countRequestedLeaveUnits(new Date('2026-12-05T12:00:00Z'), new Date('2026-12-05T15:00:00Z'), '2026-12-05', '2026-12-05', 'America/Sao_Paulo', policy), 0);
  const halfDay = new Date('2026-12-01T12:00:00Z'), finish = new Date('2026-12-01T17:00:00Z');
  assert.equal(countRequestedLeaveUnits(halfDay, finish, '2026-12-01', '2026-12-01', 'America/Sao_Paulo', { ...policy, unit: 'WORKDAY' }), 0.5);
  assert.equal(countRequestedLeaveUnits(halfDay, finish, '2026-12-01', '2026-12-01', 'America/Sao_Paulo', { ...policy, unit: 'HALF_DAY' }), 1);
});
