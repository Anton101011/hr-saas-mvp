const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { Module, createRequire } = require('node:module'), ts = require('../../../node_modules/typescript'), React = createRequire(path.resolve(__dirname, '../package.json'))('react');
function load(overrides) { const filename = path.resolve(__dirname, '../components/AccountAdminPanel.tsx'); if (!fs.existsSync(filename)) return {}; const mod = new Module(filename); mod.filename = filename; mod.paths = Module._nodeModulePaths(path.dirname(filename)); const actual = mod.require.bind(mod); mod.require = name => overrides[name] ?? actual(name); mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: 1, target: 9, jsx: 4 } }).outputText, filename); return mod.exports; }
function nodes(n) { return !n || typeof n !== 'object' ? [] : Array.isArray(n) ? n.flatMap(nodes) : typeof n.type === 'function' ? nodes(n.type(n.props)) : [n, ...nodes(n.props?.children)]; }
function text(n) { return n == null || typeof n === 'boolean' ? '' : Array.isArray(n) ? n.map(text).join('') : typeof n !== 'object' ? String(n) : typeof n.type === 'function' ? text(n.type(n.props)) : text(n.props?.children); }
const account = { id: 'user', displayName: '既有账号', email: 'existing@example.test', status: 'ACTIVE', sessionVersion: 9, mustChangePassword: false };
function setup(linked = false) {
  let index = 0; const states = [], calls = [], reads = [];
  const Component = load({ react: { ...React, useState(initial) { const i = index++; if (!(i in states)) states[i] = initial; return [states[i], value => { states[i] = typeof value === 'function' ? value(states[i]) : value; }]; } }, './i18n/LocaleProvider': { useLocale: () => ({ locale: 'zh-CN' }) }, './workspace-api': { formData: e => e.values, useWorkspaceData: (_api, url) => { reads.push(url); return { data: !url ? null : url.startsWith('/employee-accounts/eligible') ? [account] : { linked, account: linked ? account : null }, error: '', loading: false }; } } }).AccountAdminPanel;
  return { calls, reads, render() { index = 0; assert.equal(typeof Component, 'function'); return Component({ api: async (...args) => { calls.push(args); return { account, temporaryPassword: 'OneTimeFixturePassword12345' }; }, employeeId: 'employee' }); } };
}
test('account linking uses dedicated scoped lookup and loaded session version without users directory', async () => {
  const s = setup(); let out = s.render(); const search = nodes(out).find(n => n.type === 'form' && n.props['aria-label'] === '查找可绑定账号'); assert.ok(search);
  search.props.onSubmit({ values: { search: 'existing' } }); out = s.render();
  assert.ok(s.reads.includes('/employee-accounts/eligible?employeeId=employee&search=existing')); assert.equal(s.reads.some(url => url?.startsWith('/users')), false);
  nodes(out).find(n => n.type === 'select' && n.props['aria-label'] === '可绑定账号').props.onChange({ target: { value: 'user' } });
  await nodes(s.render()).find(n => n.type === 'button' && text(n) === '绑定既有账号').props.onClick();
  assert.deepEqual(s.calls[0], ['/employees/employee/account/link', 'POST', { userId: 'user', expectedSessionVersion: 9 }]);
});
test('account reset uses loaded version and nonempty reason, temporary secret can be explicitly dismissed', async () => {
  const s = setup(true); const form = nodes(s.render()).find(n => n.type === 'form' && n.props['aria-label'] === '重置员工密码'); assert.ok(form);
  form.props.onSubmit({ values: { reason: '   ' } }); await new Promise(resolve => setImmediate(resolve)); assert.deepEqual(s.calls, []);
  nodes(s.render()).find(n => n.type === 'form' && n.props['aria-label'] === '重置员工密码').props.onSubmit({ values: { reason: '协助重置' } }); await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(s.calls[0], ['/employees/employee/account/reset-password', 'POST', { expectedSessionVersion: 9, reason: '协助重置' }]);
  assert.match(text(s.render()), /OneTimeFixturePassword12345/);
  nodes(s.render()).find(n => n.type === 'button' && text(n) === '已交付，清除临时密码').props.onClick(); assert.doesNotMatch(text(s.render()), /OneTimeFixturePassword12345/);
});
