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
  const mod = new Module(filename);
  mod.filename = filename;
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
const member = { id: 'member-1', version: 7, plannedFte: null };
test('allocation editor keeps null distinct from zero and submits the loaded member version', async () => {
  const calls = [];
  const { ProjectAllocationEditor } = load('../components/organization/ProjectAllocationEditor.tsx', {
    '../i18n/LocaleProvider': { useLocale: () => ({ locale: 'zh-CN' }) }, '../workspace-api': { formData: event => event.values },
  });
  assert.equal(typeof ProjectAllocationEditor, 'function');
  const props = { member, busy: false, write: async (...args) => calls.push(args) };
  for (const plannedFte of ['', '0', '0.375']) {
    const out = ProjectAllocationEditor(props);
    const fields = nodes(out);
    const input = fields.find(n => n.type === 'input' && n.props.name === 'plannedFte');
    assert.equal(input.props.min, 0);
    assert.equal(input.props.max, 1);
    assert.equal(input.props.step, '0.001');
    assert.equal(input.props.defaultValue, '');
    const reason = fields.find(n => n.type === 'input' && n.props.name === 'reason');
    assert.equal(reason.props.minLength, 3);
    assert.equal(reason.props.maxLength, 500);
    await fields.find(n => n.type === 'form').props.onSubmit({ values: { plannedFte, effectiveAt: '', reason: '调整计划投入' } });
    assert.deepEqual(calls.at(-1), ['/organization/virtual-memberships/member-1/allocation', { expectedVersion: 7, plannedFte: plannedFte === '' ? null : Number(plannedFte), reason: '调整计划投入' }]);
  }
  const out = ProjectAllocationEditor({ ...props, member: { ...member, plannedFte: 0 } });
  assert.equal(nodes(out).find(n => n.props.name === 'plannedFte').props.defaultValue, 0);
  await nodes(out).find(n => n.type === 'form').props.onSubmit({ values: { plannedFte: '0.2', effectiveAt: '2027-01-01T09:00', reason: '预约计划投入' } });
  assert.equal(calls.at(-1)[1].effectiveAt, new Date('2027-01-01T09:00').toISOString());
});
const view = { evaluatedAt: '2026-11-01T00:00:00Z', linked: true, items: [
  { id: 'zero', memberRole: '开发', plannedFte: 0, validFrom: '2026-01-01T00:00:00Z', validTo: null, organization: { type: 'PROJECT', name: '零投入项目', code: 'P0' } },
  { id: 'unknown', memberRole: '顾问', validFrom: '2026-01-01T00:00:00Z', validTo: null, organization: { type: 'PROJECT', name: '未知投入项目', code: 'PU' } },
  { id: 'committee', memberRole: '委员', plannedFte: 1, validFrom: '2026-01-01T00:00:00Z', validTo: null, organization: { type: 'COMMITTEE', name: '委员会', code: 'C' } },
] };
const state = { ...React, useState: initial => [initial, () => {}] };
const catalogs = load('../../../packages/i18n/src/catalogs.ts').catalogs;
const localeMock = { useLocale: () => ({ locale: 'zh-CN', t: (_locale, key, values = {}) => Object.entries(values).reduce((message, [name, value]) => message.replace(`{${name}}`, String(value)), catalogs['zh-CN'][key] ?? key), formatDate: (_locale, value) => new Date(value).toLocaleDateString('zh-CN'), formatNumber: (_locale, value) => new Intl.NumberFormat('zh-CN').format(value) }) };
function renderSelf(platform, data) {
  if (platform === 'web') return load('../components/MyVirtualOrganizations.tsx', { './i18n/LocaleProvider': { useLocale: () => ({ locale: 'zh-CN' }) }, react: state, './workspace-api': { useWorkspaceData: () => ({ data, loading: false, error: '' }) } }).MyVirtualOrganizations({ api() {} });
  const C = tag => ({ children, ...props }) => React.createElement(tag, props, children);
  return load('../../mobile/components/MyVirtualOrganizationsScreen.tsx', { 'react-native': { ScrollView: C('scroll'), View: C('view'), Text: C('text'), RefreshControl: C('refresh') }, '../src/ui': { ui: {}, RemoteStatus: () => null }, '../src/use-remote': { useRemote: () => ({ data, loading: false, error: '', reload() {} }) }, '../src/i18n': localeMock }).MyVirtualOrganizationsScreen();
}
for (const platform of ['web', 'mobile']) {
  test(`${platform} self view distinguishes explicit zero, missing allocation and partial coverage`, () => {
    const out = text(renderSelf(platform, view));
    assert.match(out, /计划投入：0 FTE/);
    assert.match(out, /计划投入：未知/);
    assert.match(out, /主岗容量：未知/);
    assert.doesNotMatch(out, /计划投入：1 FTE/);
    assert.doesNotMatch(out, /投入比例.*尚未配置/);
    const partial = text(renderSelf(platform, { ...view, allocation: { primaryFte: 1, knownProjectFte: 0.3, unknownProjectCount: 1, availableFte: null, status: 'UNKNOWN' } }));
    assert.match(partial, /已知项目计划投入：0.3 FTE/);
    assert.match(partial, /未知投入项目：1/);
    assert.match(partial, /可用容量：未知/);
    const complete = text(renderSelf(platform, { ...view, allocation: { primaryFte: 0.8, knownProjectFte: 0.8, unknownProjectCount: 0, availableFte: 0, status: 'FULL' } }));
    assert.match(complete, /可用容量：0 FTE/);
    assert.match(complete, /实际工时/);
    for (const [status, label] of Object.entries({ UNKNOWN: '待完善投入资料', AVAILABLE: '有可用容量', FULL: '计划投入已满', OVERALLOCATED: '已知计划投入超额' })) {
      const output = text(renderSelf(platform, { ...view, allocation: { primaryFte: 0.8, knownProjectFte: 1, unknownProjectCount: 0, availableFte: -0.2, status } }));
      assert.ok(output.includes(label), `${platform} shows allocation status ${status}`);
    }
  });
}

test('catalog restricts allocation editors to writable open project periods and retains historical values', () => {
  const fixture = [
    { ...member, employeeId: 'e', memberRole: '当前成员', validFrom: '2026-01-01T00:00:00Z', validTo: null },
    { ...member, id: 'past', employeeId: 'e', memberRole: '历史成员', plannedFte: 0, validFrom: '2026-01-01T00:00:00Z', validTo: '2026-01-02T00:00:00Z' },
    { ...member, id: 'cancelled', employeeId: 'e', memberRole: '取消成员', validFrom: '2026-01-01T00:00:00Z', validTo: null, cancelledAt: '2026-01-01T00:00:00Z' },
  ];
  const editor = load('../components/organization/ProjectAllocationEditor.tsx', { '../i18n/LocaleProvider': { useLocale: () => ({ locale: 'zh-CN' }) }, '../workspace-api': { formData: event => event.values } });
  function render(type, canUpdate = true, canManageAllocations = canUpdate) {
    let stateIndex = 0;
    const reads = [];
    const { OrganizationCatalog } = load('../components/organization/OrganizationCatalog.tsx', {
      '../i18n/LocaleProvider': { useLocale: () => ({ locale: 'zh-CN' }) },
      react: { ...React, useState: initial => [['virtualOrgs', 'project'][stateIndex++] ?? initial, () => {}] },
      '../workspace-api': { formData: event => event.values, useWorkspaceData: (_api, url) => { reads.push(url); return { data: url?.endsWith('/members') ? fixture : null, error: '', loading: false }; } },
      './ProjectAllocationEditor': editor,
    });
    const out = OrganizationCatalog({ api() {}, write() {}, revision: 0, busy: false, catalog: { virtualOrgs: [{ id: 'project', name: '投入项目', type }] }, error: '', canCreate: false, canUpdate, canManageAllocations, canReadEmployees: false });
    assert.equal(reads.some(url => url?.startsWith('/employees')), false);
    return out;
  }
  const project = render('PROJECT');
  assert.equal(nodes(project).filter(n => n.type === 'form' && n.props['aria-label'] === '维护项目计划投入').length, 1);
  assert.match(text(project), /历史成员.*计划投入：0 FTE/);
  for (const out of [render('PROJECT', false), render('COMMITTEE'), render('OTHER')]) {
    assert.equal(nodes(out).some(n => n.type === 'form' && n.props['aria-label'] === '维护项目计划投入'), false);
  }
  assert.doesNotMatch(text(render('COMMITTEE')), /计划投入：/);
  const restricted = render('PROJECT', true, false);
  assert.equal(nodes(restricted).some(n => n.type === 'form' && n.props['aria-label'] === '维护项目计划投入'), false);
  assert.equal(nodes(restricted).some(n => n.type === 'button' && text(n) === '结束成员关系'), true);
  assert.equal(nodes(restricted).some(n => n.type === 'button' && text(n) === '保存'), true);
});
