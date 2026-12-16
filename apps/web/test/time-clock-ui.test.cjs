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
const rulesList = {
  defaults: { overtimePremiumPercent: 50, overtimeTier2AfterMinutes: 0, overtimeTier2PremiumPercent: 100, restDayPremiumPercent: 100, nightPremiumPercent: 20 },
  items: [{ id: 'r1', code: 'CCT-SP', effectiveFrom: '2025-01-01', validUntil: '2025-12-31', params: { overtimePremiumPercent: 60, overtimeTier2AfterMinutes: 120, overtimeTier2PremiumPercent: 100, restDayPremiumPercent: 100, nightPremiumPercent: 25 }, legalReview: 'CONFIRMED', name: 'CCT Logística SP', unionName: 'SINDICATO-SP', agreementRef: 'SP001234/2025', current: true, expired: true, employees: 840, version: 1 }],
  unconfigured: [{ code: 'CCT-RJ', employees: 12 }],
};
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
    if (url.startsWith('/time/me/kiosk-pin')) return { data: { linked: true, pinSet: false, lockedUntil: null }, error: '', loading: false };
    if (url.startsWith('/time/profiles')) return { data: { items: [{ employee: { id: 'p1', employeeNo: 'E9', fullName: 'Paula' }, profile: { version: 1, siteId: null, defaultShiftId: null, timeClockId: null, workPattern: '6x1', geofenceMode: 'WARN', fieldWork: false, allowOffline: true, motorcycleCourier: false, documentNumber: null, hasDocument: false, hasKioskPin: true, timeBankMode: 'NONE', timeBankAgreementRef: null, ruleSetCode: 'BR-CLT' } }], page: 1, pageSize: 20, total: 1 }, error: '', loading: false };
    if (url.startsWith('/time/overtime')) return { data: { items: overtimeRows, page: 1, pageSize: 100, total: overtimeRows.length, truncated: false }, error: '', loading: false };
    if (url.startsWith('/time/rules')) return { data: rulesList, error: '', loading: false };
    if (url.startsWith('/time/days')) return { data: { items: [day], page: 1, pageSize: 100, total: 1, statusCounts: { IRREGULAR: 1 } }, error: '', loading: false };
    return { data: [], error: '', loading: false };
  };
  const api = async (...args) => { writes.push(args); if (args[0] === '/time/days/compute') return computePages.shift(); if (args[0] === '/time/clocks/import') return { dryRun: args[2].dryRun, valid: true, created: args[2].dryRun ? 0 : 2, updated: 0, assignedEmployees: args[2].dryRun ? 0 : 37, errors: [], rows: args[2].rows.map((row, i) => ({ row: i + 1, code: row.code, action: 'CREATE' })) }; if (args[0] === '/time/marks') return { id: 'm', nsr: 42, timeZone: 'America/Sao_Paulo', warnings: ['NO_LOCATION'], receipt: { nsr: 42, employeeName: '本人', employeeDocument: '***.456.789-**', localTime: '15/12/2026 08:00', hash: 'abc', employerName: 'ACME', employerDocument: '00000000000191' } }; return {}; };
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
const openTab = (f, key) => { nodes(f.render()).find(n => n.props?.role === 'tab' && text(n) === L(`tab_${key}`)).props.onClick(); };

test('CCT rules tab shows premiums, agreement term and flags expired or missing agreements', () => {
  const f = setup({ permissions: ['attendance.manage'], tenantManage: true });
  openTab(f, 'rules');
  const shown = text(f.render());
  assert.ok(shown.includes('CCT Logística SP') && shown.includes('SP001234/2025'), 'agreement name and Mediador registration');
  assert.ok(shown.includes(`${L('p_overtime')} 60%`) && shown.includes(`${L('p_tier2')} 100% > 2:00`) && shown.includes(`${L('p_night')} 25%`), 'premiums in words, not JSON');
  assert.ok(shown.includes(L('expired')) && shown.includes('CCT-SP (2025-12-31)'), 'expired agreement still in use is flagged');
  assert.ok(shown.includes('CCT-RJ (12)'), 'codes used by profiles without a rule set are flagged');
});

test('branch import parses pasted rows, validates first, then imports', async () => {
  const { parseClockRows } = load('../components/TimeClock.tsx', { '@northstar/i18n': i18n, './i18n/LocaleProvider': { useLocale: () => ({ locale: 'zh-CN' }) }, './workspace-api': { useWorkspaceData: () => ({ data: null }), formData: () => ({}) } });
  const rows = parseClockRows('código;nome;cnpj\nFIL-1;Filial 1;12.ABC.345/01DE-35;Expresso;America/Sao_Paulo;;BR-SP;CCT-SP\nFIL-2\tFilial 2\t11222333000181\n\n');
  assert.deepEqual(rows.map(row => [row.code, row.name, row.employerDocument ?? '', row.orgUnitCode ?? '', row.ruleSetCode ?? '']), [['FIL-1', 'Filial 1', '12.ABC.345/01DE-35', 'BR-SP', 'CCT-SP'], ['FIL-2', 'Filial 2', '11222333000181', '', '']]);
  const f = setup({ permissions: ['attendance.manage', 'attendance.export'], tenantManage: true });
  openTab(f, 'clocks');
  const area = nodes(f.render()).find(n => n.type === 'textarea' && n.props['aria-label'] === L('import_clocks'));
  area.props.onChange({ target: { value: 'FIL-1;Filial 1;11222333000181\nFIL-2;Filial 2;12ABC34501DE35' } });
  assert.equal(button(f.render(), L('import_apply')).props.disabled, true, 'import stays disabled until validated');
  button(f.render(), L('validate')).props.onClick();
  await flush(); await flush();
  button(f.render(), L('import_apply')).props.onClick();
  await flush(); await flush();
  const calls = f.writes.filter(call => call[0] === '/time/clocks/import');
  assert.deepEqual(calls.map(call => call[2].dryRun), [true, false]);
  assert.equal(calls[1][2].rows.length, 2);
  assert.ok(text(f.render()).includes('37'), 'reports how many employees were linked');
});

test('employees set their hub-tablet PIN from My clock; managers can reset it', async () => {
  const f = setup({ permissions: ['attendance.punch', 'attendance.manage'], tenantManage: true });
  let tree = f.render();
  const form = nodes(tree).find(n => n.type === 'form' && n.props['aria-label'] === L('my_pin'));
  assert.ok(form, 'PIN form shown to a linked employee');
  assert.ok(text(form).includes(L('pin_not_set')));
  let reset = false;
  form.props.onSubmit({ values: { pin: '582941' }, currentTarget: { reset: () => { reset = true; } }, preventDefault() {} });
  await flush();
  assert.deepEqual(f.writes.at(-1), ['/time/me/kiosk-pin', 'PUT', { pin: '582941' }]);
  assert.equal(reset, true, 'the PIN field is cleared after saving');
  f.states[0] = 'profiles';
  tree = f.render();
  button(tree, L('reset_pin')).props.onClick();
  await flush();
  assert.deepEqual(f.writes.at(-1), ['/time/profiles/p1/kiosk-pin', 'DELETE']);
});

test('kiosk requests carry the device token and surface the server status', async () => {
  const { kioskRequest } = load('../components/KioskTerminal.tsx', { '@northstar/i18n': i18n, './i18n/LocaleProvider': { useLocale: () => ({ locale: 'zh-CN' }) } });
  const calls = [];
  const ok = async (url, init) => { calls.push([url, init]); return { ok: true, status: 200, json: async () => ({ code: 'K1' }) }; };
  assert.deepEqual(await kioskRequest(ok, 'kio_abc', 'session'), { code: 'K1' });
  assert.equal(calls[0][0], '/api/v1/time/kiosk/session');
  assert.equal(calls[0][1].method, 'GET');
  assert.equal(calls[0][1].headers['x-kiosk-token'], 'kio_abc');
  await kioskRequest(ok, 'kio_abc', 'marks', { employeeNo: 'E1', pin: '582941', idempotencyKey: 'k' });
  assert.equal(calls[1][1].method, 'POST');
  assert.equal(JSON.parse(calls[1][1].body).pin, '582941');
  const denied = async () => ({ ok: false, status: 401, json: async () => ({ message: 'Invalid employee number or PIN' }) });
  await assert.rejects(kioskRequest(denied, 'kio_abc', 'marks', {}), error => error.status === 401 && error.message === 'Invalid employee number or PIN');
});