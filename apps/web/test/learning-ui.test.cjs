const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { Module, createRequire } = require('node:module');
const ts = require('../../../node_modules/typescript');
const React = createRequire(path.resolve(__dirname, '../package.json'))('react');
function load(relative, overrides = {}) {
  const filename = path.resolve(__dirname, relative); if (!fs.existsSync(filename)) return {};
  const mod = new Module(filename); mod.filename = filename; mod.paths = Module._nodeModulePaths(path.dirname(filename));
  const actual = mod.require.bind(mod); mod.require = name => overrides[name] ?? actual(name);
  mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: 1, target: 9, jsx: 4 } }).outputText, filename); return mod.exports;
}
function nodes(n) { return !n || typeof n !== 'object' ? [] : Array.isArray(n) ? n.flatMap(nodes) : typeof n.type === 'function' ? nodes(n.type(n.props)) : [n, ...nodes(n.props?.children)]; }
function text(n) { return n == null || typeof n === 'boolean' ? '' : Array.isArray(n) ? n.map(text).join('') : typeof n !== 'object' ? String(n) : typeof n.type === 'function' ? text(n.type(n.props)) : text(n.props?.children); }
const employee = { id: 'e', employeeNo: 'E1', fullName: '学习员工' };
// The web hook mock keys state by call order: keep this list in the order of Learning.tsx's useState calls.
const WEB_STATE = { mine: true, catalogOpen: false, catalogSearch: '', catalogCategory: '', status: '', dueState: '', page: 1, revision: 0, busy: false, error: '', message: '', query: '', search: '', selectedId: '' };
const webSeeds = values => Object.entries(WEB_STATE).map(([key, value]) => key in values ? values[key] : value);
const item = { id: 'plan', title: '学习计划标题', summary: '纯文本学习说明', dueDate: '2026-12-01', estimatedMinutes: null, status: 'ASSIGNED', completedAt: null, assignedAt: null, version: 7, employee };
function setup(platform, { permissions = ['learning.read', 'learning.assign', 'learning.update_self'], data = { items: [item], page: 1, pageSize: 20, total: 1, linked: true }, seeds = [], fail = false } = {}) {
  let index = 0; const states = [...seeds], reads = [], writes = [];
  const hooks = { ...React, useEffect() {}, useMemo: factory => factory(), useCallback: fn => fn, useState(initial) { const i = index++; if (!(i in states)) states[i] = initial; return [states[i], value => { states[i] = typeof value === 'function' ? value(states[i]) : value; }]; } };
  const remote = url => { reads.push(url); return { data: url?.startsWith('/learning-assignments/eligible-employees') ? [employee] : url && /^\/learning-assignments(\/mine)?\?/.test(url) ? data : null, loading: false, error: '', reload() {} }; };
  const api = async (...args) => { writes.push(args); if (fail) throw Error('版本已变更，请刷新'); return {}; };
  let Component;
  if (platform === 'web') Component = load('../components/Learning.tsx', { react: hooks, './LearningManagement': { LearningManagement: () => null }, './i18n/LocaleProvider': { useLocale: () => ({ locale: 'zh-CN' }) }, './workspace-api': { formData: event => event.values, useWorkspaceData: (_api, url) => remote(url) } }).Learning;
  else {
    const C = tag => ({ children, ...props }) => React.createElement(tag, props, children);
    const native = { ScrollView: C('scroll'), Text: C('text'), View: C('view'), RefreshControl: C('refresh'), Pressable: C('button'), ActivityIndicator: C('spinner'), StyleSheet: { create: value => value } };
    Component = load('../../mobile/components/LearningScreen.tsx', { react: hooks, 'react-native': native, 'expo-file-system': { File: class {}, Paths: { cache: {} } }, '../src/config': { mobileApiBase: 'http://localhost:4000/api/v1' }, '../src/ui': load('../../mobile/src/ui.tsx', { './i18n': { useLocale: () => ({ locale: 'zh-CN' }) }, 'react-native': native }), '../src/i18n': { useLocale: () => ({ locale: 'zh-CN' }) }, '../src/session': { useSession: () => ({ context: { user: { employeeId: 'e' }, permissionCodes: permissions, grants: [] }, api: { request: api } }) }, '../src/use-remote': { useRemote: remote } }).LearningScreen;
  }
  return { reads, writes, render() { index = 0; assert.equal(typeof Component, 'function'); return platform === 'web' ? Component({ api, file: async () => new Blob([]), permissionCodes: permissions, tenantPermissionCodes: [], employeeId: 'e' }) : Component({}); } };
}
for (const platform of ['web', 'mobile']) {
  test(`${platform} personal list shows raw due date and old unknown assigned time, then submits loaded version`, async () => {
    const s = setup(platform), out = s.render();
    assert.ok(s.reads.includes(platform === 'web' ? '/learning-assignments/mine?page=1&pageSize=20' : '/learning-assignments/mine?page=1&pageSize=50'));
    assert.match(text(out), /截止日期：2026-12-01/); assert.match(text(out), /分配时间：未知/); assert.match(text(out), /预计时长：未设置/);
    const start = nodes(out).find(n => n.type === 'button' && text(n) === '开始学习'); assert.ok(start); await (start.props.onClick || start.props.onPress)();
    assert.equal(s.writes[0][0], '/learning-assignments/plan');
    assert.deepEqual(platform === 'web' ? s.writes[0][2] : JSON.parse(s.writes[0][1].body), { expectedVersion: 7, status: 'IN_PROGRESS' });
  });
  test(`${platform} only own sequential actionable states can be updated`, () => {
    for (const [status, action] of [['IN_PROGRESS', '标记完成'], ['COMPLETED', null], ['CANCELLED', null]]) {
      const out = setup(platform, { data: { items: [{ ...item, status }], page: 1, pageSize: 20, total: 1, linked: true } }).render();
      assert.equal(nodes(out).filter(n => n.type === 'button' && ['开始学习', '标记完成'].includes(text(n))).length, action ? 1 : 0);
      if (action) assert.ok(nodes(out).some(n => text(n) === action));
    }
    const other = setup(platform, { data: { items: [{ ...item, employee: { ...employee, id: 'other' } }], linked: true, total: 1 } }).render();
    assert.equal(nodes(other).some(n => n.type === 'button' && text(n) === '开始学习'), false);
  });
  test(`${platform} read permission required and unlinked/empty states are distinct`, () => {
    const denied = setup(platform, { permissions: ['learning.update_self'] }); denied.render();
    assert.equal(denied.reads.some(url => url?.startsWith('/learning-assignments/mine')), false);
    assert.match(text(setup(platform, { data: { items: [], total: 0, linked: false } }).render()), /尚未绑定员工档案/);
    assert.match(text(setup(platform, { data: { items: [], total: 0, linked: true } }).render()), /暂无学习计划/);
  });
  test(`${platform} stale version failure retains real record and exposes refresh`, async () => {
    const s = setup(platform, { fail: true });
    const start = nodes(s.render()).find(n => n.type === 'button' && text(n) === '开始学习'); await (start.props.onClick || start.props.onPress)();
    assert.match(text(s.render()), /版本已变更/); assert.ok(nodes(s.render()).some(n => n.type === 'button' && text(n) === '开始学习'));
  });
}
test('web dedicated assign lookup requires assign permission and search clears an old selected target', () => {
  const s = setup('web', { seeds: webSeeds({ mine: true, query: 'E1', search: 'E1', selectedId: 'e' }) });
  const out = s.render(); assert.ok(s.reads.includes('/learning-assignments/eligible-employees?search=E1'));
  const form = nodes(out).find(n => n.type === 'form' && n.props['aria-label'] === '学习员工搜索');
  form.props.onSubmit({ preventDefault() {} });
  assert.equal(nodes(s.render()).find(n => n.type === 'select' && n.props['aria-label'] === '学习计划员工').props.value, '');
  const denied = setup('web', { permissions: ['learning.read'] }); denied.render();
  assert.equal(denied.reads.some(url => url?.includes('eligible-employees')), false);
});
test('web assignment validates integer duration and preserves date-only value in exact payload', async () => {
  const s = setup('web', { seeds: webSeeds({ mine: true, query: 'E1', search: 'E1', selectedId: 'e' }) });
  const form = nodes(s.render()).find(n => n.type === 'form' && n.props['aria-label'] === '分配学习计划'); assert.ok(form);
  form.props.onSubmit({ values: { title: '  新计划  ', summary: '', dueDate: '2026-12-01', estimatedMinutes: '1.5' } }); await new Promise(resolve => setImmediate(resolve)); assert.deepEqual(s.writes, []);
  nodes(s.render()).find(n => n.type === 'form' && n.props['aria-label'] === '分配学习计划').props.onSubmit({ values: { title: '  新计划  ', summary: '', dueDate: '2026-12-01', estimatedMinutes: '60' } }); await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(s.writes[0], ['/learning-assignments', 'POST', { employeeId: 'e', title: '新计划', dueDate: '2026-12-01', estimatedMinutes: 60, reminderOffsets: [] }]);
});
test('web cancellation requires a selected assign-scope employee and carries loaded version', async () => {
  const plainRead = setup('web', { seeds: webSeeds({ mine: false }) });
  assert.equal(nodes(plainRead.render()).some(n => n.type === 'button' && text(n) === '取消分配'), false);
  const qualified = setup('web', { seeds: webSeeds({ mine: false, query: 'E1', search: 'E1', selectedId: 'e' }) });
  const cancel = nodes(qualified.render()).find(n => n.type === 'button' && text(n) === '取消分配'); assert.ok(cancel);
  await cancel.props.onClick();
  assert.deepEqual(qualified.writes[0], ['/learning-assignments/plan/cancel', 'POST', { expectedVersion: 7 }]);
  const complete = setup('web', { seeds: webSeeds({ mine: false, query: 'E1', search: 'E1', selectedId: 'e' }), data: { items: [{ ...item, status: 'COMPLETED' }], total: 1 } });
  assert.equal(nodes(complete.render()).some(n => n.type === 'button' && text(n) === '取消分配'), false);
});
test('web assignment lookup works without employees.read or learning.read', () => {
  const s = setup('web', { permissions: ['learning.assign'], seeds: webSeeds({ mine: true, query: 'E1', search: 'E1', selectedId: 'e' }) });
  assert.ok(nodes(s.render()).some(n => n.type === 'form' && n.props['aria-label'] === '分配学习计划'));
  assert.ok(s.reads.includes('/learning-assignments/eligible-employees?search=E1'));
  assert.equal(s.reads.some(url => url?.startsWith('/employees') || url?.startsWith('/learning-assignments/mine')), false);
});
