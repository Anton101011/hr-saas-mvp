const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), { Module, createRequire } = require('node:module');
const ts = require('../../../node_modules/typescript'), React = createRequire(path.resolve(__dirname, '../package.json'))('react');
function load(relative, overrides = {}) { const filename = path.resolve(__dirname, relative), mod = new Module(filename); mod.filename = filename; mod.paths = Module._nodeModulePaths(path.dirname(filename)); const actual = mod.require.bind(mod); mod.require = name => overrides[name] ?? actual(name); mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: 1, target: 9, jsx: 4 } }).outputText, filename); return mod.exports; }
function text(node) { return node == null || typeof node === 'boolean' ? '' : Array.isArray(node) ? node.map(text).join('') : typeof node !== 'object' ? String(node) : typeof node.type === 'function' ? text(node.type(node.props)) : text(node.props?.children); }
function setup(locale, { selected = false } = {}) {
  let index = 0; const states = selected ? [undefined, undefined, 'tree', 0, 'org'] : [];
  const hooks = { ...React, useState(initial) { const i = index++; if (!(i in states)) states[i] = initial; return [states[i], value => { states[i] = typeof value === 'function' ? value(states[i]) : value; }]; } };
  const stub = name => ({ [name]: () => null });
  const { OrganizationManagementScreen } = load('../components/OrganizationManagementScreen.tsx', {
    react: hooks,
    './i18n/LocaleProvider': { useLocale: () => ({ locale }) },
    './workspace-api': { formData: () => ({}), useWorkspaceData: (_api, url) => ({ data: url.includes('/snapshot') ? { asOf: '2026-11-01T00:00:00Z', historyStartsAt: null, units: selected ? [{ id: 'org', code: 'OPS', name: 'Operações', type: 'DEPARTMENT', level: 2, active: true, parentId: null, directCount: 1, subtreeCount: 1, activeCount: 1, suspendedCount: 0, pendingExitCount: 0, costCenter: null, costCenterId: null, capacity: { direct: null, subtree: null }, leadership: [] }] : [], positions: [], migrationIssues: [] } : url.endsWith('/catalog') ? { families: [], categories: [], sequences: [], grades: [], jds: [], virtualOrgs: [], salaryBands: [] } : [], error: '', loading: false }) },
    './organization/types': { orgTypeIds: [], orgTypeText: value => value, leaderKindText: value => value }, './OrganizationChart': { OrganizationChart: () => null }, './organization/CapacityView': { CapacityView: () => null }, './organization/OrganizationCatalog': stub('OrganizationCatalog'), './organization/OrganizationChanges': stub('OrganizationChanges'), './organization/OrganizationPosition': stub('OrganizationPosition'), './organization/OrganizationJobs': stub('OrganizationJobs'), './organization/OrganizationCorrection': stub('OrganizationCorrection')
  });
  return () => { index = 0; return text(OrganizationManagementScreen({ api: async () => [], can: () => true, context: { user: { id: 'admin' }, grants: [], permissionCodes: [] } })); };
}
function setupChanges(locale) {
  let index = 0; const states = [];
  const hooks = { ...React, useState(initial) { const i = index++; if (!(i in states)) states[i] = initial; return [states[i], value => { states[i] = typeof value === 'function' ? value(states[i]) : value; }]; } };
  const { OrganizationChanges } = load('../components/organization/OrganizationChanges.tsx', { react: hooks, '../i18n/LocaleProvider': { useLocale: () => ({ locale }) }, '../workspace-api': { formData: () => ({}), useWorkspaceData: () => ({ data: [{ id: 'change', kind: 'ORG', resourceId: 'org', requestedById: 'another-admin', status: 'PENDING', version: 3, reason: 'Ajuste de estrutura', effectiveAt: null, payload: { name: 'Operações' } }], error: '', loading: false }) }, './types': { orgTypeIds: [], orgTypeText: value => value } });
  return () => { index = 0; return text(OrganizationChanges({ api: async () => [], write: async () => {}, revision: 0, busy: false, canUpdate: false, canApprove: true, userId: 'reviewer', units: [], positions: [], catalog: null, costs: [], jobs: [] })); };
}
test('organization administration translates the overview and navigation into Brazilian Portuguese', () => {
  const rendered = setup('pt-BR')();
  assert.match(rendered, /Consulta temporal da organização/);
  assert.match(rendered, /Visão geral/);
  assert.match(rendered, /Árvore organizacional/);
  assert.match(rendered, /Alterações administrativas/);
});
test('organization administration keeps Chinese labels when Chinese is selected', () => {
  const rendered = setup('zh-CN')();
  assert.match(rendered, /组织查询时点/);
  assert.match(rendered, /组织全景/);
});
test('administrative change approvals use Portuguese status and decision labels', () => {
  const rendered = setupChanges('pt-BR')();
  assert.match(rendered, /alterações administrativas/);
  assert.match(rendered, /Pendente/);
  assert.match(rendered, /Aprovar/);
  assert.match(rendered, /Rejeitar/);
});
test('organization detail forms use Portuguese labels for organization, capacity and leadership changes', () => {
  const rendered = setup('pt-BR', { selected: true })();
  assert.match(rendered, /Rascunho de alteração organizacional/);
  assert.match(rendered, /Ajuste do quadro organizacional/);
  assert.match(rendered, /Lideranças de cargo/);
  assert.match(rendered, /Vincular cargo de liderança/);
});
