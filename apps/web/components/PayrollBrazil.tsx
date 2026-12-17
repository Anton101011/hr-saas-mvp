'use client';
import { useState } from 'react';
import type { BrNoticeType, BrTerminationType, CompensationImportResult, EmployeeCompensation, PayrollTermination, EmployeePayrollProfile, EmployeeVacations, VacationGrant, VacationHistoryImportResult, PayrollEmployeeRow, PayrollRun, PayrollRunDetail, PayrollRunItem, PayrollTaxTables } from '@northstar/contracts';
import { brPayrollLabel, formatBrl } from '@northstar/i18n';
import { formData, useWorkspaceData, type WorkspaceApi } from './workspace-api';
import { useLocale } from './i18n/LocaleProvider';

type Tab = 'runs' | 'vacations' | 'terminations' | 'employees' | 'tables';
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
    <div className="chart-toolbar" role="tablist">{(['runs', 'vacations', 'terminations', 'employees', 'tables'] as const).map(key => <button key={key} role="tab" aria-selected={tab === key} aria-pressed={tab === key} disabled={busy} onClick={() => { setTab(key); setError(''); setMessage(''); }}>{L(`tab_${key}`)}</button>)}</div>
    {error && <p role="alert" className="notice">{error}</p>}
    {message && <p role="status">{message}</p>}
    {tab === 'runs' && <Runs {...shared} canPublish={canPublish} />}
    {tab === 'vacations' && <Vacations {...shared} canPublish={canPublish} />}
    {tab === 'terminations' && <Terminations {...shared} canPublish={canPublish} />}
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
    <form className="inline-form" onSubmit={event => { const values = formData(event); setFilter({ search: text(values.search), missing: values.missing === 'on' }); setPage(1); }}>
      <label>{L('employee')}<input name="search" defaultValue={filter.search} maxLength={100} /></label><label><input type="checkbox" name="missing" defaultChecked={filter.missing} /> {L('only_missing')}</label><button>{L('search')}</button></form>
    {list.error && <p className="notice">{list.error}</p>}
    <div className="table-scroll"><table><thead><tr><th>{L('employee')}</th><th>{L('hire_date')}</th><th>{L('salary')}</th><th>{L('effective_from')}</th><th>{L('dependents')}</th><th>{L('transport_voucher')}</th><th></th></tr></thead>
      <tbody>{list.data?.items.map(row => <tr key={row.id}><td>{row.employeeNo} · {row.fullName}</td><td>{row.hireDate ?? '—'}</td><td>{row.salary ? `${brl(row.salary.amount)} · ${L(row.salary.salaryType)}` : <span className="notice">{L('no_salary')}</span>}</td><td>{row.salary?.effectiveFrom ?? '—'}</td><td>{row.profile?.irrfDependents ?? 0}</td><td>{row.profile?.transportVoucher ? '✓' : ''}</td><td><button disabled={busy} onClick={() => setSelected(selected?.id === row.id ? null : row)}>{L('open')}</button></td></tr>)}</tbody></table></div>
    {pages > 1 && <nav className="chart-toolbar"><span>{L('page', { page, pages })}</span><button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>{L('previous')}</button><button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)}>{L('next')}</button></nav>}
    {selected && <EmployeePayroll api={api} L={L} act={act} busy={busy} revision={revision} employee={selected} />}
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
