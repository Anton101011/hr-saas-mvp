import test from 'node:test';
import assert from 'node:assert/strict';
import { isEffectiveAt, rolesForPermission, eligibleApprovers, peakOccupants, organizationScopeAllows, mappingAllowsAssignment } from '../src/platform/authorization-policy.ts';

test('an unrelated tenant-wide role cannot widen employee-read scope', () => {
  const roles = [
    { code: 'employee', dataScope: 'SELF', permissionCodes: ['employees.read'] },
    { code: 'payroll_admin', dataScope: 'TENANT', permissionCodes: ['payroll.import'] },
  ];
  assert.deepEqual(rolesForPermission(roles, 'employees.read').map(role => role.dataScope), ['SELF']);
  assert.deepEqual(rolesForPermission(roles, 'blacklist.read'), []);
});

test('effective periods include the start and exclude the exact expiry', () => {
  const start = new Date('2026-10-27T00:00:00Z');
  const end = new Date('2026-11-01T00:00:00Z');
  assert.equal(isEffectiveAt(start, end, start), true);
  assert.equal(isEffectiveAt(start, end, end), false);
  assert.equal(isEffectiveAt(start, null, new Date('2030-01-01T00:00:00Z')), true);
  assert.equal(isEffectiveAt(start, end, new Date('2026-10-26T23:59:59Z')), false);
});

test('requester is excluded from fixed and role-derived approval candidates', () => {
  assert.deepEqual(eligibleApprovers(['requester'], 'requester'), []);
  assert.deepEqual(eligibleApprovers(['requester', 'manager', 'manager'], 'requester'), ['manager']);
});

test('a beneficiary cannot approve through a different initiating HR user', () => {
  assert.deepEqual(eligibleApprovers(['hr-requester', 'beneficiary', 'director'], 'hr-requester', ['beneficiary']), ['director']);
});

test('position capacity counts simultaneous occupancy, not all disjoint assignments', () => {
  const date = day => new Date(`2026-11-${String(day).padStart(2, '0')}T00:00:00Z`);
  const assignments = [{ validFrom: date(1), validTo: date(5) }, { validFrom: date(5), validTo: date(10) }];
  assert.equal(peakOccupants(assignments, date(1), date(10)), 1);
  assert.equal(peakOccupants([...assignments, { validFrom: date(3), validTo: null }], date(1), null), 2);
  assert.equal(peakOccupants(assignments, date(10), null), 0);
});

test('role-based approval follows the business organization rather than role name alone', () => {
  assert.equal(organizationScopeAllows('ORG_SUBTREE', ['bu-a'], 'dept-a', ['dept-a', 'bu-a', 'company']), true);
  assert.equal(organizationScopeAllows('ORG_SUBTREE', ['bu-b'], 'dept-a', ['dept-a', 'bu-a', 'company']), false);
  assert.equal(organizationScopeAllows('SELECTED_ORGS', ['bu-a'], 'dept-a', ['dept-a', 'bu-a']), false);
  assert.equal(organizationScopeAllows('SELF', [], 'dept-a', ['dept-a']), false);
});

test('secondary assignments only inherit explicitly allowed position templates', () => {
  assert.equal(mappingAllowsAssignment(['PRIMARY'], 'PRIMARY'), true);
  assert.equal(mappingAllowsAssignment(['PRIMARY'], 'SECONDARY'), false);
  assert.equal(mappingAllowsAssignment(['PRIMARY', 'SECONDARY'], 'SECONDARY'), true);
});
