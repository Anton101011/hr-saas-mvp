import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';

const build = process.env.HR_API_BUILD ?? path.resolve(import.meta.dirname, '../dist');
const H = createRequire(import.meta.url)(path.join(build, 'attendance/holiday-place.js'));
const SP_CAPITAL = { countryCode: 'BR', stateCode: 'SP', cityCode: '3550308' };
const row = (date, stateCode = '', cityCode = '', countryCode = 'BR') => ({ date: new Date(`${date}T00:00:00Z`), countryCode, stateCode, cityCode });

test('national, state and municipal holidays apply only where the employee works', () => {
  const rows = [row('2026-01-01'), row('2026-07-09', 'SP'), row('2026-01-25', 'SP', '3550308'), row('2026-04-23', 'RJ'), row('2026-01-20', 'RJ', '3304557'), row('2026-05-25', '', '', 'AR')];
  assert.deepEqual([...H.holidayDaysAt(rows, SP_CAPITAL)].sort(), ['2026-01-01', '2026-01-25', '2026-07-09']);
  assert.deepEqual([...H.holidayDaysAt(rows, { countryCode: 'BR', stateCode: 'SP', cityCode: '3509502' })].sort(), ['2026-01-01', '2026-07-09'], 'Campinas: state yes, São Paulo city no');
  assert.deepEqual([...H.holidayDaysAt(rows, H.NATIONAL_ONLY)], ['2026-01-01'], 'no site: national only');
  assert.deepEqual([...H.holidayDaysAt(rows, { countryCode: 'AR', stateCode: '', cityCode: '' })], ['2026-05-25'], 'another country keeps its own calendar');
});

test('a municipal holiday needs the same state as well as the same city code', () => {
  assert.equal(H.holidayApplies({ countryCode: 'BR', stateCode: 'RJ', cityCode: '3550308' }, SP_CAPITAL), false);
  assert.equal(H.holidayApplies({ countryCode: 'BR', stateCode: 'SP', cityCode: '3550308' }, SP_CAPITAL), true);
});

test('employee places come from the time-profile site; without a profile or site they are national only', async () => {
  const queries = [];
  const db = { employeeTimeProfile: { findMany: async q => { queries.push(q); return [{ employeeId: 'a', site: { countryCode: 'BR', stateCode: 'SP', cityCode: '3550308' } }, { employeeId: 'b', site: null }]; } } };
  const places = await H.employeePlaces(db, 'tenant', ['a', 'b', 'c']);
  assert.deepEqual(places.get('a'), SP_CAPITAL);
  assert.deepEqual(places.get('b'), H.NATIONAL_ONLY);
  assert.deepEqual(places.get('c'), H.NATIONAL_ONLY);
  assert.deepEqual(queries[0].where, { tenantId: 'tenant', employeeId: { in: ['a', 'b', 'c'] } });
  assert.equal((await H.employeePlaces({ employeeTimeProfile: { findMany: async () => { throw new Error('must not read'); } } }, 'tenant', [])).size, 0);
});

test('holiday loading asks for national rows plus the states in play, never optional days', async () => {
  const queries = [];
  const db = { publicHoliday: { findMany: async q => { queries.push(q); return []; } } };
  const from = new Date('2026-07-01T00:00:00Z'), to = new Date('2026-07-31T00:00:00Z');
  await H.holidaysFor(db, 'tenant', from, to, [SP_CAPITAL, { ...SP_CAPITAL, cityCode: '3509502' }, H.NATIONAL_ONLY]);
  assert.deepEqual(queries[0].where, { tenantId: 'tenant', optional: false, date: { gte: from, lte: to }, OR: [{ stateCode: '' }, { stateCode: { in: ['SP'] } }] });
  await H.holidaysFor(db, 'tenant', from, to, [H.NATIONAL_ONLY]);
  assert.deepEqual(queries[1].where.OR, [{ stateCode: '' }]);
});

test('the DSR calendar of a São Paulo employee in July 2026 counts 9 de julho as a paid rest day', () => {
  const P = createRequire(import.meta.url)(path.join(build, 'payroll/br/payroll-br.js'));
  const rows = [row('2026-07-09', 'SP')];
  assert.deepEqual(P.monthCalendar('2026-07-01', '2026-07-31', H.holidayDaysAt(rows, SP_CAPITAL)), { businessDays: 26, restDays: 5 });
  assert.deepEqual(P.monthCalendar('2026-07-01', '2026-07-31', H.holidayDaysAt(rows, H.NATIONAL_ONLY)), { businessDays: 27, restDays: 4 });
});
