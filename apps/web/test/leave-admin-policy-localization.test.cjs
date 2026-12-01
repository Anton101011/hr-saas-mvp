const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Module, createRequire } = require('node:module');
const ts = require('../../../node_modules/typescript');
const React = createRequire(path.resolve(__dirname, '../package.json'))('react');
function load(relative, overrides = {}) {
  const filename = path.resolve(__dirname, relative), mod = new Module(filename);
  mod.filename = filename; mod.paths = Module._nodeModulePaths(path.dirname(filename));
  const actual = mod.require.bind(mod); mod.require = name => overrides[name] ?? actual(name);
  mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: 1, target: 9, jsx: 4 } }).outputText, filename);
  return mod.exports;
}
function text(node) { return node == null || typeof node === 'boolean' ? '' : Array.isArray(node) ? node.map(text).join('') : typeof node !== 'object' ? String(node) : typeof node.type === 'function' ? text(node.type(node.props)) : text(node.props?.children); }
function find(node, predicate) { if (node == null || typeof node !== 'object') return null; if (Array.isArray(node)) { for (const item of node) { const found = find(item, predicate); if (found) return found; } return null; } if (predicate(node)) return node; return find(node.props?.children, predicate); }
function render(locale) {
  let index = 0; const states = [];
  const hooks = { ...React, useState(initial) { const i = index++; if (!(i in states)) states[i] = initial; return [states[i], value => { states[i] = typeof value === 'function' ? value(states[i]) : value; }]; } };
  const policy = { id: 'policy-1', version: 2, revision: 4, status: 'DRAFT', leaveTypeId: 'leave-1', calendarVersionId: 'calendar-version-1', scopeType: 'ORG_UNIT', orgUnitId: 'org-1', positionId: null, unit: 'WORKDAY', effectiveFrom: '2026-01-01T00:00:00.000Z', effectiveTo: null, minimumNoticeMinutes: 60, maximumConsecutiveUnits: 20, allowOverlap: false, requireSufficientBalance: true, leaveType: { code: 'VAC', name: 'Férias' }, calendarVersion: { version: 1, status: 'PUBLISHED', timeZone: 'America/Sao_Paulo' } };
  const dataFor = url => {
    if (url === '/work-calendars') return [{ id: 'calendar-1', code: 'BR-SP', name: 'São Paulo', versions: [{ id: 'calendar-version-draft', version: 2, revision: 3, status: 'DRAFT', effectiveFrom: '2027-01-01T00:00:00.000Z', timeZone: 'America/Sao_Paulo', workWeekDays: [1,2,3,4,5], dayStart: '09:00', dayEnd: '18:00', breakStart: '12:00', breakEnd: '13:00', holidays: [] }, { id: 'calendar-version-1', version: 1, revision: 1, status: 'PUBLISHED', effectiveFrom: '2026-01-01T00:00:00.000Z', timeZone: 'America/Sao_Paulo', workWeekDays: [1,2,3,4,5], dayStart: '09:00', dayEnd: '18:00', breakStart: '12:00', breakEnd: '13:00', holidays: [] }] }];
    if (url === '/leave-policy-versions') return [policy];
    if (url === '/leave-types?includeInactive=false') return [{ id: 'leave-1', code: 'VAC', name: 'Férias', active: true }];
    if (url === '/org-units') return [{ id: 'org-1', code: 'OPS', name: 'Operações', active: true }];
    if (url === '/positions') return [];
    if (url?.startsWith('/leave-balances?')) return { balances: [], entries: [{ id: 'ledger', kind: 'OPENING', unit: 'WORKDAY', delta: 10, reason: 'Opening import', createdAt: '2026-01-01T00:00:00Z', actorUserId: 'admin', actor: { displayName: 'HR Admin' }, sourceType: 'INITIAL_BALANCE_IMPORT', sourceId: 'import-id', leaveType: { code: 'VAC', name: 'Férias' } }], entriesTotal: 45, entriesPage: Number(new URLSearchParams(url.split('?')[1]).get('page')), entriesPageSize: 20 };
    if (url?.startsWith('/leave-balances/employees')) return { items: url.includes('page=2') ? [{ id: 'employee-2', employeeNo: 'E002', fullName: 'Bruno Souza' }] : [{ id: 'employee-1', employeeNo: 'E001', fullName: 'Ana Lima' }], page: url.includes('page=2') ? 2 : 1, pageSize: 20, total: 43 };
    return null;
  };
  const { LeaveAdminConfiguration } = load('../components/LeaveAdminConfiguration.tsx', {
    react: hooks,
    './i18n/LocaleProvider': { useLocale: () => ({ locale }) },
    './workspace-api': { formData: event => event.currentTarget.values ?? {}, useWorkspaceData: (_api, url) => { reads.push(url); return { data: dataFor(url), error: '', loading: false }; } },
    './payroll-import': { rejectFormulaCells() {} },
    './leave-balance-import': { parseOpeningBalanceCsv: () => [], parseOpeningBalanceRows: () => [] },
    './leave-calendar-format': { leaveWeekdayLabels: () => [], parseCalendarHolidays: () => [] },
  });
  const calls = [], reads = [], api = async (...args) => { calls.push(args); return {}; };
  const renderTree = () => { index = 0; return LeaveAdminConfiguration({ api, revision: 0, refresh() {}, timeZone: 'America/Sao_Paulo', canReadOrg: true }); };
  return { calls, reads, renderTree, output: () => text(renderTree()) };
}
test('saved leave policy admin controls use Brazilian Portuguese and retain localized labels', () => {
  const app = render('pt-BR');
  find(app.renderTree(), node => node.type === 'button' && text(node) === 'Ver detalhes').props.onClick();
  const rendered = app.output();
  for (const label of ['Publicada', 'Rascunho de política de licença', 'Escopo', 'Unidade', 'Cargo', 'Dia útil', 'Salvar revisão do rascunho', 'Revisar impacto da publicação', 'Publicar política']) assert.match(rendered, new RegExp(label));
  assert.doesNotMatch(rendered, /编辑请假政策草稿|保存政策草稿修订|预览发布影响|发布政策/);
});
test('saved leave policy admin controls remain Chinese when Chinese is selected', () => {
  const app = render('zh-CN');
  find(app.renderTree(), node => node.type === 'button' && text(node) === '查看详情').props.onClick();
  const rendered = app.output();
  assert.match(rendered, /编辑请假政策草稿/);
  assert.match(rendered, /保存政策草稿修订/);
});
test('calendar publication requires a revision-matched impact preview first', () => {
  const app = render('pt-BR'), tree = app.renderTree();
  const preview = find(tree, node => node.type === 'button' && text(node) === 'Revisar impacto da publicação');
  const publish = find(tree, node => node.type === 'button' && text(node) === 'Publicar versão do calendário');
  assert.ok(preview);
  assert.ok(publish);
  assert.equal(publish.props.disabled, true);
});
test('leave balance administration can search and page beyond the initial employee batch', () => {
  const app = render('pt-BR'), rendered = app.output();
  assert.match(rendered, /Buscar por matrícula ou nome/);
  assert.match(rendered, /Ana Lima/);
  assert.match(rendered, /43 colaboradores/);
  assert.match(rendered, /Próxima/);
  const employeeSelect = find(app.renderTree(), node => node.type === 'select' && text(node).includes('Ana Lima'));
  employeeSelect.props.onChange({ target: { value: 'employee-1' } });
  const search = find(app.renderTree(), node => node.type === 'input' && node.props['aria-label'] === 'Buscar por matrícula ou nome');
  search.props.onChange({ target: { value: 'Ana' } });
  const searchForm = find(app.renderTree(), node => node.type === 'form' && find(node.props.children, child => child.type === 'input' && child.props['aria-label'] === 'Buscar por matrícula ou nome'));
  searchForm.props.onSubmit({ preventDefault() {} });
  app.renderTree();
  assert.ok(app.reads.some(url => url?.includes('search=Ana')));
  const next = find(app.renderTree(), node => node.type === 'button' && text(node) === 'Próxima');
  next.props.onClick();
  const pageTwo = app.renderTree();
  assert.ok(app.reads.some(url => url?.includes('page=2')));
  const retainedSelection = find(pageTwo, node => node.type === 'select' && node.props.value === 'employee-1');
  assert.ok(retainedSelection);
  assert.match(text(retainedSelection), /E001 · Ana Lima/);
});
test('leave balance ledger administration can page through the complete audit history', () => {
  const app = render('pt-BR'), initial = app.renderTree();
  const employee = find(initial, node => node.type === 'select' && text(node).includes('Ana Lima'));
  employee.props.onChange({ target: { value: 'employee-1' } });
  const selected = app.renderTree();
  assert.match(text(selected), /HR Admin/);
  assert.match(text(selected), /Importação de saldo inicial/);
  const ledgerNav = find(selected, node => node.type === 'nav' && node.props['aria-label'] === 'Paginação do extrato de saldo');
  const next = find(ledgerNav, node => node.type === 'button' && text(node) === 'Próxima');
  assert.ok(next);
  next.props.onClick();
  app.renderTree();
  assert.ok(app.reads.includes('/leave-balances?employeeId=employee-1&page=2&pageSize=20'));
});
test('policy scope requires its organization or position before sending a request', () => {
  for (const [scopeType, values, message] of [
    ['ORG_UNIT', { scopeType: 'ORG_UNIT', orgUnitId: '' }, /Selecione uma unidade para esta política/],
    ['POSITION', { scopeType: 'POSITION', positionId: '' }, /Selecione um cargo para esta política/],
  ]) {
    const app = render('pt-BR'), tree = app.renderTree();
    const form = find(tree, node => node.type === 'form' && find(node.props.children, child => child.type === 'select' && child.props.name === 'scopeType'));
    assert.ok(form, `policy form exists for ${scopeType}`);
    form.props.onSubmit({ currentTarget: { values } });
    assert.equal(app.calls.length, 0, `${scopeType} policy must not be sent without its target`);
    assert.match(app.output(), message);
  }
});

test('policy date filter hides inapplicable versions and clear restores the table', () => {
  const app = render('pt-BR');
  const date = find(app.renderTree(), node => node.type === 'input' && node.props.type === 'date' && typeof node.props.onChange === 'function');
  date.props.onChange({ target: { value: '2025-12-31' } });
  assert.match(app.output(), /0 políticas encontradas/);
  find(app.renderTree(), node => node.type === 'button' && text(node) === 'Limpar filtros').props.onClick();
  assert.match(app.output(), /1 políticas encontradas/);
  assert.ok(find(app.renderTree(), node => node.type === 'table'));
});
