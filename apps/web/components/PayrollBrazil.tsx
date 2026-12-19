'use client';
import { useState } from 'react';
import type { EsocialCertificate, EsocialConfig, EsocialExport, EsocialExportKind, EsocialExportPlan, EsocialRubric, BankFilePlan, BankReturnResult, EmployeeBankAccountView, PayableBatch, PayeeMethod, PayrollBankConfig, PayrollBankFile, PayrollBankPayment, BrNoticeType, BrTerminationType, CompensationImportResult, EmployeeCompensation, PayrollTermination, EmployeePayrollProfile, EmployeeVacations, VacationGrant, VacationHistoryImportResult, PayrollEmployeeRow, PayrollRun, PayrollRunDetail, PayrollRunItem, PayrollTaxTables } from '@northstar/contracts';
import { brPayrollLabel, formatBrl } from '@northstar/i18n';
import { formData, useWorkspaceData, type WorkspaceApi } from './workspace-api';
import { useLocale } from './i18n/LocaleProvider';

type Tab = 'runs' | 'vacations' | 'terminations' | 'bank' | 'esocial' | 'employees' | 'tables';
type Label = (key: string, values?: Record<string, string | number>) => string;
type Act = (work: () => Promise<unknown>, success?: string) => Promise<void>;
type Shared = { api: WorkspaceApi; L: Label; act: Act; busy: boolean; revision: number };
type EmployeePage = { items: PayrollEmployeeRow[]; page: number; pageSize: number; total: number };
type CompensationHistory = { employee: { id: string; employeeNo: string; fullName: string; hireDate: string | null }; items: EmployeeCompensation[] };

const text = (value: FormDataEntryValue | undefined): string => String(value ?? '').trim();
const lastMonth = (): string => { const at = new Date(); at.setDate(1); at.setMonth(at.getMonth() - 1); return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}`; };
const brl = (value: string | null | undefined): string => value == null ? '—' : formatBrl(value);
const RUN_KINDS = ['MONTHLY', 'THIRTEENTH_FIRST', 'THIRTEENTH_SECOND'] as const;

/** Brazilian CLT payroll: monthly runs fed by the closed attendance period, salaries, and statutory tables. */
export function PayrollBrazil({ api, canPublish }: { api: WorkspaceApi; canPublish: boolean }) {
  const { locale } = useLocale();
  const L: Label = (key, values) => brPayrollLabel(locale, key, values);
  const [tab, setTab] = useState<Tab>('runs');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [revision, setRevision] = useState(0);
  const act: Act = async (work, success) => {
    setBusy(true); setError(''); setMessage('');
    try { const result = await work(); setMessage(typeof result === 'string' ? result : success ?? L('saved')); setRevision(value => value + 1); }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  };
  const shared: Shared = { api, L, act, busy, revision };
  return <section className="budget-card" aria-label={L('title')}>
    <h3>{L('title')}</h3><p className="muted">{L('legal_note')}</p>
    <div className="chart-toolbar" role="tablist">{(['runs', 'vacations', 'terminations', ...(canPublish ? ['bank', 'esocial'] as const : []), 'employees', 'tables'] as const).map(key => <button key={key} role="tab" aria-selected={tab === key} aria-pressed={tab === key} disabled={busy} onClick={() => { setTab(key); setError(''); setMessage(''); }}>{L(`tab_${key}`)}</button>)}</div>
    {error && <p role="alert" className="notice">{error}</p>}
    {message && <p role="status">{message}</p>}
    {tab === 'runs' && <Runs {...shared} canPublish={canPublish} />}
    {tab === 'vacations' && <Vacations {...shared} canPublish={canPublish} />}
    {tab === 'terminations' && <Terminations {...shared} canPublish={canPublish} />}
    {tab === 'bank' && canPublish && <BankPayments {...shared} />}
    {tab === 'esocial' && canPublish && <Esocial {...shared} />}
    {tab === 'employees' && <Employees {...shared} />}
    {tab === 'tables' && <Tables {...shared} />}
  </section>;
}

function Runs({ api, L, act, busy, revision, canPublish }: Shared & { canPublish: boolean }) {
  const runs = useWorkspaceData<PayrollRun[]>(api, '/payroll/br/runs', revision);
  const [openId, setOpenId] = useState('');
  const calculate = (run: PayrollRun) => act(async () => {
    const result = await api<PayrollRun>(`/payroll/br/runs/${run.id}/calculate`, 'POST', { expectedVersion: run.version });
    setOpenId(run.id);
    return L('calculated', { employees: result.totals?.employees ?? 0, ms: result.totals?.durationMs ?? 0 });
  });
  const approve = (run: PayrollRun) => { if (window.confirm(L('confirm_approve', { period: run.period }))) void act(() => api(`/payroll/br/runs/${run.id}/approve`, 'POST', { expectedVersion: run.version }), `${L('approved')}. ${L('approved_note')}`); };
  return <>
    <form className="inline-form" onSubmit={event => { const data = formData(event); void act(async () => { const run = await api<PayrollRun>('/payroll/br/runs', 'POST', { period: text(data.period), kind: text(data.kind) || 'MONTHLY' }); setOpenId(run.id); }); }}>
      <label>{L('period')}<input type="month" name="period" required defaultValue={lastMonth()} /></label>
      <label>{L('run_kind')}<select name="kind" defaultValue="MONTHLY">{RUN_KINDS.map(kind => <option key={kind} value={kind}>{L(`kind_${kind}`)}</option>)}</select></label>
      <button className="primary" disabled={busy}>{L('create_run')}</button></form>
    {runs.error && <p className="notice">{runs.error}</p>}
    <div className="table-scroll"><table><thead><tr><th>{L('period')}</th><th>{L('run_kind')}</th><th>Status</th><th>{L('employees')}</th><th>{L('gross')}</th><th>{L('net')}</th><th>{L('inss')}</th><th>{L('irrf')}</th><th>{L('fgts')}</th><th>{L('warnings')}</th><th></th></tr></thead>
      <tbody>{runs.data?.map(run => <tr key={run.id}><td>{run.period}</td><td>{L(`kind_${run.kind}`)}</td><td>{L(`status_${run.status}`)}</td><td>{run.totals?.employees ?? '—'}</td><td>{brl(run.totals?.gross)}</td><td>{brl(run.totals?.net)}</td><td>{brl(run.totals?.inss)}</td><td>{brl(run.totals?.irrf)}</td><td>{brl(run.totals?.fgts)}</td><td>{run.totals ? `${run.totals.withWarnings} ${L('with_warnings')}` : '—'}</td><td>
        <button disabled={busy} onClick={() => setOpenId(openId === run.id ? '' : run.id)}>{L('open')}</button>
        {(run.status === 'DRAFT' || run.status === 'CALCULATED') && <button className="primary" disabled={busy} onClick={() => void calculate(run)}>{run.status === 'DRAFT' ? L('calculate') : L('recalculate')}</button>}
        {canPublish && run.status === 'CALCULATED' && <button disabled={busy} onClick={() => approve(run)}>{L('approve')}</button>}
        {(run.status === 'DRAFT' || run.status === 'CALCULATED') && <button disabled={busy} onClick={() => void act(() => api(`/payroll/br/runs/${run.id}/cancel`, 'POST', { expectedVersion: run.version }), L('cancelled'))}>{L('cancel_run')}</button>}
      </td></tr>)}</tbody></table></div>
    {openId && <RunDetail api={api} L={L} act={act} busy={busy} revision={revision} id={openId} />}
  </>;
}

function RunDetail({ api, L, revision, id }: Shared & { id: string }) {
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState({ search: '', warningsOnly: false });
  const [item, setItem] = useState<PayrollRunItem | null>(null);
  const data = useWorkspaceData<PayrollRunDetail>(api, `/payroll/br/runs/${id}?page=${page}&pageSize=50${filter.search ? `&search=${encodeURIComponent(filter.search)}` : ''}${filter.warningsOnly ? '&warningsOnly=true' : ''}`, revision);
  const run = data.data?.run, totals = run?.totals;
  const pages = data.data ? Math.max(1, Math.ceil(data.data.total / data.data.pageSize)) : 1;
  return <article className="budget-card" aria-label={run?.period ?? ''}>
    {data.error && <p className="notice">{data.error}</p>}
    {run && <h4>{run.period} · {L(`kind_${run.kind}`)} · {L(`status_${run.status}`)}{run.tablesEffectiveFrom ? ` · ${L('tables_used', { date: run.tablesEffectiveFrom, source: L(`source_${run.tablesSource ?? 'DEFAULT'}`) })}` : ''}</h4>}
    {totals && totals.missingSalary > 0 && <p role="alert" className="notice">{L('missing_salary', { count: totals.missingSalary, list: totals.missingSalarySample.join(', ') })}</p>}
    {run && run.kind === 'MONTHLY' && !run.attendancePeriodId && <p className="notice">{L('no_attendance_period')}</p>}
    {run && run.kind === 'THIRTEENTH_SECOND' && totals && !totals.firstInstallmentRunId && <p className="notice">{L('no_first_installment')}</p>}
    {!!totals?.terminated && <p className="muted">{L('terminated_skipped', { count: totals.terminated })}</p>}
    {totals?.attendanceStatus && <p className="muted">{L('attendance_status', { status: totals.attendanceStatus })}{totals.calendar ? ` · ${totals.calendar.businessDays}/${totals.calendar.restDays}` : ''}</p>}
    <form className="inline-form" onSubmit={event => { const values = formData(event); setFilter({ search: text(values.search), warningsOnly: values.warningsOnly === 'on' }); setPage(1); }}>
      <label>{L('employee')}<input name="search" defaultValue={filter.search} maxLength={100} /></label><label><input type="checkbox" name="warningsOnly" defaultChecked={filter.warningsOnly} /> {L('warnings_only')}</label><button>{L('search')}</button></form>
    <div className="table-scroll"><table><thead><tr><th>{L('employee')}</th><th>{L('gross')}</th><th>{L('deductions')}</th><th>{L('net')}</th><th>{L('inss')}</th><th>{L('irrf')}</th><th>{L('fgts')}</th><th>{L('warnings')}</th></tr></thead>
      <tbody>{data.data?.items.map(row => <tr key={row.id} onClick={() => setItem(item?.id === row.id ? null : row)} style={{ cursor: 'pointer' }}><td>{row.employeeNo} · {row.fullName}</td><td>{brl(row.gross)}</td><td>{brl(row.deductions)}</td><td><strong>{brl(row.net)}</strong></td><td>{brl(row.inss)}</td><td>{brl(row.irrf)}</td><td>{brl(row.fgts)}</td><td>{row.warnings.map(code => L(`w_${code}`)).join(', ')}</td></tr>)}</tbody></table></div>
    {data.data && !data.data.items.length && <p className="muted">{L('empty')}</p>}
    {pages > 1 && <nav className="chart-toolbar"><span>{L('page', { page, pages })}</span><button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>{L('previous')}</button><button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)}>{L('next')}</button></nav>}
    {item && <Payslip L={L} item={item} />}
  </article>;
}

function Payslip({ L, item }: { L: Label; item: PayrollRunItem }) {
  const inputs = item.inputs as { hourlyRate?: number; inssBase?: string; irrfBase?: string; fgtsBase?: string; ruleSetCode?: string | null; avos?: number; variableAverage?: string; monthsAveraged?: number };
  return <article className="budget-card" aria-label={`${item.employeeNo} ${L('lines')}`}>
    <h4>{item.employeeNo} · {item.fullName}</h4>
    <table><thead><tr><th>{L('lines')}</th><th>{L('reference')}</th><th>{L('k_EARNING')}</th><th>{L('k_DEDUCTION')}</th><th>{L('k_INFO')}</th></tr></thead>
      <tbody>{item.lines.map(line => <tr key={line.code}><td>{L(`l_${line.code}`)}</td><td>{line.reference ?? ''}</td><td>{line.kind === 'EARNING' ? brl(line.amount) : ''}</td><td>{line.kind === 'DEDUCTION' ? brl(line.amount) : ''}</td><td>{line.kind === 'INFO' ? brl(line.amount) : ''}</td></tr>)}
        <tr><td><strong>{L('net')}</strong></td><td></td><td>{brl(item.gross)}</td><td>{brl(item.deductions)}</td><td><strong>{brl(item.net)}</strong></td></tr></tbody></table>
    <p className="muted">{L('inputs')}: {inputs.avos !== undefined ? `${L('avos', { avos: inputs.avos })} · ${L('variable_average', { amount: brl(inputs.variableAverage), months: inputs.monthsAveraged ?? 0 })}` : `${L('hourly_rate')} ${inputs.hourlyRate !== undefined ? formatBrl(inputs.hourlyRate) : '—'}`} · INSS {brl(inputs.inssBase)} · IRRF {brl(inputs.irrfBase)} · FGTS {brl(inputs.fgtsBase)}{inputs.ruleSetCode ? ` · ${inputs.ruleSetCode}` : ''}</p>
  </article>;
}

const IMPORT_COLUMNS = ['employeeNo', 'effectiveFrom', 'salaryType', 'amount', 'monthlyHours'] as const;
type SalaryRow = { employeeNo: string; effectiveFrom: string; salaryType: string; amount: string; monthlyHours?: number };

/** Parses pasted salary rows; Brazilian decimal commas ("3.500,00") are accepted. A header line is skipped. */
export function parseSalaryRows(input: string): SalaryRow[] {
  const lines = input.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (lines.length && /^(employee|matr[ií]cula|工号)/i.test(lines[0])) lines.shift();
  return lines.map(line => {
    const cells = line.split(/\t|;/).map(cell => cell.trim()), row: Record<string, string> = {};
    IMPORT_COLUMNS.forEach((column, index) => { if (cells[index]) row[column] = cells[index]; });
    const amount = (row.amount ?? '').includes(',') ? row.amount.replace(/\./g, '').replace(',', '.') : row.amount ?? '';
    return { employeeNo: row.employeeNo ?? '', effectiveFrom: row.effectiveFrom ?? '', salaryType: (row.salaryType ?? 'MONTHLY').toUpperCase(), amount, ...(row.monthlyHours ? { monthlyHours: Number(row.monthlyHours) } : {}) };
  });
}

function Employees({ api, L, act, busy, revision }: Shared) {
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState({ search: '', missing: false });
  const [selected, setSelected] = useState<PayrollEmployeeRow | null>(null);
  const list = useWorkspaceData<EmployeePage>(api, `/payroll/br/employees?page=${page}&pageSize=20${filter.search ? `&search=${encodeURIComponent(filter.search)}` : ''}${filter.missing ? '&missingSalary=true' : ''}`, revision);
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / list.data.pageSize)) : 1;
  return <>
    <SalaryImport api={api} L={L} act={act} busy={busy} revision={revision} />
    <BankAccountImport api={api} L={L} act={act} busy={busy} revision={revision} />
    <form className="inline-form" onSubmit={event => { const values = formData(event); setFilter({ search: text(values.search), missing: values.missing === 'on' }); setPage(1); }}>
      <label>{L('employee')}<input name="search" defaultValue={filter.search} maxLength={100} /></label><label><input type="checkbox" name="missing" defaultChecked={filter.missing} /> {L('only_missing')}</label><button>{L('search')}</button></form>
    {list.error && <p className="notice">{list.error}</p>}
    <div className="table-scroll"><table><thead><tr><th>{L('employee')}</th><th>{L('hire_date')}</th><th>{L('salary')}</th><th>{L('effective_from')}</th><th>{L('dependents')}</th><th>{L('transport_voucher')}</th><th></th></tr></thead>
      <tbody>{list.data?.items.map(row => <tr key={row.id}><td>{row.employeeNo} · {row.fullName}</td><td>{row.hireDate ?? '—'}</td><td>{row.salary ? `${brl(row.salary.amount)} · ${L(row.salary.salaryType)}` : <span className="notice">{L('no_salary')}</span>}</td><td>{row.salary?.effectiveFrom ?? '—'}</td><td>{row.profile?.irrfDependents ?? 0}</td><td>{row.profile?.transportVoucher ? '✓' : ''}</td><td><button disabled={busy} onClick={() => setSelected(selected?.id === row.id ? null : row)}>{L('open')}</button></td></tr>)}</tbody></table></div>
    {pages > 1 && <nav className="chart-toolbar"><span>{L('page', { page, pages })}</span><button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>{L('previous')}</button><button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)}>{L('next')}</button></nav>}
    {selected && <EmployeePayroll api={api} L={L} act={act} busy={busy} revision={revision} employee={selected} />}
    {selected && <EmployeeBank api={api} L={L} act={act} busy={busy} revision={revision} employee={selected} />}
    {selected && <EmployeeVacation api={api} L={L} act={act} busy={busy} revision={revision} employee={selected} />}
    {selected && <TerminationForm api={api} L={L} act={act} busy={busy} revision={revision} employee={selected} />}
  </>;
}

function EmployeePayroll({ api, L, act, busy, revision, employee }: Shared & { employee: PayrollEmployeeRow }) {
  const history = useWorkspaceData<CompensationHistory>(api, `/payroll/br/employees/${employee.id}/compensation`, revision);
  const profile = useWorkspaceData<EmployeePayrollProfile>(api, `/payroll/br/employees/${employee.id}/profile`, revision);
  const p = profile.data;
  return <article className="budget-card" aria-label={`${employee.employeeNo} ${L('history')}`}>
    <h4>{employee.employeeNo} · {employee.fullName}</h4>
    <form className="inline-form" aria-label={L('add_salary')} onSubmit={event => { const values = formData(event); void act(() => api(`/payroll/br/employees/${employee.id}/compensation`, 'PUT', { effectiveFrom: text(values.effectiveFrom), salaryType: text(values.salaryType), amount: text(values.amount).replace(',', '.'), monthlyHours: Number(text(values.monthlyHours) || 220), reason: text(values.reason) || undefined })); }}>
      <strong>{L('add_salary')}</strong>
      <label>{L('effective_from')}<input type="date" name="effectiveFrom" required defaultValue={employee.hireDate ?? ''} /></label>
      <label>{L('salary_type')}<select name="salaryType" defaultValue="MONTHLY"><option value="MONTHLY">{L('MONTHLY')}</option><option value="HOURLY">{L('HOURLY')}</option></select></label>
      <label>{L('amount')}<input name="amount" required inputMode="decimal" pattern="\d{1,12}([.,]\d{1,2})?" /></label>
      <label>{L('monthly_hours')}<input name="monthlyHours" type="number" min={1} max={300} defaultValue={220} /></label>
      <label>{L('reason')}<input name="reason" maxLength={200} /></label><button className="primary" disabled={busy}>{L('add_salary')}</button></form>
    {history.data && <table><thead><tr><th>{L('effective_from')}</th><th>{L('salary')}</th><th>{L('salary_type')}</th><th>{L('monthly_hours')}</th><th>{L('reason')}</th></tr></thead>
      <tbody>{history.data.items.map(row => <tr key={row.id}><td>{row.effectiveFrom}</td><td>{brl(row.amount)}</td><td>{L(row.salaryType)}</td><td>{row.monthlyHours}</td><td>{row.reason ?? ''}</td></tr>)}</tbody></table>}
    {p && <form className="inline-form" key={p.version} aria-label={L('profile')} onSubmit={event => { const values = formData(event); void act(() => api(`/payroll/br/employees/${employee.id}/profile`, 'PUT', { irrfDependents: Number(values.irrfDependents), salarioFamiliaChildren: Number(values.salarioFamiliaChildren), transportVoucher: values.transportVoucher === 'on', transportVoucherCost: text(values.transportVoucherCost).replace(',', '.') || null, alimonyPercent: Number(text(values.alimonyPercent) || 0), ...(p.version ? { expectedVersion: p.version } : {}) })); }}>
      <strong>{L('profile')}</strong>
      <label>{L('dependents')}<input type="number" name="irrfDependents" min={0} max={30} defaultValue={p.irrfDependents} /></label>
      <label>{L('children')}<input type="number" name="salarioFamiliaChildren" min={0} max={30} defaultValue={p.salarioFamiliaChildren} /></label>
      <label><input type="checkbox" name="transportVoucher" defaultChecked={p.transportVoucher} /> {L('transport_voucher')}</label>
      <label>{L('voucher_cost')}<input name="transportVoucherCost" inputMode="decimal" defaultValue={p.transportVoucherCost ?? ''} /></label>
      <label>{L('alimony')}<input type="number" name="alimonyPercent" min={0} max={100} step="0.01" defaultValue={p.alimonyPercent} /></label>
      <button disabled={busy}>{L('save_profile')}</button></form>}
  </article>;
}

function SalaryImport({ api, L, act, busy }: Shared) {
  const [source, setSource] = useState('');
  const [result, setResult] = useState<CompensationImportResult | null>(null);
  const run = (dryRun: boolean): Promise<void> => act(async () => {
    const rows = parseSalaryRows(source);
    if (!rows.length) return L('empty');
    const outcome = await api<CompensationImportResult>('/payroll/br/compensation/import', 'POST', { rows, dryRun });
    setResult(outcome);
    if (!outcome.valid) return L('import_errors');
    if (dryRun) return L('import_valid', { rows: outcome.rows });
    setSource('');
    return L('import_done', { saved: outcome.saved });
  });
  return <details className="budget-card"><summary>{L('import_salaries')}</summary>
    <p className="muted">{L('import_hint')}</p>
    <textarea aria-label={L('import_salaries')} rows={6} value={source} onChange={event => { setSource(event.target.value); setResult(null); }} placeholder="E000213;2026-01-01;MONTHLY;3500,00;220" />
    <div className="inline-form"><button type="button" disabled={busy || !source.trim()} onClick={() => void run(true)}>{L('validate')}</button><button type="button" className="primary" disabled={busy || !result?.valid || !result.dryRun} onClick={() => void run(false)}>{L('import_apply')}</button></div>
    {result && result.errors.length > 0 && <table><thead><tr><th>{L('row')}</th><th>{L('employee')}</th><th>{L('reason')}</th></tr></thead><tbody>{result.errors.map(item => <tr key={`${item.row}-${item.error}`}><td>{item.row}</td><td>{item.employeeNo}</td><td>{item.error}</td></tr>)}</tbody></table>}
  </details>;
}

function Tables({ api, L, act, busy, revision }: Shared) {
  const data = useWorkspaceData<PayrollTaxTables>(api, '/payroll/br/tax-tables', revision);
  const current = data.data?.current, defaults = data.data?.defaults[0];
  const shown = (data.data?.overrides.find(row => row.effectiveFrom === current?.effectiveFrom)?.tables ?? defaults?.tables) as { minimumWage: number; inss: { upTo: number; rate: number }[]; irrf: { upTo: number | null; rate: number; deduct: number }[]; irrfDependentDeduction: number; irrfSimplifiedDeduction: number; fgtsPercent: number } | undefined;
  const c = (centavos: number): string => formatBrl(centavos / 100);
  return <>
    {data.error && <p className="notice">{data.error}</p>}
    {current && shown && <article className="budget-card"><h4>{L('current_tables')} · {current.effectiveFrom} · {L(`source_${current.source}`)}</h4>
      <p>{L('minimum_wage')}: {c(shown.minimumWage)} · FGTS {shown.fgtsPercent}% · {L('dependent_deduction')}: {c(shown.irrfDependentDeduction)} · {L('simplified')}: {c(shown.irrfSimplifiedDeduction)}</p>
      <p>{L('inss_brackets')}: {shown.inss.map(row => `${c(row.upTo)} ${row.rate}%`).join(' · ')}</p>
      <p>{L('irrf_brackets')}: {shown.irrf.map(row => `${row.upTo === null ? '∞' : c(row.upTo)} ${row.rate}% −${c(row.deduct)}`).join(' · ')}</p>
      {defaults && current.source === 'DEFAULT' && <p className="muted">{defaults.source} · {L('PENDING_COUNSEL')}</p>}</article>}
    {!!data.data?.overrides.length && <table><thead><tr><th>{L('effective_from')}</th><th>{L('legal_review')}</th><th>{L('note')}</th></tr></thead><tbody>{data.data.overrides.map(row => <tr key={row.id}><td>{row.effectiveFrom}</td><td>{L(row.legalReview)}</td><td>{row.note ?? ''}</td></tr>)}</tbody></table>}
    {defaults && <form className="form-grid" onSubmit={event => { const values = formData(event); void act(async () => { let tables: Record<string, unknown>; try { tables = JSON.parse(text(values.tables)) as Record<string, unknown>; } catch { throw Error('JSON'); } await api('/payroll/br/tax-tables', 'PUT', { effectiveFrom: text(values.effectiveFrom), legalReview: text(values.legalReview), note: text(values.note) || undefined, tables }); }); }}>
      <h4>{L('overrides')}</h4>
      <label>{L('effective_from')}<input type="date" name="effectiveFrom" required /></label>
      <label>{L('legal_review')}<select name="legalReview" defaultValue="PENDING_COUNSEL"><option value="PENDING_COUNSEL">{L('PENDING_COUNSEL')}</option><option value="CONFIRMED">{L('CONFIRMED')}</option></select></label>
      <label>{L('note')}<input name="note" maxLength={300} /></label>
      <label>{L('tables_json')}<textarea name="tables" rows={12} defaultValue={JSON.stringify(shown ?? defaults.tables, null, 2)} /></label>
      <button className="primary" disabled={busy}>{L('save_override')}</button></form>}
  </>;
}

type VacationPage = { items: VacationGrant[]; page: number; pageSize: number; total: number };
/** A vacation receipt shown with the payslip layout. */
const receipt = (grant: VacationGrant): PayrollRunItem => ({ id: grant.id, employeeId: grant.employeeId, employeeNo: grant.employeeNo ?? '', fullName: grant.fullName ?? '', gross: grant.gross, deductions: grant.deductions, net: grant.net, inss: grant.inss, irrf: grant.irrf, fgts: grant.fgts, lines: grant.lines, inputs: grant.inputs, warnings: grant.warnings });

function VacationRows({ L, act, api, busy, canPublish, grants }: Pick<Shared, 'L' | 'act' | 'api' | 'busy'> & { canPublish: boolean; grants: VacationGrant[] }) {
  const [open, setOpen] = useState<VacationGrant | null>(null);
  const approve = (grant: VacationGrant) => { if (window.confirm(L('confirm_vacation', { name: grant.fullName ?? grant.employeeNo ?? '', start: grant.startDate, end: grant.endDate }))) void act(() => api(`/payroll/br/vacations/${grant.id}/approve`, 'POST', { expectedVersion: grant.version }), `${L('approved')}. ${L('approved_note')}`); };
  return <>
    <div className="table-scroll"><table><thead><tr><th>{L('employee')}</th><th>{L('acquisition')}</th><th>{L('start_date')}</th><th>{L('return_date')}</th><th>{L('days')}</th><th>{L('abono_days')}</th><th>{L('payment_date')}</th><th>{L('net')}</th><th>Status</th><th>{L('warnings')}</th><th></th></tr></thead>
      <tbody>{grants.map(grant => <tr key={grant.id}><td>{grant.employeeNo ? `${grant.employeeNo} · ${grant.fullName}` : ''}</td><td>{grant.acquisitionStart} – {grant.acquisitionEnd}</td><td>{grant.startDate}</td><td>{grant.returnDate}</td><td>{grant.days}</td><td>{grant.abonoDays}</td><td>{grant.paymentDate}</td><td><strong>{brl(grant.net)}</strong></td><td>{grant.imported && grant.status !== 'CANCELLED' ? L('imported') : L(`vacation_status_${grant.status}`)}</td><td>{grant.warnings.map(code => L(`w_${code}`)).join(', ')}</td><td>
        {!grant.imported && <button disabled={busy} onClick={() => setOpen(open?.id === grant.id ? null : grant)}>{L('open')}</button>}
        {canPublish && grant.status === 'CALCULATED' && <button className="primary" disabled={busy} onClick={() => approve(grant)}>{L('approve_vacation')}</button>}
        {(grant.status === 'CALCULATED' || (grant.imported && grant.status === 'APPROVED')) && <button disabled={busy} onClick={() => void act(() => api(`/payroll/br/vacations/${grant.id}/cancel`, 'POST', { expectedVersion: grant.version }), L('cancelled'))}>{L('cancel_vacation')}</button>}
      </td></tr>)}</tbody></table></div>
    {open && <><Payslip L={L} item={receipt(open)} /><p className="muted">{L('competences')}: {open.competences.map(row => `${row.period} ${row.days}d ${brl(row.remuneration)} → ${brl(row.inss)}`).join(' · ')}</p></>}
  </>;
}

function Vacations({ api, L, act, busy, revision, canPublish }: Shared & { canPublish: boolean }) {
  const [page, setPage] = useState(1);
  const list = useWorkspaceData<VacationPage>(api, `/payroll/br/vacations?page=${page}&pageSize=50`, revision);
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / list.data.pageSize)) : 1;
  return <>
    <VacationImport api={api} L={L} act={act} busy={busy} revision={revision} />
    <h4>{L('upcoming')}</h4>
    {list.error && <p className="notice">{list.error}</p>}
    {list.data && <VacationRows L={L} act={act} api={api} busy={busy} canPublish={canPublish} grants={list.data.items} />}
    {list.data && !list.data.items.length && <p className="muted">{L('empty')}</p>}
    {pages > 1 && <nav className="chart-toolbar"><span>{L('page', { page, pages })}</span><button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>{L('previous')}</button><button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)}>{L('next')}</button></nav>}
  </>;
}

type VacationHistoryRow = { employeeNo: string; acquisitionStart: string; startDate?: string; days?: number; abonoDays?: number; unjustifiedAbsences?: number; remuneration?: string; inss?: string };
const decimal = (value: string): string => value.includes(',') ? value.replace(/\./g, '').replace(',', '.') : value;

/** Parses pasted vacation history; a row with only employee number and acquisition start settles the earlier periods. */
export function parseVacationRows(input: string): VacationHistoryRow[] {
  const lines = input.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (lines.length && /^(employee|matr[ií]cula|工号)/i.test(lines[0])) lines.shift();
  return lines.map(line => {
    const [employeeNo = '', acquisitionStart = '', startDate = '', days = '', abonoDays = '', absences = '', remuneration = '', inss = ''] = line.split(/\t|;/).map(cell => cell.trim());
    return {
      employeeNo, acquisitionStart,
      ...(startDate ? { startDate } : {}), ...(days ? { days: Number(days) } : {}), ...(abonoDays ? { abonoDays: Number(abonoDays) } : {}),
      ...(absences ? { unjustifiedAbsences: Number(absences) } : {}), ...(remuneration ? { remuneration: decimal(remuneration) } : {}), ...(inss ? { inss: decimal(inss) } : {}),
    };
  });
}

function VacationImport({ api, L, act, busy }: Shared) {
  const [source, setSource] = useState('');
  const [result, setResult] = useState<VacationHistoryImportResult | null>(null);
  const run = (dryRun: boolean): Promise<void> => act(async () => {
    const rows = parseVacationRows(source);
    if (!rows.length) return L('empty');
    const outcome = await api<VacationHistoryImportResult>('/payroll/br/vacations/import', 'POST', { rows, dryRun });
    setResult(outcome);
    if (!outcome.valid) return L('import_errors');
    if (dryRun) return L('import_valid', { rows: outcome.rows });
    setSource('');
    return L('import_vacations_done', { settlements: outcome.settlements, vacations: outcome.vacations });
  });
  return <details className="budget-card"><summary>{L('import_vacations')}</summary>
    <p className="muted">{L('import_vacations_hint')}</p>
    <textarea aria-label={L('import_vacations')} rows={6} value={source} onChange={event => { setSource(event.target.value); setResult(null); }} placeholder={'E000213;2024-11-16\nE000213;2024-11-16;2025-12-01;20;10;0;4933,33;446,14'} />
    <div className="inline-form"><button type="button" disabled={busy || !source.trim()} onClick={() => void run(true)}>{L('validate')}</button><button type="button" className="primary" disabled={busy || !result?.valid || !result.dryRun} onClick={() => void run(false)}>{L('import_apply')}</button></div>
    {result && result.errors.length > 0 && <table><thead><tr><th>{L('row')}</th><th>{L('employee')}</th><th>{L('reason')}</th></tr></thead><tbody>{result.errors.map(item => <tr key={`${item.row}-${item.employeeNo}-${item.error}`}><td>{item.row || ''}</td><td>{item.employeeNo}</td><td>{item.error}</td></tr>)}</tbody></table>}
  </details>;
}

function EmployeeVacation({ api, L, act, busy, revision, employee }: Shared & { employee: PayrollEmployeeRow }) {
  const data = useWorkspaceData<EmployeeVacations>(api, `/payroll/br/employees/${employee.id}/vacations`, revision);
  const v = data.data;
  return <article className="budget-card" aria-label={`${employee.employeeNo} ${L('vacations')}`}>
    <h4>{L('vacations')} · {employee.employeeNo}</h4>
    {data.error && <p className="notice">{data.error}</p>}
    {v && !v.employee.hireDate && <p className="notice">{L('no_hire_date')}</p>}
    {v && v.periods.length > 0 && <table><thead><tr><th>{L('acquisition')}</th><th>{L('concession_end')}</th><th>{L('entitled')}</th><th>{L('used')}</th><th>{L('balance')}</th><th></th></tr></thead>
      <tbody>{v.periods.map(row => <tr key={row.start}><td>{row.start} – {row.end}</td><td>{row.concessionEnd}</td><td>{row.entitled}</td><td>{row.used}</td><td>{row.balance}</td><td>{row.settled ? L('settled') : row.overdue ? <span className="notice">{L('overdue')}</span> : row.complete ? '' : L('incomplete')}</td></tr>)}</tbody></table>}
    {v?.settledBefore && <p className="muted">{L('settled_before', { date: v.settledBefore })}</p>}
    {v?.employee.hireDate && <form className="inline-form" aria-label={L('schedule_vacation')} onSubmit={event => { const values = formData(event); void act(async () => { const grant = await api<VacationGrant>('/payroll/br/vacations', 'POST', { employeeId: employee.id, startDate: text(values.startDate), days: Number(text(values.days) || 30), abonoDays: Number(text(values.abonoDays) || 0), ...(text(values.absences) ? { unjustifiedAbsences: Number(text(values.absences)) } : {}) }); return L('vacation_created', { net: brl(grant.net) }); }); }}>
      <strong>{L('schedule_vacation')}</strong>
      <label>{L('start_date')}<input type="date" name="startDate" required /></label>
      <label>{L('days')}<input type="number" name="days" min={5} max={30} defaultValue={30} /></label>
      <label>{L('abono_days')}<input type="number" name="abonoDays" min={0} max={10} defaultValue={0} /></label>
      <label>{L('absences')}<input type="number" name="absences" min={0} max={366} /></label>
      <button className="primary" disabled={busy}>{L('schedule_vacation')}</button></form>}
    {v && v.grants.length > 0 && <VacationRows L={L} act={act} api={api} busy={busy} canPublish={false} grants={v.grants} />}
  </article>;
}

const TERMINATION_TYPES: BrTerminationType[] = ['SEM_JUSTA_CAUSA', 'PEDIDO_DEMISSAO', 'JUSTA_CAUSA', 'ACORDO', 'FIM_CONTRATO'];
/** Notice options per termination type, as the API enforces them. */
export const NOTICE_BY_TYPE: Record<BrTerminationType, BrNoticeType[]> = {
  SEM_JUSTA_CAUSA: ['INDEMNIFIED', 'WORKED'], ACORDO: ['INDEMNIFIED', 'WORKED'], PEDIDO_DEMISSAO: ['WORKED', 'WAIVED', 'NOT_FULFILLED'], JUSTA_CAUSA: ['NONE'], FIM_CONTRATO: ['NONE'],
};
type TerminationPage = { items: PayrollTermination[]; page: number; pageSize: number; total: number };
const trct = (row: PayrollTermination): PayrollRunItem => ({ id: row.id, employeeId: row.employeeId, employeeNo: row.employeeNo, fullName: row.fullName, gross: row.gross, deductions: row.deductions, net: row.net, inss: row.inss, irrf: row.irrf, fgts: row.fgts, lines: row.lines, inputs: row.inputs, warnings: row.warnings });

function TerminationRows({ L, act, api, busy, canPublish, rows }: Pick<Shared, 'L' | 'act' | 'api' | 'busy'> & { canPublish: boolean; rows: PayrollTermination[] }) {
  const [open, setOpen] = useState<PayrollTermination | null>(null);
  const approve = (row: PayrollTermination) => { if (window.confirm(L('confirm_termination', { name: row.fullName, day: row.lastDay }))) void act(() => api(`/payroll/br/terminations/${row.id}/approve`, 'POST', { expectedVersion: row.version }), `${L('approved')}. ${L('approved_note')}`); };
  return <>
    <div className="table-scroll"><table><thead><tr><th>{L('employee')}</th><th>{L('termination_type')}</th><th>{L('notice')}</th><th>{L('last_day')}</th><th>{L('projected_end')}</th><th>{L('payment_deadline')}</th><th>{L('net')}</th><th>{L('fgts_fine')}</th><th>Status</th><th>{L('warnings')}</th><th></th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.id}><td>{row.employeeNo} · {row.fullName}</td><td>{L(`type_${row.type}`)}</td><td>{L(`notice_${row.notice}`)}{row.noticeDays ? ` · ${row.noticeDays}d` : ''}</td><td>{row.lastDay}</td><td>{row.projectedEnd}</td><td>{row.paymentDeadline}</td><td><strong>{brl(row.net)}</strong></td><td>{brl(row.fgtsFine)}</td><td>{L(`vacation_status_${row.status}`)}</td><td>{row.warnings.map(code => L(`w_${code}`)).join(', ')}</td><td>
        <button disabled={busy} onClick={() => setOpen(open?.id === row.id ? null : row)}>{L('open')}</button>
        {canPublish && row.status === 'CALCULATED' && <button className="primary" disabled={busy} onClick={() => approve(row)}>{L('approve_termination')}</button>}
        {row.status === 'CALCULATED' && <button disabled={busy} onClick={() => void act(() => api(`/payroll/br/terminations/${row.id}/cancel`, 'POST', { expectedVersion: row.version }), L('cancelled'))}>{L('cancel_termination')}</button>}
      </td></tr>)}</tbody></table></div>
    {open && <Payslip L={L} item={trct(open)} />}
  </>;
}

function Terminations({ api, L, act, busy, revision, canPublish }: Shared & { canPublish: boolean }) {
  const [page, setPage] = useState(1);
  const list = useWorkspaceData<TerminationPage>(api, `/payroll/br/terminations?page=${page}&pageSize=50`, revision);
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / list.data.pageSize)) : 1;
  return <>
    {list.error && <p className="notice">{list.error}</p>}
    {list.data && <TerminationRows L={L} act={act} api={api} busy={busy} canPublish={canPublish} rows={list.data.items} />}
    {list.data && !list.data.items.length && <p className="muted">{L('empty')}</p>}
    {pages > 1 && <nav className="chart-toolbar"><span>{L('page', { page, pages })}</span><button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>{L('previous')}</button><button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)}>{L('next')}</button></nav>}
  </>;
}

function TerminationForm({ api, L, act, busy, revision, employee }: Shared & { employee: PayrollEmployeeRow }) {
  const [type, setType] = useState<BrTerminationType>('SEM_JUSTA_CAUSA');
  const existing = useWorkspaceData<TerminationPage>(api, `/payroll/br/terminations?employeeId=${employee.id}&pageSize=5`, revision);
  return <article className="budget-card" aria-label={`${employee.employeeNo} ${L('terminations')}`}>
    <h4>{L('terminations')} · {employee.employeeNo}</h4>
    <form className="inline-form" aria-label={L('new_termination')} onSubmit={event => { const values = formData(event); void act(async () => { const row = await api<PayrollTermination>('/payroll/br/terminations', 'POST', { employeeId: employee.id, type: text(values.type), notice: text(values.notice), lastDay: text(values.lastDay), ...(text(values.fgtsBalance) ? { fgtsBalance: decimal(text(values.fgtsBalance)) } : {}), ...(text(values.absences) ? { unjustifiedAbsences: Number(text(values.absences)) } : {}), ...(text(values.reason) ? { reason: text(values.reason) } : {}) }); return L('termination_created', { net: brl(row.net) }); }); }}>
      <strong>{L('new_termination')}</strong>
      <label>{L('termination_type')}<select name="type" value={type} onChange={event => setType(event.target.value as BrTerminationType)}>{TERMINATION_TYPES.map(value => <option key={value} value={value}>{L(`type_${value}`)}</option>)}</select></label>
      <label>{L('notice')}<select name="notice" key={type} defaultValue={NOTICE_BY_TYPE[type][0]}>{NOTICE_BY_TYPE[type].map(value => <option key={value} value={value}>{L(`notice_${value}`)}</option>)}</select></label>
      <label>{L('last_day')}<input type="date" name="lastDay" required /></label>
      <label>{L('fgts_balance')}<input name="fgtsBalance" inputMode="decimal" pattern="[\d.]{1,15}(,\d{1,2})?|\d{1,12}(\.\d{1,2})?" /></label>
      <label>{L('absences_current')}<input type="number" name="absences" min={0} max={366} /></label>
      <label>{L('reason')}<input name="reason" maxLength={300} /></label>
      <button className="primary" disabled={busy}>{L('new_termination')}</button></form>
    {existing.data && existing.data.items.length > 0 && <TerminationRows L={L} act={act} api={api} busy={busy} canPublish={false} rows={existing.data.items} />}
  </article>;
}

// ---------- Itaú salary payments (SISPAG CNAB 240) ----------
type BankFilePage = { items: PayrollBankFile[]; page: number; pageSize: number; total: number };
type BankPaymentPage = { file: PayrollBankFile; items: PayrollBankPayment[]; page: number; pageSize: number; total: number };
type BankRow = { employeeNo: string; method: PayeeMethod; bankCode?: string; branch?: string; account?: string; accountDigit?: string; accountType?: string; ispb?: string; pixKeyType?: string; pixKey?: string };
const pad2 = (value: number): string => String(value).padStart(2, '0');
/** Next Monday-to-Friday day: banks do not process salary credits on weekends. */
export const nextBusinessDay = (from: Date = new Date()): string => { const at = new Date(from); do { at.setDate(at.getDate() + 1); } while (at.getDay() === 0 || at.getDay() === 6); return `${at.getFullYear()}-${pad2(at.getMonth() + 1)}-${pad2(at.getDate())}`; };
const sumMoney = (values: string[]): string => (values.reduce((total, value) => total + Math.round(Number(value) * 100), 0) / 100).toFixed(2);

/**
 * Parses pasted bank accounts: "matrícula; banco; agência; conta; dígito; tipo; ISPB" or "matrícula; PIX; tipo da chave; chave".
 * An account written "12345-6" with no separate digit is split at the dash. A header line is skipped.
 */
export function parseBankRows(input: string): BankRow[] {
  const lines = input.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (lines.length && /^(employee|matr[ií]cula|工号)/i.test(lines[0])) lines.shift();
  return lines.map(line => {
    const cells = line.split(/\t|;/).map(cell => cell.trim());
    if ((cells[1] ?? '').toUpperCase() === 'PIX') return { employeeNo: cells[0] ?? '', method: 'PIX', pixKeyType: (cells[2] ?? '').toUpperCase(), pixKey: cells[3] ?? '' };
    let account = (cells[3] ?? '').replace(/[.\s]/g, ''), digit = cells[4] ?? '';
    if (!digit && account.includes('-')) [account, digit] = account.split('-');
    const row: BankRow = { employeeNo: cells[0] ?? '', method: 'ACCOUNT', bankCode: (cells[1] ?? '').replace(/\D/g, '').padStart(3, '0'), branch: (cells[2] ?? '').replace(/\D/g, ''), account: account.replace(/\D/g, ''), accountType: (cells[5] || 'CHECKING').toUpperCase() };
    if (digit) row.accountDigit = digit.toUpperCase();
    if (cells[6]) row.ispb = cells[6];
    return row;
  });
}

function BankAccountImport({ api, L, act, busy }: Shared) {
  const [source, setSource] = useState('');
  const [result, setResult] = useState<CompensationImportResult | null>(null);
  const run = (dryRun: boolean): Promise<void> => act(async () => {
    const rows = parseBankRows(source);
    if (!rows.length) return L('empty');
    const outcome = await api<CompensationImportResult>('/payroll/br/bank-accounts/import', 'POST', { rows, dryRun });
    setResult(outcome);
    if (!outcome.valid) return L('import_errors');
    if (dryRun) return L('import_valid', { rows: outcome.rows });
    setSource('');
    return L('bk_import_done', { saved: outcome.saved });
  });
  return <details className="budget-card"><summary>{L('bk_import')}</summary>
    <p className="muted">{L('bk_import_hint')}</p>
    <textarea aria-label={L('bk_import')} rows={6} value={source} onChange={event => { setSource(event.target.value); setResult(null); }} placeholder={'E000213;341;0057;72192;2;CHECKING\nE000214;PIX;CPF_CNPJ;52998224725'} />
    <div className="inline-form"><button type="button" disabled={busy || !source.trim()} onClick={() => void run(true)}>{L('validate')}</button><button type="button" className="primary" disabled={busy || !result?.valid || !result.dryRun} onClick={() => void run(false)}>{L('import_apply')}</button></div>
    {result && result.errors.length > 0 && <table><thead><tr><th>{L('row')}</th><th>{L('employee')}</th><th>{L('reason')}</th></tr></thead><tbody>{result.errors.map(item => <tr key={`${item.row}-${item.error}`}><td>{item.row}</td><td>{item.employeeNo}</td><td>{item.error}</td></tr>)}</tbody></table>}
  </details>;
}

function EmployeeBank({ api, L, act, busy, revision, employee }: Shared & { employee: PayrollEmployeeRow }) {
  const view = useWorkspaceData<EmployeeBankAccountView>(api, `/payroll/br/employees/${employee.id}/bank-account`, revision);
  const [method, setMethod] = useState<PayeeMethod | null>(null);
  const current = view.data?.account ?? null, shown: PayeeMethod = method ?? current?.method ?? 'ACCOUNT';
  return <article className="budget-card" aria-label={`${employee.employeeNo} ${L('bk_bank_account')}`}>
    <h4>{L('bk_bank_account')} · {employee.employeeNo}</h4>
    {view.error && <p className="notice">{view.error}</p>}
    {view.data && !view.data.cpf && <p className="notice">{L('bk_no_cpf')}</p>}
    {view.data?.cpf && <p className="muted">{L('bk_cpf')} {view.data.cpf}{current ? ` · ${L('bk_changed_at', { date: current.changedAt.slice(0, 10) })}` : ''}</p>}
    {!!view.data?.openPayments && <p className="notice">{L('bk_open_payments', { count: view.data.openPayments })}</p>}
    {view.data && <form className="inline-form" key={`${current?.version ?? 0}-${shown}`} aria-label={L('bk_bank_account')} onSubmit={event => { const values = formData(event); void act(() => api(`/payroll/br/employees/${employee.id}/bank-account`, 'PUT', shown === 'PIX'
      ? { method: 'PIX', pixKeyType: text(values.pixKeyType), pixKey: text(values.pixKey), ...(current ? { expectedVersion: current.version } : {}) }
      : { method: 'ACCOUNT', bankCode: text(values.bankCode).padStart(3, '0'), branch: text(values.branch), account: text(values.account), ...(text(values.accountDigit) ? { accountDigit: text(values.accountDigit) } : {}), accountType: text(values.accountType), ...(text(values.ispb) ? { ispb: text(values.ispb) } : {}), ...(current ? { expectedVersion: current.version } : {}) })); }}>
      <label>{L('bk_payee')}<select name="method" value={shown} onChange={event => setMethod(event.target.value as PayeeMethod)}>{(['ACCOUNT', 'PIX'] as const).map(value => <option key={value} value={value}>{L(`bk_method_${value}`)}</option>)}</select></label>
      {shown === 'ACCOUNT' ? <>
        <label>{L('bk_bank_code')}<input name="bankCode" required pattern="\d{1,3}" defaultValue={current?.bankCode ?? '341'} /></label>
        <label>{L('bk_branch')}<input name="branch" required pattern="\d{1,5}" defaultValue={current?.branch ?? ''} /></label>
        <label>{L('bk_account')}<input name="account" required pattern="\d{1,20}" defaultValue={current?.account ?? ''} /></label>
        <label>{L('bk_digit')}<input name="accountDigit" pattern="[0-9A-Za-z]{1,2}" defaultValue={current?.accountDigit ?? ''} /></label>
        <label>{L('bk_account_type')}<select name="accountType" defaultValue={current?.accountType ?? 'CHECKING'}>{(['CHECKING', 'SAVINGS', 'PAYMENT'] as const).map(value => <option key={value} value={value}>{L(`bk_at_${value}`)}</option>)}</select></label>
        <label>{L('bk_ispb')}<input name="ispb" pattern="\d{8}" defaultValue={current?.ispb ?? ''} /></label>
      </> : <>
        <label>{L('bk_pix_key_type')}<select name="pixKeyType" defaultValue={current?.pixKeyType ?? 'CPF_CNPJ'}>{(['CPF_CNPJ', 'PHONE', 'EMAIL', 'RANDOM'] as const).map(value => <option key={value} value={value}>{L(`bk_pk_${value}`)}</option>)}</select></label>
        <label>{L('bk_pix_key')}<input name="pixKey" required maxLength={77} defaultValue={current?.pixKey ?? ''} /></label>
      </>}
      <button className="primary" disabled={busy}>{L('bk_save_account')}</button></form>}
  </article>;
}

function BankPayments({ api, L, act, busy, revision }: Shared) {
  const config = useWorkspaceData<PayrollBankConfig | null>(api, '/payroll/br/bank/config', revision);
  const batches = useWorkspaceData<PayableBatch[]>(api, '/payroll/br/bank/batches', revision);
  const [selected, setSelected] = useState<string[]>([]);
  const [paymentDate, setPaymentDate] = useState(nextBusinessDay());
  const [plan, setPlan] = useState<BankFilePlan | null>(null);
  const c = config.data ?? null;
  const generate = (dryRun: boolean): Promise<void> => act(async () => {
    const result = await api<BankFilePlan>('/payroll/br/bank/files', 'POST', { batchIds: selected, paymentDate, dryRun });
    setPlan(result);
    if (!result.files.length) return L('bk_none_to_pay');
    if (dryRun) return L('bk_plan', { payments: result.files.reduce((sum, file) => sum + file.payments, 0), total: brl(sumMoney(result.files.map(file => file.total))) });
    setSelected([]);
    return L('bk_created', { files: result.created.map(file => file.fileName).join(', ') });
  });
  const toggle = (id: string) => setSelected(selected.includes(id) ? selected.filter(value => value !== id) : [...selected, id]);
  return <>
    <h4>{L('bk_title')}</h4>
    <p className="muted">{L('bk_validator_hint')}</p>
    {config.error && <p className="notice">{config.error}</p>}
    {!config.loading && !config.error && <details className="budget-card" open={!c}><summary>{L('bk_config')}{c ? ` · ${c.branch}/${c.account}-${c.accountDigit} · ${L('bk_last_sequence', { sequence: c.lastSequence })}` : ''}</summary>
      {!c && <p className="notice">{L('bk_no_config')}</p>}
      <form className="inline-form" key={c?.version ?? 0} aria-label={L('bk_config')} onSubmit={event => { const v = formData(event); void act(() => api('/payroll/br/bank/config', 'PUT', {
        companyDocument: text(v.companyDocument), companyName: text(v.companyName), branch: text(v.branch), account: text(v.account), accountDigit: text(v.accountDigit),
        street: text(v.street) || null, addressNumber: text(v.addressNumber) || null, complement: text(v.complement) || null, city: text(v.city) || null, zip: text(v.zip).replace(/\D/g, '') || null, state: text(v.state) || null,
        itauPaymentType: text(v.itauPaymentType), tedPaymentType: text(v.tedPaymentType), pixPaymentType: text(v.pixPaymentType), otherBanksVia: text(v.otherBanksVia), statementHistory: v.statementHistory === 'on', ...(c ? { expectedVersion: c.version } : {}),
      })); }}>
        <label>{L('bk_company_document')}<input name="companyDocument" required maxLength={18} defaultValue={c?.companyDocument ?? ''} /></label>
        <label>{L('bk_company_name')}<input name="companyName" required maxLength={100} defaultValue={c?.companyName ?? ''} /></label>
        <label>{L('bk_branch')}<input name="branch" required pattern="\d{4}" defaultValue={c?.branch ?? ''} /></label>
        <label>{L('bk_account')}<input name="account" required pattern="\d{1,5}" defaultValue={c?.account ?? ''} /></label>
        <label>{L('bk_digit')}<input name="accountDigit" required pattern="\d" defaultValue={c?.accountDigit ?? ''} /></label>
        <label>{L('bk_street')}<input name="street" maxLength={100} defaultValue={c?.street ?? ''} /></label>
        <label>{L('bk_number')}<input name="addressNumber" pattern="\d{0,5}" defaultValue={c?.addressNumber ?? ''} /></label>
        <label>{L('bk_complement')}<input name="complement" maxLength={50} defaultValue={c?.complement ?? ''} /></label>
        <label>{L('bk_city')}<input name="city" maxLength={50} defaultValue={c?.city ?? ''} /></label>
        <label>{L('bk_zip')}<input name="zip" pattern="\d{5}-?\d{3}" defaultValue={c?.zip ?? ''} /></label>
        <label>{L('bk_state')}<input name="state" pattern="[A-Za-z]{2}" defaultValue={c?.state ?? ''} /></label>
        {(['itauPaymentType', 'tedPaymentType', 'pixPaymentType'] as const).map(field => <label key={field}>{L(field === 'itauPaymentType' ? 'bk_itau_type' : field === 'tedPaymentType' ? 'bk_ted_type' : 'bk_pix_type')}<select name={field} defaultValue={c?.[field] ?? (field === 'pixPaymentType' ? '98' : '30')}>{['30', '20', '98'].map(value => <option key={value} value={value}>{L(`bk_type_${value}`)}</option>)}</select></label>)}
        <label>{L('bk_other_via')}<select name="otherBanksVia" defaultValue={c?.otherBanksVia ?? 'TED'}><option value="TED">{L('bk_via_TED')}</option><option value="PIX">{L('bk_via_PIX')}</option></select></label>
        <label><input type="checkbox" name="statementHistory" defaultChecked={c?.statementHistory ?? false} /> {L('bk_history')}</label>
        <button className="primary" disabled={busy}>{L('bk_save_config')}</button></form>
    </details>}
    {c && <>
      <h4>{L('bk_batches')}</h4>
      {batches.error && <p className="notice">{batches.error}</p>}
      <div className="table-scroll"><table><thead><tr><th></th><th>{L('bk_batch')}</th><th>Status</th><th>{L('bk_payslips')}</th><th>{L('bk_total')}</th><th>{L('bk_queued')}</th><th>{L('bk_paid')}</th><th>{L('bk_pending')}</th></tr></thead>
        <tbody>{batches.data?.map(row => <tr key={row.id}><td><input type="checkbox" aria-label={row.period} checked={selected.includes(row.id)} disabled={busy || row.pending <= 0} onChange={() => toggle(row.id)} /></td><td>{row.period}</td><td>{row.status}</td><td>{row.payslips}</td><td>{brl(row.total)}</td><td>{row.queued}</td><td>{row.paid}</td><td>{row.pending}</td></tr>)}</tbody></table></div>
      {batches.data && !batches.data.length && <p className="muted">{L('empty')}</p>}
      <div className="inline-form">
        <label>{L('bk_payment_date')}<input type="date" value={paymentDate} onChange={event => { setPaymentDate(event.target.value); setPlan(null); }} /></label>
        <button type="button" disabled={busy || !selected.length || !paymentDate} onClick={() => void generate(true)}>{L('bk_preview')}</button>
        <button type="button" className="primary" disabled={busy || !plan?.dryRun || !plan.files.length} onClick={() => void generate(false)}>{L('bk_generate')}</button>
      </div>
      {plan && <BankPlan L={L} plan={plan} />}
      <BankFiles api={api} L={L} act={act} busy={busy} revision={revision} />
      <BankReturn api={api} L={L} act={act} busy={busy} revision={revision} />
    </>}
  </>;
}

function BankPlan({ L, plan }: { L: Label; plan: BankFilePlan }) {
  return <article className="budget-card" aria-label={L('bk_preview')}>
    {plan.warnings.filter(code => code.startsWith('PAYMENT_AFTER_DEADLINE:')).map(code => { const [, period, date] = code.split(':'); return <p key={code} role="alert" className="notice">{L('bk_deadline', { period, date })}</p>; })}
    {plan.recentBankChange.length > 0 && <p role="alert" className="notice">{L('bk_recent', { count: plan.recentBankChange.length, list: plan.recentBankChange.slice(0, 20).join(', ') })}</p>}
    {plan.files.map(file => <table key={file.channel}><thead><tr><th>{L(`bk_channel_${file.channel}`)}</th><th>{L('bk_payslips')}</th><th>{L('bk_total')}</th></tr></thead>
      <tbody>{file.lots.map(lot => <tr key={lot.form}><td>{L(`bk_form_${lot.form}`)} · {L(`bk_type_${lot.paymentType}`)}</td><td>{lot.payments}</td><td>{brl(lot.total)}</td></tr>)}
        <tr><td><strong>{L('bk_total')}</strong></td><td>{file.payments}</td><td><strong>{brl(file.total)}</strong></td></tr></tbody></table>)}
    {plan.noAccount.length > 0 && <p className="notice">{L('bk_no_account', { count: plan.noAccount.length })}: {plan.noAccount.slice(0, 20).map(row => `${row.employeeNo} (${brl(row.amount)})`).join(', ')}</p>}
    {plan.invalid.length > 0 && <p className="notice">{L('bk_invalid', { count: plan.invalid.length })}: {plan.invalid.slice(0, 20).map(row => `${row.employeeNo} — ${row.error}`).join('; ')}</p>}
    {(plan.alreadyQueued > 0 || plan.zeroNet > 0) && <p className="muted">{[plan.alreadyQueued ? L('bk_already', { count: plan.alreadyQueued }) : '', plan.zeroNet ? L('bk_zero', { count: plan.zeroNet }) : ''].filter(Boolean).join(' · ')}</p>}
  </article>;
}

function BankFiles({ api, L, act, busy, revision }: Shared) {
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState('');
  const list = useWorkspaceData<BankFilePage>(api, `/payroll/br/bank/files?page=${page}&pageSize=20`, revision);
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / list.data.pageSize)) : 1;
  const download = (file: PayrollBankFile): Promise<void> => act(async () => {
    const result = await api<{ fileName: string; content: string }>(`/payroll/br/bank/files/${file.id}/download`);
    const url = URL.createObjectURL(new Blob([result.content], { type: 'text/plain' }));
    const link = document.createElement('a');
    link.href = url; link.download = result.fileName; link.click();
    URL.revokeObjectURL(url);
    return result.fileName;
  });
  const cancel = (file: PayrollBankFile) => { if (window.confirm(L('bk_confirm_cancel', { sequence: file.sequence }))) void act(() => api(`/payroll/br/bank/files/${file.id}/cancel`, 'POST', { expectedVersion: file.version }), L('bk_file_cancelled')); };
  return <>
    <h4>{L('bk_files')}</h4>
    {list.error && <p className="notice">{list.error}</p>}
    <div className="table-scroll"><table><thead><tr><th>{L('bk_sequence')}</th><th>{L('bk_payment_date')}</th><th>{L('bk_payee')}</th><th>{L('bk_payslips')}</th><th>{L('bk_total')}</th><th>Status</th><th>{L('bk_paid')}</th><th></th></tr></thead>
      <tbody>{list.data?.items.map(file => <tr key={file.id}><td>{file.sequence}</td><td>{file.paymentDate}</td><td>{L(`bk_channel_${file.channel}`)}</td><td>{file.payments}</td><td>{brl(file.total)}</td><td>{L(`bk_file_${file.status}`)}</td><td>{file.counts.PAID ?? 0}{file.counts.REJECTED || file.counts.RETURNED ? <span className="notice"> · {L('bk_pay_REJECTED')} {(file.counts.REJECTED ?? 0) + (file.counts.RETURNED ?? 0)}</span> : ''}</td><td>
        <button disabled={busy} onClick={() => setOpenId(openId === file.id ? '' : file.id)}>{L('open')}</button>
        {file.status !== 'CANCELLED' && <button className="primary" disabled={busy} onClick={() => void download(file)}>{L('bk_download')}</button>}
        {file.status === 'GENERATED' && <button disabled={busy} onClick={() => cancel(file)}>{L('bk_cancel_file')}</button>}
      </td></tr>)}</tbody></table></div>
    {list.data && !list.data.items.length && <p className="muted">{L('empty')}</p>}
    {pages > 1 && <nav className="chart-toolbar"><span>{L('page', { page, pages })}</span><button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>{L('previous')}</button><button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)}>{L('next')}</button></nav>}
    {openId && <BankFilePayments api={api} L={L} act={act} busy={busy} revision={revision} id={openId} />}
  </>;
}

function BankFilePayments({ api, L, revision, id }: Shared & { id: string }) {
  const [page, setPage] = useState(1);
  const data = useWorkspaceData<BankPaymentPage>(api, `/payroll/br/bank/files/${id}?page=${page}&pageSize=50`, revision);
  const pages = data.data ? Math.max(1, Math.ceil(data.data.total / data.data.pageSize)) : 1;
  const payee = (row: PayrollBankPayment): string => { const p = row.payee as { method?: string; bankCode?: string; branch?: string; account?: string; pixKeyType?: string; pixKey?: string }; return p.method === 'PIX' ? `PIX ${L(`bk_pk_${p.pixKeyType ?? ''}`)} ${p.pixKey ?? ''}` : `${p.bankCode ?? ''} · ${p.branch ?? ''} · ${p.account ?? ''}`; };
  return <article className="budget-card" aria-label={data.data?.file.fileName ?? ''}>
    {data.error && <p className="notice">{data.error}</p>}
    {data.data && <h4>{data.data.file.fileName} · SHA-256 {data.data.file.sha256.slice(0, 12)}…</h4>}
    <div className="table-scroll"><table><thead><tr><th>Ref.</th><th>{L('employee')}</th><th>{L('bk_payee')}</th><th>{L('amount')}</th><th>Status</th><th>{L('bk_effective')}</th><th>{L('bk_occurrences')}</th></tr></thead>
      <tbody>{data.data?.items.map(row => <tr key={row.id}><td>{row.ref}</td><td>{row.employeeNo} · {row.fullName}</td><td>{L(`bk_form_${row.form}`)} · {payee(row)}</td><td>{brl(row.amount)}</td><td>{L(`bk_pay_${row.status}`)}</td><td>{row.effectiveDate ?? ''}</td><td>{row.occurrences.map(item => `${item.code}${item.text ? ` ${item.text}` : ''}`).join('; ')}</td></tr>)}</tbody></table></div>
    {pages > 1 && <nav className="chart-toolbar"><span>{L('page', { page, pages })}</span><button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>{L('previous')}</button><button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)}>{L('next')}</button></nav>}
  </article>;
}

function BankReturn({ api, L, act, busy }: Shared) {
  const [result, setResult] = useState<BankReturnResult | null>(null);
  const load = (file: File): Promise<void> => act(async () => {
    const outcome = await api<BankReturnResult>('/payroll/br/bank/returns', 'POST', { content: await file.text() });
    setResult(outcome);
    return L('bk_return_done', { paid: outcome.PAID, scheduled: outcome.SCHEDULED, rejected: outcome.REJECTED, returned: outcome.RETURNED });
  });
  return <details className="budget-card"><summary>{L('bk_return')}</summary>
    <p className="muted">{L('bk_return_hint')}</p>
    <input type="file" aria-label={L('bk_return')} accept=".ret,.RET,.txt,.TXT" disabled={busy} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void load(file); }} />
    {result && result.unknown > 0 && <p className="notice">{L('bk_unknown', { count: result.unknown })}</p>}
    {result && result.amountMismatch > 0 && <p className="notice">{L('bk_amount_mismatch', { count: result.amountMismatch })}</p>}
    {result && result.lotErrors.length > 0 && <p className="notice">{L('bk_lot_errors')}: {result.lotErrors.map(item => `${item.lot}: ${item.occurrences.map(o => `${o.code}${o.text ? ` ${o.text}` : ''}`).join(', ')}`).join('; ')}</p>}
    {result && result.problems.length > 0 && <table><thead><tr><th>{L('bk_problems')}</th><th>Status</th><th>{L('bk_occurrences')}</th></tr></thead>
      <tbody>{result.problems.map(item => <tr key={item.ref}><td>{item.employeeNo ?? ''} · {item.fullName ?? ''}</td><td>{L(`bk_pay_${item.status}`)}</td><td>{item.note?.startsWith('DOUBLE_PAYMENT_RISK:') ? <span className="notice">{L('bk_double_risk', { ref: item.note.split(':')[1] })}</span> : item.occurrences.map(o => `${o.code}${o.text ? ` ${o.text}` : ''}`).join('; ')}</td></tr>)}</tbody></table>}
  </details>;
}

// ---------- eSocial ----------
type EsocialExportPage = { items: EsocialExport[]; page: number; pageSize: number; total: number };
const RUBRIC_FIELDS = ['codRubr', 'natRubr', 'tpRubr', 'codIncCP', 'codIncIRRF', 'codIncFGTS'] as const;
const EXPORT_PATHS: Record<EsocialExportKind, string> = { RUBRICS: 'rubrics', REMUNERATION: 'remuneration', PAYMENTS: 'payments' };

/** Translates a server code such as "ALREADY_EXPORTED:2027-01-05" with the label prefix + code and its value. */
export function esocialCodeText(L: Label, prefix: string, code: string): string {
  const at = code.indexOf(':');
  return at < 0 ? L(`${prefix}${code}`, { value: '' }) : L(`${prefix}${code.slice(0, at)}`, { value: code.slice(at + 1) });
}

/** Rubric overrides from the rubric form: every field of every row (the server keeps only what differs from the default). */
export function rubricOverridesFrom(values: Record<string, FormDataEntryValue>): Record<string, Record<string, string>> {
  const result: Record<string, Record<string, string>> = {};
  for (const [name, value] of Object.entries(values)) {
    const [key, field] = name.split('|');
    if (!key || !field || !(RUBRIC_FIELDS as readonly string[]).includes(field)) continue;
    (result[key] ??= {})[field] = String(value).trim();
  }
  return result;
}

const configBody = (c: EsocialConfig) => ({ employerDocument: c.employerDocument, establishmentDocument: c.establishmentDocument, lotacaoCode: c.lotacaoCode, rubricTable: c.rubricTable, environment: c.environment, categoryCode: c.categoryCode, exposureGrade: c.exposureGrade, expectedVersion: c.version });

function Esocial({ api, L, act, busy, revision }: Shared) {
  const config = useWorkspaceData<EsocialConfig | null>(api, '/payroll/br/esocial/config', revision);
  const c = config.data ?? null;
  return <>
    <h4>{L('es_title')}</h4>
    <p className="muted">{L('es_sign_hint')}</p>
    {config.error && <p className="notice">{config.error}</p>}
    {!config.loading && !config.error && <details className="budget-card" open={!c}><summary>{L('es_config')}{c ? ` · ${c.employerDocument} · ${L(`es_env_${c.environment}`)}` : ''}</summary>
      {!c && <p className="notice">{L('es_no_config')}</p>}
      <form className="inline-form" key={c?.version ?? 0} aria-label={L('es_config')} onSubmit={event => { const v = formData(event); void act(() => api('/payroll/br/esocial/config', 'PUT', {
        employerDocument: text(v.employerDocument), establishmentDocument: text(v.establishmentDocument), lotacaoCode: text(v.lotacaoCode), rubricTable: text(v.rubricTable), environment: Number(text(v.environment)),
        categoryCode: text(v.categoryCode), exposureGrade: Number(text(v.exposureGrade)), ...(c ? { rubricOverrides: c.rubricOverrides as Record<string, Record<string, string>>, expectedVersion: c.version } : {}),
      })); }}>
        <label>{L('es_employer')}<input name="employerDocument" required maxLength={18} defaultValue={c?.employerDocument ?? ''} /></label>
        <label>{L('es_establishment')}<input name="establishmentDocument" required maxLength={18} defaultValue={c?.establishmentDocument ?? ''} /></label>
        <label>{L('es_lotacao')}<input name="lotacaoCode" required maxLength={30} defaultValue={c?.lotacaoCode ?? ''} /></label>
        <label>{L('es_table')}<input name="rubricTable" required pattern="[A-Za-z0-9_.\-]{1,8}" defaultValue={c?.rubricTable ?? 'FOLHA'} /></label>
        <label>{L('es_env')}<select name="environment" defaultValue={String(c?.environment ?? 2)}><option value="2">{L('es_env_2')}</option><option value="1">{L('es_env_1')}</option></select></label>
        <label>{L('es_category')}<input name="categoryCode" required pattern="\d{3}" defaultValue={c?.categoryCode ?? '101'} /></label>
        <label>{L('es_exposure')}<select name="exposureGrade" defaultValue={String(c?.exposureGrade ?? 1)}>{[1, 2, 3, 4].map(value => <option key={value} value={value}>{value}</option>)}</select></label>
        <button className="primary" disabled={busy}>{L('es_save_config')}</button></form>
      <p className="muted">{L('es_establishment_hint')}</p>
    </details>}
    {c && <>
      <EsocialRubrics api={api} L={L} act={act} busy={busy} revision={revision} config={c} />
      <h4>{L('es_exports')}</h4>
      <EsocialGenerate api={api} L={L} act={act} busy={busy} revision={revision} kind="RUBRICS" />
      <EsocialGenerate api={api} L={L} act={act} busy={busy} revision={revision} kind="REMUNERATION" />
      <EsocialGenerate api={api} L={L} act={act} busy={busy} revision={revision} kind="PAYMENTS" />
      <EsocialExports api={api} L={L} act={act} busy={busy} revision={revision} />
    </>}
  </>;
}

function EsocialRubrics({ api, L, act, busy, revision, config }: Shared & { config: EsocialConfig }) {
  const rubrics = useWorkspaceData<{ items: EsocialRubric[]; errors: string[] }>(api, '/payroll/br/esocial/rubrics', revision);
  return <details className="budget-card"><summary>{L('es_rubrics')}</summary>
    <p className="muted">{L('es_rubrics_hint')}</p>
    {rubrics.error && <p className="notice">{rubrics.error}</p>}
    {rubrics.data && rubrics.data.errors.length > 0 && <p role="alert" className="notice">{rubrics.data.errors.join('; ')}</p>}
    {rubrics.data && <form key={config.version} aria-label={L('es_rubrics')} onSubmit={event => { const v = formData(event); void act(() => api('/payroll/br/esocial/config', 'PUT', { ...configBody(config), rubricOverrides: rubricOverridesFrom(v) })); }}>
      <div className="table-scroll"><table><thead><tr><th>{L('es_code')}</th><th>{L('es_cod_rubr')}</th><th>{L('es_nat')}</th><th>{L('es_tp')}</th><th>{L('es_cp')}</th><th>{L('es_irrf')}</th><th>{L('es_fgts')}</th></tr></thead>
        <tbody>{rubrics.data.items.map(row => <tr key={row.key}><td>{row.label}{row.context ? ` (${L(`es_ctx_${row.context}`)})` : ''}{row.overridden ? <span className="muted"> · {L('es_overridden')}</span> : ''}</td>
          {RUBRIC_FIELDS.map(field => <td key={field}><input name={`${row.key}|${field}`} aria-label={`${row.code} ${field}`} defaultValue={row[field]} size={field === 'codRubr' ? 12 : 4} maxLength={field === 'codRubr' ? 30 : 4} required /></td>)}</tr>)}</tbody></table></div>
      <button className="primary" disabled={busy}>{L('es_save_rubrics')}</button>
    </form>}
  </details>;
}

function EsocialGenerate({ api, L, act, busy, kind }: Shared & { kind: EsocialExportKind }) {
  const [period, setPeriod] = useState(lastMonth());
  const [plan, setPlan] = useState<EsocialExportPlan | null>(null);
  const field = kind === 'RUBRICS' ? 'iniValid' : 'perApur';
  const title = kind === 'RUBRICS' ? 's1010' : kind === 'REMUNERATION' ? 's1200' : 's1210';
  const run = (dryRun: boolean): Promise<void> => act(async () => {
    const result = await api<EsocialExportPlan>(`/payroll/br/esocial/exports/${EXPORT_PATHS[kind]}`, 'POST', { [field]: period.trim(), dryRun });
    setPlan(dryRun ? result : null);
    return dryRun ? L('es_plan', { events: result.events, skipped: result.skippedCount }) : L('es_created', { events: result.events });
  });
  return <article className="budget-card" aria-label={L(`es_${title}`)}>
    <strong>{L(`es_${title}`)}</strong><p className="muted">{L(`es_${title}_hint`)}</p>
    <div className="inline-form">
      <label>{L(kind === 'RUBRICS' ? 'es_ini_valid' : kind === 'REMUNERATION' ? 'es_per_apur' : 'es_month')}<input value={period} pattern={kind === 'REMUNERATION' ? '\\d{4}(-\\d{2})?' : '\\d{4}-\\d{2}'} onChange={event => { setPeriod(event.target.value); setPlan(null); }} /></label>
      <button type="button" disabled={busy || !period.trim()} onClick={() => void run(true)}>{L('es_preview')}</button>
      <button type="button" className="primary" disabled={busy || !plan?.dryRun || !plan.events} onClick={() => void run(false)}>{L('es_generate')}</button>
    </div>
    {plan && <>
      {plan.warnings.map(code => <p key={code} role="alert" className="notice">{esocialCodeText(L, 'es_w_', code)}</p>)}
      <p>{Object.entries(plan.byType).map(([type, count]) => `${type}: ${count}`).join(' · ') || L('empty')}</p>
      {plan.skipped.length > 0 && <details><summary>{L('es_skipped')} ({plan.skippedCount})</summary><ul>{plan.skipped.slice(0, 100).map((row, index) => <li key={index}>{row.employeeNo ?? '—'} · {row.reference}: {esocialCodeText(L, 'es_r_', row.reason)}</li>)}</ul></details>}
      {plan.sample && <details><summary>{L('es_sample')}</summary><pre className="table-scroll">{plan.sample}</pre></details>}
    </>}
  </article>;
}

function EsocialExports({ api, L, act, busy, revision }: Shared) {
  const [page, setPage] = useState(1);
  const list = useWorkspaceData<EsocialExportPage>(api, `/payroll/br/esocial/exports?page=${page}&pageSize=20`, revision);
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / list.data.pageSize)) : 1;
  const cert = useWorkspaceData<EsocialCertificate>(api, '/payroll/br/esocial/certificate', revision);
  const canSign = !!cert.data?.configured && !cert.data.problem;
  const download = (row: EsocialExport, signed: boolean): Promise<void> => act(async () => {
    const result = await api<{ fileName: string; base64: string; files: number }>(`/payroll/br/esocial/exports/${row.id}/download${signed ? '?signed=true' : ''}`);
    const bytes = Uint8Array.from(atob(result.base64), ch => ch.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }));
    const link = document.createElement('a');
    link.href = url; link.download = result.fileName; link.click();
    URL.revokeObjectURL(url);
    return result.fileName;
  });
  return <>
    <h4>{L('es_list')}</h4>
    {cert.data && <p role="status" className={canSign ? 'muted' : 'notice'}>{L('es_cert')}: {cert.data.problem ? L(`es_c_${cert.data.problem}`) : L('es_cert_ok', { subject: cert.data.subject ?? '', date: cert.data.validTo?.slice(0, 10) ?? '' })}</p>}
    {list.error && <p className="notice">{list.error}</p>}
    <div className="table-scroll"><table><thead><tr><th>{L('es_generated_at')}</th><th>{L('es_code')}</th><th>{L('es_per_apur')}</th><th>{L('es_env')}</th><th>{L('es_events')}</th><th>{L('es_skipped')}</th><th></th></tr></thead>
      <tbody>{list.data?.items.map(row => <tr key={row.id}><td>{row.createdAt.slice(0, 16).replace('T', ' ')}</td><td>{L(`es_kind_${row.kind}`)}</td><td>{row.perApur ?? '—'}</td><td>{L(`es_env_${row.environment}`)}</td><td>{row.events}</td><td>{row.skippedCount}</td>
        <td><button className="primary" disabled={busy || !canSign} onClick={() => void download(row, true)}>{L('es_download_signed')}</button> <button disabled={busy} onClick={() => void download(row, false)}>{L('es_download')}</button></td></tr>)}</tbody></table></div>
    {list.data && !list.data.items.length && <p className="muted">{L('empty')}</p>}
    {pages > 1 && <nav className="chart-toolbar"><span>{L('page', { page, pages })}</span><button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>{L('previous')}</button><button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)}>{L('next')}</button></nav>}
  </>;
}
