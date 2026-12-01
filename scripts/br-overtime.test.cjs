/* node --test scripts/br-overtime.test.cjs */
const test = require('node:test');
const assert = require('node:assert/strict');
const { computeDay, parsePunchText } = require('./br-overtime.cjs');

const HOURLY = 22; // R$ 22/h，方便心算

test('正常出勤 08:30-12:00 / 13:30-18:00：无加班', () => {
  const r = computeDay('2026-11-23', ['08:30', '12:00', '13:30', '18:00'], HOURLY);
  assert.equal(r.total, 0);
});

test('午休 12:00 出、12:30 回（规定 1.5h）：30 分钟加班工资 + 30 分钟补偿款，各 ×1.5', () => {
  const r = computeDay('2026-11-23', ['08:30', '12:00', '12:30', '18:00'], HOURLY);
  assert.equal(r.lunchOvertimeMinutes, 30);
  assert.equal(r.lunchShortMinutes, 30);
  assert.deepEqual(r.items.map(x => x.nature), ['salary', 'indemnity']);
  assert.equal(r.total, 33); // 2 × 0.5h × 22 × 1.5
});

test('午休休满法定 1 小时但少于规定 1.5 小时：只有加班工资，无补偿款', () => {
  const r = computeDay('2026-11-23', ['08:30', '12:00', '13:00', '18:00'], HOURLY);
  assert.equal(r.lunchOvertimeMinutes, 30);
  assert.equal(r.lunchShortMinutes, 0);
  assert.equal(r.total, 16.5);
});

test('19:30 下班：18:00 之后 90 分钟 ×1.5', () => {
  const r = computeDay('2026-11-23', ['08:30', '12:00', '13:30', '19:30'], HOURLY);
  assert.equal(r.overtimeDayMinutes, 90);
  assert.equal(r.total, 49.5); // 1.5h × 22 × 1.5
});

test('23:00 下班：22:00 后 60 分钟按夜间（×1.5×1.2，夜间小时 52分30秒）', () => {
  const r = computeDay('2026-11-23', ['08:30', '12:00', '13:30', '23:00'], HOURLY);
  assert.equal(r.overtimeDayMinutes, 240);
  assert.equal(r.overtimeNightMinutes, 60);
  // 日间 4h×22×1.5=132；夜间 60min→8/7h ×22×1.5×1.2=45.257…
  assert.equal(r.total, 177.26);
});

test('跨零点下班 01:00 仍识别为当天班次', () => {
  const r = computeDay('2026-11-23', ['08:30', '12:00', '13:30', '01:00'], HOURLY);
  assert.equal(r.overtimeNightMinutes, 180);
});

test('CLT 容差：上下班偏差各 ≤5 分钟且合计 ≤10 分钟不计加班', () => {
  assert.equal(computeDay('2026-11-23', ['08:25', '12:00', '13:30', '18:05'], HOURLY).total, 0);
  assert.equal(computeDay('2026-11-23', ['08:30', '12:00', '13:30', '18:06'], HOURLY).overtimeDayMinutes, 6);
});

test('周日上班：全部工时 ×2（100%）', () => {
  const r = computeDay('2026-11-29', ['08:30', '12:30'], HOURLY);
  assert.equal(r.restDay, true);
  assert.equal(r.total, 176); // 4h × 22 × 2
});

test('打卡次数为奇数时报错', () => {
  assert.throws(() => computeDay('2026-11-23', ['08:30', '12:00', '12:30'], HOURLY), /成对/);
});

test('解析 OCR/文本：支持 dd/mm/yyyy 与 yyyy-mm-dd', () => {
  const rows = parsePunchText('Seg 23/11/2026 08:30 12:00 12:30 19:30\n2026-11-24 08:30 12:00 13:00 18:00\n合计 99:99', 2026);
  assert.deepEqual(rows, [
    { date: '2026-11-23', times: ['08:30', '12:00', '12:30', '19:30'] },
    { date: '2026-11-24', times: ['08:30', '12:00', '13:00', '18:00'] },
  ]);
});

const { computePeriod, nationalHolidays } = require('./br-overtime.cjs');
const week = (from, n, times) => Array.from({ length: n }, (_, i) => ({ date: `2026-11-${String(from + i).padStart(2, '0')}`, times }));

test('2026 全国法定假日 10 天（含耶稣受难日 04-03、黑人意识日 11-20）', () => {
  const h = nationalHolidays(2026);
  assert.equal(h.size, 10);
  assert.equal(h.get('2026-04-03'), '耶稣受难日');
  assert.equal(h.get('2026-11-20'), '黑人意识日');
});

test('法定假日（2026-11-20 周五）上班按 ×2', () => {
  const r = computeDay('2026-11-20', ['08:30', '12:30'], HOURLY);
  assert.equal(r.restDay, true);
  assert.equal(r.total, 176);
});

test('DSR：2026-11 工作日 23 天、周日+假日 7 天；加班 R$49.5 → DSR 15.07', () => {
  const p = computePeriod([{ date: '2026-11-23', times: ['08:30', '12:00', '13:30', '19:30'] }], HOURLY);
  const m = p.months[0];
  assert.deepEqual([m.workDays, m.restDays], [23, 7]);
  assert.equal(Math.round(m.dsr * 100) / 100, 15.07);
  assert.equal(m.total, 64.57);
});

test('整周按排班出勤 6×8h=48h：超 44 小时的 4 小时 ×1.5', () => {
  const p = computePeriod(week(23, 6, ['08:30', '12:00', '13:30', '18:00']), HOURLY);
  assert.equal(p.extras.length, 1);
  assert.equal(p.extras[0].item.minutes, 240);
  assert.equal(Math.round(p.extras[0].item.pay * 100) / 100, 132);
});

test('午休少休的分钟不重复计入周 44 小时', () => {
  const p = computePeriod(week(23, 6, ['08:30', '12:00', '12:30', '18:00']), HOURLY);
  assert.equal(p.extras.find(e => e.item.label.startsWith('每周')).item.minutes, 240);
});

test('两班间隔：23:00 下班、次日 08:30 上班 → 少 90 分钟，补偿款不进 DSR', () => {
  const p = computePeriod([
    { date: '2026-11-23', times: ['08:30', '12:00', '13:30', '18:00'] },
    { date: '2026-11-24', times: ['08:30', '12:00', '13:30', '18:00'] },
  ].map((r, i) => i === 0 ? { ...r, times: ['08:30', '12:00', '13:30', '23:00'] } : r), HOURLY);
  const gap = p.extras.find(e => e.item.label.startsWith('两班'));
  assert.equal(gap.item.minutes, 90);
  assert.equal(gap.item.nature, 'indemnity');
  assert.equal(Math.round(p.months[0].indemnity * 100) / 100, 49.5);
});

test('单日加班超 2 小时给出风险提示', () => {
  const r = computeDay('2026-11-23', ['08:30', '12:00', '13:30', '21:00'], HOURLY);
  assert.equal(r.warnings.length, 1);
});
