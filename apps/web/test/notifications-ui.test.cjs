const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Module, createRequire } = require('node:module');
const ts = require('../../../node_modules/typescript');
const React = createRequire(path.resolve(__dirname, '../package.json'))('react');
function load(relative, overrides = {}) {
  const filename = path.resolve(__dirname, relative);
  if (!fs.existsSync(filename)) return {};
  const mod = new Module(filename); mod.filename = filename;
  mod.paths = Module._nodeModulePaths(path.dirname(filename));
  const actual = mod.require.bind(mod);
  mod.require = name => overrides[name] ?? actual(name);
  mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: 1, target: 9, jsx: 4 } }).outputText, filename);
  return mod.exports;
}
function nodes(n) {
  if (!n || typeof n !== 'object') return [];
  if (Array.isArray(n)) return n.flatMap(nodes);
  if (typeof n.type === 'function') return nodes(n.type(n.props));
  return [n, ...nodes(n.props?.children)];
}
function text(n) {
  if (n == null || typeof n === 'boolean') return '';
  if (Array.isArray(n)) return n.map(text).join('');
  if (typeof n !== 'object') return String(n);
  return typeof n.type === 'function' ? text(n.type(n.props)) : text(n.props?.children);
}
const notification = { id: 'n1', eventType: 'APPROVAL_FINISHED', title: '审批通知', body: '<img src=x onerror=alert(1)>普通通知', businessType: 'UNTRUSTED_ROUTE', businessId: 'other', readAt: null, createdAt: '2026-11-15T00:00:00Z' };
const pageData = { items: [notification], page: 1, pageSize: 20, total: 25, unreadCount: 3 };
function setup(platform, { data = pageData, error = '', loading = false, permitted = true, reject = false, seeds = [] } = {}) {
  let index = 0, reloads = 0;
  const states = [...seeds], reads = [], writes = [], navigations = [];
  const state = { ...React, useState(initial) { const i = index++; if (!(i in states)) states[i] = initial; return [states[i], value => { states[i] = typeof value === 'function' ? value(states[i]) : value; }]; } };
  const api = async (...args) => { writes.push(args); if (reject) throw Error('标记已读失败'); return { ...notification, readAt: '2026-11-15T01:00:00Z' }; };
  let Component;
  if (platform === 'web') {
    Component = load('../components/Notifications.tsx', { react: state, 'next/navigation': { useRouter: () => ({ push: url => navigations.push(url) }) }, './i18n/LocaleProvider': { useLocale: () => ({ locale: 'zh-CN' }) }, './workspace-api': { useWorkspaceData: (_api, url) => { reads.push(url); return { data, error, loading }; } } }).Notifications;
  } else {
    const C = tag => ({ children, ...props }) => React.createElement(tag, props, children);
    const native = { ScrollView: C('scroll'), Text: C('text'), View: C('view'), RefreshControl: C('refresh'), Pressable: C('pressable'), ActivityIndicator: C('spinner'), StyleSheet: { create: value => value } };
    const ui = load('../../mobile/src/ui.tsx', { './i18n': { useLocale: () => ({ locale: 'zh-CN' }) }, 'react-native': native });
    Component = load('../../mobile/components/NotificationsScreen.tsx', { react: state, 'react-native': native, '../src/ui': ui, '../src/i18n': { useLocale: () => ({ locale: 'zh-CN' }) }, '../src/session': { useSession: () => ({ context: { user: { employeeId: null }, permissionCodes: permitted ? ['notifications.read_self'] : [] }, api: { request: api } }) }, '../src/use-remote': { useRemote: url => { reads.push(url); return { data: url ? data : null, error, loading, reload() { reloads++; } }; } } }).NotificationsScreen;
  }
  return { reads, writes, states, navigations, get reloads() { return reloads; }, render() { index = 0; assert.equal(typeof Component, 'function'); return platform === 'web' ? Component({ api }) : Component({ onNavigate: (tab, target) => navigations.push([tab, target]) }); } };
}
function button(out, platform, label) { return nodes(out).find(n => n.type === (platform === 'web' ? 'button' : 'pressable') && text(n) === label); }
for (const platform of ['web', 'mobile']) {
  test(`${platform} reads only notification page and renders untrusted body as text without business links`, () => {
    const s = setup(platform), out = s.render();
    assert.deepEqual(s.reads, ['/notifications?page=1&pageSize=20&unreadOnly=false']);
    assert.match(text(out), /未读 3 条/);
    assert.match(text(out), /<img src=x onerror=alert\(1\)>普通通知/);
    assert.equal(nodes(out).some(n => n.type === 'a' || n.type === 'img' || n.props?.dangerouslySetInnerHTML), false);
    assert.ok(button(out, platform, '标记已读'));
  });
  test(`${platform} pagination and unread filter reset page correctly`, () => {
    const s = setup(platform);
    const next = button(s.render(), platform, '下一页');
    (next.props.onClick || next.props.onPress)();
    s.render(); assert.equal(s.reads.at(-1), '/notifications?page=2&pageSize=20&unreadOnly=false');
    const filter = button(s.render(), platform, '仅看未读');
    (filter.props.onClick || filter.props.onPress)();
    s.render(); assert.equal(s.reads.at(-1), '/notifications?page=1&pageSize=20&unreadOnly=true');
  });
  test(`${platform} read mutation failure preserves unread record and supports retry`, async () => {
    const s = setup(platform, { reject: true });
    const mark = button(s.render(), platform, '标记已读');
    await (mark.props.onClick || mark.props.onPress)();
    const out = s.render();
    assert.match(text(out), /标记已读失败/);
    assert.ok(button(out, platform, '标记已读'));
    assert.equal(s.writes[0][0], '/notifications/n1/read');
    assert.equal(s.reloads, 0);
  });
  test(`${platform} mark read uses POST with local refresh and excludes already-read records`, async () => {
    const s = setup(platform);
    const mark = button(s.render(), platform, '标记已读');
    await (mark.props.onClick || mark.props.onPress)();
    assert.equal(s.writes[0][0], '/notifications/n1/read');
    assert.equal(platform === 'web' ? s.writes[0][1] : s.writes[0][1].method, 'POST');
    if (platform === 'mobile') assert.equal(s.reloads, 1);
    const read = setup(platform, { data: { ...pageData, items: [{ ...notification, readAt: '2026-11-15T01:00:00Z' }] } });
    assert.equal(button(read.render(), platform, '标记已读'), undefined);
  });
  test(`${platform} empty and error states remain retryable and busy controls disabled`, () => {
    const empty = setup(platform, { data: { ...pageData, items: [], total: 0 } });
    assert.match(text(empty.render()), /暂无通知/);
    const failure = setup(platform, { data: null, error: '通知读取失败' });
    assert.match(text(failure.render()), /通知读取失败/);
    const busy = setup(platform, { loading: true });
    const next = button(busy.render(), platform, '下一页');
    assert.equal(next.props.disabled, true);
  });
}
test('mobile notification access does not require employee binding and refuses absent permission', () => {
  assert.match(text(setup('mobile').render()), /审批通知/);
  const denied = setup('mobile', { permitted: false });
  const out = denied.render();
  assert.deepEqual(denied.reads, [null]);
  assert.match(text(out), /未开通消息查看权限/);
  assert.equal(button(out, 'mobile', '标记已读'), undefined);
});
for (const platform of ['web', 'mobile']) {
  test(`${platform} reading the final unread item on a later page returns to the prior page`, async () => {
    const s = setup(platform, { seeds: platform === 'web' ? [2, true, 0, false, ''] : [2, true, false, ''], data: { ...pageData, page: 2, total: 21, items: [notification] } });
    const mark = button(s.render(), platform, '标记已读');
    await (mark.props.onClick || mark.props.onPress)();
    s.render();
    assert.equal(s.reads.at(-1), '/notifications?page=1&pageSize=20&unreadOnly=true');
  });
}
