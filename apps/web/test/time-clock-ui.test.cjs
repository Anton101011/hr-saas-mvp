const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { Module, createRequire } = require('node:module');
const ts = require('../../../node_modules/typescript');
const React = createRequire(path.resolve(__dirname, '../package.json'))('react');
function load(relative, overrides = {}) {
  const filename = path.resolve(__dirname, relative);
  const mod = new Module(filename); mod.filename = filename; mod.paths = Module._nodeModulePaths(path.dirname(filename));
  const actual = mod.require.bind(mod); mod.require = name => overrides[name] ?? actual(name);
  mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: 1, target: 9, jsx: 4 } }).outputText, filename);
  return mod.exports;
}
function nodes(n) { return !n || typeof n !== 'object' ? [] : Array.isArray(n) ? n.flatMap(nodes) : typeof n.type === 'function' ? nodes(n.type(n.props)) : [n, ...nodes(n.props?.children)]; }
function text(n) { return n == null || typeof n === 'boolean' ? '' : Array.isArray(n) ? n.map(text).join('') : typeof n !== 'object' ? String(n) : typeof n.type === 'function' ? text(n.type(n.props)) : text(n.props?.children); }
const i18n = load('../../../packages/i18n/src/time.ts');
const L = key => i18n.timeLabel('zh-CN', key);
const day = { workDate: '2026-12-14', dayType: 'WORK', shiftId: 's', status: 'IRREGULAR', scheduledMinutes: 480, workedMinutes: 487, breakMinutes: 60, nightMinutes: 0, nightReducedMinutes: 0, lateMinutes: 0, earlyLeaveMinutes: 0, overtimeMinutes: 7, absenceMinutes: 0, restDayWorkMinutes: 0, interjornadaDeficitMinutes: 0, suppressedBreakMinutes: 0, markCount: 4, firstMarkAt: '2026-12-14T11:00:00Z', lastMarkAt: '2026-12-14T20:07:00Z', violations: [{ code: 'INTERJORNADA', minutes: 180 }], locked: false, computedAt: '2026-12-15T00:00:00Z', employee: { id: 'e', employeeNo: 'E1', fullName: '本人' } };

const overtimeRows = [
  { employee: { id: 'a', employeeNo: 'E1', fullName: 'Ana' }, workDate: '2026-12-14', dayType: 'WORK', status: 'IRREGULAR', overtimeMinutes: 90, restDayWorkMinutes: 0, workedMinutes: 570, locked: false, excessOvertime: false, timeBankMode: 'INDIVIDUAL_6M', defaultTreatment: 'BANK', decision: null },
  { employee: { id: 'b', employeeNo: 'E2', fullName: 'Bruno' }, workDate: '2026-12-14', dayType: 'WORK', status: 'IRREGULAR', overtimeMinutes: 150, restDayWorkMinutes: 0, workedMinutes: 630, locked: false, excessOvertime: true, timeBankMode: 'NONE', defaultTreatment: 'PAY', decision: null },
  { employee: { id: 'c', employeeNo: 'E3', fullName: 'Caio' }, workDate: '2026-11-30', dayType: 'WORK', status: 'NORMAL', overtimeMinutes: 30, restDayWorkMinutes: 0, workedMinutes: 510, locked: true, excessOvertime: false, timeBankMode: 'NONE', defaultTreatment: 'PAY', decision: { treatment: 'PAY', authorized: true, note: null, decidedAt: '2026-12-01T00:00:00Z', version: 1 } },
];
function setup({ permissions, tenantManage = false, employeeId = 'e', computePages = [], myBank = { linked: true, timeBankMode: 'NONE', balanceMinutes: 0, deficitMinutes: 0, lots: [], expiringWithin30DaysMinutes: 0, entries: [] } } = {}) {
  let index = 0, refIndex = 0;
  const states = [], refs = [], reads = [], writes = [];
  const hooks = { ...React, useState(initial) { const i = index++; if (!(i in states)) states[i] = typeof initial === 'function' ? initial() : initial; return [states[i], value => { states[i] = typeof value === 'function' ? value(states[i]) : value; }]; }, useRef(initial) { const i = refIndex++; refs[i] ||= { current: initial }; return refs[i]; } };
  const data = url => {
    reads.push(url);
    if (!url) return { data: null, error: '', loading: false };
    if (url.startsWith('/time/me/profile')) return { data: { linked: true, timeZone: 'America/Sao_Paulo', profile: { defaultShift: { code: 'C', name: 'Comercial', startTime: '08:00', endTime: '17:00', breakMinutes: 60 } }, sites: [] }, error: '', loading: false };
    if (url.startsWith('/time/me/days')) return { data: { linked: true, items: [day], summary: { workedMinutes: 487, overtimeMinutes: 7, nightMinutes: 0, nightReducedMinutes: 0, restDayWorkMinutes: 0, absenceMinutes: 0, lateMinutes: 0, earlyLeaveMinutes: 0, interjornadaDeficitMinutes: 0, suppressedBreakMinutes: 0, absentDays: 0, missingMarkDays: 0, dsrLossWeeks: 0 } }, error: '', loading: false };
    if (url.startsWith('/time/me/bank')) return { data: myBank, error: '', loading: false };
    if (url.startsWith('/time/overtime')) return { data: { items: overtimeRows, page: 1, pageSize: 100, total: overtimeRows.length, truncated: false }, error: '', loading: false };
    if (url.startsWith('/time/days')) return { data: { items: [day], page: 1, pageSize: 100, total: 1, statusCounts: { IRREGULAR: 1 } }, error: '', loading: false };
    return { data: [], error: '', loading: false };
  };
  const api = async (...args) => { writes.push(args); if (args[0] === '/time/days/compute') return computePages.shift(); if (args[0] === '/time/marks') return { id: 'm', nsr: 42, timeZone: 'America/Sao_Paulo', warnings: ['NO_LOCATION'], receipt: { nsr: 42, employeeName: '本人', employeeDocument: '***.456.789-**', localTime: '15/12/2026 08:00', hash: 'abc', employerName: 'ACME', employerDocument: '00000000000191' } }; return {}; };
  const Component = load('../components/TimeClock.tsx', { react: hooks, '@northstar/i18n': i18n, './i18n/LocaleProvider': { useLocale: () => ({ locale: 'zh-CN' }) }, './workspace-api': { useWorkspaceData: (_api, url) => data(url), formData: event => event.values } }).TimeClock;
  return { reads, writes, states, render() { index = 0; refIndex = 0; return Component({ api, file: async () => new Blob(['x']), permissionCodes: permissions, employeeId, tenantManage }); } };
}
const tabs = tree => nodes(tree).filter(n => n.props?.role === 'tab').map(text);
const button = (tree, label) => nodes(tree).find(n => n.type === 'button' && text(n) === label);
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

test('an ordinary employee only sees their own clock and timesheet', () => {
  const f = setup({ permissions: ['attendance.punch'] });
  assert.deepEqual(tabs(f.render()), [L('my_clock')]);
  const tree = f.render();
  assert.ok(text(tree).includes('8:07'), 'worked minutes rendered as H:MM');
  assert.ok(text(tree).includes(L('v_INTERJORNADA')), 'violations are explained, not shown as codes');
  assert.equal(f.reads.some(url => url && url.startsWith('/time/days?')), false, 'no tenant-wide reads for employees');
});

test('marking time posts a WEB mark with a stable idempotency key and shows the receipt', async () => {
  const f = setup({ permissions: ['attendance.punch'] });
  button(f.render(), L('mark_now')).props.onClick();
  await flush(); await flush();
  const [path, method, body] = f.writes.find(call => call[0] === '/time/marks');
  assert.equal(method, 'POST'); assert.equal(body.source, 'WEB'); assert.match(body.idempotencyKey, /^[0-9a-f-]{36}$/);
  assert.ok(text(f.render()).includes('NSR 42'), 'receipt with NSR is shown');
});

test('managers get configuration tabs; compute follows the cursor until done', async () => {
  const f = setup({ permissions: ['attendance.read', 'attendance.manage', 'attendance.close_period', 'attendance.export', 'attendance.adjust'], tenantManage: true, computePages: [{ employees: 1000, totalEmployees: 1500, nextCursor: 'c1', daysWritten: 31000, durationMs: 1800 }, { employees: 500, totalEmployees: null, nextCursor: null, daysWritten: 15500, durationMs: 900 }] });
  assert.deepEqual(tabs(f.render()), ['days', 'marks', 'bank', 'roster', 'shifts', 'holidays', 'profiles', 'sites', 'rules', 'clocks', 'periods'].map(key => L(`tab_${key}`)));
  button(f.render(), L('compute')).props.onClick();
  await flush(); await flush(); await flush();
  const calls = f.writes.filter(call => call[0] === '/time/days/compute');
  assert.equal(calls.length, 2); assert.equal(calls[0][2].cursor, undefined); assert.equal(calls[1][2].cursor, 'c1');
  assert.ok(text(f.render()).includes('1500'), 'progress reports processed employees');
});

test('employees with a time bank see their balance and what expires soon', () => {
  const f = setup({ permissions: ['attendance.punch'], myBank: { linked: true, timeBankMode: 'INDIVIDUAL_6M', balanceMinutes: 135, deficitMinutes: 0, lots: [{ earnedOn: '2026-12-01', expiresOn: '2027-05-31', remaining: 135 }], expiringWithin30DaysMinutes: 0, entries: [] } });
  const shown = text(f.render());
  assert.ok(shown.includes(L('my_bank')) && shown.includes('2:15') && shown.includes('2027-05-31'), 'balance in H:MM with the expiry of each open credit');
  const none = setup({ permissions: ['attendance.punch'] });
  assert.equal(text(none.render()).includes(L('my_bank')), false, 'no bank card without an agreement');
});

test('overtime: bulk decisions use each row default, bank needs an agreement, closed days are read-only', async () => {
  const f = setup({ permissions: ['attendance.approve_overtime'] });
  assert.deepEqual(tabs(f.render()), [L('tab_overtime')]);
  assert.ok(text(f.render()).includes(L('overtime_note')), 'explains that worked overtime is always due');
  // Each traversal below starts from a fresh render: the hook mock assigns state slots in call order.
  const boxes = nodes(f.render()).filter(n => n.type === 'input' && n.props.type === 'checkbox');
  assert.equal(boxes.find(n => n.props['aria-label'] === 'E3 2026-11-30').props.disabled, true, 'locked day cannot be selected');
  boxes.find(n => n.props['aria-label'] === L('select_all')).props.onChange({ target: { checked: true } });
  const toolbar = nodes(f.render()).filter(n => n.type === 'button');
  assert.equal(toolbar.find(n => text(n) === L('treat_BANK')).props.disabled, true, 'cannot bank overtime of someone without an agreement');
  toolbar.find(n => text(n) === `${L('apply_selected')}: ${L('default_treatment')}`).props.onClick();
  await flush(); await flush();
  const [, method, body] = f.writes.find(call => call[0] === '/time/overtime/decide');
  assert.equal(method, 'POST');
  assert.deepEqual(body.items.map(item => [item.employeeId, item.treatment, item.authorized]), [['a', 'BANK', true], ['b', 'PAY', true]]);
});