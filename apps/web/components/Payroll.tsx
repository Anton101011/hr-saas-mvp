'use client';
import { useState } from 'react';
import { readSheet } from 'read-excel-file/browser';
import type { WorkspaceApi } from './workspace-api';
import { useWorkspaceData } from './workspace-api';
import { parsePayrollRows, rejectFormulaCells, type PayrollImportPayload } from './payroll-import';
import { useLocale } from './i18n/LocaleProvider';
import { brPayrollLabel, payrollLabel, payrollStatus } from '@northstar/i18n';
import { PayrollBrazil } from './PayrollBrazil';
import { Holerite } from './Holerite';
import type { MyPayslipDetail } from '@northstar/contracts';

type Batch = { id: string; period: string; currency: string; status: string; version: number; publishedAt: string | null };
type Page<T> = { items: T[]; page: number; pageSize: number; total: number };
type Slip = { id: string; period: string; currency: string; netAmount: string; status: string; publishedAt: string | null; employeeNoSnapshot: string; fullNameSnapshot: string; organizationNameSnapshot: string | null; positionTitleSnapshot: string | null; lines: { id: string; itemName: string; amount: string }[] };
type BatchDetail = { batch: Batch; payslips: Slip[]; page?: number; pageSize?: number; total?: number };
type Mine = { linked: boolean; items: Slip[]; page: number; pageSize: number; total: number };
type SalaryChange = { id: string; employee: { id: string; employeeNo: string; fullName: string }; requesterUserId: string; oldAmount: string; newAmount: string; currency: string; effectiveOn: string; reason: string; status: string; version: number; createdAt: string };
type SalaryPage = { items: SalaryChange[]; page: number; pageSize: number; total: number };
type EmployeeOption = { id: string; employeeNo: string; fullName: string };
type Preview = { valid: boolean; rowCount: number; errors: { row: number; field: string; code: string; message: string }[] };
const pageSize = 20;

function PayrollPagination({ page, total, loading, setPage, locale, name }: {
  page: number; total?: number; loading: boolean; setPage: (page: number) => void;
  locale: 'pt-BR' | 'zh-CN'; name: string;
}) {
  const pageCount = total == null ? null : Math.max(1, Math.ceil(total / pageSize));
  if (page === 1 && (pageCount ?? 1) === 1) return null;
  return <nav aria-label={name}>
    <button type="button" disabled={page === 1 || loading} onClick={() => setPage(page - 1)}>{payrollLabel(locale, 'previous_page')}</button>
    {pageCount !== null && <span>{payrollLabel(locale, 'page_position', { page, total: Math.max(page, pageCount) })}</span>}
    <button type="button" disabled={pageCount === null || page >= pageCount || loading} onClick={() => setPage(page + 1)}>{payrollLabel(locale, 'next_page')}</button>
  </nav>;
}

export function Payroll({ api, userId, canImport, canPublish, canReadSelf, canSalaryChange }: { api: WorkspaceApi; userId: string; canImport: boolean; canPublish: boolean; canReadSelf: boolean; canSalaryChange: boolean }) {
  const { locale } = useLocale();
  const label = (key: string, values?: Record<string, string | number>) => payrollLabel(locale, key, values);
  const [revision, setRevision] = useState(0);
  const [batchPage, setBatchPage] = useState(1);
  const [slipPage, setSlipPage] = useState(1);
  const [openSlip, setOpenSlip] = useState('');
  const [batchId, setBatchIdState] = useState('');
  const [detailPage, setDetailPage] = useState(1);
  const setBatchId = (id: string): void => { setBatchIdState(id); setDetailPage(1); };
  const [payload, setPayload] = useState<PayrollImportPayload | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const batches = useWorkspaceData<Page<Batch>>(api, canImport || canPublish ? `/payroll-batches?page=${batchPage}&pageSize=${pageSize}` : null, revision);
  const detail = useWorkspaceData<BatchDetail>(api, batchId ? `/payroll-batches/${batchId}?page=${detailPage}&pageSize=${pageSize}` : null, revision);
  const mine = useWorkspaceData<Mine>(api, canReadSelf ? `/me/payslips?page=${slipPage}&pageSize=${pageSize}` : null, revision);
  const batchData = batches.data?.page === batchPage ? batches.data : null;
  const slipData = mine.data?.page === slipPage ? mine.data : null;
  const opened = useWorkspaceData<MyPayslipDetail>(api, canReadSelf && openSlip ? `/me/payslips/${openSlip}` : null, revision);
  const act = async (work: () => Promise<unknown>, success: string) => {
    if (busy) return;
    setBusy(true); setError(''); setMessage('');
    try { await work(); setRevision(value => value + 1); setMessage(success); }
    catch (failure) { setError(failure instanceof Error ? failure.message : label('failure')); }
    finally { setBusy(false); }
  };
  const selectFile = async (file?: File) => {
    setError(''); setMessage(''); setPreview(null); setPayload(null);
    if (!file) return;
    if (!/\.xlsx$/i.test(file.name) || file.size > 10 * 1024 * 1024) { setError(label('invalid_file')); return; }
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      rejectFormulaCells(bytes, undefined, locale);
      setPayload(parsePayrollRows(await readSheet(file, 0), locale));
    } catch (failure) { setError(failure instanceof Error ? failure.message : label('sheet_error')); }
  };
  const previewImport = () => payload && void act(async () => { setPreview(await api<Preview>('/payroll-batches/preview', 'POST', payload)); }, label('preview_updated'));
  const importBatch = () => payload && preview?.valid && void act(async () => {
    const result = await api<{ batch: Batch; importedRows: number }>('/payroll-batches/import', 'POST', payload);
    setBatchId(result.batch.id); setPayload(null); setPreview(null);
  }, label('imported'));
  const publish = (batch: Batch) => void act(async () => {
    await api(`/payroll-batches/${batch.id}/publish`, 'POST', { expectedVersion: batch.version }); setBatchId(batch.id);
  }, label('published'));
  const download = (slip: Slip) => void act(async () => {
    const result = await api<Slip>(`/me/payslips/${slip.id}/download`);
    const url = URL.createObjectURL(new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = `payslip-${slip.period}.json`; link.click(); URL.revokeObjectURL(url);
  }, label('downloaded'));
  return <section className="panel" aria-label={label('workspace')}>
    <div className="panel-heading"><h2>{label('title')}</h2><button disabled={busy} onClick={() => setRevision(value => value + 1)}>{label('refresh')}</button></div>
    <p className="muted">{label('read_only')}</p>
    {error && <p role="alert" className="notice">{error}</p>}{message && <p role="status">{message}</p>}
    {canImport && <PayrollBrazil api={api} canPublish={canPublish} />}
    {canImport && <section className="budget-card" aria-label={label('import')}>
      <h3>{label('import')}</h3><p className="muted">{label('import_help')}</p>
      <label>{label('choose_file')}<input type="file" accept=".xlsx" disabled={busy} onChange={event => void selectFile(event.currentTarget.files?.[0])} /></label>
      {payload && <><p>{payload.period} · {payload.currency} · {payload.rows.length}{label('employee_count')}</p><button disabled={busy} onClick={previewImport}>{label('validate_preview')}</button></>}
      {preview && <><p role={preview.valid ? 'status' : 'alert'}>{preview.valid ? label('preview_ok', { count: preview.rowCount }) : label('preview_error', { count: preview.errors.length })}</p>{preview.errors.map((item, index) => <p key={`${item.row}-${item.field}-${index}`}>{label('row', { row: item.row })} · {item.field} · {item.message}</p>)}<button disabled={busy || !preview.valid} onClick={importBatch}>{label('confirm_import')}</button></>}
    </section>}
    {(canImport || canPublish) && <section aria-label={label('batches')}>
      <h3>{label('batches')}</h3>{batches.error && <p role="alert">{batches.error}</p>}{batches.loading && <p role="status">{label('reading_batches')}</p>}
      {batchData?.items.map(batch => <article className="budget-card" key={batch.id}><button onClick={() => setBatchId(batch.id)}>{batch.period} · {batch.currency} · {payrollStatus(locale, batch.status)}</button>{canPublish && batch.status === 'IMPORTED' && <button disabled={busy} onClick={() => publish(batch)}>{label('publish_slips')}</button>}</article>)}
      <PayrollPagination page={batchPage} total={batchData?.total} loading={batches.loading} setPage={setBatchPage} locale={locale} name={label('batches')} />
      {batchId && <section className="budget-card" aria-label={label('batch_detail')}><h3>{label('batch_detail')}</h3>{detail.error && <p role="alert">{detail.error}</p>}{detail.data?.payslips.map(slip => <article key={slip.id}><strong>{slip.employeeNoSnapshot} · {slip.fullNameSnapshot}</strong><p>{slip.organizationNameSnapshot ?? label('organization_missing')} · {slip.positionTitleSnapshot ?? label('position_missing')}</p><p>{label('net_amount')} {slip.netAmount} {slip.currency} · {label('details_not_summed')}</p>{slip.lines.map(line => <p key={line.id}>{line.itemName}：{line.amount} {slip.currency}</p>)}</article>)}<PayrollPagination page={detailPage} total={detail.data?.total} loading={detail.loading} setPage={setDetailPage} locale={locale} name={label('batch_detail')} /></section>}
    </section>}
    {canReadSelf && <section aria-label={label('personal_slips')}><h3>{label('personal_slips')}</h3>{mine.error && <p role="alert">{mine.error}</p>}{slipData?.linked === false && <p>{label('unlinked')}</p>}{slipData?.items.map(slip => <article className="budget-card" key={slip.id}><h3>{slip.period} · {slip.currency}</h3><p>{label('net_amount')} {slip.netAmount} {slip.currency}</p>{slip.lines.map(line => <p key={line.id}>{line.itemName}：{line.amount}</p>)}<button disabled={busy} onClick={() => setOpenSlip(openSlip === slip.id ? '' : slip.id)} aria-expanded={openSlip === slip.id}>{brPayrollLabel(locale, 'hs_open')}</button> <button disabled={busy} onClick={() => download(slip)}>{label('download')}</button>
        {openSlip === slip.id && <>{opened.error && <p role="alert">{opened.error}</p>}{opened.data?.id === slip.id && (opened.data.br ? <Holerite slip={opened.data} locale={locale} /> : <p className="muted">{label('details_not_summed')}</p>)}</>}</article>)}{slipData?.linked && slipData.items.length === 0 && <p>{label('no_slips')}</p>}
      <PayrollPagination page={slipPage} total={slipData?.total} loading={mine.loading} setPage={setSlipPage} locale={locale} name={label('personal_slips')} />
    </section>}
    {canSalaryChange && <SalaryChanges api={api} userId={userId} locale={locale} />}
    {!canImport && !canPublish && !canReadSelf && !canSalaryChange && <p>{label('no_permission')}</p>}
  </section>;
}

function SalaryChanges({ api, userId, locale }: { api: WorkspaceApi; userId: string; locale: 'pt-BR' | 'zh-CN' }) {
  const label = (key: string, values?: Record<string, string | number>) => payrollLabel(locale, key, values);
  const [revision, setRevision] = useState(0), [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('');
  const [page, setPage] = useState(1);
  const requests = useWorkspaceData<SalaryPage>(api, `/salary-changes?page=${page}&pageSize=${pageSize}`, revision);
  const requestData = requests.data?.page === page ? requests.data : null;
  const employees = useWorkspaceData<EmployeeOption[]>(api, '/salary-changes/employee-options', revision);
  const act = async (work: () => Promise<unknown>, success: string) => {
    if (busy) return;
    setBusy(true); setError(''); setMessage('');
    try { await work(); setRevision(value => value + 1); setMessage(success); }
    catch (failure) { setError(failure instanceof Error ? failure.message : label('salary_failure')); }
    finally { setBusy(false); }
  };
  const create = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const data = Object.fromEntries(new FormData(event.currentTarget));
    void act(() => api('/salary-changes', 'POST', { employeeId: data.employeeId, oldAmount: data.oldAmount, newAmount: data.newAmount, currency: data.currency, effectiveOn: data.effectiveOn, reason: data.reason }), label('salary_submitted'));
  };
  return <section aria-label={label('salary_requests')}>
    <h3>{label('salary_requests')}</h3><p className="muted">{label('salary_help')}</p>
    {error && <p role="alert" className="notice">{error}</p>}{message && <p role="status">{message}</p>}
    <form className="budget-card" aria-label={label('submit_salary')} onSubmit={create}>
      <label>{label('employee')}<select name="employeeId" required disabled={busy || employees.loading}><option value="">{label('select_employee')}</option>{employees.data?.map(employee => <option value={employee.id} key={employee.id}>{employee.employeeNo} · {employee.fullName}</option>)}</select></label>
      <label>{label('old_amount')}<input name="oldAmount" inputMode="decimal" required pattern="\d{1,12}(\.\d{1,2})?" /></label>
      <label>{label('new_amount')}<input name="newAmount" inputMode="decimal" required pattern="\d{1,12}(\.\d{1,2})?" /></label>
      <label>{label('currency')}<input name="currency" defaultValue="BRL" required minLength={3} maxLength={3} pattern="[A-Z]{3}" /></label>
      <label>{label('effective_date')}<input name="effectiveOn" type="date" required /></label>
      <label>{label('reason')}<textarea name="reason" required maxLength={1000} /></label>
      <button disabled={busy || employees.loading || !employees.data?.length}>{label('submit_salary')}</button>
    </form>
    <h3>{label('salary_record')}</h3>{requests.error && <p role="alert">{requests.error}</p>}{requests.loading && <p role="status">{label('reading_salary')}</p>}
    {requestData?.items.map(item => <article className="budget-card" key={item.id}><strong>{item.employee.employeeNo} · {item.employee.fullName}</strong><p>{payrollStatus(locale, item.status)} · {item.effectiveOn} · {item.currency}</p><p>{label('original_amount')} {item.oldAmount} → {label('requested_amount')} {item.newAmount}</p><p>{item.reason}</p>{item.requesterUserId === userId && item.status === 'PENDING' && <button disabled={busy} onClick={() => void act(() => api(`/salary-changes/${item.id}/withdraw`, 'POST', { expectedVersion: item.version }), label('salary_withdrawn'))}>{label('withdraw')}</button>}</article>)}
    {requestData?.items.length === 0 && <p>{label('no_salary')}</p>}
    <PayrollPagination page={page} total={requestData?.total} loading={requests.loading} setPage={setPage} locale={locale} name={label('salary_record')} />
  </section>;
}
