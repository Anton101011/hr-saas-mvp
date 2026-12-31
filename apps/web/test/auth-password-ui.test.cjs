const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), { Module, createRequire } = require('node:module');
const ts = require('../../../node_modules/typescript'), React = createRequire(path.resolve(__dirname, '../package.json'))('react');
function load(relative, overrides = {}) {
  const filename = path.resolve(__dirname, relative); if (!fs.existsSync(filename)) return {};
  const mod = new Module(filename); mod.filename = filename; mod.paths = Module._nodeModulePaths(path.dirname(filename));
  const actual = mod.require.bind(mod); mod.require = name => overrides[name] ?? actual(name);
  mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: 1, target: 9, jsx: 4 } }).outputText, filename); return mod.exports;
}
function webLocale(locale) { const catalogs = load('../../../packages/i18n/src/catalogs.ts').catalogs; return { useLocale: () => ({ locale, setLocale() {}, t: (current, key) => catalogs[current][key] ?? key }) }; }
function harness() {
  let index = 0, refIndex = 0; const states = [], refs = [];
  return { states, hooks: { ...React, useState(initial) { const i = index++; if (!(i in states)) states[i] = typeof initial === 'function' ? initial() : initial; return [states[i], value => { states[i] = typeof value === 'function' ? value(states[i]) : value; }]; }, useRef(initial) { const i = refIndex++; refs[i] ||= { current: initial }; return refs[i]; }, useCallback: fn => fn, useMemo: fn => fn(), useEffect() {} }, render(fn) { index = 0; refIndex = 0; return fn(); } };
}
test('web limited login never requests me and successful password change returns to login without token', async () => {
  const h = harness(), calls = [], Login = () => null, Password = () => null;
  const Component = load('../components/layout/WorkspaceSession.tsx', { react: h.hooks, '../workspace-permissions': { hasWorkspacePermission: () => false }, '../i18n/LocaleProvider': { useLocale: () => ({ locale: 'zh-CN', setLocale() {} }) }, '../workspace-api': { WorkspaceApiError: class extends Error { constructor(message, status, code, fieldErrors = []) { super(message); this.status = status; this.code = code; this.fieldErrors = fieldErrors; } } }, '../WorkspaceLogin': { WorkspaceLogin: Login }, '../WorkspacePasswordChange': { WorkspacePasswordChange: Password } }).WorkspaceSessionProvider;
  const originalFetch = global.fetch, originalFormData = global.FormData;
  global.FormData = class extends Map { constructor(values) { super(Object.entries(values)); } };
  global.fetch = async (url, init) => { calls.push({ url, init }); return { ok: true, status: 200, json: async () => url.endsWith('/auth/login') ? { accessToken: 'limited-web', passwordChangeRequired: true } : { changed: true, reauthenticate: true } }; };
  try {
    let out = h.render(() => Component({ children: 'business' }));
    await out.props.submit({ preventDefault() {}, currentTarget: { account: 'employee', password: 'Temporary fixture' } });
    out = h.render(() => Component({ children: 'business' }));
    assert.equal(out.type, Password); assert.deepEqual(calls.map(call => call.url), ['/api/v1/auth/login']);
    await out.props.changePassword('Temporary fixture', '  New fixture password  ');
    out = h.render(() => Component({ children: 'business' })); assert.equal(out.type, Login);
    assert.deepEqual(calls.map(call => call.url), ['/api/v1/auth/login', '/api/v1/auth/password']);
    assert.equal(calls[1].init.headers.Authorization, 'Bearer limited-web');
    assert.deepEqual(JSON.parse(calls[1].init.body), { currentPassword: 'Temporary fixture', newPassword: '  New fixture password  ' });
    assert.equal(h.states.includes('limited-web'), false); assert.equal(JSON.stringify(h.states).includes('fixture password'), false);
  } finally { global.fetch = originalFetch; global.FormData = originalFormData; }
});
test('mobile limited login has no business api/context and clears limited token after change', async () => {
  const h = harness(), calls = [];
  class ApiClient { constructor(_base, token) { this.token = token; } async request(url, init) { calls.push({ url, token: this.token, init }); if (url === '/auth/login') return { accessToken: 'limited-mobile', passwordChangeRequired: true }; if (url === '/auth/password') return { changed: true, reauthenticate: true }; throw Error('Unexpected business read'); } }
  const Component = load('../../mobile/src/session.tsx', { react: h.hooks, './i18n': { useLocale: () => ({ setLocale() {} }) }, './api': { ApiClient }, './config': { mobileApiBase: 'https://fixture.invalid/api/v1' } }).SessionProvider;
  let out = h.render(() => Component({ children: 'business' })); await out.props.value.login('employee', 'Temporary fixture');
  out = h.render(() => Component({ children: 'business' })); assert.equal(out.props.value.passwordChangeRequired, true); assert.equal(out.props.value.context, null); assert.equal(out.props.value.api, null);
  assert.deepEqual(calls.map(call => call.url), ['/auth/login']);
  await out.props.value.changePassword('Temporary fixture', 'New fixture password');
  out = h.render(() => Component({ children: 'business' })); assert.equal(out.props.value.passwordChangeRequired, false); assert.equal(out.props.value.context, null); assert.equal(out.props.value.api, null); assert.equal(h.states.includes('limited-mobile'), false);
  assert.deepEqual(calls.map(call => call.url), ['/auth/login', '/auth/password']);
});
test('web password form validates confirmation without inventing a complexity rule', async () => {
  const h = harness(), calls = [];
  const Component = load('../components/WorkspacePasswordChange.tsx', { react: h.hooks, './i18n/LocaleProvider': webLocale('zh-CN'), './workspace-api': { formData: event => event.values } }).WorkspacePasswordChange;
  assert.equal(typeof Component, 'function');
  function nodes(n) { return !n || typeof n !== 'object' ? [] : Array.isArray(n) ? n.flatMap(nodes) : [n, ...nodes(n.props?.children)]; }
  let out = h.render(() => Component({ changePassword: async (...args) => calls.push(args), cancel() {} }));
  await nodes(out).find(n => n.type === 'form').props.onSubmit({ values: { currentPassword: 'temporary', newPassword: 'abcdefghijkl', confirmation: 'mismatch' } }); assert.deepEqual(calls, []);
  out = h.render(() => Component({ changePassword: async (...args) => calls.push(args), cancel() {} }));
  await nodes(out).find(n => n.type === 'form').props.onSubmit({ values: { currentPassword: 'temporary', newPassword: 'abcdefghijkl', confirmation: 'abcdefghijkl' } });
  assert.deepEqual(calls, [['temporary', 'abcdefghijkl']]);
});
test('mobile login routes a limited session into the password screen before business UI', () => {
  const h = harness(), Password = () => null, C = () => null;
  const Component = load('../../mobile/components/LoginScreen.tsx', { react: h.hooks, '../src/i18n': { useLocale: () => ({ locale: 'pt-BR', setLocale() {}, t: (_locale, key) => key, formatDate: () => '' }) }, 'react-native': { KeyboardAvoidingView: C, ScrollView: C, Text: C, TextInput: C, View: C, Platform: { OS: 'ios' } }, '../src/ui': { ui: {}, Action: C }, './PasswordChangeScreen': { PasswordChangeScreen: Password }, '../src/session': { useSession: () => ({ passwordChangeRequired: true, login() {} }) } }).LoginScreen;
  assert.equal(h.render(() => Component()).type, Password);
});
test('mobile password screen follows new length and different-password rules and preserves spaces', async () => {
  const h = harness(), calls = [], C = tag => ({ children, ...props }) => React.createElement(tag, props, children);
  const native = { KeyboardAvoidingView: C('keyboard'), ScrollView: C('scroll'), Text: C('text'), TextInput: C('input'), View: C('view'), Pressable: C('button'), ActivityIndicator: C('spinner'), StyleSheet: { create: value => value }, Platform: { OS: 'ios' } };
  const catalogs = load('../../../packages/i18n/src/catalogs.ts').catalogs;
  const Component = load('../../mobile/components/PasswordChangeScreen.tsx', { react: h.hooks, 'react-native': native, '../src/ui': load('../../mobile/src/ui.tsx', { './i18n': { useLocale: () => ({ locale: 'zh-CN' }) }, 'react-native': native }), '../src/session': { useSession: () => ({ changePassword: async (...args) => calls.push(args), logout() {} }) }, '../src/i18n': { useLocale: () => ({ locale: 'zh-CN', t: (_locale, key) => catalogs['zh-CN'][key] ?? key }) } }).PasswordChangeScreen;
  function nodes(n) { return !n || typeof n !== 'object' ? [] : Array.isArray(n) ? n.flatMap(nodes) : typeof n.type === 'function' ? nodes(n.type(n.props)) : [n, ...nodes(n.props?.children)]; }
  function render() { return h.render(() => Component()); }
  function input(label, value) { nodes(render()).find(n => n.type === 'input' && n.props.accessibilityLabel === label).props.onChangeText(value); }
  async function submit() { await nodes(render()).find(n => n.type === 'button' && !n.props.disabled && n.props.children?.props?.children === '修改密码并重新登录').props.onPress(); }
  input('当前密码', 'a'); input('新密码', 'abcdefgh'); input('确认新密码', 'abcdefgh'); await submit(); assert.deepEqual(calls, []);
  input('新密码', '  abcdefghijkl  '); input('确认新密码', '  abcdefghijkl  '); await submit(); assert.deepEqual(calls, [['a', '  abcdefghijkl  ']]);
});
test('mobile password screen uses Brazilian Portuguese for visible fields and validation', async () => {
  const h = harness(), C = tag => ({ children, ...props }) => React.createElement(tag, props, children), catalog = load('../../../packages/i18n/src/catalogs.ts').catalogs['pt-BR'];
  const native = { KeyboardAvoidingView: C('keyboard'), ScrollView: C('scroll'), Text: C('text'), TextInput: C('input'), View: C('view'), Pressable: C('button'), ActivityIndicator: C('spinner'), StyleSheet: { create: value => value }, Platform: { OS: 'ios' } };
  const Component = load('../../mobile/components/PasswordChangeScreen.tsx', { react: h.hooks, 'react-native': native, '../src/ui': load('../../mobile/src/ui.tsx', { './i18n': { useLocale: () => ({ locale: 'zh-CN' }) }, 'react-native': native }), '../src/session': { useSession: () => ({ changePassword: async () => {}, logout() {} }) }, '../src/i18n': { useLocale: () => ({ locale: 'pt-BR', t: (_locale, key) => catalog[key] ?? key }) } }).PasswordChangeScreen;
  function nodes(n) { return !n || typeof n !== 'object' ? [] : Array.isArray(n) ? n.flatMap(nodes) : typeof n.type === 'function' ? nodes(n.type(n.props)) : [n, ...nodes(n.props?.children)]; }
  const output = nodes(h.render(() => Component({ force: false })));
  assert.ok(output.some(node => node.type === 'text' && node.props.children === 'Alterar senha'));
  assert.ok(output.some(node => node.type === 'input' && node.props.accessibilityLabel === 'Senha atual'));
  assert.ok(!output.some(node => node.type === 'text' && /[\u3400-\u9fff]/.test(String(node.props.children))));
});
test('web ordinary session exposes changePassword using ACCESS and clears session on success', async () => {
  const h = harness(), calls = [], Login = () => null;
  const Component = load('../components/layout/WorkspaceSession.tsx', { react: h.hooks, '../workspace-permissions': { hasWorkspacePermission: () => false }, '../i18n/LocaleProvider': { useLocale: () => ({ locale: 'zh-CN', setLocale() {} }) }, '../workspace-api': { WorkspaceApiError: class extends Error { constructor(message, status, code, fieldErrors = []) { super(message); this.status = status; this.code = code; this.fieldErrors = fieldErrors; } } }, '../WorkspaceLogin': { WorkspaceLogin: Login }, '../WorkspacePasswordChange': { WorkspacePasswordChange() {} } }).WorkspaceSessionProvider;
  const originalFetch = global.fetch, originalFormData = global.FormData;
  global.FormData = class extends Map { constructor(values) { super(Object.entries(values)); } };
  global.fetch = async (url, init) => { calls.push({ url, init }); return { ok: true, status: 200, json: async () => url.endsWith('/auth/login') ? { accessToken: 'normal-web', passwordChangeRequired: false } : url.endsWith('/me') ? { user: { id: 'me' }, permissionCodes: [], grants: [] } : { changed: true, reauthenticate: true } }; };
  try {
    await h.render(() => Component({ children: null })).props.submit({ preventDefault() {}, currentTarget: { account: 'normal', password: 'oldpassword' } });
    const session = h.render(() => Component({ children: null })).props.value; assert.equal(typeof session.changePassword, 'function');
    await session.changePassword('oldpassword', 'abcdefghijkl');
    assert.equal(calls.at(-1).init.headers.Authorization, 'Bearer normal-web'); assert.equal(h.render(() => Component({ children: null })).type, Login); assert.equal(h.states.includes('normal-web'), false);
  } finally { global.fetch = originalFetch; global.FormData = originalFormData; }
});
test('mobile ordinary session uses ACCESS for the same password change flow', async () => {
  const h = harness(), calls = [];
  class ApiClient { constructor(_base, token) { this.token = token; } async request(url, init) { calls.push({ url, token: this.token, init }); return url === '/auth/login' ? { accessToken: 'normal-mobile', passwordChangeRequired: false } : url === '/me' ? { user: { id: 'me' }, permissionCodes: [], grants: [] } : { changed: true, reauthenticate: true }; } }
  const Component = load('../../mobile/src/session.tsx', { react: h.hooks, './i18n': { useLocale: () => ({ setLocale() {} }) }, './api': { ApiClient }, './config': { mobileApiBase: 'https://fixture.invalid/api/v1' } }).SessionProvider;
  await h.render(() => Component({ children: null })).props.value.login('normal', 'oldpassword');
  await h.render(() => Component({ children: null })).props.value.changePassword('oldpassword', 'abcdefghijkl');
  assert.equal(calls.at(-1).token, 'normal-mobile'); const out = h.render(() => Component({ children: null })); assert.equal(out.props.value.context, null); assert.equal(out.props.value.api, null);
});
test('web ordinary password form is compact for a drawer', () => {
  const h = harness(), Component = load('../components/WorkspacePasswordChange.tsx', { react: h.hooks, './i18n/LocaleProvider': webLocale('zh-CN'), './workspace-api': {} }).WorkspacePasswordChange;
  const out = Component({ force: false, changePassword() {}, cancel() {} }); assert.notEqual(out.type, 'main'); assert.notEqual(out.props.className, 'login-shell');
});
