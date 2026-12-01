import test from 'node:test';
import assert from 'node:assert/strict';
import { leaveWeekdayLabels, parseCalendarHolidays } from '../components/leave-calendar-format.ts';

test('calendar weekday labels follow the selected locale and retain ISO weekday numbers', () => {
  const pt = leaveWeekdayLabels('pt-BR');
  const zh = leaveWeekdayLabels('zh-CN');
  assert.deepEqual(pt.map(day => day.n), [1, 2, 3, 4, 5, 6, 0]);
  assert.equal(pt[0].label, 'seg.');
  assert.equal(zh[0].label, '周一');
});

test('calendar holiday rows retain ISO dates and report validation in the current language', () => {
  assert.deepEqual(parseCalendarHolidays('2026-11-20 | Consciência Negra', 'pt-BR'), [{ date: '2026-11-20', name: 'Consciência Negra' }]);
  assert.throws(() => parseCalendarHolidays('20/11/2026 | Feriado', 'pt-BR'), /AAAA-MM-DD/);
  assert.throws(() => parseCalendarHolidays('20/11/2026 | 节日', 'zh-CN'), /YYYY-MM-DD/);
});
