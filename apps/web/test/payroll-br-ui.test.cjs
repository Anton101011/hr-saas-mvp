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
const i18n = load('../../../packages/i18n/src/payroll-br.ts');
const L = (key, values) => i18n.brPayrollLabel('zh-CN', key, values);
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

const totals = { employees: 2, withWarnings: 1, gross: '7327.28', deductions: '656.47', net: '6670.81', inss: '656.47', irrf: '0.00', fgts: '586.18', missingSalary: 3, missingSalarySample: ['E9', 'E10', 'E11'], attendanceStatus: 'CLOSED', calendar: { businessDays: 25, restDays: 5 }, durationMs: 12 };
const runs = [
  { id: 'r1', period: '2026-11', kind: 'MONTHLY', attendancePeriodId: 'ap', status: 'CALCULATED', version: 2, tablesEffectiveFrom: '2026-01-01', tablesSource: 'DEFAULT', totals, batchId: null, calculatedAt: '2026-12-01T00:00:00Z', approvedAt: null, createdAt: '2026-12-01T00:00:00Z' },
  { id: 'r0', period: '2026-10', kind: 'THIRTEENTH_FIRST', attendancePeriodId: null, status: 'APPROVED', version: 3, tablesEffectiveFrom: '2026-01-01', tablesSource: 'DEFAULT', totals, batchId: 'b', calculatedAt: null, approvedAt: '2026-11-05T00:00:00Z', createdAt: '2026-11-01T00:00:00Z' },
];
const item = { id: 'i1', employeeId: 'e1', employeeNo: 'E1', fullName: 'Ana', gross: '4327.28', deductions: '407.87', net: '3919.41', inss: '407.87', irrf: '0.00', fgts: '346.18', lines: [{ code: 'SALARIO', kind: 'EARNING', reference: '30d', amount: '4000.00' }, { code: 'HORA_EXTRA', kind: 'EARNING', reference: '10:00 @50%', amount: '272.73' }, { code: 'INSS', kind: 'DEDUCTION', reference: '9.43%', amount: '407.87' }, { code: 'FGTS', kind: 'INFO', reference: '8%', amount: '346.18' }], inputs: { hourlyRate: 18.1818, inssBase: '4327.28', irrfBase: '3720.08', fgtsBase: '4327.28', ruleSetCode: 'CCT-SP' }, warnings: ['SALARY_CHANGED_IN_MONTH'] };

const vacation = { id: 'v1', employeeId: 'e1', employeeNo: 'E1', fullName: 'Ana', acquisitionStart: '2025-02-01', acquisitionEnd: '2026-01-31', startDate: '2026-03-02', endDate: '2026-03-31', returnDate: '2026-04-01', days: 30, abonoDays: 0, unjustifiedAbsences: 0, double: false, paymentDate: '2026-02-28', status: 'CALCULATED', version: 1, gross: '4000.00', deductions: '368.60', net: '3631.40', inss: '368.60', irrf: '0.00', fgts: '320.00', lines: [{ code: 'FERIAS', kind: 'EARNING', reference: '30d', amount: '3000.00' }, { code: 'FERIAS_TERCO', kind: 'EARNING', reference: '1/3', amount: '1000.00' }, { code: 'INSS_FERIAS', kind: 'DEDUCTION', reference: '2026-03', amount: '368.60' }], inputs: {}, competences: [{ period: '2026-03', days: 30, remuneration: '4000.00', inss: '368.60' }], warnings: [] };
const termination = { id: 't1', employeeId: 'e1', employeeNo: 'E1', fullName: 'Ana', hireDate: '2022-03-01', employeeStatus: 'ACTIVE', type: 'SEM_JUSTA_CAUSA', notice: 'INDEMNIFIED', lastDay: '2026-06-15', noticeDays: 42, indemnifiedDays: 42, projectedEnd: '2026-07-27', paymentDeadline: '2026-06-25', unjustifiedAbsences: 0, fgtsBalance: '10000.00', fgtsFine: '4238.40', reason: null, status: 'CALCULATED', version: 1, gross: '13116.67', deductions: '245.69', net: '12870.98', inss: '245.69', irrf: '0.00', fgts: '596.00', lines: [{ code: 'SALDO_SALARIO', kind: 'EARNING', reference: '15d', amount: '1500.00' }, { code: 'AVISO_PREVIO_INDENIZADO', kind: 'EARNING', reference: '42d', amount: '4200.00' }, { code: 'FGTS_MULTA', kind: 'INFO', reference: '40%', amount: '4238.40' }], inputs: {}, warnings: ['SEPARATION_NOT_STARTED'], batchId: null, approvedAt: null, createdAt: '2026-06-16T00:00:00Z' };
const bankConfig = { bankCode: '341', companyDocument: '11222333000181', companyName: 'Transportes', branch: '0057', account: '72192', accountDigit: '2', street: null, addressNumber: null, complement: null, city: null, zip: null, state: null, itauPaymentType: '30', tedPaymentType: '30', pixPaymentType: '98', otherBanksVia: 'TED', statementHistory: false, lastSequence: 7, version: 3 };
const bankFile = { id: 'f1', sequence: 7, channel: 'ACCOUNT', paymentDate: '2026-12-04', status: 'GENERATED', version: 1, fileName: 'ITAU_SISPAG_000007_20261204.txt', sha256: 'a'.repeat(64), payments: 1, total: '3000.00', warnings: [], returnImportedAt: null, createdAt: '2026-12-03T00:00:00Z', counts: { GENERATED: 1 } };
const bankPlan = { paymentDate: '2027-01-06', warnings: ['PAYMENT_AFTER_DEADLINE:2026-11:2026-12-05', 'RECENT_BANK_CHANGE:1'], recentBankChange: ['E2'], noAccount: [{ employeeNo: 'E3', fullName: 'Caio', amount: '3000.00' }], invalid: [], zeroNet: 0, alreadyQueued: 1,
  files: [{ channel: 'ACCOUNT', payments: 2, total: '6000.00', lots: [{ form: '01', paymentType: '30', payments: 1, total: '3000.00' }, { form: '41', paymentType: '30', payments: 1, total: '3000.00' }] }] };
const esocialConfig = { employerDocument: '11222333000181', establishmentDocument: '11222333000262', lotacaoCode: 'LOT01', rubricTable: 'FOLHA', environment: 2, categoryCode: '101', exposureGrade: 1, rubricOverrides: { SALARIO: { codRubr: '0001' } }, version: 4 };
const esocialRubrics = [
  { key: 'SALARIO', code: 'SALARIO', context: null, label: 'Salário', codRubr: '0001', dscRubr: 'Salário', natRubr: '1000', tpRubr: '1', codIncCP: '11', codIncIRRF: '11', codIncFGTS: '11', overridden: true },
  { key: 'PENSAO_ALIMENTICIA@VACATION', code: 'PENSAO_ALIMENTICIA', context: 'VACATION', label: 'Pensão alimentícia', codRubr: 'PENSAOFER', dscRubr: 'Pensão', natRubr: '9213', tpRubr: '2', codIncCP: '00', codIncIRRF: '53', codIncFGTS: '00', overridden: false },
];
const esocialExport = { id: 'x1', kind: 'REMUNERATION', perApur: '2026-11', environment: 2, events: 9257, skippedCount: 3, warnings: [], createdAt: '2026-12-05T10:00:00.000Z' };
const esocialPlan = { kind: 'REMUNERATION', perApur: '2026-11', environment: 2, events: 2, byType: { 'S-1200': 2 }, skippedCount: 1, skipped: [{ employeeNo: 'E9', reference: '2026-11', reason: 'NO_CPF' }], warnings: ['TERMINATIONS_NEED_S2299:1'], sample: '<eSocial/>' };
function setup({ canPublish = true, employeeVacations = null, certificate = null } = {}) {
  let index = 0;
  const states = [], reads = [], writes = [];
  const hooks = { ...React, useState(initial) { const i = index++; if (!(i in states)) states[i] = typeof initial === 'function' ? initial() : initial; return [states[i], value => { states[i] = typeof value === 'function' ? value(states[i]) : value; }]; } };
  const data = url => {
    reads.push(url);
    if (!url) return { data: null, error: '', loading: false };
    if (url === '/payroll/br/runs') return { data: runs, error: '', loading: false };
    if (url.startsWith('/payroll/br/runs/r1')) return { data: { run: runs[0], items: [item], page: 1, pageSize: 50, total: 1 }, error: '', loading: false };
    if (url.startsWith('/payroll/br/terminations?')) return { data: { items: [termination], page: 1, pageSize: 50, total: 1 }, error: '', loading: false };
    if (url.startsWith('/payroll/br/vacations?')) return { data: { items: [vacation], page: 1, pageSize: 50, total: 1 }, error: '', loading: false };
    if (url.endsWith('/vacations') && employeeVacations) return { data: employeeVacations, error: '', loading: false };
    if (url.endsWith('/vacations')) return { data: { employee: { id: 'e1', employeeNo: 'E1', fullName: 'Ana', hireDate: '2024-02-01' }, periods: [{ start: '2025-02-01', end: '2026-01-31', concessionEnd: '2027-01-31', complete: true, entitled: 30, used: 0, balance: 30, abonoUsed: 0, fractions: 0, longestFraction: 0, absences: null, overdue: false }], grants: [] }, error: '', loading: false };
    if (url.startsWith('/payroll/br/employees?')) return { data: { items: [{ id: 'e1', employeeNo: 'E1', fullName: 'Ana', hireDate: '2024-02-01', salary: null, profile: null }], page: 1, pageSize: 20, total: 1 }, error: '', loading: false };
    if (url === '/payroll/br/bank/config') return { data: bankConfig, error: '', loading: false };
    if (url === '/payroll/br/bank/batches') return { data: [{ id: 'b1', period: '2026-11', status: 'PUBLISHED', createdAt: '2026-12-01T00:00:00Z', payslips: 3, total: '9000.00', queued: 1, paid: 0, pending: 2 }], error: '', loading: false };
    if (url.startsWith('/payroll/br/bank/files?')) return { data: { items: [bankFile], page: 1, pageSize: 20, total: 1 }, error: '', loading: false };
    if (url === '/payroll/br/esocial/certificate') return { data: certificate, error: '', loading: false };
    if (url === '/payroll/br/esocial/config') return { data: esocialConfig, error: '', loading: false };
    if (url === '/payroll/br/esocial/rubrics') return { data: { items: esocialRubrics, errors: [] }, error: '', loading: false };
    if (url.startsWith('/payroll/br/esocial/exports?')) return { data: { items: [esocialExport], page: 1, pageSize: 20, total: 1 }, error: '', loading: false };
    if (url.endsWith('/bank-account')) return { data: { employeeId: 'e1', cpf: '*********25', account: null, openPayments: 0 }, error: '', loading: false };
    return { data: null, error: '', loading: false };
  };
  const api = async (...args) => {
    writes.push(args);
    if (args[0] === '/payroll/br/vacations') return { ...vacation, net: '3631.40' };
    if (args[0] === '/payroll/br/terminations') return termination;
    if (args[0].endsWith('/calculate')) return { ...runs[0], version: 3, totals };
    if (args[0] === '/payroll/br/bank/files') return { ...bankPlan, dryRun: args[2].dryRun, created: args[2].dryRun ? [] : [{ id: 'f2', sequence: 8, fileName: 'ITAU_SISPAG_000008_20270106.txt', channel: 'ACCOUNT', payments: 2, total: '6000.00' }] };
    if (args[0].startsWith('/payroll/br/esocial/exports/')) return { ...esocialPlan, dryRun: args[2].dryRun, id: args[2].dryRun ? null : 'x2', sample: args[2].dryRun ? esocialPlan.sample : null };
    if (args[0] === '/payroll/br/compensation/import') return { valid: true, dryRun: args[2].dryRun, rows: args[2].rows.length, saved: args[2].dryRun ? 0 : args[2].rows.length, errors: [] };
    return {};
  };
  const mod = load('../components/PayrollBrazil.tsx', { react: hooks, '@northstar/i18n': i18n, './i18n/LocaleProvider': { useLocale: () => ({ locale: 'zh-CN' }) }, './workspace-api': { useWorkspaceData: (_api, url) => data(url), formData: event => event.values } });
  return { mod, reads, writes, states, render() { index = 0; return mod.PayrollBrazil({ api, canPublish }); } };
}
const button = (tree, label) => nodes(tree).filter(n => n.type === 'button' && text(n) === label);

test('runs: totals in BRL, recalculate sends the loaded version, approve only with publish permission', async () => {
  const f = setup();
  let tree = f.render();
  const body = text(tree);
  assert.ok(body.includes('R$') && body.includes('6.670,81'), 'net total formatted as Brazilian currency');
  assert.equal(button(tree, L('recalculate')).length, 1, 'approved runs cannot be recalculated');
  assert.equal(button(tree, L('approve')).length, 1);
  // The harness re-runs components while traversing; take the click from the first traversal after a render.
  tree = f.render();
  button(tree, L('recalculate'))[0].props.onClick();
  await flush();
  assert.deepEqual(f.writes.at(-1), ['/payroll/br/runs/r1/calculate', 'POST', { expectedVersion: 2 }]);
  const detail = text(f.render());
  assert.ok(detail.includes(L('missing_salary', { count: 3, list: 'E9, E10, E11' })), 'employees without salary are listed');
  assert.ok(detail.includes(L('w_SALARY_CHANGED_IN_MONTH')));
  const noPublish = setup({ canPublish: false });
  assert.equal(button(noPublish.render(), L('approve')).length, 0);
});

test('payslip detail splits earnings, deductions and informative FGTS', async () => {
  const f = setup();
  let tree = f.render();
  button(tree, L('recalculate'))[0].props.onClick();
  await flush();
  tree = f.render();
  const row = nodes(tree).find(n => n.type === 'tr' && typeof n.props.onClick === 'function');
  row.props.onClick();
  tree = f.render();
  const slip = nodes(tree).find(n => n.type === 'article' && n.props['aria-label'] === `E1 ${L('lines')}`);
  assert.ok(slip, 'payslip opens');
  const t = text(slip);
  assert.ok(t.includes(L('l_HORA_EXTRA')) && t.includes('10:00 @50%'));
  assert.ok(t.includes(L('l_FGTS')) && t.includes('CCT-SP'));
});

test('salary import parses pasted rows with Brazilian decimal commas, validates before saving', async () => {
  const f = setup();
  const rows = f.mod.parseSalaryRows('matrícula;vigência;tipo;valor\nE1;2026-01-01;monthly;3.500,00;220\nE2\t2026-02-01\tHOURLY\t12.5');
  assert.deepEqual(rows, [{ employeeNo: 'E1', effectiveFrom: '2026-01-01', salaryType: 'MONTHLY', amount: '3500.00', monthlyHours: 220 }, { employeeNo: 'E2', effectiveFrom: '2026-02-01', salaryType: 'HOURLY', amount: '12.5' }]);
  f.states[0] = 'employees';
  const tree = f.render();
  assert.ok(text(tree).includes(L('no_salary')), 'missing salary is highlighted');
});

test('runs: the run type is chosen on creation and shown in the list', async () => {
  const f = setup();
  let tree = f.render();
  const body = text(tree);
  assert.ok(body.includes(L('kind_MONTHLY')) && body.includes(L('kind_THIRTEENTH_FIRST')), 'run types are listed');
  tree = f.render();
  const form = nodes(tree).find(n => n.type === 'form' && nodes(n).some(c => c.type === 'select' && c.props.name === 'kind'));
  assert.ok(form, 'create form offers the run type');
  form.props.onSubmit({ values: { period: '2026-12', kind: 'THIRTEENTH_SECOND' } });
  await flush();
  assert.deepEqual(f.writes.at(-1), ['/payroll/br/runs', 'POST', { period: '2026-12', kind: 'THIRTEENTH_SECOND' }]);
});
test('vacations: upcoming list approves with the loaded version; employee panel schedules a vacation', async () => {
  const f = setup();
  const confirm = global.window; global.window = { confirm: () => true };
  try {
    f.states[0] = 'vacations';
    let tree = f.render();
    assert.ok(text(tree).includes('2026-04-01') && text(tree).includes(L('vacation_status_CALCULATED')), 'return date and status listed');
    tree = f.render();
    button(tree, L('approve_vacation'))[0].props.onClick();
    await flush();
    assert.deepEqual(f.writes.at(-1), ['/payroll/br/vacations/v1/approve', 'POST', { expectedVersion: 1 }]);
    const noPublish = setup({ canPublish: false }); noPublish.states[0] = 'vacations';
    assert.equal(button(noPublish.render(), L('approve_vacation')).length, 0, 'approval needs publish permission');
  } finally { global.window = confirm; }
  // A fresh component tree: the harness shares hook slots between tabs.
  const g = setup(); g.states[0] = 'employees';
  let tree = g.render();
  button(tree, L('open'))[0].props.onClick();
  tree = g.render();
  const form = nodes(tree).find(n => n.type === 'form' && n.props['aria-label'] === L('schedule_vacation'));
  assert.ok(form, 'schedule form shown for an employee with an admission date');
  form.props.onSubmit({ values: { startDate: '2026-03-02', days: '30', abonoDays: '0', absences: '' } });
  await flush();
  assert.deepEqual(g.writes.at(-1), ['/payroll/br/vacations', 'POST', { employeeId: 'e1', startDate: '2026-03-02', days: 30, abonoDays: 0 }]);
});
test('vacation history import: settlement rows and vacation rows parse, dry run before saving', async () => {
  const f = setup();
  const rows = f.mod.parseVacationRows('matrícula;aquisitivo;início;dias\nE1;2024-11-16\nE1;2024-11-16;2025-12-01;20;10;0;4.933,33;446,14\nE2\t2023-05-01\t2024-06-03\t30');
  assert.deepEqual(rows, [
    { employeeNo: 'E1', acquisitionStart: '2024-11-16' },
    { employeeNo: 'E1', acquisitionStart: '2024-11-16', startDate: '2025-12-01', days: 20, abonoDays: 10, unjustifiedAbsences: 0, remuneration: '4933.33', inss: '446.14' },
    { employeeNo: 'E2', acquisitionStart: '2023-05-01', startDate: '2024-06-03', days: 30 },
  ]);
  f.states[0] = 'vacations';
  let tree = f.render();
  const area = nodes(tree).find(n => n.type === 'textarea' && n.props['aria-label'] === L('import_vacations'));
  assert.ok(area, 'import panel on the vacations tab');
  area.props.onChange({ target: { value: 'E1;2024-11-16' } });
  tree = f.render();
  assert.equal(button(tree, L('import_apply'))[0].props.disabled, true, 'saving needs a successful validation first');
  tree = f.render();
  button(tree, L('validate'))[0].props.onClick();
  await flush();
  assert.deepEqual(f.writes.at(-1), ['/payroll/br/vacations/import', 'POST', { rows: [{ employeeNo: 'E1', acquisitionStart: '2024-11-16' }], dryRun: true }]);
});

test('employee vacation panel marks settled periods and lets an imported row be withdrawn', async () => {
  const employeeVacations = { employee: { id: 'e1', employeeNo: 'E1', fullName: 'Ana', hireDate: '2020-02-01' }, settledBefore: '2024-02-01', periods: [{ start: '2023-02-01', end: '2024-01-31', concessionEnd: '2025-01-31', complete: true, entitled: 30, used: 30, balance: 0, abonoUsed: 0, fractions: 3, longestFraction: 0, absences: null, overdue: false, settled: true }], grants: [{ ...vacation, id: 'v9', imported: true, status: 'APPROVED', version: 4 }] };
  const g = setup({ employeeVacations }); g.states[0] = 'employees';
  let tree = g.render();
  button(tree, L('open'))[0].props.onClick();
  tree = g.render();
  const panel = nodes(tree).find(n => n.type === 'article' && n.props['aria-label'] === `E1 ${L('vacations')}`);
  const body = text(panel);
  assert.ok(body.includes(L('settled')) && !body.includes(L('overdue')), 'settled period is not overdue');
  assert.ok(body.includes(L('settled_before', { date: '2024-02-01' })));
  assert.ok(body.includes(L('imported')), 'imported row is marked');
  tree = g.render();
  const p = nodes(tree).find(n => n.type === 'article' && n.props['aria-label'] === `E1 ${L('vacations')}`);
  assert.equal(button(p, L('open')).length, 0, 'an imported row has no receipt to open');
  button(p, L('cancel_vacation'))[0].props.onClick();
  await flush();
  assert.deepEqual(g.writes.at(-1), ['/payroll/br/vacations/v9/cancel', 'POST', { expectedVersion: 4 }]);
});

test('terminations: list shows notice projection and FGTS fine, approves with the loaded version only with publish permission', async () => {
  const f = setup();
  const confirm = global.window; global.window = { confirm: () => true };
  try {
    f.states[0] = 'terminations';
    let tree = f.render();
    const body = text(tree);
    assert.ok(body.includes(L('type_SEM_JUSTA_CAUSA')) && body.includes('42d') && body.includes('2026-07-27') && body.includes('4.238,40'), 'type, notice days, projected end and fine');
    assert.ok(body.includes(L('w_SEPARATION_NOT_STARTED')));
    tree = f.render();
    button(tree, L('approve_termination'))[0].props.onClick();
    await flush();
    assert.deepEqual(f.writes.at(-1), ['/payroll/br/terminations/t1/approve', 'POST', { expectedVersion: 1 }]);
    const noPublish = setup({ canPublish: false }); noPublish.states[0] = 'terminations';
    assert.equal(button(noPublish.render(), L('approve_termination')).length, 0);
  } finally { global.window = confirm; }
});

test('termination form offers the notice options of the chosen type and sends Brazilian decimals as numbers', async () => {
  const g = setup(); g.states[0] = 'employees';
  let tree = g.render();
  button(tree, L('open'))[0].props.onClick();
  tree = g.render();
  let form = nodes(tree).find(n => n.type === 'form' && n.props['aria-label'] === L('new_termination'));
  assert.ok(form, 'termination form in the employee panel');
  const notices = f => nodes(f).find(n => n.type === 'select' && n.props.name === 'notice');
  assert.deepEqual(nodes(notices(form)).filter(n => n.type === 'option').map(n => n.props.value), ['INDEMNIFIED', 'WORKED']);
  nodes(form).find(n => n.type === 'select' && n.props.name === 'type').props.onChange({ target: { value: 'PEDIDO_DEMISSAO' } });
  tree = g.render();
  form = nodes(tree).find(n => n.type === 'form' && n.props['aria-label'] === L('new_termination'));
  assert.deepEqual(nodes(notices(form)).filter(n => n.type === 'option').map(n => n.props.value), ['WORKED', 'WAIVED', 'NOT_FULFILLED']);
  form.props.onSubmit({ values: { type: 'PEDIDO_DEMISSAO', notice: 'NOT_FULFILLED', lastDay: '2026-05-31', fgtsBalance: '12.345,67', absences: '', reason: '' } });
  await flush();
  assert.deepEqual(g.writes.at(-1), ['/payroll/br/terminations', 'POST', { employeeId: 'e1', type: 'PEDIDO_DEMISSAO', notice: 'NOT_FULFILLED', lastDay: '2026-05-31', fgtsBalance: '12345.67' }]);
});

test('Itaú payments: tab needs publish permission; preview then generate posts the selected batches and payment date', async () => {
  assert.equal(nodes(setup({ canPublish: false }).render()).filter(n => n.type === 'button' && text(n) === L('tab_bank')).length, 0, 'no bank tab without payroll.publish');
  const f = setup();
  f.states[0] = 'bank';
  let all = nodes(f.render());
  assert.ok(all.some(n => n.type === 'button' && text(n) === L('tab_bank')));
  assert.ok(text(f.render()).includes(L('bk_last_sequence', { sequence: 7 })), 'debit account summary shown');
  all = nodes(f.render());
  const box = all.find(n => n.type === 'input' && n.props.type === 'checkbox' && n.props['aria-label'] === '2026-11');
  assert.ok(box && !box.props.disabled, 'batch with pending payslips can be selected');
  box.props.onChange();
  all = nodes(f.render());
  const preview = all.find(n => n.type === 'button' && text(n) === L('bk_preview'));
  const generate = all.find(n => n.type === 'button' && text(n) === L('bk_generate'));
  assert.ok(generate.props.disabled, 'generation needs a preview first');
  preview.props.onClick();
  await flush();
  const [path, method, payload] = f.writes.at(-1);
  assert.equal(path, '/payroll/br/bank/files'); assert.equal(method, 'POST');
  assert.deepEqual(payload.batchIds, ['b1']); assert.equal(payload.dryRun, true); assert.match(payload.paymentDate, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(![0, 6].includes(new Date(`${payload.paymentDate}T12:00:00`).getDay()), 'default payment date is a weekday');
  let shown = text(f.render());
  assert.ok(shown.includes(L('bk_deadline', { period: '2026-11', date: '2026-12-05' })), 'late payment is flagged');
  assert.ok(shown.includes(L('bk_recent', { count: 1, list: 'E2' })), 'recent bank account change is flagged');
  assert.ok(shown.includes(L('bk_no_account', { count: 1 })) && shown.includes('E3'), 'employees without an account are listed');
  assert.ok(shown.includes(L('bk_form_41')) && shown.includes(L('bk_already', { count: 1 })));
  all = nodes(f.render());
  all.find(n => n.type === 'button' && text(n) === L('bk_generate')).props.onClick();
  await flush();
  assert.equal(f.writes.at(-1)[2].dryRun, false);
  assert.ok(text(f.render()).includes(L('bk_created', { files: 'ITAU_SISPAG_000008_20270106.txt' })));
});

test('Itaú payments: files list downloads and cancels only a generated file', async () => {
  const f = setup();
  f.states[0] = 'bank';
  const all = nodes(f.render());
  const row = all.filter(n => n.type === 'tr').find(n => text(n).startsWith('72026-12-04'));
  assert.ok(row && text(row).includes(L('bk_file_GENERATED')), 'file row listed with its status');
  assert.ok(all.some(n => n.type === 'button' && text(n) === L('bk_download')));
  const cancel = all.find(n => n.type === 'button' && text(n) === L('bk_cancel_file'));
  const confirm = global.window; global.window = { confirm: () => true };
  try { cancel.props.onClick(); await flush(); } finally { global.window = confirm; }
  assert.deepEqual(f.writes.at(-1), ['/payroll/br/bank/files/f1/cancel', 'POST', { expectedVersion: 1 }]);
});

test('bank accounts: pasted rows parse accounts and PIX keys; employee panel saves the account', async () => {
  const f = setup();
  assert.deepEqual(f.mod.parseBankRows('matrícula;banco;agência;conta\nE1;341;0057;72192;2;checking\nE2\t237\t3456\t12.345-x\nE3;PIX;cpf_cnpj;529.982.247-25\nE4;260;1;987654;;PAYMENT;18236120'), [
    { employeeNo: 'E1', method: 'ACCOUNT', bankCode: '341', branch: '0057', account: '72192', accountType: 'CHECKING', accountDigit: '2' },
    { employeeNo: 'E2', method: 'ACCOUNT', bankCode: '237', branch: '3456', account: '12345', accountType: 'CHECKING', accountDigit: 'X' },
    { employeeNo: 'E3', method: 'PIX', pixKeyType: 'CPF_CNPJ', pixKey: '529.982.247-25' },
    { employeeNo: 'E4', method: 'ACCOUNT', bankCode: '260', branch: '1', account: '987654', accountType: 'PAYMENT', ispb: '18236120' },
  ]);
  const g = setup(); g.states[0] = 'employees';
  nodes(g.render()).find(n => n.type === 'button' && text(n) === L('open')).props.onClick();
  const form = nodes(g.render()).find(n => n.type === 'form' && n.props['aria-label'] === L('bk_bank_account'));
  assert.ok(form, 'bank account form in the employee panel');
  form.props.onSubmit({ values: { method: 'ACCOUNT', bankCode: '341', branch: '0057', account: '72192', accountDigit: '2', accountType: 'CHECKING', ispb: '' } });
  await flush();
  assert.deepEqual(g.writes.at(-1), ['/payroll/br/employees/e1/bank-account', 'PUT', { method: 'ACCOUNT', bankCode: '341', branch: '0057', account: '72192', accountDigit: '2', accountType: 'CHECKING' }]);
});

test('eSocial: tab needs publish permission; settings save keeps the rubric overrides and the loaded version', async () => {
  assert.equal(nodes(setup({ canPublish: false }).render()).filter(n => n.type === 'button' && text(n) === L('tab_esocial')).length, 0, 'no eSocial tab without payroll.publish');
  const f = setup(); f.states[0] = 'esocial';
  const shown = text(f.render());
  assert.ok(shown.includes(L('es_sign_hint')), 'unsigned XML warning shown');
  assert.ok(shown.includes(`11222333000181 · ${L('es_env_2')}`), 'settings summary with the environment');
  const form = nodes(f.render()).find(n => n.type === 'form' && n.props['aria-label'] === L('es_config'));
  form.props.onSubmit({ values: { employerDocument: '11.222.333/0001-81', establishmentDocument: '11222333000262', lotacaoCode: 'LOT01', rubricTable: 'FOLHA', environment: '1', categoryCode: '101', exposureGrade: '1' } });
  await flush();
  const [url, method, body] = f.writes.at(-1);
  assert.equal(url, '/payroll/br/esocial/config'); assert.equal(method, 'PUT');
  assert.equal(body.environment, 1); assert.equal(body.exposureGrade, 1); assert.equal(body.expectedVersion, 4);
  assert.deepEqual(body.rubricOverrides, { SALARIO: { codRubr: '0001' } }, 'saving the employer data does not drop rubric changes');
});

test('eSocial: rubric table rows post every field; codes with context are labelled', async () => {
  const f = setup(); f.states[0] = 'esocial';
  const all = nodes(f.render());
  assert.ok(text(f.render()).includes(`Pensão alimentícia (${L('es_ctx_VACATION')})`));
  assert.ok(all.some(n => n.type === 'input' && n.props.name === 'SALARIO|codRubr' && n.props.defaultValue === '0001'));
  assert.deepEqual(f.mod.rubricOverridesFrom({ 'SALARIO|codRubr': ' 0001 ', 'SALARIO|natRubr': '1000', 'X|bogus': '1', other: 'y' }), { SALARIO: { codRubr: '0001', natRubr: '1000' } });
  const form = all.find(n => n.type === 'form' && n.props['aria-label'] === L('es_rubrics'));
  form.props.onSubmit({ values: { 'SALARIO|codRubr': '0002', 'SALARIO|natRubr': '1000' } });
  await flush();
  const [url, method, body] = f.writes.at(-1);
  assert.equal(url, '/payroll/br/esocial/config'); assert.equal(method, 'PUT');
  assert.deepEqual(body.rubricOverrides, { SALARIO: { codRubr: '0002', natRubr: '1000' } }); assert.equal(body.lotacaoCode, 'LOT01'); assert.equal(body.expectedVersion, 4);
});

test('eSocial: S-1200 preview shows warnings, exclusions and a sample, then generates', async () => {
  const f = setup(); f.states[0] = 'esocial';
  const article = () => nodes(f.render()).find(n => n.type === 'article' && n.props['aria-label'] === L('es_s1200'));
  const input = nodes(article()).find(n => n.type === 'input');
  input.props.onChange({ target: { value: '2026-11' } });
  assert.ok(nodes(article()).find(n => n.type === 'button' && text(n) === L('es_generate')).props.disabled, 'generation needs a preview first');
  nodes(article()).find(n => n.type === 'button' && text(n) === L('es_preview')).props.onClick();
  await flush();
  assert.deepEqual(f.writes.at(-1), ['/payroll/br/esocial/exports/remuneration', 'POST', { perApur: '2026-11', dryRun: true }]);
  const shown = text(article());
  assert.ok(shown.includes(L('es_w_TERMINATIONS_NEED_S2299', { value: '1' })), 'termination warning translated with its value');
  assert.ok(shown.includes(`E9 · 2026-11: ${L('es_r_NO_CPF')}`), 'excluded worker and reason listed');
  assert.ok(shown.includes('S-1200: 2') && shown.includes('<eSocial/>'));
  nodes(article()).find(n => n.type === 'button' && text(n) === L('es_generate')).props.onClick();
  await flush();
  assert.equal(f.writes.at(-1)[2].dryRun, false);
  assert.ok(text(f.render()).includes(L('es_created', { events: 2 })));
  assert.equal(f.mod.esocialCodeText(L, 'es_w_', 'ALREADY_EXPORTED:2026-12-05'), L('es_w_ALREADY_EXPORTED', { value: '2026-12-05' }));
  const row = nodes(f.render()).filter(n => n.type === 'tr').find(n => text(n).includes(L('es_kind_REMUNERATION')));
  assert.ok(row && text(row).includes('9257') && text(row).includes(L('es_download')), 'export list with download');
});

test('eSocial: signed download needs a usable certificate; the status says why not', async () => {
  const signed = L('es_download_signed');
  const missing = setup({ certificate: { configured: false, subject: null, cnpj: null, validTo: null, problem: 'CERT_NOT_CONFIGURED' } }); missing.states[0] = 'esocial';
  assert.ok(text(missing.render()).includes(L('es_c_CERT_NOT_CONFIGURED')));
  assert.equal(button(missing.render(), signed)[0].props.disabled, true);
  const other = setup({ certificate: { configured: true, subject: 'OUTRA:99888777000100', cnpj: '99888777000100', validTo: '2027-06-30T00:00:00.000Z', problem: 'CERT_OTHER_EMPLOYER' } }); other.states[0] = 'esocial';
  assert.ok(text(other.render()).includes(L('es_c_CERT_OTHER_EMPLOYER')));
  assert.equal(button(other.render(), signed)[0].props.disabled, true);
  const ok = setup({ certificate: { configured: true, subject: 'TRANSPORTES LTDA:11222333000181', cnpj: '11222333000181', validTo: '2027-06-30T00:00:00.000Z', problem: null } }); ok.states[0] = 'esocial';
  assert.ok(text(ok.render()).includes(L('es_cert_ok', { subject: 'TRANSPORTES LTDA:11222333000181', date: '2027-06-30' })));
  button(ok.render(), signed)[0].props.onClick(); await flush();
  assert.equal(ok.writes.at(-1)[0], '/payroll/br/esocial/exports/x1/download?signed=true');
  button(ok.render(), L('es_download'))[0].props.onClick(); await flush();
  assert.equal(ok.writes.at(-1)[0], '/payroll/br/esocial/exports/x1/download', 'the unsigned ZIP stays available');
});
