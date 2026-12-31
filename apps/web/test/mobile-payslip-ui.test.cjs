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
const payroll = load('../../../packages/i18n/src/payroll.ts'), br = load('../../../packages/i18n/src/payroll-br.ts');
const i18n = { ...payroll, ...br };
const L = (locale, key) => br.brPayrollLabel(locale, key);

const base = { employeeId: 'e', status: 'PUBLISHED', publishedAt: '2026-12-05T10:00:00Z', createdAt: null, snapshotTakenAt: null, employeeNoSnapshot: 'E000213', fullNameSnapshot: 'Ana Souza', organizationNameSnapshot: 'Hub Guarulhos', positionTitleSnapshot: 'Entregador' };
const brSlip = { ...base, id: 'slip-br', period: '2026-11', currency: 'BRL', netAmount: '2487.70', lines: [] };
const imported = { ...base, id: 'slip-old', period: '2025-12', currency: 'BRL', netAmount: '1500.00', lines: [{ id: 'l1', itemName: 'Salário (importado)', amount: '1500.00', sortOrder: 0, createdAt: null }] };
const holerite = { kind: 'MONTHLY', competence: '2026-11', earnings: [{ code: 'SALARIO', label: 'Salário', reference: '30 dias', amount: '3000.00' }], deductions: [{ code: 'INSS', label: 'INSS', reference: '9,41%', amount: '282.36' }, { code: 'IRRF', label: 'IRRF', reference: null, amount: '229.94' }], info: [{ code: 'NOVO_CODIGO', label: 'Código novo', reference: null, amount: '1.00' }], gross: '3000.00', totalDeductions: '512.30', net: '2487.70', inssBase: '3000.00', inss: '282.36', irrfBase: '2717.64', irrf: '229.94', fgtsBase: '3000.00', fgts: '240.00' };

function setup({ locale = 'pt-BR', permissions = ['payroll.read_self'], total = 2 } = {}) {
  let index = 0;
  const states = [], reads = [], requests = [], shared = [];
  const hooks = { ...React, useState(initial) { const i = index++; if (!(i in states)) states[i] = initial; return [states[i], value => { states[i] = typeof value === 'function' ? value(states[i]) : value; }]; } };
  const remote = url => {
    reads.push(url);
    const data = !url ? null : url.startsWith('/me/payslips?') ? { linked: true, items: [brSlip, imported], page: 1, pageSize: 12, total } : url === '/me/payslips/slip-br' ? { ...brSlip, br: holerite } : url === '/me/payslips/slip-old' ? { ...imported, br: null } : null;
    return { data, error: '', loading: false, reload() {} };
  };
  const C = tag => ({ children, ...props }) => React.createElement(tag, props, children);
  const native = { ScrollView: C('scroll'), View: C('view'), Text: C('text'), RefreshControl: C('refresh'), Pressable: C('button'), ActivityIndicator: C('spinner'), StyleSheet: { create: value => value }, Share: { share: async value => { shared.push(value); } } };
  const request = async url => { requests.push(url); return url.includes('slip-br') ? { ...brSlip, br: holerite } : { ...imported, br: null }; };
  const mod = load('../../mobile/components/PayrollScreen.tsx', { react: hooks, 'react-native': native, '@northstar/i18n': i18n, '../src/ui': load('../../mobile/src/ui.tsx', { './i18n': { useLocale: () => ({ locale: 'zh-CN' }) }, 'react-native': native }), '../src/session': { useSession: () => ({ context: { permissionCodes: permissions }, api: { request } }) }, '../src/use-remote': { useRemote: remote }, '../src/i18n': { useLocale: () => ({ locale }) } });
  return { mod, reads, requests, shared, render() { index = 0; return mod.PayrollScreen(); } };
}
const press = (s, label) => { const n = nodes(s.render()).find(node => node.type === 'button' && text(node) === label); assert.ok(n, `button ${label}`); return n.props.onPress(); };

test('list shows each published slip with its net and opens the holerite', () => {
  const s = setup();
  const shown = text(s.render());
  assert.ok(shown.includes('2026-11') && shown.includes('2025-12'));
  assert.ok(s.reads.includes('/me/payslips?page=1&pageSize=12'));
  assert.equal(s.reads.some(url => url?.startsWith('/me/payslips/')), false, 'details load only when opened');
  press(s, L('pt-BR', 'hs_open'));
  s.render();
  assert.ok(s.reads.includes('/me/payslips/slip-br'));
});

test('Brazilian holerite: earnings and deductions columns, totals, bases and the FGTS note in the reader language', () => {
  for (const locale of ['pt-BR', 'zh-CN']) {
    const s = setup({ locale });
    press(s, L(locale, 'hs_open'));
    const shown = text(s.render());
    for (const key of ['hs_earnings', 'hs_deductions', 'hs_info', 'hs_bases', 'hs_inss_base', 'hs_irrf_base', 'hs_fgts_base', 'hs_fgts_deposit', 'hs_fgts_note', 'kind_MONTHLY']) assert.ok(shown.includes(L(locale, key)), `${locale} ${key}`);
    assert.ok(shown.includes(L(locale, 'l_SALARIO')), 'line label translated from its code');
    assert.ok(shown.includes('Código novo'), 'unknown code falls back to the server label');
    assert.ok(shown.includes('30 dias') && shown.includes('2.487,70') && shown.includes('2.717,64'), 'reference, net and IRRF base in BRL format');
  }
});

test('an imported slip is shown as its lines; back returns to the list', () => {
  const s = setup();
  const open = nodes(s.render()).filter(node => node.type === 'button' && text(node) === L('pt-BR', 'hs_open'));
  open[1].props.onPress();
  const shown = text(s.render());
  assert.ok(shown.includes('Salário (importado)') && !shown.includes(L('pt-BR', 'hs_bases')));
  press(s, L('pt-BR', 'hs_back'));
  assert.ok(text(s.render()).includes('2025-12'));
});

test('sharing goes through the audited download and sends the holerite as text', async () => {
  const s = setup();
  press(s, L('pt-BR', 'hs_open'));
  await press(s, L('pt-BR', 'hs_share'));
  assert.deepEqual(s.requests, ['/me/payslips/slip-br/download']);
  const message = s.shared[0].message;
  assert.ok(message.includes('Ana Souza (E000213)') && message.includes('R$') && message.includes('9,41%') && message.includes(L('pt-BR', 'hs_fgts_deposit')));
});

test('no permission reads nothing; pages appear only when there is more than one', () => {
  const denied = setup({ permissions: [] }); denied.render();
  assert.deepEqual(denied.reads.filter(Boolean), []);
  const one = setup({ total: 2 });
  assert.equal(text(one.render()).includes(payroll.payrollLabel('pt-BR', 'next_page')), false);
  const many = setup({ total: 30 });
  press(many, payroll.payrollLabel('pt-BR', 'next_page'));
  many.render();
  assert.ok(many.reads.includes('/me/payslips?page=2&pageSize=12'));
});
