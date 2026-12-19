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
const i18n = { ...load('../../../packages/i18n/src/payroll.ts'), ...load('../../../packages/i18n/src/payroll-br.ts') };
const L = (locale, key) => i18n.brPayrollLabel(locale, key);
const hooks = locale => {
  let index = 0; const states = [];
  return { reset() { index = 0; }, states, react: { ...React, useRef: () => ({ current: null }), useState(initial) { const i = index++; if (!(i in states)) states[i] = initial; return [states[i], value => { states[i] = typeof value === 'function' ? value(states[i]) : value; }]; } } };
};
const base = { employeeId: 'e', status: 'PUBLISHED', publishedAt: null, createdAt: null, snapshotTakenAt: null, employeeNoSnapshot: 'E000213', fullNameSnapshot: 'Ana Souza', organizationNameSnapshot: 'Hub Guarulhos', positionTitleSnapshot: 'Entregador' };
const slip = { ...base, id: 's1', period: '2026-11', currency: 'BRL', netAmount: '2487.70', lines: [] };
const holerite = { kind: 'MONTHLY', competence: '2026-11', earnings: [{ code: 'SALARIO', label: 'Salário', reference: '30 dias', amount: '3000.00' }], deductions: [{ code: 'INSS', label: 'INSS', reference: '9,41%', amount: '282.36' }, { code: 'IRRF', label: 'IRRF', reference: null, amount: '229.94' }], info: [{ code: 'FGTS', label: 'FGTS', reference: '8%', amount: '240.00' }], gross: '3000.00', totalDeductions: '512.30', net: '2487.70', inssBase: '3000.00', inss: '282.36', irrfBase: '2717.64', irrf: '229.94', fgtsBase: '3000.00', fgts: '240.00' };

function holeriteView(locale, detail) {
  const h = hooks(locale);
  const mod = load('../components/Holerite.tsx', { react: h.react, '@northstar/i18n': i18n });
  return mod.Holerite({ slip: detail, locale });
}

test('holerite table: code, description, reference, earnings and deductions columns, totals and bases', () => {
  for (const locale of ['pt-BR', 'zh-CN']) {
    const tree = holeriteView(locale, { ...slip, br: holerite }), shown = text(tree);
    const header = nodes(tree).filter(n => n.type === 'th').map(text);
    for (const key of ['hs_code', 'hs_description', 'hs_ref', 'hs_earnings', 'hs_deductions', 'hs_inss_base', 'hs_irrf_base', 'hs_fgts_base', 'hs_fgts_deposit']) assert.ok(header.includes(L(locale, key)), `${locale} ${key}`);
    const rows = nodes(tree).filter(n => n.type === 'tr').map(row => nodes(row).filter(n => n.type === 'td').map(text)).filter(cells => cells.length === 5);
    assert.deepEqual(rows[0], ['SALARIO', L(locale, 'l_SALARIO'), '30 dias', 'R$\u00a03.000,00', ''], 'earning in the earnings column');
    assert.deepEqual(rows[1].slice(3), ['', 'R$\u00a0282,36'], 'deduction in the deductions column');
    assert.ok(rows[3][1].includes(L(locale, 'hs_info')) && rows[3][4].startsWith('('), 'FGTS shown as informative, in parentheses');
    assert.ok(shown.includes('2.487,70') && shown.includes('2.717,64') && shown.includes(L(locale, 'hs_fgts_note')));
    assert.ok(nodes(tree).some(n => n.type === 'button' && text(n) === L(locale, 'hs_print')));
  }
  assert.equal(holeriteView('pt-BR', { ...slip, br: null }), null, 'imported slips have no holerite');
});

test('personal payslips: "view holerite" loads that slip only when opened and toggles closed', () => {
  const h = hooks('pt-BR'), reads = [];
  const data = url => { reads.push(url); if (url?.startsWith('/me/payslips?')) return { data: { linked: true, items: [slip], page: 1, pageSize: 20, total: 1 }, error: '', loading: false }; if (url === '/me/payslips/s1') return { data: { ...slip, br: holerite }, error: '', loading: false }; return { data: null, error: '', loading: false }; };
  const mod = load('../components/Payroll.tsx', { react: h.react, 'read-excel-file/browser': { readSheet: async () => [] }, './payroll-import': { parsePayrollRows: () => null, rejectFormulaCells: () => undefined }, '@northstar/i18n': i18n, './i18n/LocaleProvider': { useLocale: () => ({ locale: 'pt-BR' }) }, './workspace-api': { useWorkspaceData: (_api, url) => data(url) }, './PayrollBrazil': { PayrollBrazil: () => null }, './Holerite': load('../components/Holerite.tsx', { react: h.react, '@northstar/i18n': i18n }) });
  const render = () => { h.reset(); return mod.Payroll({ api: async () => ({}), userId: 'u', canImport: false, canPublish: false, canReadSelf: true, canSalaryChange: false }); };
  let tree = render();
  assert.equal(reads.includes('/me/payslips/s1'), false);
  const open = () => nodes(render()).find(n => n.type === 'button' && text(n) === L('pt-BR', 'hs_open'));
  open().props.onClick();
  tree = render();
  assert.ok(reads.includes('/me/payslips/s1'));
  assert.ok(text(tree).includes(L('pt-BR', 'hs_inss_base')) && text(tree).includes('2.487,70'));
  assert.equal(open().props['aria-expanded'], true);
  open().props.onClick();
  assert.equal(text(render()).includes(L('pt-BR', 'hs_inss_base')), false);
});
