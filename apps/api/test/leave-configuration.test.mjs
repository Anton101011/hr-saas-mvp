import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';

const build = process.env.HR_API_BUILD || path.resolve(import.meta.dirname, '../dist');
const require = createRequire(path.join(build, 'test-entry.js'));
require('reflect-metadata');
const { LeaveConfigurationService } = require(path.join(build, 'attendance/leave-configuration.service.js'));

const actor = { tenantId: 'tenant-a', userId: 'admin-a', roles: [{ dataScope: 'TENANT', permissionCodes: ['organization.update'] }] };
const calendarInput = { code: 'BR-SP', name: 'São Paulo', effectiveFrom: '2026-01-01', timeZone: 'America/Sao_Paulo', workWeekDays: [1, 2, 3, 4, 5], dayStart: '09:00', dayEnd: '18:00', breakStart: '12:00', breakEnd: '13:00', holidays: [{ date: '2026-11-20', name: 'Consciência Negra' }] };
const policyInput = { leaveTypeId: 'leave-type-a', calendarVersionId: 'calendar-version-a', scopeType: 'ORG_UNIT', orgUnitId: 'org-a', effectiveFrom: '2026-01-01', unit: 'WORKDAY', minimumNoticeMinutes: 60, maximumConsecutiveUnits: 20, allowOverlap: false, requireSufficientBalance: true };

function fixture() {
  const writes = [], calls = [];
  const tx = {
    workCalendar: { create: async query => { writes.push(['calendar', query]); return { id: 'calendar-a', ...query.data }; }, findFirst: async query => { calls.push(['calendar', query]); return { id: 'calendar-a' }; } },
    workCalendarVersion: { create: async query => { writes.push(['version', query]); return { id: 'version-a', version: 1, revision: 1, status: 'DRAFT', ...query.data }; }, findFirst: async query => { calls.push(['version', query]); return query.where.id === 'calendar-version-a' ? { id: 'calendar-version-a', effectiveFrom: new Date('2020-01-01T00:00:00Z'), effectiveTo: null } : { id: 'version-a', tenantId: actor.tenantId, calendarId: 'calendar-a', version: 1, revision: 1, status: 'DRAFT', effectiveFrom: new Date('2026-01-01T00:00:00Z'), effectiveTo: null }; }, findFirstOrThrow: async () => ({ id: 'version-a', status: 'PUBLISHED' }), findMany: async query => { calls.push(['published', query]); return []; }, updateMany: async query => { writes.push(['publish', query]); return { count: 1 }; } },
    workCalendarHoliday: { createMany: async query => writes.push(['holidays', query]), deleteMany: async query => writes.push(['holidayDelete', query]) },
    leaveType: { findFirst: async query => { calls.push(['type', query]); return { id: 'leave-type-a' }; } },
    orgUnit: { findFirst: async query => { calls.push(['org', query]); return { id: 'org-a' }; } },
    position: { findFirst: async query => { calls.push(['position', query]); return { id: 'position-a' }; } },
    leavePolicyVersion: { create: async query => { writes.push(['policy', query]); return { id: 'policy-a', version: 1, revision: 1, status: 'DRAFT', ...query.data }; }, findMany: async query => { calls.push(['policies', query]); return []; }, findFirst: async query => { calls.push(['policyDraft', query]); return { id: 'policy-a', tenantId: actor.tenantId, leaveTypeId: 'leave-type-a', revision: 1, version: 1, status: 'DRAFT', scopeType: 'ORG_UNIT', orgUnitId: 'org-a', positionId: null, effectiveFrom: new Date('2026-01-01T00:00:00Z'), effectiveTo: null, calendarVersionId: 'calendar-version-a', unit: 'WORKDAY', minimumNoticeMinutes: 0, maximumConsecutiveUnits: null, allowOverlap: false, requireSufficientBalance: false }; }, updateMany: async query => { writes.push(['policyPublish', query]); return { count: 1 }; }, findFirstOrThrow: async () => ({ id: 'policy-a', status: 'PUBLISHED' }) },
    auditLog: { create: async query => writes.push(['audit', query]) },
  };
  const prisma = { $transaction: async (fn, options) => { calls.push(['transaction', options]); return fn(tx); } };
  return { writes, calls, tx, service: new LeaveConfigurationService(prisma) };
}

test('calendar creation validates schedule, binds tenant, and creates an auditable draft version', async () => {
  const f = fixture(), result = await f.service.createCalendar(actor, calendarInput);
  assert.equal(result.id, 'calendar-a');
  assert.equal(f.writes.find(([kind]) => kind === 'calendar')[1].data.tenantId, 'tenant-a');
  const version = f.writes.find(([kind]) => kind === 'version')[1].data;
  assert.equal(version.status, 'DRAFT');
  assert.deepEqual(version.workWeekDays, [1, 2, 3, 4, 5]);
  assert.equal(f.writes.find(([kind]) => kind === 'holidays')[1].data[0].date.toISOString().slice(0, 10), '2026-11-20');
  assert.equal(f.writes.find(([kind]) => kind === 'audit')[1].data.action, 'attendance.calendar.create');
});

test('calendar creation rejects invalid workdays and invalid IANA zones before writes', async () => {
  for (const input of [{ ...calendarInput, workWeekDays: [1, 1] }, { ...calendarInput, timeZone: 'Invalid/Zone' }, { ...calendarInput, breakStart: '08:00' }]) {
    const f = fixture();
    await assert.rejects(f.service.createCalendar(actor, input), error => error.getStatus?.() === 400);
    assert.equal(f.writes.length, 0);
  }
});

test('calendar publishing checks tenant ownership, optimistic revision, and effective date conflicts', async () => {
  const f = fixture();
  await f.service.publishCalendarVersion(actor, 'calendar-a', 'version-a', 1);
  assert.deepEqual(f.calls.find(([kind]) => kind === 'version')[1].where, { tenantId: 'tenant-a', calendarId: 'calendar-a', id: 'version-a', revision: 1, status: 'DRAFT' });
  assert.equal(f.writes.find(([kind]) => kind === 'publish')[1].data.status, 'PUBLISHED');
  f.tx.workCalendarVersion.findMany = async () => [{ id: 'published', effectiveFrom: new Date('2026-01-01T00:00:00Z'), effectiveTo: null }];
  await assert.rejects(f.service.publishCalendarVersion(actor, 'calendar-a', 'version-a', 1), error => error.getStatus?.() === 409);
});

test('calendar publication preview reports conflicts and prior versions it will close', async () => {
  const f = fixture();
  f.tx.workCalendarVersion.findMany = async () => [{ id: 'old-version', revision: 3, effectiveFrom: new Date('2025-01-01T00:00:00Z'), effectiveTo: null }];
  const preview = await f.service.previewCalendarVersion(actor, 'calendar-a', 'version-a', 1);
  assert.equal(preview.canPublish, true);
  assert.deepEqual(preview.conflicts, []);
  assert.equal(preview.willEndVersions[0].id, 'old-version');
  f.tx.workCalendarVersion.findMany = async () => [{ id: 'overlap', revision: 2, effectiveFrom: new Date('2027-01-01T00:00:00Z'), effectiveTo: null }];
  const conflict = await f.service.previewCalendarVersion(actor, 'calendar-a', 'version-a', 1);
  assert.equal(conflict.canPublish, false);
  assert.equal(conflict.conflicts.length, 1);
});

test('new calendar versions can be drafted and publication closes the preceding open version', async () => {
  const f = fixture();
  const version = await f.service.createCalendarVersion(actor, 'calendar-a', { ...calendarInput, effectiveFrom: '2027-01-01' });
  assert.equal(version.version, 1);
  f.tx.workCalendarVersion.findFirst = async () => ({ id: 'version-a', tenantId: actor.tenantId, calendarId: 'calendar-a', version: 2, revision: 1, status: 'DRAFT', effectiveFrom: new Date('2027-01-01T00:00:00Z'), effectiveTo: null });
  f.tx.workCalendarVersion.findMany = async () => [{ id: 'old-version', revision: 2, effectiveFrom: new Date('2026-01-01T00:00:00Z'), effectiveTo: null }];
  await f.service.publishCalendarVersion(actor, 'calendar-a', 'version-a', 1);
  const published = f.writes.filter(([kind]) => kind === 'publish');
  assert.equal(published[0][1].where.id, 'old-version');
  assert.equal(published[0][1].data.effectiveTo.toISOString().slice(0, 10), '2026-12-31');
  assert.equal(published[1][1].where.id, 'version-a');
});

test('calendar draft edits atomically replace holidays and require the expected revision', async () => {
  const f = fixture();
  const { code, name, ...input } = calendarInput;
  await f.service.updateCalendarVersionDraft(actor, 'calendar-a', 'version-a', 1, input);
  const update = f.writes.find(([kind]) => kind === 'publish')[1];
  assert.deepEqual(update.where, { tenantId: 'tenant-a', calendarId: 'calendar-a', id: 'version-a', revision: 1, status: 'DRAFT' });
  assert.equal(update.data.revision.increment, 1);
  assert.deepEqual(f.writes.find(([kind]) => kind === 'holidayDelete')[1].where, { tenantId: 'tenant-a', calendarVersionId: 'version-a' });
  assert.equal(f.writes.find(([kind]) => kind === 'holidays')[1].data.length, 1);
  f.tx.workCalendarVersion.findFirst = async () => null;
  await assert.rejects(f.service.updateCalendarVersionDraft(actor, 'calendar-a', 'version-a', 1, input), error => error.getStatus?.() === 409);
});

test('leave policy drafts bind a published calendar and a tenant-valid scope', async () => {
  const f = fixture();
  const result = await f.service.createLeavePolicyDraft(actor, policyInput);
  assert.equal(result.status, 'DRAFT');
  const data = f.writes.find(([kind]) => kind === 'policy')[1].data;
  assert.equal(data.tenantId, 'tenant-a');
  assert.equal(data.scopeType, 'ORG_UNIT');
  assert.equal(data.orgUnitId, 'org-a');
  assert.equal(data.positionId, null);
  assert.equal(data.calendarVersionId, 'calendar-version-a');
  assert.equal(data.unit, 'WORKDAY');
  assert.equal(data.version, 1);
});

test('leave policy scope shape and referenced tenant records are validated before writes', async () => {
  const f = fixture();
  await assert.rejects(f.service.createLeavePolicyDraft(actor, { ...policyInput, scopeType: 'TENANT', orgUnitId: 'org-a' }), error => error.getStatus?.() === 400);
  f.tx.leaveType.findFirst = async () => null;
  await assert.rejects(f.service.createLeavePolicyDraft(actor, policyInput), error => error.getStatus?.() === 400);
  assert.equal(f.writes.some(([kind]) => kind === 'policy'), false);
});

test('leave policy dates must stay inside the referenced calendar version', async () => {
  const f = fixture();
  f.tx.workCalendarVersion.findFirst = async () => ({ id: 'calendar-version-a', effectiveFrom: new Date('2020-01-01T00:00:00Z'), effectiveTo: new Date('2026-12-31T00:00:00Z') });
  await assert.rejects(f.service.createLeavePolicyDraft(actor, { ...policyInput, effectiveFrom: '2027-01-01' }), error => error.getStatus?.() === 400);
  assert.equal(f.writes.some(([kind]) => kind === 'policy'), false);
});

test('leave policy drafts are edited with revision checks and can change scope without stale scope ids', async () => {
  const f = fixture();
  await f.service.updateLeavePolicyDraft(actor, 'policy-a', 1, { scopeType: 'POSITION', positionId: 'position-a', unit: 'HOUR' });
  const update = f.writes.find(([kind]) => kind === 'policyPublish')[1];
  assert.deepEqual(update.where, { tenantId: 'tenant-a', id: 'policy-a', revision: 1, status: 'DRAFT' });
  assert.equal(update.data.orgUnitId, null);
  assert.equal(update.data.positionId, 'position-a');
  assert.equal(update.data.unit, 'HOUR');
  assert.equal(update.data.revision.increment, 1);
  f.tx.leavePolicyVersion.findFirst = async () => null;
  await assert.rejects(f.service.updateLeavePolicyDraft(actor, 'policy-a', 1, { unit: 'WORKDAY' }), error => error.getStatus?.() === 409);
});

test('leave policy publish rejects same-scope effective-date conflicts and stale drafts', async () => {
  const f = fixture();
  f.tx.leavePolicyVersion.findMany = async () => [{ id: 'other-policy', version: 1, revision: 1, effectiveFrom: new Date('2026-01-01T00:00:00Z'), effectiveTo: null }];
  await assert.rejects(f.service.publishLeavePolicy(actor, 'policy-a', 1), error => error.getStatus?.() === 409);
  assert.equal(f.writes.some(([kind]) => kind === 'policyPublish'), false);
  f.tx.leavePolicyVersion.findMany = async () => [];
  await f.service.publishLeavePolicy(actor, 'policy-a', 1);
  assert.equal(f.writes.find(([kind]) => kind === 'policyPublish')[1].data.status, 'PUBLISHED');
});

test('policy preview shows the prior open version that publication will close', async () => {
  const f = fixture();
  f.tx.leavePolicyVersion.findMany = async () => [{ id: 'old-policy', version: 1, revision: 2, effectiveFrom: new Date('2025-01-01T00:00:00Z'), effectiveTo: null }];
  const preview = await f.service.previewLeavePolicy(actor, 'policy-a', 1);
  assert.equal(preview.canPublish, true);
  assert.deepEqual(preview.conflicts, []);
  assert.equal(preview.willEndPolicies[0].id, 'old-policy');
  await f.service.publishLeavePolicy(actor, 'policy-a', 1);
  const updates = f.writes.filter(([kind]) => kind === 'policyPublish');
  assert.equal(updates[0][1].where.id, 'old-policy');
  assert.equal(updates[0][1].data.effectiveTo.toISOString().slice(0, 10), '2025-12-31');
});
