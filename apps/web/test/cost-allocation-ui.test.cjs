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
const catalogs = load('../../../packages/i18n/src/catalogs.ts').catalogs;
const localeMock = { useLocale: () => ({ locale: 'zh-CN', t: (_locale, key, values = {}) => Object.entries(values).reduce((message, [name, value]) => message.replace(`{${name}}`, String(value)), catalogs['zh-CN'][key] ?? key), formatDate: (_locale, value) => new Date(value).toLocaleDateString('zh-CN'), formatNumber: (_locale, value) => new Intl.NumberFormat('zh-CN').format(value) }) };
const record = { id: 'allocation', versionNo: 2, validFrom: '2026-01-01T00:00:00Z', validTo: null, cancelledAt: null, items: [{ costCenterId: 'cc', code: 'OLD', name: '发布时成本中心名称', basisPoints: 3333 }, { costCenterId: 'cc2', code: 'OLD2', name: '第二中心', basisPoints: 6667 }] };
const view = { linked: true, asOf: '2026-11-13T00:00:00Z', state: 'CONFIGURED', metadataScope: 'CONFIGURATION_SNAPSHOT', allocation: record, reason: '隐藏原因', requestedById: '隐藏审批人' };
const state = { ...React, useState: initial => [initial, () => {}] };
function self(platform, data = view, error = '') {
  const reads = [];
  let out;
  if (platform === 'web') {
    const component = load('../components/MyCostAllocations.tsx', { './i18n/LocaleProvider': { useLocale: () => ({ locale: 'zh-CN' }) }, react: state, './workspace-api': { useWorkspaceData: (_api, url) => { reads.push(url); return { data, loading: false, error }; } } });
    assert.equal(typeof component.MyCostAllocations, 'function');
    out = component.MyCostAllocations({ api() {} });
  } else {
    const C = tag => ({ children, ...props }) => React.createElement(tag, props, children);
    const component = load('../../mobile/components/MyCostAllocationsScreen.tsx', { 'react-native': { ScrollView: C('scroll'), View: C('view'), Text: C('text'), RefreshControl: C('refresh') }, '../src/ui': { ui: {}, RemoteStatus: ({ error }) => error }, '../src/use-remote': { useRemote: url => { reads.push(url); return { data, loading: false, error, reload() {} }; } }, '../src/i18n': localeMock });
    assert.equal(typeof component.MyCostAllocationsScreen, 'function');
    out = component.MyCostAllocationsScreen();
  }
  assert.deepEqual(reads, ['/me/cost-allocations']);
  return out;
}
for (const platform of ['web', 'mobile']) {
  test(`${platform} self cost allocation preserves snapshots and exact percentages without private metadata`, () => {
    const out = text(self(platform));
    assert.match(out, /发布时成本中心名称/);
    assert.match(out, /33.33%/);
    assert.match(out, /66.67%/);
    assert.match(out, /发布时/);
    assert.doesNotMatch(out, /隐藏原因|隐藏审批人/);
    assert.equal(nodes(self(platform)).some(n => n.type === 'form'), false);
    assert.match(text(self(platform, { ...view, state: 'UNCONFIGURED', allocation: null })), /尚未配置成本分配/);
    assert.match(text(self(platform, { ...view, linked: false, allocation: null })), /尚未绑定员工档案/);
    assert.match(text(self(platform, null, '读取失败')), /读取失败/);
  });
}
function setup({ seeds = [], canReadEmployees = true, canManage = true, canApprove = true, userId = 'author', changes = [] } = {}) {
  let i = 0;
  const states = [...seeds], calls = [], reads = [];
  const component = load('../components/org-routes/CostAllocations.tsx', {
    '../i18n/LocaleProvider': { useLocale: () => ({ locale: 'zh-CN' }) },
    react: { ...React, useState(initial) { const index = i++; if (!(index in states)) states[index] = initial; return [states[index], value => { states[index] = typeof value === 'function' ? value(states[index]) : value; }]; } },
    '../workspace-api': { formData: event => event.values, useWorkspaceData: (_api, url) => { reads.push(url); return { data: url === '/organization/changes' ? changes : url === '/cost-centers' ? [{ id: 'cc', code: 'NEW', name: '当前字典新名称', active: true }] : url?.startsWith('/employees') ? { items: [] } : url?.includes('/cost-allocations') ? { employeeId: 'e', asOf: view.asOf, state: 'CONFIGURED', metadataScope: 'CONFIGURATION_SNAPSHOT', allocation: record, history: [record] } : null, error: '', loading: false }; } },
  });
  return { calls, reads, render() { i = 0; assert.equal(typeof component.CostAllocations, 'function'); return component.CostAllocations({ api: async (...args) => { calls.push(args); return {}; }, canReadEmployees, canManage, canApprove, userId }); } };
}
test('admin percentage parser uses exact integer basis points and rejects invalid precision/zero/range', () => {
  const { costAllocationItems } = load('../components/org-routes/CostAllocations.tsx', { '../i18n/LocaleProvider': { useLocale: () => ({ locale: 'zh-CN' }) }, '../workspace-api': {} });
  assert.equal(typeof costAllocationItems, 'function');
  assert.deepEqual(costAllocationItems([{ costCenterId: 'a', percentage: '33.33' }, { costCenterId: 'b', percentage: '66.67' }]), [{ costCenterId: 'a', basisPoints: 3333 }, { costCenterId: 'b', basisPoints: 6667 }]);
  for (const rows of [[], [{ costCenterId: 'a', percentage: '0' }], [{ costCenterId: 'a', percentage: '100.001' }], [{ costCenterId: 'a', percentage: '99.99' }], [{ costCenterId: '', percentage: '100' }], [{ costCenterId: 'a', percentage: '50' }, { costCenterId: 'a', percentage: '50' }]]) assert.throws(() => costAllocationItems(rows));
});
const selected = [0, false, '', '', '', 'e', '', '', [{ costCenterId: 'cc', percentage: '100' }], {}];
test('admin saves complete draft payload with selected employee and explicit zoned time', async () => {
  const s = setup({ seeds: selected });
  const form = nodes(s.render()).find(n => n.type === 'form' && n.props['aria-label'] === '成本分配草稿');
  assert.ok(form);
  await form.props.onSubmit({ values: { reason: '调整整组成本分配', effectiveAt: '2027-02-01T09:00' } });
  assert.deepEqual(s.calls[0], ['/organization/changes', 'POST', { kind: 'COST_ALLOCATION', resourceId: 'e', reason: '调整整组成本分配', effectiveAt: new Date('2027-02-01T09:00').toISOString(), payload: { items: [{ costCenterId: 'cc', basisPoints: 10000 }] } }]);
  assert.match(text(s.render()), /发布时成本中心名称/);
});
test('admin respects employee-read permission, filters employee changes and requires independent approval', () => {
  const denied = setup({ canReadEmployees: false }); denied.render();
  assert.equal(denied.reads.some(url => url?.startsWith('/employees?')), false);
  const pending = { id: 'change', kind: 'COST_ALLOCATION', resourceId: 'e', status: 'PENDING', version: 3, requestedById: 'author', reason: '调整成本', payload: { items: record.items } };
  const own = setup({ seeds: selected, changes: [pending] });
  assert.equal(nodes(own.render()).some(n => n.type === 'button' && text(n) === '批准成本分配'), false);
  const reviewer = setup({ seeds: selected, userId: 'reviewer', changes: [pending, { ...pending, id: 'other', resourceId: 'other', reason: '其他员工隐藏原因' }] });
  const out = reviewer.render();
  assert.equal(nodes(out).some(n => n.type === 'button' && text(n) === '批准成本分配'), true);
  assert.doesNotMatch(text(out), /其他员工隐藏原因/);
});
test('draft submission and independent approval carry each change version', async () => {
  const base = { id: 'change', kind: 'COST_ALLOCATION', resourceId: 'e', version: 8, reason: '调整成本', payload: { items: record.items } };
  for (const [status, requestedById, label, action] of [['DRAFT', 'author', '提交成本分配审批', 'submit'], ['PENDING', 'other', '批准成本分配', 'approve'], ['PENDING', 'other', '驳回成本分配', 'reject']]) {
    const s = setup({ seeds: selected, changes: [{ ...base, status, requestedById }] });
    const button = nodes(s.render()).find(n => n.type === 'button' && text(n) === label);
    assert.ok(button);
    assert.equal(button.props.disabled, false);
    await button.props.onClick();
    assert.deepEqual(s.calls[0], [`/organization/changes/change/${action}`, 'POST', { expectedVersion: 8 }]);
  }
});
test('invalid complete group never sends a draft, and historical queries cannot show the editor', async () => {
  const invalid = [...selected]; invalid[8] = [{ costCenterId: 'cc', percentage: '99.99' }];
  const s = setup({ seeds: invalid });
  const form = nodes(s.render()).find(n => n.type === 'form' && n.props['aria-label'] === '成本分配草稿');
  form.props.onSubmit({ values: { reason: '错误比例验证', effectiveAt: '' } });
  await Promise.resolve();
  assert.deepEqual(s.calls, []);
  assert.match(text(s.render()), /合计必须为 100%/);
  const historical = [...selected]; historical[7] = '2026-02-01T00:00:00Z';
  const history = setup({ seeds: historical });
  const out = history.render();
  assert.equal(nodes(out).some(n => n.type === 'form' && n.props['aria-label'] === '成本分配草稿'), false);
  assert.ok(history.reads.includes('/organization/employees/e/cost-allocations?asOf=2026-02-01T00%3A00%3A00Z'));
  assert.match(text(out), /发布时成本中心名称/);
});
test('web self refresh and mobile RemoteStatus expose retry without a write operation', () => {
  let revision = 0;
  const web = load('../components/MyCostAllocations.tsx', { './i18n/LocaleProvider': { useLocale: () => ({ locale: 'zh-CN' }) }, react: { ...React, useState: () => [0, value => { revision = value(0); }] }, './workspace-api': { useWorkspaceData: () => ({ data: null, loading: false, error: '暂时失败' }) } }).MyCostAllocations({ api() {} });
  nodes(web).find(n => n.type === 'button' && text(n) === '刷新我的成本分配').props.onClick();
  assert.equal(revision, 1);
  let retries = 0;
  const C = tag => ({ children, ...props }) => React.createElement(tag, props, children);
  const native = { ScrollView: C('scroll'), View: C('view'), Text: C('text'), RefreshControl: C('refresh'), Pressable: C('pressable'), ActivityIndicator: C('spinner'), StyleSheet: { create: value => value } };
  const ui = load('../../mobile/src/ui.tsx', { './i18n': { useLocale: () => ({ locale: 'zh-CN' }) }, 'react-native': native });
  const mobile = load('../../mobile/components/MyCostAllocationsScreen.tsx', { 'react-native': native, '../src/ui': ui, '../src/use-remote': { useRemote: () => ({ data: null, loading: false, error: '读取失败', reload() { retries++; } }) }, '../src/i18n': localeMock }).MyCostAllocationsScreen();
  nodes(mobile).find(n => n.type === 'pressable' && text(n) === '重新加载').props.onPress();
  assert.equal(retries, 1);
});

test('employee search clears the previous employee and editor while mutation refresh retains selection', () => {
  const s = setup({ seeds: selected });
  const before = s.render();
  assert.ok(nodes(before).some(n => n.type === 'form' && n.props['aria-label'] === '成本分配草稿'));
  const search = nodes(before).find(n => n.type === 'form' && text(n).includes('查询成本分配员工'));
  search.props.onSubmit({ preventDefault() {} });
  s.reads.length = 0;
  const after = s.render();
  assert.equal(nodes(after).some(n => n.type === 'form' && n.props['aria-label'] === '成本分配草稿'), false);
  assert.equal(s.reads.some(url => url?.startsWith('/organization/employees/e/')), false);
  assert.equal(s.reads.includes('/organization/changes'), false);
  const refresh = setup({ seeds: selected });
  nodes(refresh.render()).find(n => n.type === 'button' && text(n) === '刷新成本分配').props.onClick();
  assert.ok(nodes(refresh.render()).some(n => n.type === 'form' && n.props['aria-label'] === '成本分配草稿'));
});

test('only the managing author can withdraw their draft or pending cost change with its current version', async () => {
  const base = { id: 'withdraw-me', kind: 'COST_ALLOCATION', resourceId: 'e', version: 9, reason: '调整成本', payload: { items: record.items } };
  for (const status of ['DRAFT', 'PENDING']) {
    const s = setup({ seeds: selected, changes: [{ ...base, status, requestedById: 'author' }] });
    const withdraw = nodes(s.render()).find(n => n.type === 'button' && text(n) === '撤回成本分配');
    assert.ok(withdraw);
    withdraw.props.onClick();
    assert.deepEqual(s.calls[0], ['/organization/changes/withdraw-me/withdraw', 'POST', { expectedVersion: 9 }]);
  }
  for (const options of [{ userId: 'reviewer' }, { canManage: false }]) {
    const s = setup({ seeds: selected, changes: [{ ...base, status: 'PENDING', requestedById: 'author' }], ...options });
    assert.equal(nodes(s.render()).some(n => n.type === 'button' && text(n) === '撤回成本分配'), false);
  }
  const published = setup({ seeds: selected, changes: [{ ...base, status: 'PUBLISHED', requestedById: 'author' }] });
  assert.equal(nodes(published.render()).some(n => n.type === 'button' && text(n) === '撤回成本分配'), false);
});
test('employee and dynamic center selects have exact accessible names independent of option labels', () => {
  const out = setup({ seeds: selected }).render();
  assert.ok(nodes(out).some(n => n.type === 'select' && n.props['aria-label'] === '成本分配员工'));
  assert.ok(nodes(out).some(n => n.type === 'select' && n.props['aria-label'] === '成本中心 1'));
});
test('admin percentage parser errors follow the Portuguese UI', () => {
  const { costAllocationItems } = load('../components/org-routes/CostAllocations.tsx', { '../i18n/LocaleProvider': { useLocale: () => ({ locale: 'pt-BR' }) }, '../workspace-api': {} });
  assert.throws(() => costAllocationItems([{ costCenterId: 'a', percentage: '50' }], 'pt-BR'), /devem somar 100%/);
  assert.throws(() => costAllocationItems([{ costCenterId: 'a', percentage: '50' }, { costCenterId: 'a', percentage: '50' }], 'pt-BR'), /sem repetição/);
});
