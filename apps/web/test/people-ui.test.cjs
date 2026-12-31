const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), { Module, createRequire } = require('node:module');
const ts = require('../../../node_modules/typescript'), React = createRequire(path.resolve(__dirname, '../package.json'))('react');
function load(relative, overrides = {}) { const filename = path.resolve(__dirname, relative); if (!fs.existsSync(filename)) return {}; const mod = new Module(filename); mod.filename = filename; mod.paths = Module._nodeModulePaths(path.dirname(filename)); const actual = mod.require.bind(mod); mod.require = name => overrides[name] ?? actual(name); mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: 1, target: 9, jsx: 4 } }).outputText, filename); return mod.exports; }
function nodes(n) { return !n || typeof n !== 'object' ? [] : Array.isArray(n) ? n.flatMap(nodes) : typeof n.type === 'function' ? nodes(n.type(n.props)) : [n, ...nodes(n.props?.children)]; }
function text(n) { return n == null || typeof n === 'boolean' ? '' : Array.isArray(n) ? n.map(text).join('') : typeof n !== 'object' ? String(n) : typeof n.type === 'function' ? text(n.type(n.props)) : text(n.props?.children); }
const access = (readMode, editable) => ({ readMode, editable, source: 'FIELD_POLICY', writeSource: 'FIELD_POLICY' });
const detail = { id: 'e', employeeNo: 'E1', fullName: '员工', status: 'PRE_ONBOARDING', profileVersion: 7, canEditProfile: true, canConfirmArrival: true, canManageAccount: false, email: 'CANARY_HIDDEN_EMAIL', phone: 'CANARY_MASKED_PHONE', fieldAccess: { email: access('HIDDEN', true), phone: access('MASKED', true) }, orgUnit: null, position: null, hireDate: null };
function hooks() { let i = 0; const states = []; return { reset() { i = 0; }, state: { ...React, useState(initial) { const key = i++; if (!(key in states)) states[key] = initial; return [states[key], value => { states[key] = typeof value === 'function' ? value(states[key]) : value; }]; } } }; }
function people(data = detail, locale = 'zh-CN') {
  const h = hooks(), reads = [];
  const Component = load('../components/People.tsx', { react: h.state, './i18n/LocaleProvider': { useLocale: () => ({ locale }) }, './workspace-api': { formData: e => e.values, useWorkspaceData: (_api, url) => { reads.push(url); return { data: url?.startsWith('/employees?') ? { items: [data], total: 1 } : url === '/employees/e' ? data : null, error: '', loading: false }; } }, './AccountAdminPanel': { AccountAdminPanel: () => React.createElement('aside', null, '账号维护') }, './EmployeeChangeRequests': { EmployeeChangeRequests: () => null } }).People;
  return { reads, render() { h.reset(); assert.equal(typeof Component, 'function'); return Component({ api() {}, permissionCodes: ['employees.read', 'employees.update'] }); } };
}
test('people detail honors HIDDEN/MASKED even when editable and never backfills contacts', () => {
  const s = people(); nodes(s.render()).find(n => n.type === 'button' && text(n) === '查看员工档案').props.onClick(); const out = s.render();
  assert.doesNotMatch(text(out), /CANARY_HIDDEN_EMAIL|CANARY_MASKED_PHONE/);
  assert.equal(nodes(out).some(n => n.props?.name === 'email' || n.props?.name === 'phone'), false);
  assert.equal(text(out).includes('账号维护'), false);
});
test('profile patch includes only dirty permitted fields and requires explicit clear', () => {
  const { employeeProfilePatch } = load('../components/People.tsx', { './workspace-api': {}, './AccountAdminPanel': {}, './EmployeeChangeRequests': {}, './i18n/LocaleProvider': {} }); assert.equal(typeof employeeProfilePatch, 'function');
  const full = { ...detail, email: 'original@example.test', phone: null, fieldAccess: { email: access('FULL', true), phone: access('FULL', false) } };
  assert.deepEqual(employeeProfilePatch(full, { fullName: '员工改名', email: 'original@example.test', phone: 'not-allowed', reason: '更正' }), { expectedVersion: 7, reason: '更正', fullName: '员工改名' });
  assert.throws(() => employeeProfilePatch(full, { fullName: '员工', email: '', reason: '清空' }));
  assert.deepEqual(employeeProfilePatch(full, { fullName: '员工', email: '', clearEmail: 'on', reason: '清空' }), { expectedVersion: 7, reason: '清空', email: null });
  assert.throws(() => employeeProfilePatch(full, { fullName: '员工', email: 'original@example.test', reason: '未修改' }));
});
test('employee actions follow authoritative per-row flags rather than flat permission codes', () => {
  const s = people({ ...detail, canEditProfile: false, canConfirmArrival: false }); nodes(s.render()).find(n => n.type === 'button' && text(n) === '查看员工档案').props.onClick();
  const out = s.render(); assert.equal(nodes(out).some(n => n.type === 'form' && n.props['aria-label'] === '修改员工资料'), false); assert.equal(nodes(out).some(n => n.type === 'button' && text(n) === '确认到岗'), false);
});
test('personal profile reads an independent self endpoint and distinguishes unlinked state', () => {
  const h = hooks(), reads = [];
  const { MyProfile } = load('../components/MyProfile.tsx', { react: h.state, './i18n/LocaleProvider': { useLocale: () => ({ locale: 'zh-CN' }) }, './workspace-api': { useWorkspaceData: (_api, url) => { reads.push(url); return { data: { linked: false, asOf: '2026-11-19T00:00:00Z', profile: null }, error: '', loading: false }; } } }); assert.equal(typeof MyProfile, 'function');
  assert.match(text(MyProfile({ api() {} })), /尚未绑定员工档案/); assert.deepEqual(reads, ['/me/profile']);
});
test('create uses dedicated options without organization.read, resets dated choices and omits forbidden contacts', async () => {
  const h = hooks(), reads = [], writes = [];
  const Component = load('../components/People.tsx', { react: h.state, './i18n/LocaleProvider': { useLocale: () => ({ locale: 'zh-CN' }) }, './workspace-api': { formData: e => e.values, useWorkspaceData: (_api, url) => { reads.push(url); return { data: url === '/employees/form-metadata' ? { canCreate: true, fields: { email: { editable: false }, phone: { editable: true } } } : url?.startsWith('/employees/form-options') ? { orgUnits: [{ id: 'org', code: 'ORG', name: '组织', type: 'TEAM' }], positions: [{ id: 'position', code: 'POS', title: '岗位', orgUnitId: 'org' }] } : null, loading: false, error: '' }; } }, './AccountAdminPanel': { AccountAdminPanel: () => null }, './EmployeeChangeRequests': { EmployeeChangeRequests: () => null } }).People;
  const render = () => { h.reset(); return Component({ api: async (...args) => { writes.push(args); return { id: 'created' }; }, permissionCodes: ['employees.create'] }); };
  let out = render(); assert.equal(reads.some(url => url?.startsWith('/org-units') || url?.startsWith('/positions')), false);
  assert.equal(nodes(out).some(n => n.type === 'input' && n.props.name === 'email'), false);
  nodes(out).find(n => n.type === 'select' && n.props['aria-label'] === '入职组织').props.onChange({ target: { value: 'org' } });
  nodes(render()).find(n => n.type === 'select' && n.props['aria-label'] === '入职岗位').props.onChange({ target: { value: 'position' } });
  nodes(render()).find(n => n.type === 'input' && n.props.type === 'date').props.onChange({ target: { value: '2030-01-01' } }); out = render();
  assert.equal(nodes(out).find(n => n.type === 'select' && n.props['aria-label'] === '入职组织').props.value, '');
  assert.ok(reads.includes('/employees/form-options?asOf=2030-01-01T00%3A00%3A00.000Z'));
  nodes(out).find(n => n.type === 'select' && n.props['aria-label'] === '入职组织').props.onChange({ target: { value: 'org' } });
  nodes(render()).find(n => n.type === 'select' && n.props['aria-label'] === '入职岗位').props.onChange({ target: { value: 'position' } });
  nodes(render()).find(n => n.type === 'form' && n.props['aria-label'] === '新增员工档案').props.onSubmit({ values: { employeeNo: 'E2', fullName: '新员工', email: 'forbidden@example.test', phone: '', workloadFte: '0.5', hcUnits: '1' } });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(writes[0], ['/employees', 'POST', { employeeNo: 'E2', fullName: '新员工', orgUnitId: 'org', positionId: 'position', workloadFte: 0.5, hcUnits: 1, hireDate: '2030-01-01' }]);
});
test('mobile self profile reads only self projection and shares an explicitly limited summary', async () => {
  const h = hooks(), reads = [], shared = [], C = tag => ({ children, ...props }) => React.createElement(tag, props, children);
  const native = { ScrollView: C('scroll'), View: C('view'), Text: C('text'), RefreshControl: C('refresh'), Pressable: C('button'), ActivityIndicator: C('spinner'), StyleSheet: { create: value => value }, Share: { share: async value => shared.push(value) } };
  const profile = { id: 'e', employeeNo: 'E1', fullName: '本人', email: 'private@example.test', phone: '+551199999999', hireDate: '2026-01-01', status: 'ACTIVE', profileVersion: 1, organization: null, position: null };
  const Component = load('../../mobile/components/MyProfileScreen.tsx', { react: h.state, 'react-native': native, '../src/ui': load('../../mobile/src/ui.tsx', { './i18n': { useLocale: () => ({ locale: 'zh-CN' }) }, 'react-native': native }), '../src/i18n': { useLocale: () => ({ locale: 'zh-CN' }) }, '../src/use-remote': { useRemote: url => { reads.push(url); return { data: { linked: true, asOf: '2026-11-19T00:00:00Z', profile }, error: '', loading: false, reload() {} }; } } }).MyProfileScreen;
  const out = Component(); assert.deepEqual(reads, ['/me/profile']); assert.match(text(out), /不是完整档案文件下载/);
  await nodes(out).find(n => n.type === 'button' && text(n) === '分享个人信息摘要').props.onPress();
  assert.match(shared[0].message, /E1.*本人/); assert.doesNotMatch(shared[0].message, /private@example|551199999999/);
});
test('unchanged legacy whitespace is never normalized as an implicit dirty field', () => {
  const { employeeProfilePatch } = load('../components/People.tsx', { './workspace-api': {}, './AccountAdminPanel': {}, './EmployeeChangeRequests': {}, './i18n/LocaleProvider': {} });
  const legacy = { ...detail, fullName: ' 员工 ', email: ' original@example.test ', phone: null, fieldAccess: { email: access('FULL', true), phone: access('FULL', true) } };
  assert.deepEqual(employeeProfilePatch(legacy, { fullName: legacy.fullName, email: legacy.email, phone: '+5511222', reason: '补电话' }), { expectedVersion: 7, reason: '补电话', phone: '+5511222' });
});

test('employee management follows Brazilian Portuguese and Chinese labels and statuses', () => {
  const pt = people({ ...detail, status: 'ACTIVE' }, 'pt-BR'); const out = text(pt.render()); assert.match(out, /Colaboradores/); assert.match(out, /Ativo/);
  const zh = people({ ...detail, status: 'ACTIVE' }, 'zh-CN'); assert.match(text(zh.render()), /在职/);
});
