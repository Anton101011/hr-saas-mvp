import test from 'node:test';
import assert from 'node:assert/strict';
import { capacityViolation, createsTimedCycle, resolveReporting, peakHeadcount } from '../src/platform/position-ledger-policy.ts';

const at = day => new Date(`2027-01-${String(day).padStart(2, '0')}T00:00:00Z`);
const capacity = (hc = 2, fte = 2000, validFrom = at(1), validTo = null) => ({ approvedHc: hc, approvedFteUnits: fte, validFrom, validTo });
const version = { active: true, allowMultipleHolders: true, validFrom: at(1), validTo: null };
const load = (from, to, hc = 1, fte = 1000) => ({ validFrom: at(from), validTo: to ? at(to) : null, hc, fteUnits: fte, holders: 1 });

test('capacity follows concurrent HC and FTE, including zero-HC secondary work', () => {
  assert.equal(capacityViolation([load(1, 5), load(5, 10)], [capacity(1, 1000)], [version], at(1), at(10)), null);
  assert.equal(capacityViolation([load(1, 10), load(3, 5, 0, 400)], [capacity(1, 1200)], [version], at(1), at(10)), 'FTE_EXCEEDED');
  assert.equal(capacityViolation([load(1, 10), load(3, 5)], [capacity(1)], [version], at(1), at(10)), 'HC_EXCEEDED');
});

test('a scheduled capacity decrease is enforced across the entire assignment period', () => {
  assert.equal(capacityViolation([load(1, null), load(2, null)], [capacity(2, 2000, at(1), at(5)), capacity(1, 1000, at(5))], [version], at(1), null), 'HC_EXCEEDED');
});

test('gaps, inactive versions and single-holder rules fail closed', () => {
  assert.equal(capacityViolation([load(1, 10)], [capacity(1, 1000, at(1), at(5))], [version], at(1), at(10)), 'CAPACITY_GAP');
  assert.equal(capacityViolation([load(1, 10)], [capacity()], [], at(1), at(10)), 'VERSION_GAP');
  assert.equal(capacityViolation([load(1, 10)], [capacity()], [{ ...version, active: false }], at(1), at(10)), 'POSITION_INACTIVE');
  assert.equal(capacityViolation([load(1, 10), load(2, 4, 0, 200)], [capacity()], [{ ...version, allowMultipleHolders: false }], at(1), at(10)), 'MULTIPLE_HOLDERS');
});

test('reporting cycles are checked only when every edge exists simultaneously', () => {
  const edges = [{ sourcePositionId: 'B', targetPositionId: 'A', validFrom: at(1), validTo: at(5) }];
  assert.equal(createsTimedCycle(edges, { sourcePositionId: 'A', targetPositionId: 'B', validFrom: at(5), validTo: null }), false);
  assert.equal(createsTimedCycle(edges, { sourcePositionId: 'A', targetPositionId: 'B', validFrom: at(4), validTo: null }), true);
});

test('a non-simultaneous multi-hop path is not a reporting cycle', () => {
  const edges = [
    { sourcePositionId: 'B', targetPositionId: 'C', validFrom: at(1), validTo: at(5) },
    { sourcePositionId: 'C', targetPositionId: 'A', validFrom: at(5), validTo: at(10) },
  ];
  assert.equal(createsTimedCycle(edges, { sourcePositionId: 'A', targetPositionId: 'B', validFrom: at(1), validTo: at(10) }), false);
});

test('personal replacements suppress only the matching reporting type', () => {
  const base = [{ type: 'SOLID', targetPositionId: 'manager' }, { type: 'DOTTED', targetPositionId: 'old-project' }];
  const override = [{ type: 'DOTTED', targetPositionId: 'new-project', mode: 'REPLACE' }];
  assert.deepEqual(resolveReporting(base, override).map(item => item.targetPositionId), ['manager', 'new-project']);
  assert.equal(resolveReporting(base, [{ ...override[0], mode: 'ADD' }]).length, 3);
});

test('budget usage counts HC units without charging zero-HC secondary assignments', () => {
  assert.equal(peakHeadcount([load(1, 5), load(5, 10), load(2, 9, 0, 200)], at(1), at(10)), 1);
  assert.equal(peakHeadcount([load(1, 10), load(2, 5)], at(1), at(10)), 2);
});
