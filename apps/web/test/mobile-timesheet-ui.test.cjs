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
const time = load('../../../packages/i18n/src/time.ts');
const C = tag => ({ children, ...props }) => React.createElement(tag, props, children);
const native = { View: C('view'), Text: C('text'), TextInput: C('input') };
const ui = { ui: new Proxy({}, { get: () => ({}) }), Action: ({ title, onPress, disabled }) => React.createElement('button', { onPress, disabled }, title), RemoteStatus: () => null };
/** Hooks by call order across the whole tree, reset per render. */
function hooks() {
  let index = 0; const states = [];
  return { reset() { index = 0; }, react: { ...React, useEffect() {}, useState(initial) { const i = index++; if (!(i in states)) states[i] = typeof initial === 'function' ? initial() : initial; return [states[i], value => { states[i] = typeof value === 'function' ? value(states[i]) : value; }]; } } };
}
const summary = { workedMinutes: 9600, overtimeMinutes: 90, nightReducedMinutes: 0, restDayWorkMinutes: 0, absenceMinutes: 480, lateMinutes: 15, earlyLeaveMinutes: 0, interjornadaDeficitMinutes: 0, suppressedBreakMinutes: 0, absentDays: 1, missingMarkDays: 0, dsrLossWeeks: 1 };
const item = (ack = null) => ({ period: { id: 'p1', code: '2026-11', startDate: '2026-11-01', endDate: '2026-11-30', status: 'CLOSED' }, summary, contentHash: 'h'.repeat(64), ack, days: [{ workDate: '2026-11-03', status: 'NORMAL', firstMarkAt: '2026-11-03T11:00:00Z', lastMarkAt: '2026-11-03T20:00:00Z', workedMinutes: 480 }] });
function card(locale, items) {
  const h = hooks(), requests = [];
  const { TimesheetCard } = load('../../mobile/components/TimesheetCard.tsx', {
    react: h.react, 'react-native': native, '../src/ui': ui, '@northstar/i18n': time, './AttendanceCalendar': { STATUS_COLOR: {} },
    '../src/i18n': { useLocale: () => ({ locale }) },
    '../src/session': { useSession: () => ({ api: { request: async (url, init) => { requests.push([url, JSON.parse(init.body)]); return {}; } } }) },
    '../src/use-remote': { useRemote: () => ({ data: { linked: true, items }, loading: false, error: '', reload() {} }) },
  });
  return { requests, render: () => { h.reset(); return TimesheetCard(); } };
}
const press = (tree, label) => nodes(tree).find(node => node.type === 'button' && text(node) === label).props.onPress();

test('mobile timesheet: pending period shows totals and confirms with the shown hash', async () => {
  for (const locale of ['pt-BR', 'zh-CN']) {
    const L = key => time.timeLabel(locale, key);
    const { render, requests } = card(locale, [item()]);
    const shown = text(render());
    assert.ok(shown.includes(L('ts_title')) && shown.includes(L('ts_PENDING')) && shown.includes('2026-11'));
    assert.ok(shown.includes('160:00') || shown.includes('160h'), shown);
    press(render(), L('ts_details'));
    assert.ok(text(render()).includes('11-03'), 'days are listed');
    press(render(), L('ts_agree'));
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(requests, [['/time/me/timesheets/p1/ack', { agreed: true, contentHash: 'h'.repeat(64) }]]);
    if (locale === 'pt-BR') assert.doesNotMatch(text(render()), /[\u4e00-\u9fff]/);
  }
});

test('mobile timesheet: a dispute needs a reason; agreed periods offer no buttons; stale asks again', async () => {
  const L = key => time.timeLabel('zh-CN', key);
  const { render, requests } = card('zh-CN', [item()]);
  press(render(), L('ts_dispute'));
  const send = () => nodes(render()).find(node => node.type === 'button' && text(node) === L('ts_send'));
  assert.equal(send().props.disabled, true, 'no reason yet');
  nodes(render()).find(node => node.type === 'input').props.onChangeText('11月3日加班没算');
  assert.equal(send().props.disabled, false);
  send().props.onPress();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(requests[0][1], { agreed: false, contentHash: 'h'.repeat(64), comment: '11月3日加班没算' });
  const agreed = text(card('zh-CN', [item({ agreed: true, comment: null, ackedAt: '2026-12-01T10:00:00Z', stale: false })]).render());
  assert.ok(agreed.includes(L('ts_AGREED')) && !agreed.includes(L('ts_agree')));
  const stale = text(card('zh-CN', [item({ agreed: true, comment: null, ackedAt: '2026-12-01T10:00:00Z', stale: true })]).render());
  assert.ok(stale.includes(L('ts_STALE')) && stale.includes(L('ts_agree')));
});
