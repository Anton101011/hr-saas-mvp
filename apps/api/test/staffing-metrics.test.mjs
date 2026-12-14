import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const ts = require('typescript');
require('reflect-metadata');
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, experimentalDecorators: true } }).outputText, filename);
const { staffingMetrics } = require('../src/platform/organization-temporal-policy.ts');
const { OrganizationSnapshotService } = require('../src/platform/organization-snapshot.service.ts');
const at = new Date('2026-10-29T00:00:00Z');
const period = { validFrom: new Date('2026-01-01Z'), validTo: null };
function fixture({ capacity = { approvedHc: 1, approvedFte: 1 }, pending = false } = {}) {
 const orgs = [{ ...period, orgUnitId: 'o', orgUnit: { code: 'O' }, name: 'Org', parentOrgUnitId: null, active: true }];
 const versions = ['p', 'unknown', 'zero'].map(positionId => ({ ...period, positionId, orgUnitId: 'o', position: { code: positionId }, active: true, gradeId: 'g', grade: { id: 'g', code: 'G1', name: '一级' } }));
 const assignments = [{ ...period, employeeId: 'a', positionId: 'p', kind: 'PRIMARY', hcUnits: 1, workloadFte: 0.5 }, { ...period, employeeId: 'b', positionId: 'p', kind: 'SECONDARY', hcUnits: 0, workloadFte: 0.5 }, { ...period, employeeId: 'incoming', positionId: 'p', kind: 'PRIMARY', hcUnits: 1, workloadFte: 1 }];
 const tables = { orgUnitVersion: orgs, positionVersion: versions, positionCapacity: [{ ...period, positionId: 'p', ...capacity }, { ...period, positionId: 'zero', approvedHc: 0, approvedFte: 0 }], employmentAssignment: assignments, employeeStatusPeriod: [{ ...period, employeeId: 'a', status: 'SUSPENDED' }, { ...period, employeeId: 'b', status: 'ACTIVE' }, { ...period, employeeId: 'incoming', status: 'PRE_ONBOARDING' }], positionReservation: pending ? [{ positionId: 'p', reservedHc: 1, reservedFte: 1 }] : [], orgLeadershipBinding: [], costCenter: [], organizationEvent: pending ? [{ type: 'HC_REQUEST_STATE', resourceId: 'r', payload: { status: 'PENDING', positionId: 'p', requestedCount: 1, neededBy: '2026-12-01' } }] : [], positionJDAssignment: [], positionReportingRelation: [], organizationMigrationIssue: [], orgCapacity: [{ ...period, id: 'oc', orgUnitId: 'o', scope: 'DIRECT', approvedHc: 1, approvedFte: 1 }] };
 const tx = Object.fromEntries(Object.entries(tables).map(([key, rows]) => [key, { findMany: async () => rows }]));
 // Stands in for the SQL aggregate: counted statuses only, grouped by position.
 tx.$queryRaw = async () => {
  const status = new Map(tables.employeeStatusPeriod.map(s => [s.employeeId, s.status]));
  const rows = assignments.filter(a => ['ACTIVE', 'SUSPENDED', 'PENDING_EXIT'].includes(status.get(a.employeeId)));
  const count = (kind, state) => rows.filter(a => (!kind || a.kind === kind) && (!state || status.get(a.employeeId) === state)).length;
  return [{ positionId: 'p', actualCount: count(), occupancyHc: rows.reduce((n, a) => n + a.hcUnits, 0), occupancyFte: rows.reduce((n, a) => n + a.workloadFte, 0), primaryCount: count('PRIMARY'), secondaryCount: count('SECONDARY'), activeCount: count('PRIMARY', 'ACTIVE'), suspendedCount: count('PRIMARY', 'SUSPENDED'), pendingExitCount: count('PRIMARY', 'PENDING_EXIT') }];
 };
 tx.orgUnitVersion.aggregate = async () => ({ _min: { validFrom: period.validFrom } });
 return tx;
}
test('free secondary holder uses FTE without adding occupied HC', () => {
 const value = staffingMetrics(1, 1, 2, 1, 1, 0, 0);
 assert.equal(value.overHc, 0); assert.equal(value.overPeople, 1); assert.equal(value.vacancyHc, 0); assert.equal(value.staffingStatus, 'FULL');
});
test('vacancy follows occupied HC and pending demand is a separate budget excess', () => {
 const value = staffingMetrics(2, 2, 4, 1, 2, 1, 1);
 assert.equal(value.vacancyHc, 1); assert.equal(value.overHc, 0); assert.equal(value.overPeople, 2); assert.equal(value.budgetOverHc, 1); assert.equal(value.availableHc, 0); assert.equal(value.staffingStatus, 'UNDER');
});
test('unknown approval stays distinct from an explicit zero approval', () => {
 const unknown = staffingMetrics(null, null, 2, 1, 1, 0, 0);
 for (const key of ['approvedHc', 'approvedFte', 'availableHc', 'vacancyHc', 'overHc', 'overPeople', 'budgetOverHc']) assert.equal(unknown[key], null, key);
 assert.equal(unknown.staffingStatus, 'UNKNOWN');
 const zero = staffingMetrics(0, 0, 2, 1, 1, 0, 0);
 assert.equal(zero.approvedHc, 0); assert.equal(zero.overHc, 1); assert.equal(zero.staffingStatus, 'OVER');
});
test('snapshot keeps suspended occupancy, excludes incoming, and distinguishes organizational people', async () => {
 const snapshot = await new OrganizationSnapshotService().read(fixture(), 't', at);
 const position = snapshot.positions.find(p => p.id === 'p');
 assert.equal(position.actualCount, 2); assert.equal(position.occupancyHc, 1); assert.equal(position.occupancyFte, 1); assert.equal(position.overHc, 0); assert.equal(position.overPeople, 1);
 assert.equal(snapshot.units[0].directCount, 1); assert.equal(snapshot.units[0].capacity.direct.actualCount, 1);
 assert.equal(snapshot.positions.find(p => p.id === 'unknown').approvedHc, null); assert.equal(snapshot.positions.find(p => p.id === 'unknown').staffingStatus, 'UNKNOWN');
 assert.equal(snapshot.positions.find(p => p.id === 'zero').approvedHc, 0);
 assert.deepEqual(position.grade, { id: 'g', code: 'G1', name: '一级' });
});
test('snapshot carries reserved and pending demand into budgetOverHc', async () => {
 const snapshot = await new OrganizationSnapshotService().read(fixture({ pending: true }), 't', at);
 assert.equal(snapshot.positions[0].budgetOverHc, 2); assert.equal(snapshot.positions[0].overHc, 0);
 assert.equal(snapshot.units[0].capacity.direct.budgetOverHc, 2);
});
test('chart and snapshot use the same HC and budget measures at one business instant', async () => {
 const tx = fixture({ pending: true });
 const snapshot = await new OrganizationSnapshotService().read(tx, 't', at);
 const { projectOrgChart } = require('../src/platform/org-chart-policy.ts');
 const chart = projectOrgChart({
  orgs: [{ id: 'o', parentId: null, name: 'Org', code: 'O', orgType: 'DEPARTMENT' }],
  positions: (await tx.positionVersion.findMany()).map(v => ({ ...v, code: v.position.code, title: v.positionId })),
  positionCapacities: await tx.positionCapacity.findMany(), orgCapacities: await tx.orgCapacity.findMany(),
  staffing: (await tx.$queryRaw()).map(row => ({ positionId: row.positionId, onPost: [], occupiedHc: row.occupancyHc })),
  reservations: await tx.positionReservation.findMany(), events: await tx.organizationEvent.findMany(),
 }, { capacityMode: 'POSITION_ROLLUP', asOf: at });
 for (const position of snapshot.positions) {
  const projected = chart.positions.find(p => p.id === position.id);
  for (const key of ['approvedHc', 'reservedHc', 'pendingHc', 'overHc', 'budgetOverHc']) assert.equal(position[key], projected[key], `${position.id}.${key}`);
  assert.equal(position.occupancyHc, projected.occupiedHc);
 }
});
