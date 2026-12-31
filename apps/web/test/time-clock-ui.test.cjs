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

const clocks = [
  { id: 'd1', code: 'HUB-01', name: 'Hub Guarulhos', kind: 'REP_C', serialNumber: '00004003650005678', employerDocument: '11222333000181', employerName: 'ACME', inpiRegistration: null, timeZone: 'America/Sao_Paulo', lastNsr: 120, lastSeenAt: '2026-12-18T10:00:00Z', active: true, version: 1, hasPushToken: false, unmatchedMarks: 3 },
  { id: 'p1', code: 'MAIN', name: 'REP-P', kind: 'REP_P', serialNumber: null, employerDocument: '11222333000181', employerName: 'ACME', inpiRegistration: 'BR512026000123', timeZone: 'America/Sao_Paulo', lastNsr: 42, lastSeenAt: null, active: true, version: 1, hasPushToken: false, unmatchedMarks: 0 },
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
    if (url.startsWith('/time/profiles')) return { data: { items: [{ employee: { id: 'p1', employeeNo: 'E9', fullName: 'Paula' }, profile: { version: 1, siteId: null, defaultShiftId: null, timeClockId: null, workPattern: '6x1', geofenceMode: 'WARN', fieldWork: false, allowOffline: true, motorcycleCourier: false, documentNumber: null, hasDocument: false, hasPis: false, pisNumber: null, timeBankMode: 'NONE', timeBankAgreementRef: null, ruleSetCode: 'BR-CLT' } }], page: 1, pageSize: 20, total: 1 }, error: '', loading: false };
    if (url === '/time/clocks') return { data: clocks, error: '', loading: false };
    if (url.startsWith('/time/rules')) return { data: rulesList, error: '', loading: false };
    if (url.startsWith('/time/presence')) return { data: { date: '2026-12-29', at: '2026-12-29T12:00:00Z', timeZone: 'America/Sao_Paulo', totals: { headcount: 3, PRESENT: 1, LEFT: 0, ON_LEAVE: 0, NOT_ARRIVED: 2 }, units: [{ orgUnit: { id: 'u1', code: 'HUB-GRU', name: 'Guarulhos' }, headcount: 3, PRESENT: 1, LEFT: 0, ON_LEAVE: 0, NOT_ARRIVED: 2 }], people: url.includes('orgUnitId=u1') ? [{ employee: { id: 'e1', employeeNo: 'E1', fullName: 'Ana' }, state: 'NOT_ARRIVED', lastMarkAt: null }, { employee: { id: 'e2', employeeNo: 'E2', fullName: 'Bia' }, state: 'PRESENT', lastMarkAt: '2026-12-29T11:02:00Z' }] : [] }, error: '', loading: false };
    if (url === '/time/periods') return { data: [{ id: 'p1', code: '2026-11', startDate: '2026-11-01', endDate: '2026-11-30', status: 'CLOSED', version: 3 }], error: '', loading: false };
    if (url.startsWith('/time/exceptions')) return { data: { from: '2026-12-01', to: '2026-12-15', page: 1, pageSize: 50, total: 2, counts: { MISSING_MARK: 1, ABSENT: 1, IRREGULAR: 0 }, items: [{ ...day, status: 'MISSING_MARK', markCount: 1, violations: [], employee: { id: 'e1', employeeNo: 'E1', fullName: 'Ana' }, timeZone: 'America/Sao_Paulo', shift: { startTime: '08:00', endTime: '17:00' }, marks: [{ id: 'k1', markedAt: '2026-12-14T11:00:00Z', source: 'DEVICE', nsr: 7 }], suggestedMarkAt: '2026-12-14T20:00:00Z' }, { ...day, status: 'ABSENT', markCount: 0, violations: [], employee: { id: 'e2', employeeNo: 'E2', fullName: 'Bia' }, timeZone: 'America/Sao_Paulo', shift: null, marks: [], suggestedMarkAt: null }] }, error: '', loading: false };
    if (url.startsWith('/time/days')) return { data: { items: [day], page: 1, pageSize: 100, total: 1, statusCounts: { IRREGULAR: 1 } }, error: '', loading: false };
    return { data: [], error: '', loading: false };
  };
  const api = async (...args) => { writes.push(args); if (args[0] === '/time/days/compute') return computePages.shift(); if (args[0] === '/time/periods/p1/timesheets') return { period: { id: 'p1', code: '2026-11', startDate: '2026-11-01', endDate: '2026-11-30', status: 'CLOSED' }, counts: { employees: 4, agreed: 1, disputed: 1, stale: 1, pending: 1 }, items: [] }; if (args[0] === '/time/periods/p1/timesheets/remind') return { notified: 2 }; if (args[0] === '/time/exceptions/resolve') return { applied: args[2].items.length - 1, failed: 1, results: args[2].items.map((item, i) => ({ ...item, ok: i > 0, ...(i ? {} : { error: 'The mark falls in a closed period' }) })) }; if (args[0] === '/time/clocks/import') return { dryRun: args[2].dryRun, valid: true, created: args[2].dryRun ? 0 : 2, updated: 0, assignedEmployees: args[2].dryRun ? 0 : 37, errors: [], rows: args[2].rows.map((row, i) => ({ row: i + 1, code: row.code, action: 'CREATE' })) }; if (args[0] === '/time/clocks/d1/push-token') return { clockCode: 'HUB-01', token: 'tok_once_only' }; if (args[0] === '/time/devices/afd') return { clockCode: 'HUB-01', format: '671', records: 3, marks: 3, inserted: 2, duplicates: 1, conflicts: [], unmatchedDocuments: 1, rejected: [], warnings: [{ code: 'NSR_GAP', from: 121, to: 124 }], recomputedDays: 2 }; if (args[0] === '/time/marks') return { id: 'm', nsr: 42, timeZone: 'America/Sao_Paulo', warnings: ['NO_LOCATION'], receipt: { nsr: 42, employeeName: '本人', employeeDocument: '***.456.789-**', localTime: '15/12/2026 08:00', hash: 'abc', employerName: 'ACME', employerDocument: '00000000000191' } }; return {}; };
  const Component = load('../components/TimeClock.tsx', { react: hooks, '@northstar/i18n': i18n, './i18n/LocaleProvider': { useLocale: () => ({ locale: 'zh-CN' }) }, './workspace-api': { useWorkspaceData: (_api, url) => data(url), formData: event => event.values }, './config-form': load('../components/config-form.tsx', { react: hooks, './workspace-api': { useWorkspaceData: (_api, url) => data(url), formData: event => event.values } }) }).TimeClock;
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
  assert.deepEqual(tabs(f.render()), ['exceptions', 'presence', 'days', 'marks', 'bank', 'roster', 'shifts', 'holidays', 'profiles', 'sites', 'rules', 'clocks', 'periods'].map(key => L(`tab_${key}`)));
  nodes(f.render()).find(n => n.props?.role === 'tab' && text(n) === L('tab_days')).props.onClick();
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
  const { parseClockRows } = load('../components/TimeClock.tsx', { '@northstar/i18n': i18n, './i18n/LocaleProvider': { useLocale: () => ({ locale: 'zh-CN' }) }, './workspace-api': { useWorkspaceData: () => ({ data: null }), formData: () => ({}) }, './config-form': {} });
  const rows = parseClockRows('código;nome;tipo;série;cnpj\nFIL-1;Filial 1;REP_P;;12.ABC.345/01DE-35;Expresso;America/Sao_Paulo;;BR-SP;CCT-SP\nHUB-2\tHub 2\tREP_C\t00004003650009999\t11222333000181\n\n');
  assert.deepEqual(rows.map(row => [row.code, row.name, row.kind ?? '', row.serialNumber ?? '', row.employerDocument ?? '', row.orgUnitCode ?? '', row.ruleSetCode ?? '']), [['FIL-1', 'Filial 1', 'REP_P', '', '12.ABC.345/01DE-35', 'BR-SP', 'CCT-SP'], ['HUB-2', 'Hub 2', 'REP_C', '00004003650009999', '11222333000181', '', '']]);
  const f = setup({ permissions: ['attendance.manage', 'attendance.export'], tenantManage: true });
  openTab(f, 'clocks');
  const area = nodes(f.render()).find(n => n.type === 'textarea' && n.props['aria-label'] === L('import_clocks'));
  area.props.onChange({ target: { value: 'FIL-1;Filial 1;REP_P;;11222333000181\nHUB-2;Hub 2;REP_C;SN2;12ABC34501DE35' } });
  const applyButton = () => nodes(f.render()).filter(n => n.type === 'button' && text(n) === L('import_apply')).at(-1);
  assert.equal(applyButton().props.disabled, true, 'import stays disabled until validated');
  button(f.render(), L('validate')).props.onClick();
  await flush(); await flush();
  applyButton().props.onClick();
  await flush(); await flush();
  const calls = f.writes.filter(call => call[0] === '/time/clocks/import');
  assert.deepEqual(calls.map(call => call[2].dryRun), [true, false]);
  assert.equal(calls[1][2].rows.length, 2);
  assert.ok(text(f.render()).includes('37'), 'reports how many employees were linked');
});

test('REP-C devices: push token shown once, AFD only for our REP-P, device file uploaded as Latin-1 text', async () => {
  const f = setup({ permissions: ['attendance.manage', 'attendance.export'], tenantManage: true });
  openTab(f, 'clocks');
  // Each traversal starts from a fresh render: the hook mock assigns state slots in call order.
  assert.equal(nodes(f.render()).filter(n => n.type === 'button' && text(n) === L('push_token')).length, 1, 'only REP-C devices get a push token');
  assert.equal(nodes(f.render()).filter(n => n.type === 'button' && text(n) === L('download_afd')).length, 1, 'the AFD of a REP-C comes from the device itself');
  const listed = text(f.render());
  assert.ok(listed.includes('00004003650005678') && listed.includes(L('kind_REP_C')));
  button(f.render(), L('push_token')).props.onClick();
  await flush(); await flush();
  assert.deepEqual(f.writes.at(-1).slice(0, 2), ['/time/clocks/d1/push-token', 'POST']);
  assert.ok(text(f.render()).includes('tok_once_only'), 'the token is shown once to be configured on the device');
  const form = nodes(f.render()).find(n => n.type === 'form' && nodes(n).some(c => c.type === 'input' && c.props.name === 'afd'));
  const bytes = Uint8Array.from(Buffer.from('000000121352998224725 José', 'latin1'));
  let reset = false;
  form.props.onSubmit({ preventDefault() {}, currentTarget: { reset() { reset = true; }, elements: { namedItem: name => name === 'afd' ? { files: [{ arrayBuffer: async () => bytes.buffer }] } : { value: '' } } } });
  await flush(); await flush(); await flush();
  const [path, method, body] = f.writes.find(call => call[0] === '/time/devices/afd');
  assert.equal(method, 'POST'); assert.deepEqual(Object.keys(body), ['content']); assert.ok(body.content.endsWith('José'), 'ISO 8859-1 decoded, not UTF-8');
  assert.equal(reset, true);
  const shown = text(f.render());
  assert.ok(shown.includes('HUB-01') && shown.includes('121'), 'result summary names the device and the NSR gap');
});

test('import summary reports conflicts and rejected lines', () => {
  const { ingestSummary } = load('../components/TimeClock.tsx', { '@northstar/i18n': i18n, './i18n/LocaleProvider': { useLocale: () => ({ locale: 'zh-CN' }) }, './workspace-api': { useWorkspaceData: () => ({ data: null }), formData: () => ({}) }, './config-form': {} });
  const summary = ingestSummary((key, values) => i18n.timeLabel('zh-CN', key, values), { clockCode: 'HUB-01', format: '671', records: 5, marks: 5, inserted: 1, duplicates: 0, conflicts: [7, 9], unmatchedDocuments: 0, rejected: [{ line: 4, code: 'BAD_DATE' }], warnings: [], recomputedDays: 1 });
  assert.ok(summary.includes('7, 9') && summary.includes('4: BAD_DATE'));
});

test('exception inbox: counts per status, suggested time pre-filled, bulk include with one reason', async () => {
  const f = setup({ permissions: ['attendance.read', 'attendance.adjust'], employeeId: null });
  assert.equal(tabs(f.render())[0], L('tab_exceptions'), 'the inbox is the first thing a manager sees');
  assert.ok(text(f.render()).includes(`${L('status_MISSING_MARK')} (1)`) && text(f.render()).includes(`${L('status_ABSENT')} (1)`));
  const boxes = nodes(f.render()).filter(n => n.type === 'input' && n.props.type === 'checkbox');
  assert.equal(boxes.length, 1, 'only missing marks can be included; absences need a justification');
  const when = nodes(f.render()).find(n => n.type === 'input' && n.props.type === 'datetime-local');
  assert.equal(when.props.value, '2026-12-14T17:00', 'suggestion shown in the employee zone, not the browser zone');
  assert.ok(text(f.render()).includes('Sao Paulo'), 'the zone is named next to the time');
  button(f.render(), L('ex_select_all')).props.onClick();
  const form = nodes(f.render()).find(n => n.type === 'form' && n.props['aria-label'] === L('add_mark'));
  form.props.onSubmit({ preventDefault() {}, values: { reason: '主管确认漏打卡' } });
  await flush(); await flush();
  const [, method, body] = f.writes.find(call => call[0] === '/time/exceptions/resolve');
  assert.equal(method, 'POST'); assert.equal(body.reason, '主管确认漏打卡');
  assert.equal(body.items.length, 1); assert.equal(body.items[0].employeeId, 'e1'); assert.equal(new Date(body.items[0].markedAt).toISOString(), '2026-12-14T20:00:00.000Z');
  assert.ok(text(f.render()).includes('The mark falls in a closed period'), 'per-item failures are reported by name');
  const reader = setup({ permissions: ['attendance.read'], employeeId: null });
  assert.equal(nodes(reader.render()).some(n => n.type === 'input' && n.props.type === 'checkbox'), false, 'read-only managers cannot include marks');
});
test('timesheet status: HR reminds pending and stale employees in one click', async () => {
  const f = setup({ permissions: ['attendance.read', 'attendance.close_period'], employeeId: null });
  nodes(f.render()).find(n => n.props?.role === 'tab' && text(n) === L('tab_periods')).props.onClick();
  f.states.length = 5; // the hook mock keys state by call order: drop the previous tab's component state
  button(f.render(), L('ts_status')).props.onClick();
  await flush(); await flush();
  const remind = nodes(f.render()).find(n => n.type === 'button' && text(n) === i18n.timeLabel('zh-CN', 'ts_remind', { count: 2 }));
  assert.ok(remind, 'button counts pending + stale, not disputes');
  remind.props.onClick();
  await flush(); await flush();
  assert.ok(f.writes.some(call => call[0] === '/time/periods/p1/timesheets/remind' && call[1] === 'POST'));
  assert.ok(text(f.render()).includes(i18n.timeLabel('zh-CN', 'ts_reminded', { notified: 2 })));
});
test('presence board: totals and units first, then the people of the opened unit in its local time', () => {
  const f = setup({ permissions: ['attendance.read'], employeeId: null });
  nodes(f.render()).find(n => n.props?.role === 'tab' && text(n) === L('tab_presence')).props.onClick();
  f.states.length = 5;
  let shown = text(f.render());
  assert.ok(shown.includes('HUB-GRU · Guarulhos') && shown.includes(`${L('pr_NOT_ARRIVED')} 2`));
  assert.ok(shown.includes('America/Sao_Paulo'), 'times are in the site zone');
  button(f.render(), L('pr_open')).props.onClick();
  shown = text(f.render());
  assert.ok(f.reads.some(url => url === '/time/presence?orgUnitId=u1'));
  assert.ok(shown.includes('Ana') && shown.includes('08:02'), 'last mark shown in São Paulo time');
});
test('config forms send the same API bodies: shift create, site edit, clock, holiday and CCT rules', async () => {
  const f = setup({ permissions: ['attendance.read', 'attendance.manage', 'attendance.export'], tenantManage: true });
  const submit = async (tab, values, pick = n => n.type === 'form' && nodes(n).some(c => c.props?.name === 'code')) => {
    openTab(f, tab); f.states.length = 5;
    const form = nodes(f.render()).find(pick);
    form.props.onSubmit({ preventDefault() {}, currentTarget: { reset() {} }, values });
    await flush(); await flush();
    return f.writes.at(-1);
  };
  assert.deepEqual(await submit('shifts', { code: ' C1 ', name: 'Comercial', startTime: '08:00', endTime: '17:00', breakMinutes: '60', breakStartTime: '', active: 'on' }),
    ['/time/shifts', 'POST', { code: 'C1', name: 'Comercial', startTime: '08:00', endTime: '17:00', breakMinutes: 60, breakStartTime: '', active: true }]);
  assert.deepEqual(await submit('sites', { code: 'S1', name: 'Hub', latitude: '-23.5', longitude: '-46.6', radiusMeters: '150', timeZone: 'America/Sao_Paulo', stateCode: 'sp', cityCode: '3550308' }),
    ['/time/sites', 'POST', { code: 'S1', name: 'Hub', latitude: -23.5, longitude: -46.6, radiusMeters: 150, timeZone: 'America/Sao_Paulo', stateCode: 'SP', cityCode: '3550308', active: false }]);
  const [path, method, clock] = await submit('clocks', { code: 'HUB-9', name: 'Hub 9', kind: 'REP_P', serialNumber: '', timeZone: 'America/Sao_Paulo', employerDocument: '11.222.333/0001-81', employerName: '', inpiRegistration: 'BR1', orgUnitId: 'u1', active: 'on' }, n => n.type === 'form' && nodes(n).some(c => c.props?.name === 'kind'));
  assert.deepEqual([path, method], ['/time/clocks', 'POST']);
  assert.deepEqual(JSON.parse(JSON.stringify(clock)), { code: 'HUB-9', name: 'Hub 9', kind: 'REP_P', timeZone: 'America/Sao_Paulo', employerDocument: '11222333000181', inpiRegistration: 'BR1', orgUnitId: null, active: true }, 'empty optionals left out, REP-P never bound to a branch');
  const holiday = await submit('holidays', { date: '2026-01-25', name: 'Aniversário SP', stateCode: 'sp', cityCode: '3550308' }, n => n.type === 'form' && nodes(n).some(c => c.props?.name === 'date'));
  assert.deepEqual(holiday, ['/time/holidays', 'POST', { date: '2026-01-25', name: 'Aniversário SP', stateCode: 'SP', cityCode: '3550308', optional: false }]);
  const [rulesPath, rulesMethod, rules] = await submit('rules', { code: 'CCT-RJ', effectiveFrom: '2026-01-01', name: '', unionName: '', agreementRef: '', validUntil: '', legalReview: 'CONFIRMED', params: '{"overtimePremiumPercent":70}' });
  assert.deepEqual([rulesPath, rulesMethod, JSON.parse(JSON.stringify(rules))], ['/time/rules', 'PUT', { code: 'CCT-RJ', effectiveFrom: '2026-01-01', name: '', unionName: '', agreementRef: '', legalReview: 'CONFIRMED', params: { overtimePremiumPercent: 70 } }]);
});