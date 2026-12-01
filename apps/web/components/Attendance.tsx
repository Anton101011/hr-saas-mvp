'use client';
import { useRef, useState } from 'react';
import type { AttendanceSettings, LeaveType, AttendancePunchPage, LeaveRequestPage, AttendanceCorrectionPage } from '@northstar/contracts';
import { formData, useWorkspaceData, type WorkspaceApi } from './workspace-api';
import { LeaveAdminConfiguration } from './LeaveAdminConfiguration';
import { useLocale } from './i18n/LocaleProvider';

type Section = 'records' | 'leave' | 'correction' | 'settings';
const statuses: Record<string, string> = { PENDING: 'attendance.pending', APPROVED: 'attendance.approved', REJECTED: 'attendance.rejected', WITHDRAWN: 'attendance.withdrawn' };
const ledgerSources: Record<string, string> = { INITIAL_BALANCE_IMPORT: 'leave.source.initial_balance_import', MANUAL_ADMIN: 'leave.source.manual_admin', LEAVE_REQUEST: 'leave.source.leave_request', LEAVE_WITHDRAWAL: 'leave.source.leave_withdrawal', LEAVE_DECISION: 'leave.source.leave_decision' };
const date = (value: string, locale = 'pt-BR') => new Date(value).toLocaleString(locale);
const itemUnit = (unit: string, locale: string) => ({ WORKDAY: locale === 'pt-BR' ? 'dia útil' : '工作日', HALF_DAY: locale === 'pt-BR' ? 'meio período' : '半日', HOUR: locale === 'pt-BR' ? 'hora' : '小时' }[unit] ?? unit);
export function attendanceLocalDateTime(value: string, locale = 'pt-BR') {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) throw Error(locale === 'pt-BR' ? 'Informe data e hora locais completas no formato AAAA-MM-DDTHH:mm.' : '请输入完整的设备本地日期和时间。');
  const d = new Date(value), pad = (n: number) => String(n).padStart(2, '0');
  const local = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (!Number.isFinite(d.getTime()) || local !== value) throw Error(locale === 'pt-BR' ? 'Data e hora inválidas ou dentro do intervalo inexistente do horário de verão do dispositivo.' : '日期时间无效，或处于设备时区的夏令时跳过期间。');
  const offset = -d.getTimezoneOffset();
  return `${local}:00${offset >= 0 ? '+' : '-'}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`;
}
function reason(value: unknown, locale: string) {
  const text = String(value ?? '').trim();
  if (text.length < 1 || text.length > 1000) throw Error(locale === 'pt-BR' ? 'O motivo deve conter de 1 a 1.000 caracteres.' : '原因需填写 1 至 1000 个字符。');
  return text;
}
export function Attendance({ api, permissionCodes, employeeId, canManageSettings = false, initialSection = 'records' }: {
  api: WorkspaceApi; permissionCodes: string[]; employeeId: string | null; canManageSettings?: boolean; initialSection?: Section;
}) {
  const { locale, t } = useLocale();
  const [section, setSection] = useState<Section>(initialSection);
  const [mine, setMine] = useState(true);
  const [page, setPage] = useState(1);
  const [balancePage, setBalancePage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [range, setRange] = useState({ from: '', to: '' });
  const nonces = useRef<Partial<Record<'IN' | 'OUT', string>>>({});
  const can = (code: string) => permissionCodes.includes(code);
  const query = `mine=${mine}&page=${page}&pageSize=20`;
  const settings = useWorkspaceData<AttendanceSettings>(api, '/attendance/settings', revision);
  const types = useWorkspaceData<LeaveType[]>(api, canManageSettings || ['leave.read', 'leave.create', 'leave.read_self', 'attendance.read', 'attendance.correct'].some(can) ? `/leave-types${canManageSettings ? '?includeInactive=true' : ''}` : null, revision);
  const punches = useWorkspaceData<AttendancePunchPage>(api, section === 'records' && can('attendance.read') ? `/attendance/punches?${query}${range.from ? `&from=${range.from}` : ''}${range.to ? `&to=${range.to}` : ''}` : null, revision);
  const leaves = useWorkspaceData<LeaveRequestPage>(api, section === 'leave' && can('leave.read') ? `/leave-requests?${query}` : null, revision);
  const ownBalance = useWorkspaceData<{ linked: boolean; balances: { leaveTypeId: string; unit: string; balance: number }[]; entries: { id: string; kind: string; unit: string; delta: string | number; reason: string | null; createdAt: string; actorUserId: string | null; actor: { displayName: string } | null; sourceType: string; sourceId: string | null; leaveType: { code: string; name: string } }[]; entriesTotal: number; entriesPage: number; entriesPageSize: number }>(api, section === 'leave' && can('leave.read_self') ? `/me/leave-balances?page=${balancePage}&pageSize=10` : null, revision);
  const corrections = useWorkspaceData<AttendanceCorrectionPage>(api, section === 'correction' && can('attendance.read') ? `/attendance/corrections?${query}` : null, revision);
  const current = section === 'records' ? punches : section === 'leave' ? leaves : corrections;
  const act = async (work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true); setError(''); setMessage('');
    try { await work(); setRevision(value => value + 1); setMessage(t(locale, 'attendance.saved')); }
    catch (failure) { setError(failure instanceof Error ? failure.message : t(locale, 'attendance.operation_failed')); }
    finally { setBusy(false); }
  };
  const punch = (type: 'IN' | 'OUT') => act(async () => {
    const idempotencyKey = nonces.current[type] ??= crypto.randomUUID();
    await api('/attendance/punches', 'POST', { type, idempotencyKey });
    delete nonces.current[type];
  });
  const refresh = () => { setError(''); setMessage(''); setRevision(value => value + 1); };
  const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return <section className="panel" aria-label={t(locale, 'attendance.title')}>
    <div className="panel-heading"><h2>{t(locale, 'attendance.title')}</h2><button disabled={busy} onClick={refresh}>{t(locale, 'attendance.refresh')}</button></div>
    <p className="muted">{t(locale, 'attendance.help', { timeZone: settings.data?.timeZone ?? t(locale, 'attendance.loading_timezone'), deviceZone: localZone })}</p>
    {!employeeId && <p className="notice">{t(locale, 'attendance.unlinked')}</p>}
    <div className="chart-toolbar">{([['records', 'attendance.records_tab'], ['leave', 'attendance.leave_tab'], ['correction', 'attendance.correction_tab'], ...(canManageSettings ? [['settings', 'attendance.settings_tab']] : [])] as [Section, string][]).map(([key, label]) => <button key={key} aria-pressed={section === key} disabled={busy} onClick={() => { setSection(key); setPage(1); setError(''); setMessage(''); }}>{t(locale, label)}</button>)}</div>
    {[error, settings.error, types.error, current.error, ownBalance.error].filter(Boolean).map((text, index) => <p role="alert" className="notice" key={index}>{text}</p>)}
    {message && <p role="status">{message}</p>}
    {section !== 'settings' && <>
      <div className="chart-toolbar"><button disabled={busy} aria-pressed={!mine} onClick={() => { setMine(value => !value); setPage(1); }}>{t(locale, mine ? 'attendance.scope_authorized' : 'attendance.scope_self')}</button></div>
      {section === 'records' && <>
        {can('attendance.punch') && <div className="chart-toolbar"><button className="primary" disabled={busy || !employeeId} onClick={() => punch('IN')}>{t(locale, 'attendance.punch_in')}</button><button disabled={busy || !employeeId} onClick={() => punch('OUT')}>{t(locale, 'attendance.punch_out')}</button></div>}
        <form className="inline-form" onSubmit={event => {
          const data = formData(event), from = String(data.from || ''), to = String(data.to || '');
          if (from && to && (to < from || (Date.parse(to) - Date.parse(from)) / 86400000 >= 366)) { setError(t(locale, 'attendance.query_order_error')); return; }
          setRange({ from, to }); setPage(1); setError('');
        }}><label>{t(locale, 'attendance.company_date_from')}<input type="date" name="from" /></label><label>{t(locale, 'attendance.company_date_to')}<input type="date" name="to" /></label><button disabled={busy}>{t(locale, 'attendance.query_dates')}</button></form>
        {punches.data?.items.map(item => <article className="budget-card" key={item.id}>
          <h3>{item.employee.fullName} · {item.employee.employeeNo} · {t(locale, item.type === 'IN' ? 'attendance.clock_in' : 'attendance.clock_out')}</h3><p>{date(item.occurredAt, locale)} · {t(locale, 'attendance.source')} {item.source === 'CORRECTION' ? t(locale, 'attendance.approved_correction') : item.source === 'SELF_SERVICE' ? t(locale, 'attendance.self_service') : item.source}</p>
          <p>{t(locale, 'attendance.work_date')}: {item.workDate ?? t(locale, 'attendance.legacy_missing')} · {t(locale, 'attendance.timezone_snapshot')}: {item.businessTimeZone ?? t(locale, 'attendance.legacy_unknown')} · {t(locale, 'attendance.recorded_at')}: {item.recordedAt ? date(item.recordedAt, locale) : t(locale, 'attendance.legacy_unknown')}</p>
        </article>)}
      </>}
      {section === 'leave' && <>
        {can('leave.read_self') && ownBalance.data?.linked && <section className="budget-card" aria-label={t(locale, 'leave.self_balance')}><h3>{t(locale, 'leave.self_balance')}</h3><p>{ownBalance.data.balances.map(item => { const type = types.data?.find(value => value.id === item.leaveTypeId); return `${type?.name ?? item.leaveTypeId} (${itemUnit(item.unit, locale)}): ${item.balance}`; }).join('　·　') || t(locale, 'leave.no_balance')}</p><details><summary>{t(locale, 'leave.balance_ledger', { total: ownBalance.data.entriesTotal, count: ownBalance.data.entries.length })}</summary>{ownBalance.data.entries.map(entry => <p key={entry.id}>{new Date(entry.createdAt).toLocaleString(locale)} · {entry.leaveType.name} ({itemUnit(entry.unit, locale)}) · {entry.kind} · {entry.delta} · {entry.reason ?? ''} · {t(locale, 'leave.ledger_actor')}: {entry.actor?.displayName ?? entry.actorUserId ?? t(locale, 'leave.ledger_system_actor')} · {t(locale, 'leave.ledger_source')}: {t(locale, ledgerSources[entry.sourceType] ?? entry.sourceType)} {entry.sourceId ?? ''}</p>)}</details><nav className="chart-toolbar" aria-label={t(locale, 'leave.ledger_paging')}><span>{t(locale, 'leave.ledger_page', { page: ownBalance.data.entriesPage, pages: Math.max(1, Math.ceil(ownBalance.data.entriesTotal / ownBalance.data.entriesPageSize)) })}</span><button type="button" disabled={balancePage <= 1 || ownBalance.loading} onClick={() => setBalancePage(value => value - 1)}>{t(locale, 'attendance.previous')}</button><button type="button" disabled={!ownBalance.data.entries.length || balancePage >= Math.ceil(ownBalance.data.entriesTotal / ownBalance.data.entriesPageSize) || ownBalance.loading} onClick={() => setBalancePage(value => value + 1)}>{t(locale, 'attendance.next')}</button></nav></section>}
        {can('leave.read_self') && ownBalance.data?.linked === false && <p className="notice">{t(locale, 'leave.unlinked')}</p>}
        {can('leave.create') && <form className="form-grid" aria-label={t(locale, 'attendance.request_leave')} onSubmit={event => {
          const data = formData(event), form = event.currentTarget;
          void act(async () => {
            const startAt = attendanceLocalDateTime(String(data.startAt), locale), endAt = attendanceLocalDateTime(String(data.endAt), locale);
            if (new Date(endAt) <= new Date(startAt)) throw Error(t(locale, 'attendance.end_after_start'));
            if (!types.data?.some(type => type.id === data.leaveTypeId && type.active)) throw Error(t(locale, 'attendance.invalid_leave_type'));
            await api('/leave-requests', 'POST', { leaveTypeId: data.leaveTypeId, startAt, endAt, reason: reason(data.reason, locale) }); form?.reset();
          });
        }}><h3>{t(locale, 'attendance.request_leave')}</h3><label>{t(locale, 'leave.leave_type')}<select name="leaveTypeId" aria-label={t(locale, 'leave.leave_type')} required><option value="">{t(locale, 'attendance.choose_leave')}</option>{types.data?.filter(type => type.active).map(type => <option value={type.id} key={type.id}>{type.name}</option>)}</select></label><label>{t(locale, 'attendance.start_local')}<input name="startAt" type="datetime-local" required /></label><label>{t(locale, 'attendance.end_local')}<input name="endAt" type="datetime-local" required /></label><label>{t(locale, 'leave.reason')}<input name="reason" required minLength={1} maxLength={1000} /></label><button className="primary" disabled={busy || !employeeId || types.loading}>{t(locale, 'attendance.submit_leave')}</button></form>}
        {leaves.data?.items.map(item => <article className="budget-card" key={item.id}><h3>{item.employee.fullName} · {item.employee.employeeNo} · {item.leaveTypeName}</h3><p>{t(locale, statuses[item.status] ?? item.status)} · {date(item.startAt, locale)} {locale === 'pt-BR' ? 'até' : '至'} {date(item.endAt, locale)}</p>{item.leaveUnits !== null && <p>{t(locale, 'leave.calculated_units')}: {item.leaveUnits} {itemUnit(item.leaveUnit ?? '', locale)}</p>}<p>{item.reason}</p>{item.employee.id === employeeId && item.status === 'PENDING' && can('leave.create') && <button disabled={busy} onClick={() => act(() => api(`/leave-requests/${item.id}/withdraw`, 'POST'))}>{t(locale, 'leave.withdraw')}</button>}</article>)}
      </>}
      {section === 'correction' && <>
        {can('attendance.correct') && <form className="form-grid" aria-label={t(locale, 'attendance.request_correction')} onSubmit={event => {
          const data = formData(event), form = event.currentTarget;
          void act(async () => {
            const requestedAt = attendanceLocalDateTime(String(data.requestedAt), locale);
            if (new Date(requestedAt) > new Date()) throw Error(t(locale, 'attendance.time_not_future'));
            await api('/attendance/corrections', 'POST', { workDate: data.workDate, punchType: data.punchType, requestedAt, reason: reason(data.reason, locale) }); form?.reset();
          });
        }}><h3>{t(locale, 'attendance.request_correction')}</h3><label>{t(locale, 'attendance.business_date')}<input name="workDate" type="date" required /></label><label>{t(locale, 'attendance.correction_type')}<select name="punchType" aria-label={t(locale, 'attendance.correction_type')}><option value="IN">{t(locale, 'attendance.clock_in')}</option><option value="OUT">{t(locale, 'attendance.clock_out')}</option></select></label><label>{t(locale, 'attendance.correction_time')}<input name="requestedAt" type="datetime-local" required /></label><label>{t(locale, 'attendance.correction_reason')}<input name="reason" required minLength={1} maxLength={1000} /></label><button className="primary" disabled={busy || !employeeId}>{t(locale, 'attendance.submit_correction')}</button></form>}
        {corrections.data?.items.map(item => <article className="budget-card" key={item.id}><h3>{item.employee.fullName} · {item.employee.employeeNo} · {locale === 'pt-BR' ? 'Correção de' : '补'}{t(locale, item.punchType === 'IN' ? 'attendance.clock_in' : 'attendance.clock_out')}</h3><p>{t(locale, statuses[item.status] ?? item.status)} · {date(item.requestedAt, locale)}</p><p>{t(locale, 'attendance.work_date')} {item.workDate} · {t(locale, 'attendance.timezone_snapshot')} {item.businessTimeZone ?? t(locale, 'attendance.legacy_unknown')}</p><p>{item.reason}</p>{item.employee.id === employeeId && item.status === 'PENDING' && can('attendance.correct') && <button disabled={busy} onClick={() => act(() => api(`/attendance/corrections/${item.id}/withdraw`, 'POST'))}>{locale === 'pt-BR' ? 'Retirar solicitação' : '撤回补卡'}</button>}</article>)}
      </>}
      {current.loading && <p role="status">{t(locale, 'attendance.reading')}</p>}
      {current.data && <><p className="muted">{t(locale, 'attendance.company_timezone')}: {current.data.timeZone} · {t(locale, mine ? 'attendance.self_records' : 'attendance.authorized_records')} · {t(locale, 'attendance.total_records', { count: current.data.total })}</p>{!current.data.items.length && <p className="empty">{t(locale, 'attendance.no_records')}</p>}</>}
      {!current.data && !current.loading && !current.error && <p className="muted">{t(locale, 'attendance.no_read_permission')}</p>}
      <nav className="chart-toolbar" aria-label={t(locale, 'attendance.paging')}><button disabled={busy || current.loading || page <= 1} onClick={() => setPage(value => value - 1)}>{t(locale, 'attendance.previous')}</button><span>{t(locale, 'attendance.page', { page })}</span><button disabled={busy || current.loading || !current.data || page * 20 >= current.data.total} onClick={() => setPage(value => value + 1)}>{t(locale, 'attendance.next')}</button></nav>
    </>}
    {section === 'settings' && canManageSettings && <>
      <LeaveAdminConfiguration api={api} revision={revision} refresh={refresh} timeZone={settings.data?.timeZone ?? 'America/Sao_Paulo'} canReadOrg={can('organization.read')} />
      <h3>{t(locale, 'attendance.hq_settings')}</h3>
      {settings.data && <form className="inline-form" key={settings.data.version} onSubmit={event => { const data = formData(event); void act(() => api('/attendance/settings', 'PUT', { expectedVersion: settings.data!.version, timeZone: data.timeZone })); }}><label>{t(locale, 'attendance.time_zone')}<input name="timeZone" required defaultValue={settings.data.timeZone} maxLength={100} /></label><button disabled={busy}>{t(locale, 'attendance.save_timezone')}</button></form>}
      <form className="inline-form" onSubmit={event => { const data = formData(event), form = event.currentTarget; void act(async () => { await api('/leave-types', 'POST', { code: data.code, name: data.name, unit: data.unit }); form?.reset(); }); }}><label>{t(locale, 'attendance.new_leave_code')}<input name="code" required maxLength={40} /></label><label>{t(locale, 'attendance.new_leave_name')}<input name="name" required maxLength={120} /></label><label>{t(locale, 'attendance.unit')}<select name="unit" defaultValue="WORKDAY"><option value="WORKDAY">{itemUnit('WORKDAY', locale)}</option><option value="HALF_DAY">{itemUnit('HALF_DAY', locale)}</option><option value="HOUR">{itemUnit('HOUR', locale)}</option></select></label><button disabled={busy}>{t(locale, 'attendance.add_leave_type')}</button></form>
      {types.data?.map(type => <form className="inline-form" key={`${type.id}:${type.version}`} onSubmit={event => { const data = formData(event); void act(() => api(`/leave-types/${type.id}`, 'PATCH', { expectedVersion: type.version, name: data.name, active: data.active === 'true' })); }}><span>{type.code} · {itemUnit(type.unit, locale)}</span><label>{t(locale, 'attendance.leave_type_name', { code: type.code })}<input name="name" defaultValue={type.name} required maxLength={120} /></label><label>{t(locale, 'attendance.leave_type_status', { code: type.code })}<select name="active" aria-label={t(locale, 'attendance.leave_type_status', { code: type.code })} defaultValue={String(type.active)}><option value="true">{t(locale, 'attendance.enabled')}</option><option value="false">{t(locale, 'attendance.disabled')}</option></select></label><button disabled={busy}>{t(locale, 'attendance.save_leave_type', { code: type.code })}</button></form>)}
    </>}
  </section>;
}
