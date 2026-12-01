import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
const build = process.env.HR_API_BUILD || path.resolve(import.meta.dirname, '../dist');
const require = createRequire(path.join(build, 'test-entry.js'));
require('reflect-metadata');
const { PeopleService } = require(path.join(build, 'people/people.service.js'));
const policy = (field, readMode = 'HIDDEN', editable = false) => ({ resource: 'employee', field, readMode, editable });
const role = (permissions, policies, scope = 'TENANT', orgUnitIds = []) => ({ code: 'role', permissionCodes: permissions, fieldPolicies: policies, dataScope: scope, orgUnitIds });
const actor = roles => ({ tenantId: 't', userId: 'hr', employeeId: null, roles });
function fixture() {
  const employee = { id: 'e', tenantId: 't', employeeNo: 'E', fullName: 'Employee', email: 'private@example.test', phone: '123456789', positionId: 'p', orgUnitId: 'org', status: 'ACTIVE' };
  const writes = [];
  const tx = {
    tenant: { findUnique: async () => ({ businessTimeZone: 'UTC' }) },
    blacklistEntry: { findFirst: async () => null },
    employee: { findFirst: async () => employee, count: async ({ where }) => where.AND[0].allowed ? 1 : 0, create: async ({ data }) => { writes.push(data); return { ...employee, ...data }; } },
    orgUnitVersion: { findMany: async () => [{ orgUnitId: 'org', active: true, validFrom: new Date('2000-01-01'), validTo: null }] },
    employmentAssignment: { findFirst: async () => ({ positionId: 'p' }), create: async () => ({ id: 'assignment' }) },
    positionReservation: { create: async () => {} }, auditLog: { create: async () => {} },
  };
  const scopes = { where: async (current, permission) => ({ allowed: current.roles.some(r => r.permissionCodes.includes(permission) && (r.dataScope === 'TENANT' || r.orgUnitIds.includes('org'))) }) };
  const ledger = { snapshot: async () => ({ id: 'p', orgUnitId: 'org', active: true, orgUnit: { active: true } }), assertAvailable: async () => {} };
  return { service: new PeopleService({ $transaction: async fn => fn(tx) }, scopes, {}, ledger, {}, {}), writes };
}
const creation = { employeeNo: 'E', fullName: 'Employee', orgUnitId: 'org', positionId: 'p', email: 'private@example.test', phone: '123456789' };
test('explicit HIDDEN and MASKED replace legacy private read and never return raw values', async () => {
  const f = fixture();
  const detail = await f.service.getEmployee(actor([role(['employees.read', 'employees.read_private'], [policy('email'), policy('phone', 'MASKED')])]), 'e');
  assert.equal('email' in detail, false);
  assert.equal(detail.phone, '***');
  assert.equal(detail.fieldAccess.email.readMode, 'HIDDEN');
  assert.equal(detail.fieldAccess.email.source, 'FIELD_POLICY');
  assert.equal(detail.fieldAccess.phone.source, 'FIELD_POLICY');
});
test('read policies cannot borrow private permission or target scope from other roles', async () => {
  const f = fixture();
  const detail = await f.service.getEmployee(actor([
    role(['employees.read'], [policy('email', 'FULL')]),
    role(['employees.read_private'], [policy('email', 'FULL')], 'SELECTED_ORGS', ['other']),
  ]), 'e');
  assert.equal('email' in detail, false);
  assert.equal(detail.fieldAccess.email.readMode, 'HIDDEN');
});
test('multi-role field authorization takes union and distinguishes missing from explicit HIDDEN', async () => {
  const f = fixture();
  const a = actor([role(['employees.read', 'employees.read_private'], [policy('email'), policy('phone', 'MASKED')]), role(['employees.read_private'], [policy('email', 'MASKED'), policy('phone', 'FULL')])]);
  const detail = await f.service.getEmployee(a, 'e');
  assert.equal(detail.email, '***@***');
  assert.equal(detail.phone, '123456789');
  const legacy = await f.service.getEmployee(actor([role(['employees.read', 'employees.read_private'], undefined)]), 'e');
  assert.equal(legacy.email, 'private@example.test');
  assert.equal(legacy.fieldAccess.email.source, 'LEGACY_PERMISSION');
});
test('self remains FULL without expanding edit permission', async () => {
  const f = fixture();
  const detail = await f.service.getEmployee({ ...actor([role(['employees.read'], [policy('email')])]), employeeId: 'e' }, 'e');
  assert.equal(detail.email, 'private@example.test');
  assert.equal(detail.fieldAccess.email.source, 'SELF');
  assert.equal(detail.fieldAccess.email.editable, false);
});
test('field edit metadata requires employees.update on the same covered role', async () => {
  const f = fixture();
  const detail = await f.service.getEmployee(actor([role(['employees.read', 'employees.update'], [policy('email', 'HIDDEN', false)]), role(['employees.read_private'], [policy('email', 'FULL', true)])]), 'e');
  assert.equal(detail.fieldAccess.email.editable, false);
});
test('creation rejects explicit noneditable fields including null before any formal writes', async () => {
  for (const email of ['private@example.test', null]) {
    const f = fixture();
    await assert.rejects(f.service.createEmployee(actor([role(['employees.create'], [policy('email', 'FULL', false), policy('phone', 'FULL', true)])]), { ...creation, email }), e => e.getStatus() === 403);
    assert.equal(f.writes.length, 0);
  }
});
test('creation cannot borrow editable or tenant scope from unrelated roles', async () => {
  const f = fixture();
  await assert.rejects(f.service.createEmployee(actor([
    role(['employees.create'], [policy('email', 'HIDDEN', false)]),
    role(['employees.read_private'], [policy('email', 'FULL', true)]),
    role(['employees.create'], [policy('email', 'FULL', true)], 'SELECTED_ORGS', ['org']),
  ]), { ...creation, phone: undefined }), e => e.getStatus() === 403);
  assert.equal(f.writes.length, 0);
});
test('authorized creation preserves contact writes and records explicit or legacy access metadata', async () => {
  for (const policies of [[policy('email', 'HIDDEN', true), policy('phone', 'HIDDEN', true)], undefined]) {
    const f = fixture();
    const result = await f.service.createEmployee(actor([role(['employees.create'], policies)]), creation);
    assert.equal(f.writes[0].email, creation.email);
    assert.equal('email' in result, false);
    assert.equal(result.fieldAccess.email.readMode, 'HIDDEN');
    assert.equal(result.fieldAccess.email.writeSource, policies ? 'FIELD_POLICY' : 'LEGACY_PERMISSION');
  }
});
