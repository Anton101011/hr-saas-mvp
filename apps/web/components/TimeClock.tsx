'use client';
import { useRef, useState, type FormEvent } from 'react';
import type { AttendanceDayPage, AttendanceDayResult, AttendancePeriod, AttendanceRuleSet, AttendanceRuleSetList, ClockImportResult, ClockImportRow, AttendancePeriodSummary, AttendanceSite, EmployeeTimeBank, KioskPinStatus, TimeKiosk, TimeKioskActivation, MyAttendanceDays, MyTimeBank, MyTimeProfile, OvertimePage, OvertimeRow, OvertimeTreatment, PeriodPayableSplit, ShiftDefinition, TimeBankStatement, TimeClock as TimeClockRow, TimeMark, TimeMarkReceipt } from '@northstar/contracts';
import { formatMinutes, timeLabel } from '@northstar/i18n';
import { formData, useWorkspaceData, type WorkspaceApi } from './workspace-api';
import { useLocale } from './i18n/LocaleProvider';

type Tab = 'mine' | 'days' | 'marks' | 'overtime' | 'bank' | 'roster' | 'shifts' | 'sites' | 'profiles' | 'periods' | 'holidays' | 'rules' | 'clocks';
const BANK_MODES = ['NONE', 'MONTHLY', 'INDIVIDUAL_6M', 'COLLECTIVE_12M'] as const;
type Label = (key: string, values?: Record<string, string | number>) => string;
type Act = (work: () => Promise<unknown>, success?: string) => Promise<void>;
type FileFetcher = (path: string) => Promise<Blob>;
type ProfileRow = { employee: { id: string; employeeNo: string; fullName: string }; profile: (Record<string, unknown> & { version: number; siteId: string | null; defaultShiftId: string | null; timeClockId: string | null; workPattern: string; geofenceMode: string; fieldWork: boolean; allowOffline: boolean; motorcycleCourier: boolean; documentNumber: string | null; hasDocument: boolean; hasKioskPin?: boolean; timeBankMode: string; timeBankAgreementRef: string | null }) | null };
type OrgUnitOption = { id: string; code: string; name: string };
type ProfilePage = { items: ProfileRow[]; page: number; pageSize: number; total: number };
type RosterRow = { employeeId: string; workDate: string; dayType: string; shiftId: string | null; source: string; employee: { id: string; employeeNo: string; fullName: string } };
type Holiday = { id: string; date: string; name: string; stateCode: string; cityCode: string; optional: boolean };
type ComputeResult = { employees: number; totalEmployees: number | null; nextCursor: string | null; daysWritten: number; durationMs: number };
type SummaryItem = AttendancePeriodSummary & PeriodPayableSplit & { employee: { id: string; employeeNo: string; fullName: string }; days: number };

const today = (offset = 0): string => { const at = new Date(Date.now() + offset * 86_400_000); return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`; };
const dateTime = (value: string | null, locale: string, zone?: string): string => value ? new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short', ...(zone ? { timeZone: zone } : {}) }).format(new Date(value)) : '—';
const text = (value: FormDataEntryValue | undefined): string => String(value ?? '').trim();
const optionalText = (value: FormDataEntryValue | undefined): string | undefined => text(value) || undefined;
const isoLocal = (value: string): string => {
  const at = new Date(value), offset = -at.getTimezoneOffset(), pad = (n: number) => String(Math.floor(Math.abs(n))).padStart(2, '0');
  if (!Number.isFinite(at.getTime())) throw Error('Invalid date');
  return `${value.length === 16 ? `${value}:00` : value}${offset >= 0 ? '+' : '-'}${pad(offset / 60)}:${pad(offset % 60)}`;
};
const position = (): Promise<GeolocationPosition | null> => new Promise(resolve => {
  if (typeof navigator === 'undefined' || !navigator.geolocation) { resolve(null); return; }
  navigator.geolocation.getCurrentPosition(resolve, () => resolve(null), { enableHighAccuracy: true, timeout: 8000, maximumAge: 30_000 });
});

export function TimeClock({ api, file, permissionCodes, employeeId, tenantManage }: { api: WorkspaceApi; file: FileFetcher; permissionCodes: string[]; employeeId: string | null; tenantManage: boolean }) {
  const { locale } = useLocale();
  const L: Label = (key, values) => timeLabel(locale, key, values);
  const can = (code: string): boolean => permissionCodes.includes(code);
  const tabs: Tab[] = [
    ...(can('attendance.punch') ? ['mine' as const] : []),
    ...(can('attendance.read') ? ['days' as const, 'marks' as const] : []),
    ...(can('attendance.approve_overtime') ? ['overtime' as const] : []),
    ...(can('attendance.manage') ? ['bank' as const] : []),
    ...(can('attendance.read') ? ['roster' as const] : []),
    ...(can('attendance.read') || can('attendance.manage') ? ['shifts' as const, 'holidays' as const] : []),
    ...(can('attendance.manage') ? ['profiles' as const, 'sites' as const, 'rules' as const, 'clocks' as const] : []),
    ...(can('attendance.close_period') || can('attendance.export') ? ['periods' as const] : []),
  ];
  const [tab, setTab] = useState<Tab>(tabs[0] ?? 'mine');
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
  const shared = { api, L, act, busy, revision, can, locale };
  return <section className="panel" aria-label={L('title')}>
    <div className="panel-heading"><h2>{L('title')}</h2><button disabled={busy} onClick={() => setRevision(value => value + 1)}>↻</button></div>
    <p className="muted">{L('legal_note')}</p>
    <div className="chart-toolbar" role="tablist">{tabs.map(key => <button key={key} role="tab" aria-pressed={tab === key} aria-selected={tab === key} disabled={busy} onClick={() => { setTab(key); setError(''); setMessage(''); }}>{key === 'mine' ? L('my_clock') : L(`tab_${key}`)}</button>)}</div>
    {error && <p role="alert" className="notice">{error}</p>}
    {message && <p role="status">{message}</p>}
    {tab === 'mine' && <MyClock {...shared} employeeId={employeeId} />}
    {tab === 'days' && <Days {...shared} />}
    {tab === 'marks' && <Marks {...shared} />}
    {tab === 'overtime' && <Overtime {...shared} />}
    {tab === 'bank' && <Bank {...shared} />}
    {tab === 'roster' && <Roster {...shared} />}
    {tab === 'shifts' && <Shifts {...shared} editable={can('attendance.manage') && tenantManage} />}
    {tab === 'sites' && <Sites {...shared} editable={tenantManage} />}
    {tab === 'profiles' && <Profiles {...shared} editable={tenantManage} />}
    {tab === 'periods' && <Periods {...shared} />}
    {tab === 'holidays' && <Holidays {...shared} editable={can('attendance.manage') && tenantManage} />}
    {tab === 'rules' && <Rules {...shared} editable={tenantManage} />}
    {tab === 'clocks' && <Clocks {...shared} file={file} editable={tenantManage} />}
  </section>;
}

type Shared = { api: WorkspaceApi; L: Label; act: Act; busy: boolean; revision: number; can: (code: string) => boolean; locale: string };

function Pager({ L, page, total, pageSize, setPage }: { L: Label; page: number; total: number; pageSize: number; setPage: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return <nav className="chart-toolbar"><span>{L('page', { page, pages })}</span><button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>{L('previous')}</button><button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)}>{L('next')}</button></nav>;
}

function DayTable({ L, rows, locale, showEmployee }: { L: Label; rows: AttendanceDayResult[]; locale: string; showEmployee: boolean }) {
  if (!rows.length) return <p className="muted">{L('empty')}</p>;
  return <div className="table-scroll"><table><thead><tr>
    <th>{L('date')}</th>{showEmployee && <th>{L('employee')}</th>}<th>{L('status')}</th><th>{L('day_type')}</th><th>{L('scheduled')}</th><th>{L('worked')}</th><th>{L('overtime')}</th><th>{L('late')}</th><th>{L('early_leave')}</th><th>{L('absence')}</th><th>{L('night')}</th><th>{L('rest_work')}</th><th>{L('marks')}</th><th>{L('violations')}</th>
  </tr></thead><tbody>{rows.map(row => <tr key={`${row.employee?.id ?? ''}${row.workDate}`}>
    <td>{row.workDate}{row.locked ? ' 🔒' : ''}</td>{showEmployee && <td>{row.employee ? `${row.employee.employeeNo} · ${row.employee.fullName}` : ''}</td>}<td>{L(`status_${row.status}`)}</td><td>{row.dayType ? L(`day_${row.dayType}`) : L('none')}</td>
    <td>{formatMinutes(row.scheduledMinutes)}</td><td>{formatMinutes(row.workedMinutes)}</td><td>{formatMinutes(row.overtimeMinutes)}</td><td>{formatMinutes(row.lateMinutes)}</td><td>{formatMinutes(row.earlyLeaveMinutes)}</td><td>{formatMinutes(row.absenceMinutes)}</td><td>{formatMinutes(row.nightReducedMinutes)}</td><td>{formatMinutes(row.restDayWorkMinutes)}</td>
    <td>{row.markCount} {row.firstMarkAt ? `(${dateTime(row.firstMarkAt, locale)} → ${dateTime(row.lastMarkAt, locale)})` : ''}</td>
    <td>{row.violations.map(v => `${L(`v_${v.code}`)}${v.minutes ? ` ${formatMinutes(v.minutes)}` : ''}`).join('; ')}</td>
  </tr>)}</tbody></table></div>;
}

function SummaryCard({ L, summary }: { L: Label; summary: AttendancePeriodSummary }) {
  return <article className="budget-card"><h3>{L('summary')}</h3><p>
    {L('worked')}: {formatMinutes(summary.workedMinutes)} · {L('overtime')}: {formatMinutes(summary.overtimeMinutes)} · {L('night')}: {formatMinutes(summary.nightReducedMinutes)} · {L('rest_work')}: {formatMinutes(summary.restDayWorkMinutes)} · {L('absence')}: {formatMinutes(summary.absenceMinutes)} · {L('late')}: {formatMinutes(summary.lateMinutes)} · {L('absent_days')}: {summary.absentDays} · {L('missing_days')}: {summary.missingMarkDays} · {L('dsr_loss')}: {summary.dsrLossWeeks}
  </p></article>;
}

function MyClock({ api, L, act, busy, revision, locale, employeeId }: Shared & { employeeId: string | null }) {
  const nonce = useRef<string | null>(null);
  const [receipt, setReceipt] = useState<TimeMarkReceipt | null>(null);
  const [range, setRange] = useState({ from: today(-30), to: today() });
  const profile = useWorkspaceData<MyTimeProfile>(api, '/time/me/profile', revision);
  const days = useWorkspaceData<MyAttendanceDays>(api, `/time/me/days?from=${range.from}&to=${range.to}`, revision);
  const bank = useWorkspaceData<MyTimeBank>(api, '/time/me/bank', revision);
  const markNow = () => act(async () => {
    nonce.current = nonce.current ?? crypto.randomUUID();
    const fix = await position();
    const result = await api<TimeMarkReceipt>('/time/marks', 'POST', { idempotencyKey: nonce.current, source: 'WEB', deviceId: 'web', ...(fix ? { latitude: fix.coords.latitude, longitude: fix.coords.longitude, accuracyMeters: Math.round(fix.coords.accuracy) } : {}) });
    nonce.current = null; setReceipt(result);
  }, L('receipt'));
  if (!employeeId) return <p className="notice">{L('unlinked')}</p>;
  return <>
    <div className="chart-toolbar"><button className="primary" disabled={busy} onClick={() => void markNow()}>{L('mark_now')}</button>
      {profile.data?.profile?.defaultShift && <span>{L('shift')}: {profile.data.profile.defaultShift.name} ({profile.data.profile.defaultShift.startTime}–{profile.data.profile.defaultShift.endTime})</span>}</div>
    {receipt && <article className="budget-card" aria-label={L('receipt')}><h3>{L('receipt')} · {L('nsr')} {receipt.receipt.nsr}</h3>
      <p>{receipt.receipt.employerName ?? ''} {receipt.receipt.employerDocument ?? ''} · {receipt.receipt.employeeName} {receipt.receipt.employeeDocument ?? ''}</p>
      <p>{receipt.receipt.localTime} ({receipt.timeZone}) · {receipt.warnings.map(w => L(`w_${w}`)).join(', ')}</p><p className="muted"><code>{receipt.receipt.hash}</code></p></article>}
    {bank.data?.linked && bank.data.timeBankMode !== 'NONE' && <BankCard L={L} title={L('my_bank')} statement={bank.data} />}
    <MyPin api={api} L={L} act={act} busy={busy} revision={revision} locale={locale} />
    <form className="inline-form" onSubmit={event => { const data = formData(event); setRange({ from: text(data.from), to: text(data.to) }); }}>
      <label>{L('from')}<input type="date" name="from" defaultValue={range.from} required /></label><label>{L('to')}<input type="date" name="to" defaultValue={range.to} required /></label><button disabled={busy}>{L('search')}</button></form>
    {days.error && <p className="notice">{days.error}</p>}
    {days.data?.summary && <SummaryCard L={L} summary={days.data.summary} />}
    {days.data && <DayTable L={L} rows={days.data.items} locale={locale} showEmployee={false} />}
  </>;
}

/** The 6-digit PIN an employee types on the hub tablet; only its scrypt hash is stored. */
function MyPin({ api, L, act, busy, revision, locale }: Pick<Shared, 'api' | 'L' | 'act' | 'busy' | 'revision' | 'locale'>) {
  const status = useWorkspaceData<KioskPinStatus>(api, '/time/me/kiosk-pin', revision);
  if (!status.data?.linked) return null;
  return <form className="inline-form" aria-label={L('my_pin')} onSubmit={event => { const data = formData(event), form = event.currentTarget; void act(async () => { await api('/time/me/kiosk-pin', 'PUT', { pin: text(data.pin) }); form.reset(); }, L('pin_set')); }}>
    <strong>{L('my_pin')}</strong><span>{status.data.pinSet ? L('pin_set') : L('pin_not_set')}</span>{status.data.lockedUntil && <span className="notice">{L('pin_locked', { time: dateTime(status.data.lockedUntil, locale) })}</span>}
    <label>{L('kiosk_pin')}<input name="pin" type="password" inputMode="numeric" autoComplete="new-password" pattern="\d{6}" minLength={6} maxLength={6} required /></label>
    <button disabled={busy}>{L('set_pin')}</button><span className="muted">{L('pin_rule')}</span></form>;
}

function Days({ api, L, act, busy, revision, can, locale }: Shared) {
  const [filter, setFilter] = useState({ from: today(-7), to: today(), status: '', employeeId: '' });
  const [page, setPage] = useState(1);
  const [progress, setProgress] = useState('');
  const query = `/time/days?from=${filter.from}&to=${filter.to}&page=${page}&pageSize=100${filter.status ? `&status=${filter.status}` : ''}${filter.employeeId ? `&employeeId=${filter.employeeId}` : ''}`;
  const data = useWorkspaceData<AttendanceDayPage>(api, query, revision);
  const compute = () => act(async () => {
    let cursor: string | null = null, done = 0, total = 0, days = 0, ms = 0;
    do {
      const result: ComputeResult = await api<ComputeResult>('/time/days/compute', 'POST', { from: filter.from, to: filter.to, limit: 1000, ...(cursor ? { cursor } : {}), ...(filter.employeeId ? { employeeIds: [filter.employeeId] } : {}) });
      total = result.totalEmployees ?? total; done += result.employees; days += result.daysWritten; ms += result.durationMs; cursor = result.nextCursor;
      setProgress(`${done}/${total}`);
    } while (cursor);
    setProgress(L('computed', { days, employees: done, ms }));
  }, L('saved'));
  return <>
    <form className="inline-form" onSubmit={event => { const data = formData(event); setFilter({ from: text(data.from), to: text(data.to), status: text(data.status), employeeId: filter.employeeId }); setPage(1); }}>
      <label>{L('from')}<input type="date" name="from" defaultValue={filter.from} required /></label><label>{L('to')}<input type="date" name="to" defaultValue={filter.to} required /></label>
      <label>{L('status')}<select name="status" defaultValue={filter.status}><option value="">{L('all')}</option>{['NORMAL', 'IRREGULAR', 'ABSENT', 'MISSING_MARK', 'REST', 'HOLIDAY', 'LEAVE', 'UNSCHEDULED'].map(s => <option key={s} value={s}>{L(`status_${s}`)}{data.data?.statusCounts[s as keyof AttendanceDayPage['statusCounts']] ? ` (${data.data.statusCounts[s as keyof AttendanceDayPage['statusCounts']]})` : ''}</option>)}</select></label>
      <button disabled={busy}>{L('search')}</button>
      {can('attendance.close_period') && <button type="button" className="primary" disabled={busy} onClick={() => void compute()}>{L('compute')}</button>}
    </form>
    <EmployeePicker api={api} L={L} enabled={can('attendance.manage')} onPick={id => { setFilter(value => ({ ...value, employeeId: id })); setPage(1); }} selected={filter.employeeId} />
    {progress && <p role="status">{progress}</p>}
    {data.error && <p className="notice">{data.error}</p>}
    {data.data && <><DayTable L={L} rows={data.data.items} locale={locale} showEmployee /><Pager L={L} page={page} total={data.data.total} pageSize={data.data.pageSize} setPage={setPage} /></>}
  </>;
}

function EmployeePicker({ api, L, enabled, onPick, selected }: { api: WorkspaceApi; L: Label; enabled: boolean; onPick: (id: string) => void; selected: string }) {
  const [search, setSearch] = useState('');
  const results = useWorkspaceData<ProfilePage>(api, enabled && search ? `/time/profiles?search=${encodeURIComponent(search)}&pageSize=10` : null);
  if (!enabled) return null;
  return <div className="inline-form"><label>{L('employee')}<input value={search} onChange={event => setSearch(event.target.value)} placeholder={L('search')} maxLength={100} /></label>
    <select aria-label={L('employee')} value={selected} onChange={event => onPick(event.target.value)}><option value="">{L('all')}</option>{results.data?.items.map(row => <option key={row.employee.id} value={row.employee.id}>{row.employee.employeeNo} · {row.employee.fullName}</option>)}</select></div>;
}

function Marks({ api, L, act, busy, revision, can, locale }: Shared) {
  const [filter, setFilter] = useState({ from: today(-2), to: today(), employeeId: '' });
  const [page, setPage] = useState(1);
  const [target, setTarget] = useState<TimeMark | null>(null);
  const data = useWorkspaceData<{ items: TimeMark[]; page: number; pageSize: number; total: number }>(api, `/time/marks?from=${filter.from}&to=${filter.to}&page=${page}&pageSize=50${filter.employeeId ? `&employeeId=${filter.employeeId}` : ''}`, revision);
  return <>
    <form className="inline-form" onSubmit={event => { const data = formData(event); setFilter({ ...filter, from: text(data.from), to: text(data.to) }); setPage(1); }}>
      <label>{L('from')}<input type="date" name="from" defaultValue={filter.from} required /></label><label>{L('to')}<input type="date" name="to" defaultValue={filter.to} required /></label><button disabled={busy}>{L('search')}</button></form>
    <EmployeePicker api={api} L={L} enabled={can('attendance.manage')} onPick={id => { setFilter(value => ({ ...value, employeeId: id })); setPage(1); }} selected={filter.employeeId} />
    {can('attendance.adjust') && filter.employeeId && <form className="form-grid" aria-label={L('add_mark')} onSubmit={event => { const data = formData(event), form = event.currentTarget; void act(async () => { await api('/time/marks/adjust', 'POST', { employeeId: filter.employeeId, markedAt: isoLocal(text(data.markedAt)), reason: text(data.reason) }); form.reset(); }); }}>
      <h3>{L('add_mark')}</h3><label>{L('mark_time')}<input type="datetime-local" name="markedAt" required /></label><label>{L('reason')}<input name="reason" required maxLength={500} /></label><button className="primary" disabled={busy}>{L('save')}</button></form>}
    {target && <form className="form-grid" aria-label={L('disregard')} onSubmit={event => { const data = formData(event); void act(async () => { await api(`/time/marks/${target.id}/disregard`, 'POST', { reason: text(data.reason) }); setTarget(null); }); }}>
      <h3>{L('disregard')} · {L('nsr')} {target.nsr} · {target.employee.fullName}</h3><label>{L('reason')}<input name="reason" required maxLength={500} /></label><button className="primary" disabled={busy}>{L('save')}</button><button type="button" onClick={() => setTarget(null)}>{L('cancel')}</button></form>}
    {data.error && <p className="notice">{data.error}</p>}
    {data.data && <><div className="table-scroll"><table><thead><tr><th>{L('nsr')}</th><th>{L('employee')}</th><th>{L('marked_at')}</th><th>{L('source')}</th><th>{L('location')}</th><th>{L('warnings')}</th><th>{L('status')}</th><th>{L('actions')}</th></tr></thead>
      <tbody>{data.data.items.map(mark => <tr key={mark.id}><td>{mark.nsr}</td><td>{mark.employee.employeeNo} · {mark.employee.fullName}</td><td>{dateTime(mark.markedAt, locale, mark.timeZone)}</td><td>{L(`src_${mark.source}`)}{mark.reason ? ` — ${mark.reason}` : ''}</td>
        <td>{mark.latitude !== null ? `${mark.latitude.toFixed(5)}, ${mark.longitude?.toFixed(5)}${mark.distanceMeters !== null ? ` (${mark.distanceMeters} m)` : ''}` : L('none')}</td><td>{mark.warnings.map(w => L(`w_${w}`)).join(', ')}</td>
        <td>{mark.status === 'VALID' ? L('active') : `${L('disregarded')}: ${mark.disregardReason ?? ''}`}</td><td>{can('attendance.adjust') && mark.status === 'VALID' && <button disabled={busy} onClick={() => setTarget(mark)}>{L('disregard')}</button>}</td></tr>)}</tbody></table></div>
      {!data.data.items.length && <p className="muted">{L('empty')}</p>}
      <Pager L={L} page={page} total={data.data.total} pageSize={data.data.pageSize} setPage={setPage} /></>}
  </>;
}

function Roster({ api, L, act, busy, revision, can }: Shared) {
  const [range, setRange] = useState({ from: today(), to: today(13) });
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [search, setSearch] = useState('');
  const roster = useWorkspaceData<{ from: string; to: string; items: RosterRow[] }>(api, `/time/roster?from=${range.from}&to=${range.to}`, revision);
  const shifts = useWorkspaceData<ShiftDefinition[]>(api, '/time/shifts', revision);
  const people = useWorkspaceData<ProfilePage>(api, can('attendance.manage') && search ? `/time/profiles?search=${encodeURIComponent(search)}&pageSize=50` : null);
  const days: string[] = [];
  for (let at = new Date(`${range.from}T00:00:00Z`); at <= new Date(`${range.to}T00:00:00Z`) && days.length < 62; at = new Date(at.getTime() + 86_400_000)) days.push(at.toISOString().slice(0, 10));
  const byEmployee = new Map<string, { employee: RosterRow['employee']; days: Map<string, RosterRow> }>();
  for (const row of roster.data?.items ?? []) { const entry = byEmployee.get(row.employeeId) ?? { employee: row.employee, days: new Map() }; entry.days.set(row.workDate, row); byEmployee.set(row.employeeId, entry); }
  const shiftCode = (id: string | null): string => shifts.data?.find(shift => shift.id === id)?.code ?? '';
  const setCell = (employeeId: string, workDate: string, value: string) => act(() => api('/time/roster', 'PUT', { entries: [value.startsWith('WORK:') ? { employeeId, workDate, dayType: 'WORK', shiftId: value.slice(5) } : { employeeId, workDate, dayType: value }] }));
  return <>
    <form className="inline-form" onSubmit={event => { const data = formData(event); setRange({ from: text(data.from), to: text(data.to) }); }}>
      <label>{L('from')}<input type="date" name="from" defaultValue={range.from} required /></label><label>{L('to')}<input type="date" name="to" defaultValue={range.to} required /></label><button disabled={busy}>{L('search')}</button></form>
    {can('attendance.manage') && <form className="form-grid" aria-label={L('generate')} onSubmit={event => {
      const data = formData(event), employeeIds = Object.keys(selected);
      void act(async () => {
        const result = await api<{ written: number; skippedManual: number }>('/time/roster/generate', 'POST', { employeeIds, from: text(data.from), to: text(data.to), pattern: text(data.pattern), shiftId: text(data.shiftId), restWeekday: Number(text(data.restWeekday) || 0), overwriteManual: data.overwriteManual === 'on' });
        setSelected({}); return L('generated', { written: result.written, skipped: result.skippedManual });
      });
    }}>
      <h3>{L('generate')}</h3>
      <label>{L('employee')}<input value={search} onChange={event => setSearch(event.target.value)} placeholder={L('search')} /></label>
      <div>{people.data?.items.map(row => <label key={row.employee.id}><input type="checkbox" checked={!!selected[row.employee.id]} onChange={event => setSelected(value => { const next = { ...value }; if (event.target.checked) next[row.employee.id] = row.employee.fullName; else delete next[row.employee.id]; return next; })} /> {row.employee.employeeNo} · {row.employee.fullName}</label>)}</div>
      <p>{L('employees_selected', { count: Object.keys(selected).length })}</p>
      <label>{L('pattern')}<select name="pattern" defaultValue="6x1"><option value="6x1">6x1</option><option value="5x2">5x2</option><option value="12x36">12x36</option></select></label>
      <label>{L('shift')}<select name="shiftId" required>{shifts.data?.filter(shift => shift.active).map(shift => <option key={shift.id} value={shift.id}>{shift.code} · {shift.startTime}–{shift.endTime}</option>)}</select></label>
      <label>{L('rest_weekday')}<select name="restWeekday" defaultValue="0">{[0, 1, 2, 3, 4, 5, 6].map(day => <option key={day} value={day}>{new Intl.DateTimeFormat(undefined, { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 10, 1 + day)))}</option>)}</select></label>
      <label>{L('from')}<input type="date" name="from" defaultValue={range.from} required /></label><label>{L('to')}<input type="date" name="to" defaultValue={range.to} required /></label>
      <label><input type="checkbox" name="overwriteManual" /> {L('overwrite_manual')}</label>
      <button className="primary" disabled={busy || !Object.keys(selected).length}>{L('generate')}</button>
    </form>}
    {roster.error && <p className="notice">{roster.error}</p>}
    <div className="table-scroll"><table><thead><tr><th>{L('employee')}</th>{days.map(day => <th key={day}>{day.slice(5)}</th>)}</tr></thead><tbody>
      {[...byEmployee.values()].map(entry => <tr key={entry.employee.id}><td>{entry.employee.employeeNo} · {entry.employee.fullName}</td>{days.map(day => {
        const cell = entry.days.get(day), value = cell ? (cell.dayType === 'WORK' ? `WORK:${cell.shiftId}` : cell.dayType) : '';
        return <td key={day}>{can('attendance.manage') ? <select aria-label={`${entry.employee.fullName} ${day}`} value={value} disabled={busy} onChange={event => void setCell(entry.employee.id, day, event.target.value)}>
          <option value="" disabled>—</option>{shifts.data?.filter(shift => shift.active).map(shift => <option key={shift.id} value={`WORK:${shift.id}`}>{shift.code}</option>)}{['REST', 'DSR', 'HOLIDAY', 'COMPENSATION'].map(kind => <option key={kind} value={kind}>{L(`day_${kind}`)}</option>)}</select> : cell ? (cell.dayType === 'WORK' ? shiftCode(cell.shiftId) : L(`day_${cell.dayType}`)) : ''}</td>;
      })}</tr>)}</tbody></table></div>
    {!byEmployee.size && <p className="muted">{L('empty')}</p>}
  </>;
}

function Shifts({ api, L, act, busy, revision, editable }: Shared & { editable: boolean }) {
  const [editing, setEditing] = useState<ShiftDefinition | null>(null);
  const list = useWorkspaceData<ShiftDefinition[]>(api, '/time/shifts', revision);
  return <>
    {editable && <form className="form-grid" key={editing?.id ?? 'new'} onSubmit={event => { const data = formData(event); void act(async () => { await api(editing ? `/time/shifts/${editing.id}` : '/time/shifts', editing ? 'PATCH' : 'POST', { code: text(data.code), name: text(data.name), startTime: text(data.startTime), endTime: text(data.endTime), breakMinutes: Number(text(data.breakMinutes)), breakStartTime: text(data.breakStartTime), active: data.active === 'on', ...(editing ? { expectedVersion: editing.version } : {}) }); setEditing(null); }); }}>
      <h3>{editing ? L('edit') : L('create')}</h3><label>{L('code')}<input name="code" required maxLength={40} defaultValue={editing?.code} /></label><label>{L('name')}<input name="name" required maxLength={120} defaultValue={editing?.name} /></label>
      <label>{L('start')}<input type="time" name="startTime" required defaultValue={editing?.startTime ?? '08:00'} /></label><label>{L('end')}<input type="time" name="endTime" required defaultValue={editing?.endTime ?? '17:00'} /></label>
      <label>{L('break_minutes')}<input type="number" name="breakMinutes" min={0} max={240} required defaultValue={editing?.breakMinutes ?? 60} /></label><label>{L('break_start')}<input type="time" name="breakStartTime" defaultValue={editing?.breakStartTime ?? ''} /></label><label><input type="checkbox" name="active" defaultChecked={editing?.active ?? true} /> {L('active')}</label>
      <button className="primary" disabled={busy}>{L('save')}</button>{editing && <button type="button" onClick={() => setEditing(null)}>{L('cancel')}</button>}</form>}
    {list.error && <p className="notice">{list.error}</p>}
    <div className="table-scroll"><table><thead><tr><th>{L('code')}</th><th>{L('name')}</th><th>{L('start')}</th><th>{L('end')}</th><th>{L('break_minutes')}</th><th>{L('break_start')}</th><th>{L('active')}</th><th>{L('actions')}</th></tr></thead>
      <tbody>{list.data?.map(shift => <tr key={shift.id}><td>{shift.code}</td><td>{shift.name}</td><td>{shift.startTime}</td><td>{shift.endTime}</td><td>{shift.breakMinutes}</td><td>{shift.breakStartTime ?? L('none')}</td><td>{shift.active ? L('yes') : L('no')}</td><td>{editable && <button onClick={() => setEditing(shift)}>{L('edit')}</button>}</td></tr>)}</tbody></table></div>
  </>;
}

function Sites({ api, L, act, busy, revision, editable }: Shared & { editable: boolean }) {
  const [editing, setEditing] = useState<AttendanceSite | null>(null);
  const list = useWorkspaceData<AttendanceSite[]>(api, '/time/sites', revision);
  return <>
    {editable && <form className="form-grid" key={editing?.id ?? 'new'} onSubmit={event => { const data = formData(event); void act(async () => { await api(editing ? `/time/sites/${editing.id}` : '/time/sites', editing ? 'PATCH' : 'POST', { code: text(data.code), name: text(data.name), latitude: Number(text(data.latitude)), longitude: Number(text(data.longitude)), radiusMeters: Number(text(data.radiusMeters)), timeZone: text(data.timeZone), stateCode: text(data.stateCode).toUpperCase(), cityCode: text(data.cityCode), active: data.active === 'on', ...(editing ? { expectedVersion: editing.version } : {}) }); setEditing(null); }); }}>
      <h3>{editing ? L('edit') : L('create')}</h3><label>{L('code')}<input name="code" required maxLength={40} defaultValue={editing?.code} /></label><label>{L('name')}<input name="name" required maxLength={120} defaultValue={editing?.name} /></label>
      <label>{L('latitude')}<input name="latitude" type="number" step="0.000001" min={-90} max={90} required defaultValue={editing?.latitude} /></label><label>{L('longitude')}<input name="longitude" type="number" step="0.000001" min={-180} max={180} required defaultValue={editing?.longitude} /></label>
      <label>{L('radius')}<input name="radiusMeters" type="number" min={10} max={5000} required defaultValue={editing?.radiusMeters ?? 150} /></label><label>{L('time_zone')}<select name="timeZone" defaultValue={editing?.timeZone ?? 'America/Sao_Paulo'}>{['America/Sao_Paulo', 'America/Manaus', 'America/Cuiaba', 'America/Belem', 'America/Fortaleza', 'America/Recife', 'America/Bahia', 'America/Porto_Velho', 'America/Rio_Branco', 'America/Noronha', 'America/Boa_Vista', 'America/Campo_Grande', 'America/Araguaina', 'America/Maceio', 'America/Santarem'].map(zone => <option key={zone}>{zone}</option>)}</select></label>
      <label>{L('state')}<input name="stateCode" maxLength={2} pattern="[A-Za-z]{2}" defaultValue={editing?.stateCode} /></label><label>{L('city')}<input name="cityCode" maxLength={7} pattern="\d{7}" defaultValue={editing?.cityCode} /></label><label><input type="checkbox" name="active" defaultChecked={editing?.active ?? true} /> {L('active')}</label>
      <button className="primary" disabled={busy}>{L('save')}</button>{editing && <button type="button" onClick={() => setEditing(null)}>{L('cancel')}</button>}</form>}
    {list.error && <p className="notice">{list.error}</p>}
    <div className="table-scroll"><table><thead><tr><th>{L('code')}</th><th>{L('name')}</th><th>{L('latitude')}, {L('longitude')}</th><th>{L('radius')}</th><th>{L('time_zone')}</th><th>{L('state')}/{L('city')}</th><th>{L('active')}</th><th>{L('actions')}</th></tr></thead>
      <tbody>{list.data?.map(site => <tr key={site.id}><td>{site.code}</td><td>{site.name}</td><td>{site.latitude}, {site.longitude}</td><td>{site.radiusMeters}</td><td>{site.timeZone}</td><td>{site.stateCode}/{site.cityCode}</td><td>{site.active ? L('yes') : L('no')}</td><td>{editable && <button onClick={() => setEditing(site)}>{L('edit')}</button>}</td></tr>)}</tbody></table></div>
  </>;
}

function BulkAssign({ api, L, act, busy, revision, clocks, shifts, ruleCodes }: Shared & { clocks: TimeClockRow[]; shifts: ShiftDefinition[]; ruleCodes: string[] }) {
  const units = useWorkspaceData<OrgUnitOption[]>(api, '/org-units', revision);
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const form = event.currentTarget, field = (name: string): string => (form.elements.namedItem(name) as HTMLSelectElement | null)?.value ?? '';
    const orgUnitIds = [...(form.elements.namedItem('orgUnitIds') as HTMLSelectElement).selectedOptions].map(option => option.value);
    const body = { orgUnitIds, includeDescendants: (form.elements.namedItem('includeDescendants') as HTMLInputElement).checked, ...(field('timeClockId') ? { timeClockId: field('timeClockId') } : {}), ...(field('ruleSetCode') ? { ruleSetCode: field('ruleSetCode') } : {}), ...(field('defaultShiftId') ? { defaultShiftId: field('defaultShiftId') } : {}), ...(field('workPattern') ? { workPattern: field('workPattern') } : {}) };
    if (!orgUnitIds.length) return;
    void act(async () => { const result = await api<{ employees: number; orgUnits: number; updated: number; created: number }>('/time/profiles/assign', 'POST', body); return L('assigned_profiles', { employees: result.employees, units: result.orgUnits, updated: result.updated, created: result.created }); });
  };
  return <details className="budget-card"><summary>{L('bulk_assign')}</summary><form className="form-grid" onSubmit={submit}>
    <label>{L('org_units')}<select name="orgUnitIds" multiple size={6} required>{units.data?.map(unit => <option key={unit.id} value={unit.id}>{unit.code} · {unit.name}</option>)}</select></label>
    <label><input type="checkbox" name="includeDescendants" defaultChecked /> {L('include_children')}</label>
    <label>REP-P<select name="timeClockId" defaultValue=""><option value="">{L('keep')}</option>{clocks.filter(clock => clock.active).map(clock => <option key={clock.id} value={clock.id}>{clock.code} · {clock.name}</option>)}</select></label>
    <label>{L('rule_set')}<select name="ruleSetCode" defaultValue=""><option value="">{L('keep')}</option>{ruleCodes.map(code => <option key={code} value={code}>{code}</option>)}</select></label>
    <label>{L('default_shift')}<select name="defaultShiftId" defaultValue=""><option value="">{L('keep')}</option>{shifts.filter(shift => shift.active).map(shift => <option key={shift.id} value={shift.id}>{shift.code} · {shift.startTime}–{shift.endTime}</option>)}</select></label>
    <label>{L('pattern')}<select name="workPattern" defaultValue=""><option value="">{L('keep')}</option>{['6x1', '5x2', '12x36', 'ROSTER'].map(value => <option key={value}>{value}</option>)}</select></label>
    <button className="primary" disabled={busy}>{L('assign_apply')}</button></form></details>;
}

function Profiles({ api, L, act, busy, revision, can, locale, editable }: Shared & { editable: boolean }) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<ProfileRow | null>(null);
  const list = useWorkspaceData<ProfilePage>(api, `/time/profiles?page=${page}&pageSize=20${search ? `&search=${encodeURIComponent(search)}` : ''}`, revision);
  const sites = useWorkspaceData<AttendanceSite[]>(api, '/time/sites', revision);
  const shifts = useWorkspaceData<ShiftDefinition[]>(api, '/time/shifts', revision);
  const clocks = useWorkspaceData<TimeClockRow[]>(api, '/time/clocks', revision);
  const rules = useWorkspaceData<AttendanceRuleSetList>(api, '/time/rules', revision);
  const ruleCodes = [...new Set(['BR-CLT', ...(rules.data?.items ?? []).map(row => row.code)])];
  const p = editing?.profile;
  return <>
    {editable && <BulkAssign api={api} L={L} act={act} busy={busy} revision={revision} can={can} locale={locale} clocks={clocks.data ?? []} shifts={shifts.data ?? []} ruleCodes={ruleCodes} />}
    <form className="inline-form" onSubmit={event => { const data = formData(event); setSearch(text(data.search)); setPage(1); }}><label>{L('employee')}<input name="search" defaultValue={search} maxLength={100} /></label><button disabled={busy}>{L('search')}</button></form>
    {editing && <form className="form-grid" key={editing.employee.id} onSubmit={event => {
      const data = formData(event);
      void act(async () => {
        await api(`/time/profiles/${editing.employee.id}`, 'PUT', { ...(optionalText(data.documentNumber) ? { documentNumber: text(data.documentNumber).replace(/\D/g, '') } : {}), siteId: optionalText(data.siteId) ?? null, defaultShiftId: optionalText(data.defaultShiftId) ?? null, timeClockId: optionalText(data.timeClockId) ?? null, ruleSetCode: text(data.ruleSetCode) || 'BR-CLT', workPattern: text(data.workPattern), geofenceMode: text(data.geofenceMode), fieldWork: data.fieldWork === 'on', allowOffline: data.allowOffline === 'on', motorcycleCourier: data.motorcycleCourier === 'on', timeBankMode: text(data.timeBankMode), timeBankAgreementRef: text(data.timeBankAgreementRef), ...(p ? { expectedVersion: p.version } : {}) });
        setEditing(null);
      });
    }}>
      <h3>{editing.employee.employeeNo} · {editing.employee.fullName}</h3>
      <label>{L('document')}<input name="documentNumber" inputMode="numeric" placeholder={p?.hasDocument ? String(p.documentNumber) : '000.000.000-00'} maxLength={14} /></label>
      <label>{L('site')}<select name="siteId" defaultValue={p?.siteId ?? ''}><option value="">{L('none')}</option>{sites.data?.map(site => <option key={site.id} value={site.id}>{site.code} · {site.name}</option>)}</select></label>
      <label>{L('default_shift')}<select name="defaultShiftId" defaultValue={p?.defaultShiftId ?? ''}><option value="">{L('none')}</option>{shifts.data?.map(shift => <option key={shift.id} value={shift.id}>{shift.code} · {shift.startTime}–{shift.endTime}</option>)}</select></label>
      <label>REP-P<select name="timeClockId" defaultValue={p?.timeClockId ?? ''}><option value="">{L('none')}</option>{clocks.data?.map(clock => <option key={clock.id} value={clock.id}>{clock.code} · {clock.name}</option>)}</select></label>
      <label>{L('rule_set')}<select name="ruleSetCode" defaultValue={String(p?.ruleSetCode ?? 'BR-CLT')}>{[...new Set([...ruleCodes, String(p?.ruleSetCode ?? 'BR-CLT')])].map(code => <option key={code} value={code}>{code}</option>)}</select></label>
      <label>{L('pattern')}<select name="workPattern" defaultValue={p?.workPattern ?? '6x1'}>{['6x1', '5x2', '12x36', 'ROSTER'].map(value => <option key={value}>{value}</option>)}</select></label>
      <label>{L('geofence')}<select name="geofenceMode" defaultValue={p?.geofenceMode ?? 'WARN'}><option value="WARN">WARN</option><option value="OFF">OFF</option></select></label>
      <label>{L('bank_mode')}<select name="timeBankMode" defaultValue={p?.timeBankMode ?? 'NONE'}>{BANK_MODES.map(mode => <option key={mode} value={mode}>{L(`bank_${mode}`)}</option>)}</select></label>
      <label>{L('agreement_ref')}<input name="timeBankAgreementRef" maxLength={120} defaultValue={p?.timeBankAgreementRef ?? ''} /></label>
      <label><input type="checkbox" name="fieldWork" defaultChecked={p?.fieldWork ?? false} /> {L('field_work')}</label><label><input type="checkbox" name="allowOffline" defaultChecked={p?.allowOffline ?? true} /> {L('offline_allowed')}</label><label><input type="checkbox" name="motorcycleCourier" defaultChecked={p?.motorcycleCourier ?? false} /> {L('motorcycle')}</label>
      <button className="primary" disabled={busy}>{L('save')}</button><button type="button" onClick={() => setEditing(null)}>{L('cancel')}</button></form>}
    {list.error && <p className="notice">{list.error}</p>}
    {list.data && <><div className="table-scroll"><table><thead><tr><th>{L('employee')}</th><th>{L('document')}</th><th>{L('site')}</th><th>{L('default_shift')}</th><th>{L('pattern')}</th><th>{L('rule_set')}</th><th>{L('geofence')}</th><th>{L('bank_mode')}</th><th>{L('actions')}</th></tr></thead>
      <tbody>{list.data.items.map(row => <tr key={row.employee.id}><td>{row.employee.employeeNo} · {row.employee.fullName}</td><td>{row.profile?.documentNumber ?? L('none')}</td><td>{sites.data?.find(site => site.id === row.profile?.siteId)?.code ?? L('none')}</td><td>{shifts.data?.find(shift => shift.id === row.profile?.defaultShiftId)?.code ?? L('none')}</td><td>{row.profile?.workPattern ?? '6x1'}</td><td>{String(row.profile?.ruleSetCode ?? 'BR-CLT')}</td><td>{row.profile?.geofenceMode ?? 'WARN'}</td><td>{L(`bank_${row.profile?.timeBankMode ?? 'NONE'}`)}</td><td><button onClick={() => setEditing(row)}>{L('edit')}</button>{editable && row.profile?.hasKioskPin && <button disabled={busy} onClick={() => void act(() => api(`/time/profiles/${row.employee.id}/kiosk-pin`, 'DELETE'), L('pin_reset_done'))}>{L('reset_pin')}</button>}</td></tr>)}</tbody></table></div>
      <Pager L={L} page={page} total={list.data.total} pageSize={list.data.pageSize} setPage={setPage} /></>}
  </>;
}

function Periods({ api, L, act, busy, revision, can }: Shared) {
  const list = useWorkspaceData<AttendancePeriod[]>(api, '/time/periods', revision);
  const [summary, setSummary] = useState<{ period: AttendancePeriod; items: SummaryItem[] } | null>(null);
  const transition = (period: AttendancePeriod, action: 'review' | 'close' | 'reopen'): Promise<void> => {
    const reason = action === 'reopen' ? window.prompt(L('reason'))?.trim() : undefined;
    if (action === 'reopen' && !reason) return Promise.resolve();
    return act(() => api(`/time/periods/${period.id}/${action}`, 'POST', { expectedVersion: period.version, ...(reason ? { reason } : {}) }));
  };
  return <>
    {can('attendance.close_period') && <form className="inline-form" onSubmit={event => { const data = formData(event); void act(() => api('/time/periods', 'POST', { code: text(data.code), startDate: text(data.startDate), endDate: text(data.endDate) })); }}>
      <label>{L('period_code')}<input name="code" required maxLength={40} placeholder="2026-12" /></label><label>{L('start_date')}<input type="date" name="startDate" required /></label><label>{L('end_date')}<input type="date" name="endDate" required /></label><button className="primary" disabled={busy}>{L('create')}</button></form>}
    {list.error && <p className="notice">{list.error}</p>}
    <div className="table-scroll"><table><thead><tr><th>{L('period_code')}</th><th>{L('start_date')}</th><th>{L('end_date')}</th><th>{L('status')}</th><th>{L('actions')}</th></tr></thead>
      <tbody>{list.data?.map(period => <tr key={period.id}><td>{period.code}</td><td>{period.startDate}</td><td>{period.endDate}</td><td>{L(`period_${period.status}`)}</td><td>
        {can('attendance.close_period') && period.status === 'OPEN' && <button disabled={busy} onClick={() => void transition(period, 'review')}>{L('review')}</button>}
        {can('attendance.close_period') && (period.status === 'OPEN' || period.status === 'REVIEW') && <button disabled={busy} onClick={() => void transition(period, 'close')}>{L('close')}</button>}
        {can('attendance.close_period') && (period.status === 'REVIEW' || period.status === 'CLOSED') && <button disabled={busy} onClick={() => void transition(period, 'reopen')}>{L('reopen')}</button>}
        {can('attendance.export') && <button disabled={busy} onClick={() => void act(async () => setSummary(await api(`/time/periods/${period.id}/summary`)))}>{L('summary')}</button>}
        {can('attendance.export') && period.status === 'CLOSED' && <button className="primary" disabled={busy} onClick={() => void act(async () => setSummary(await api(`/time/periods/${period.id}/export`, 'POST')))}>{L('export')}</button>}
      </td></tr>)}</tbody></table></div>
    {summary && <><h3>{L('summary')} · {summary.period.code}</h3><div className="table-scroll"><table><thead><tr><th>{L('employee')}</th><th>{L('worked')}</th><th>{L('overtime')}</th><th>{L('night')}</th><th>{L('rest_work')}</th><th>{L('absence')}</th><th>{L('late')}</th><th>{L('interjornada')}</th><th>{L('suppressed_break')}</th><th>{L('absent_days')}</th><th>{L('dsr_loss')}</th><th>{L('missing_days')}</th><th>{L('rule_set')}</th><th>{L('pay_overtime')}</th><th>{L('pay_overtime_tier2')}</th><th>{L('pay_rest_day')}</th><th>{L('banked')}</th><th>{L('bank_debited')}</th><th>{L('bank_payout')}</th><th>{L('unpaid_shortfall')}</th><th>{L('balance')}</th><th>{L('unauthorized_days')}</th></tr></thead>
      <tbody>{summary.items.map(item => <tr key={item.employee.id}><td>{item.employee.employeeNo} · {item.employee.fullName}</td><td>{formatMinutes(item.workedMinutes)}</td><td>{formatMinutes(item.overtimeMinutes)}</td><td>{formatMinutes(item.nightReducedMinutes)}</td><td>{formatMinutes(item.restDayWorkMinutes)}</td><td>{formatMinutes(item.absenceMinutes)}</td><td>{formatMinutes(item.lateMinutes)}</td><td>{formatMinutes(item.interjornadaDeficitMinutes)}</td><td>{formatMinutes(item.suppressedBreakMinutes)}</td><td>{item.absentDays}</td><td>{item.dsrLossWeeks}</td><td>{item.missingMarkDays}</td>
        <td>{item.ruleSetCode}</td><td>{formatMinutes(item.payOvertimeMinutes)}</td><td>{formatMinutes(item.payOvertimeTier2Minutes)}</td><td>{formatMinutes(item.payRestDayMinutes)}</td><td>{item.timeBankMode === 'NONE' ? L('none') : formatMinutes(item.bankedMinutes)}</td><td>{item.timeBankMode === 'NONE' ? L('none') : formatMinutes(item.bankDebitedMinutes)}</td><td>{item.timeBankMode === 'NONE' ? L('none') : formatMinutes(item.bankPayoutMinutes)}</td><td>{formatMinutes(item.unpaidShortfallMinutes)}</td><td>{item.timeBankMode === 'NONE' ? L('none') : formatMinutes(item.bankBalanceMinutes)}</td><td>{item.unauthorizedOvertimeDays}</td></tr>)}</tbody></table></div></>}
  </>;
}

function Holidays({ api, L, act, busy, revision, editable }: Shared & { editable: boolean }) {
  const [year, setYear] = useState(new Date().getFullYear());
  const list = useWorkspaceData<Holiday[]>(api, `/time/holidays?year=${year}`, revision);
  return <>
    <div className="inline-form"><label>{L('year')}<input type="number" min={2000} max={2100} value={year} onChange={event => setYear(Number(event.target.value))} /></label>
      {editable && <button className="primary" disabled={busy} onClick={() => void act(() => api('/time/holidays/seed-br', 'POST', { year }))}>{L('seed_holidays')}</button>}</div>
    {editable && <form className="inline-form" onSubmit={event => { const data = formData(event), form = event.currentTarget; void act(async () => { await api('/time/holidays', 'POST', { date: text(data.date), name: text(data.name), stateCode: text(data.stateCode).toUpperCase(), cityCode: text(data.cityCode), optional: data.optional === 'on' }); form.reset(); }); }}>
      <label>{L('date')}<input type="date" name="date" required /></label><label>{L('name')}<input name="name" required maxLength={120} /></label><label>{L('state')}<input name="stateCode" maxLength={2} pattern="[A-Za-z]{2}" /></label><label>{L('city')}<input name="cityCode" maxLength={7} pattern="\d{7}" /></label><label><input type="checkbox" name="optional" /> {L('optional')}</label><button disabled={busy}>{L('create')}</button></form>}
    {list.error && <p className="notice">{list.error}</p>}
    <div className="table-scroll"><table><thead><tr><th>{L('date')}</th><th>{L('name')}</th><th>{L('level')}</th><th>{L('optional')}</th><th>{L('actions')}</th></tr></thead>
      <tbody>{list.data?.map(row => <tr key={row.id}><td>{row.date}</td><td>{row.name}</td><td>{row.cityCode ? `${row.stateCode}/${row.cityCode}` : row.stateCode || L('national')}</td><td>{row.optional ? L('yes') : L('no')}</td><td>{editable && <button disabled={busy} onClick={() => void act(() => api(`/time/holidays/${row.id}`, 'DELETE'))}>{L('remove')}</button>}</td></tr>)}</tbody></table></div>
  </>;
}

const premiumText = (L: Label, params: Record<string, unknown>): string => {
  const value = (key: string): unknown => params[key];
  return `${L('p_overtime')} ${String(value('overtimePremiumPercent') ?? 50)}% · ${Number(value('overtimeTier2AfterMinutes') ?? 0) > 0 ? `${L('p_tier2')} ${String(value('overtimeTier2PremiumPercent'))}% > ${formatMinutes(Number(value('overtimeTier2AfterMinutes')))} · ` : ''}${L('p_rest')} ${String(value('restDayPremiumPercent') ?? 100)}% · ${L('p_night')} ${String(value('nightPremiumPercent') ?? 20)}%`;
};

/** CLT defaults and one rule set per collective agreement (CCT/ACT), effective-dated. */
function Rules({ api, L, act, busy, revision, editable }: Shared & { editable: boolean }) {
  const data = useWorkspaceData<AttendanceRuleSetList>(api, '/time/rules', revision);
  const [base, setBase] = useState<AttendanceRuleSet | null>(null);
  const expired = (data.data?.items ?? []).filter(row => row.expired && row.employees > 0);
  return <>
    {data.error && <p className="notice">{data.error}</p>}
    {!!data.data?.unconfigured?.length && <p role="alert" className="notice">{L('unconfigured_rules', { list: data.data.unconfigured.map(row => `${row.code} (${row.employees})`).join(', ') })}</p>}
    {expired.length > 0 && <p role="alert" className="notice">{L('expired_rules', { list: expired.map(row => `${row.code} (${row.validUntil ?? ''})`).join(', ') })}</p>}
    {data.data && editable && <form className="form-grid" key={base?.id ?? 'new'} onSubmit={event => { const form = formData(event); void act(async () => { let params: Record<string, unknown>; try { params = JSON.parse(text(form.params)) as Record<string, unknown>; } catch { throw Error('JSON'); } await api('/time/rules', 'PUT', { code: text(form.code), effectiveFrom: text(form.effectiveFrom), legalReview: text(form.legalReview), name: text(form.name), unionName: text(form.unionName), agreementRef: text(form.agreementRef), ...(optionalText(form.validUntil) ? { validUntil: text(form.validUntil) } : {}), params }); setBase(null); }); }}>
      <label>{L('rules_code')}<input name="code" required defaultValue={base?.code ?? 'BR-CLT'} maxLength={40} pattern="[A-Za-z0-9_\-]{1,40}" /></label><label>{L('effective_from')}<input type="date" name="effectiveFrom" required defaultValue={base?.effectiveFrom ?? today()} /></label>
      <label>{L('rule_name')}<input name="name" maxLength={150} defaultValue={base?.name ?? ''} /></label><label>{L('union')}<input name="unionName" maxLength={150} defaultValue={base?.unionName ?? ''} /></label>
      <label>{L('cct_ref')}<input name="agreementRef" maxLength={60} placeholder="SP001234/2026" defaultValue={base?.agreementRef ?? ''} /></label><label>{L('valid_until')}<input type="date" name="validUntil" defaultValue={base?.validUntil ?? ''} /></label>
      <label>{L('legal_review')}<select name="legalReview" defaultValue={base?.legalReview ?? 'PENDING_COUNSEL'}><option value="PENDING_COUNSEL">{L('PENDING_COUNSEL')}</option><option value="CONFIRMED">{L('CONFIRMED')}</option></select></label>
      <label>{L('params')}<textarea name="params" rows={14} defaultValue={JSON.stringify({ ...data.data.defaults, ...(base?.params ?? data.data.items[0]?.params ?? {}) }, null, 2)} /></label><button className="primary" disabled={busy}>{L('save')}</button>{base && <button type="button" onClick={() => setBase(null)}>{L('cancel')}</button>}</form>}
    <div className="table-scroll"><table><thead><tr><th>{L('rules_code')}</th><th>{L('rule_name')}</th><th>{L('effective_from')}</th><th>{L('valid_until')}</th><th>{L('cct_ref')}</th><th>{L('premiums')}</th><th>{L('employees_count')}</th><th>{L('legal_review')}</th><th>{L('actions')}</th></tr></thead>
      <tbody>{data.data?.items.map(row => <tr key={row.id}><td>{row.code}{row.current ? ` · ${L('current')}` : ''}</td><td>{row.name ?? ''}{row.unionName ? ` (${row.unionName})` : ''}</td><td>{row.effectiveFrom}</td><td>{row.validUntil ?? '—'}{row.expired ? ` ⚠ ${L('expired')}` : ''}</td><td>{row.agreementRef ?? '—'}</td><td>{premiumText(L, row.params)}</td><td>{row.current ? row.employees : ''}</td><td>{L(row.legalReview)}</td><td>{editable && <button disabled={busy} onClick={() => setBase(row)}>{L('edit')}</button>}</td></tr>)}
        {data.data && <tr><td>{L('defaults')}</td><td>CLT</td><td>—</td><td>—</td><td>—</td><td>{premiumText(L, data.data.defaults)}</td><td></td><td>{L('PENDING_COUNSEL')}</td><td></td></tr>}</tbody></table></div>
  </>;
}

function Clocks({ api, file, L, act, busy, revision, can, editable }: Shared & { file: FileFetcher; editable: boolean }) {
  const [editing, setEditing] = useState<TimeClockRow | null>(null);
  const list = useWorkspaceData<TimeClockRow[]>(api, '/time/clocks', revision);
  const units = useWorkspaceData<OrgUnitOption[]>(api, editable ? '/org-units' : null, revision);
  const [assigning, setAssigning] = useState<TimeClockRow | null>(null);
  const assign = (event: FormEvent<HTMLFormElement>, clock: TimeClockRow): void => {
    event.preventDefault();
    const form = event.currentTarget, select = form.elements.namedItem('orgUnitIds') as HTMLSelectElement;
    const orgUnitIds = [...select.selectedOptions].map(option => option.value), includeDescendants = (form.elements.namedItem('includeDescendants') as HTMLInputElement).checked;
    if (!orgUnitIds.length) return;
    void act(async () => { const result = await api<{ employees: number; clockCode: string }>('/time/clocks/assign', 'POST', { timeClockId: clock.id, orgUnitIds, includeDescendants }); setAssigning(null); return L('assigned', { employees: result.employees, clock: result.clockCode }); });
  };
  const save = (blob: Blob, name: string): void => {
    const url = URL.createObjectURL(blob), link = document.createElement('a');
    link.href = url; link.download = name; link.click(); URL.revokeObjectURL(url);
  };
  const download = (clock: TimeClockRow, from: string, to: string) => act(async () => {
    save(await file(`/time/afd?from=${from}&to=${to}&timeClockId=${clock.id}`), `AFD${clock.employerDocument ?? clock.code}REP_P_${from.replace(/-/g, '')}_${to.replace(/-/g, '')}.txt`);
  });
  const downloadAej = (employer: string, from: string, to: string) => act(async () => {
    const query = `from=${from}&to=${to}&employerDocument=${encodeURIComponent(employer)}`;
    const preview = await api<{ filename: string; warnings: string[]; records: Record<string, number> }>(`/time/aej/preview?${query}`);
    save(await file(`/time/aej?${query}`), preview.filename);
    const total = Object.values(preview.records).reduce((sum, count) => sum + count, 0);
    return `${L('aej_ready', { records: total })}${preview.warnings.length ? ` ${L('attention')}: ${preview.warnings.map(code => L(`aej_w_${code}`)).join('; ')}` : ''}`;
  });
  const period = (button: HTMLButtonElement): { from: string; to: string } => {
    const form = button.form!, value = (name: string): string => (form.elements.namedItem(name) as HTMLInputElement).value;
    return { from: value('from'), to: value('to') };
  };
  return <>
    {editable && <ClockImport api={api} L={L} act={act} busy={busy} revision={revision} can={can} locale="" />}
    {editable && <form className="form-grid" key={editing?.id ?? 'new'} onSubmit={event => { const data = formData(event); void act(async () => { await api(editing ? `/time/clocks/${editing.id}` : '/time/clocks', editing ? 'PATCH' : 'POST', { code: text(data.code), name: text(data.name), timeZone: text(data.timeZone), employerDocument: optionalText(data.employerDocument)?.replace(/[.\/\-\s]/g, '').toUpperCase(), employerName: optionalText(data.employerName), inpiRegistration: optionalText(data.inpiRegistration), active: data.active === 'on', ...(editing ? { expectedVersion: editing.version } : {}) }); setEditing(null); }); }}>
      <h3>{editing ? L('edit') : L('create')}</h3><label>{L('code')}<input name="code" required maxLength={40} defaultValue={editing?.code} /></label><label>{L('name')}<input name="name" required maxLength={120} defaultValue={editing?.name} /></label>
      <label>{L('time_zone')}<input name="timeZone" required defaultValue={editing?.timeZone ?? 'America/Sao_Paulo'} /></label><label>{L('employer_document')}<input name="employerDocument" inputMode="numeric" defaultValue={editing?.employerDocument ?? ''} /></label>
      <label>{L('employer')}<input name="employerName" maxLength={150} defaultValue={editing?.employerName ?? ''} /></label><label>{L('inpi')}<input name="inpiRegistration" maxLength={17} defaultValue={editing?.inpiRegistration ?? ''} /></label><label><input type="checkbox" name="active" defaultChecked={editing?.active ?? true} /> {L('active')}</label>
      <button className="primary" disabled={busy}>{L('save')}</button>{editing && <button type="button" onClick={() => setEditing(null)}>{L('cancel')}</button>}</form>}
    {editable && <Kiosks api={api} L={L} act={act} busy={busy} revision={revision} can={can} locale="" clocks={list.data ?? []} />}
    {can('attendance.export') && <p className="muted">{L('afd_note')} {L('aej_note')}</p>}
    {list.error && <p className="notice">{list.error}</p>}
    <div className="table-scroll"><table><thead><tr><th>{L('code')}</th><th>{L('name')}</th><th>{L('employer')}</th><th>{L('inpi')}</th><th>{L('last_nsr')}</th><th>{L('actions')}</th></tr></thead>
      <tbody>{list.data?.map(clock => <tr key={clock.id}><td>{clock.code}</td><td>{clock.name}</td><td>{clock.employerName ?? ''} {clock.employerDocument ?? ''}</td><td>{clock.inpiRegistration ?? L('none')}</td><td>{clock.lastNsr}</td><td>
        {editable && <button onClick={() => setEditing(clock)}>{L('edit')}</button>}
        {editable && clock.active && <button onClick={() => setAssigning(assigning?.id === clock.id ? null : clock)}>{L('assign_clock')}</button>}
        {assigning?.id === clock.id && <form className="inline-form" onSubmit={event => assign(event, clock)}>
          <label>{L('org_units')}<select name="orgUnitIds" multiple size={6} required>{units.data?.map(unit => <option key={unit.id} value={unit.id}>{unit.code} · {unit.name}</option>)}</select></label>
          <label><input type="checkbox" name="includeDescendants" defaultChecked /> {L('include_children')}</label><button className="primary" disabled={busy}>{L('save')}</button></form>}
        {can('attendance.export') && <form className="inline-form" onSubmit={event => { const data = formData(event); void download(clock, text(data.from), text(data.to)); }}><input type="date" name="from" aria-label={L('from')} required defaultValue={today(-30)} /><input type="date" name="to" aria-label={L('to')} required defaultValue={today()} /><button disabled={busy}>{L('download_afd')}</button>{clock.employerDocument && <button type="button" disabled={busy} onClick={event => { const range = period(event.currentTarget); if (range.from && range.to) void downloadAej(clock.employerDocument!, range.from, range.to); }}>{L('download_aej')}</button>}</form>}
      </td></tr>)}</tbody></table></div>
  </>;
}

/** Hub tablets: each gets a device token shown once; marks land on its REP-P with the tablet's site as the fence. */
function Kiosks({ api, L, act, busy, revision, clocks }: Shared & { clocks: TimeClockRow[] }) {
  const list = useWorkspaceData<TimeKiosk[]>(api, '/time/kiosks', revision);
  const sites = useWorkspaceData<AttendanceSite[]>(api, '/time/sites', revision);
  const [token, setToken] = useState<TimeKioskActivation | null>(null);
  const issue = (work: () => Promise<TimeKioskActivation>): Promise<void> => act(async () => { setToken(await work()); }, L('saved'));
  return <details className="budget-card"><summary>{L('kiosks')} ({list.data?.length ?? 0})</summary>
    <form className="inline-form" onSubmit={event => { const data = formData(event); void issue(() => api<TimeKioskActivation>('/time/kiosks', 'POST', { code: text(data.code), name: text(data.name), timeClockId: text(data.timeClockId), ...(optionalText(data.siteId) ? { siteId: text(data.siteId) } : {}) })); }}>
      <label>{L('code')}<input name="code" required maxLength={40} pattern="[A-Za-z0-9_\-]{1,40}" /></label><label>{L('name')}<input name="name" required maxLength={120} /></label>
      <label>REP-P<select name="timeClockId" required>{clocks.filter(clock => clock.active).map(clock => <option key={clock.id} value={clock.id}>{clock.code} · {clock.name}</option>)}</select></label>
      <label>{L('site')}<select name="siteId" defaultValue=""><option value="">{L('none')}</option>{sites.data?.map(site => <option key={site.id} value={site.id}>{site.code} · {site.name}</option>)}</select></label>
      <button className="primary" disabled={busy}>{L('create')}</button></form>
    {token && <p role="alert" className="notice"><strong>{token.kiosk.code}</strong> · {L('kiosk_token_once', { token: '' })}<code>{token.activationToken}</code> <button type="button" onClick={() => setToken(null)}>✕</button></p>}
    {list.error && <p className="notice">{list.error}</p>}
    <div className="table-scroll"><table><thead><tr><th>{L('code')}</th><th>{L('name')}</th><th>REP-P</th><th>{L('active')}</th><th>{L('last_seen')}</th><th>{L('locked_until')}</th><th>{L('actions')}</th></tr></thead>
      <tbody>{list.data?.map(kiosk => <tr key={kiosk.id}><td>{kiosk.code}</td><td>{kiosk.name}</td><td>{clocks.find(clock => clock.id === kiosk.timeClockId)?.code ?? ''}</td><td>{kiosk.active ? L('yes') : L('no')}</td><td>{dateTime(kiosk.lastSeenAt, 'pt-BR')}</td><td>{kiosk.lockedUntil && new Date(kiosk.lockedUntil) > new Date() ? dateTime(kiosk.lockedUntil, 'pt-BR') : '—'}</td><td>
        <button disabled={busy} onClick={() => void issue(() => api<TimeKioskActivation>(`/time/kiosks/${kiosk.id}/rotate`, 'POST'))}>{L('rotate_token')}</button>
        {kiosk.active && <button disabled={busy} onClick={() => void act(() => api(`/time/kiosks/${kiosk.id}/deactivate`, 'POST'))}>{L('deactivate')}</button>}
      </td></tr>)}</tbody></table></div>
    <p className="muted"><a href="/kiosk" target="_blank" rel="noreferrer">/kiosk</a></p>
  </details>;
}

const IMPORT_COLUMNS = ['code', 'name', 'employerDocument', 'employerName', 'timeZone', 'inpiRegistration', 'orgUnitCode', 'ruleSetCode'] as const;

/** Parses pasted branch rows (";" or tab separated); a first line starting with a header word is skipped. */
export function parseClockRows(input: string): ClockImportRow[] {
  const lines = input.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (lines.length && /^(code|c[oó]digo|编码)\b/i.test(lines[0])) lines.shift();
  return lines.map(line => {
    const cells = line.split(/\t|;/).map(cell => cell.trim());
    const row: Record<string, string> = {};
    IMPORT_COLUMNS.forEach((column, index) => { if (cells[index]) row[column] = cells[index]; });
    return { ...row, code: row.code ?? '', name: row.name ?? row.code ?? '' } as ClockImportRow;
  });
}

function ClockImport({ api, L, act, busy }: Shared) {
  const [source, setSource] = useState('');
  const [result, setResult] = useState<ClockImportResult | null>(null);
  const run = (dryRun: boolean): Promise<void> => act(async () => {
    const rows = parseClockRows(source);
    if (!rows.length) return L('empty');
    const outcome = await api<ClockImportResult>('/time/clocks/import', 'POST', { rows, dryRun });
    setResult(outcome);
    if (!outcome.valid) return L('import_errors');
    if (dryRun) return L('import_valid', { create: outcome.rows.filter(row => row.action === 'CREATE').length, update: outcome.rows.filter(row => row.action === 'UPDATE').length });
    setSource('');
    return L('import_done', { created: outcome.created, updated: outcome.updated, employees: outcome.assignedEmployees });
  });
  return <details className="budget-card"><summary>{L('import_clocks')}</summary>
    <p className="muted">{L('import_hint')}</p>
    <textarea aria-label={L('import_clocks')} rows={8} value={source} onChange={event => { setSource(event.target.value); setResult(null); }} placeholder="FIL-SP-001;Filial São Paulo;12.ABC.345/01DE-35;Expresso Ltda;America/Sao_Paulo;;BR-SP-001;CCT-SP" />
    <div className="inline-form"><button type="button" disabled={busy || !source.trim()} onClick={() => void run(true)}>{L('validate')}</button><button type="button" className="primary" disabled={busy || !result?.valid || result.dryRun === false} onClick={() => void run(false)}>{L('import_apply')}</button></div>
    {result && result.errors.length > 0 && <div className="table-scroll"><table><thead><tr><th>{L('row')}</th><th>{L('code')}</th><th>{L('reason')}</th></tr></thead><tbody>{result.errors.map(error => <tr key={`${error.row}-${error.error}`}><td>{error.row}</td><td>{error.code}</td><td>{error.error}</td></tr>)}</tbody></table></div>}
  </details>;
}

function BankCard({ L, title, statement }: { L: Label; title: string; statement: TimeBankStatement }) {
  return <article className="budget-card" aria-label={title}><h3>{title} · {L(`bank_${statement.timeBankMode}`)}</h3>
    <p>{L('balance')}: <strong>{formatMinutes(statement.balanceMinutes)}</strong>{statement.deficitMinutes > 0 ? ` · ${L('deficit')}: ${formatMinutes(statement.deficitMinutes)}` : ''} · {L('expiring_30')}: {formatMinutes(statement.expiringWithin30DaysMinutes)}</p>
    {statement.lots.length > 0 && <p className="muted">{L('lots')}: {statement.lots.map(lot => `${formatMinutes(lot.remaining)} (${L('expires_on')} ${lot.expiresOn})`).join(' · ')}</p>}
  </article>;
}

function Overtime({ api, L, act, busy, revision }: Shared) {
  const [filter, setFilter] = useState({ from: today(-30), to: today(), state: 'PENDING' });
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const data = useWorkspaceData<OvertimePage>(api, `/time/overtime?from=${filter.from}&to=${filter.to}&state=${filter.state}&page=${page}&pageSize=100`, revision);
  const key = (row: OvertimeRow): string => `${row.employee.id}|${row.workDate}`;
  const rows = data.data?.items ?? [];
  const editable = rows.filter(row => !row.locked);
  const decide = (items: OvertimeRow[], treatment: OvertimeTreatment | 'DEFAULT', authorized: boolean): Promise<void> => act(async () => {
    await api('/time/overtime/decide', 'POST', { items: items.map(row => ({ employeeId: row.employee.id, workDate: row.workDate, treatment: treatment === 'DEFAULT' ? row.defaultTreatment : treatment, authorized, ...(row.decision?.note ? { note: row.decision.note } : {}) })) });
    setSelected(new Set());
  });
  const chosen = editable.filter(row => selected.has(key(row)));
  return <>
    <p className="muted">{L('overtime_note')}</p>
    <form className="inline-form" onSubmit={event => { const form = formData(event); setFilter({ from: text(form.from), to: text(form.to), state: text(form.state) }); setPage(1); setSelected(new Set()); }}>
      <label>{L('from')}<input type="date" name="from" defaultValue={filter.from} required /></label><label>{L('to')}<input type="date" name="to" defaultValue={filter.to} required /></label>
      <label>{L('status')}<select name="state" defaultValue={filter.state}><option value="PENDING">{L('pending')}</option><option value="DECIDED">{L('decided_list')}</option><option value="ALL">{L('all')}</option></select></label><button disabled={busy}>{L('search')}</button></form>
    {data.error && <p className="notice">{data.error}</p>}
    {data.data?.truncated && <p className="notice">{L('truncated')}</p>}
    {chosen.length > 0 && <div className="chart-toolbar"><span>{L('employees_selected', { count: chosen.length })}</span>
      <button disabled={busy} onClick={() => void decide(chosen, 'DEFAULT', true)}>{L('apply_selected')}: {L('default_treatment')}</button>
      <button disabled={busy} onClick={() => void decide(chosen, 'PAY', true)}>{L('treat_PAY')}</button>
      <button disabled={busy || chosen.some(row => row.timeBankMode === 'NONE')} onClick={() => void decide(chosen, 'BANK', true)}>{L('treat_BANK')}</button>
      <button disabled={busy} onClick={() => void decide(chosen, 'DEFAULT', false)}>{L('unauthorized')}</button></div>}
    {data.data && (rows.length ? <div className="table-scroll"><table><thead><tr>
      <th><input type="checkbox" aria-label={L('select_all')} checked={editable.length > 0 && chosen.length === editable.length} onChange={event => setSelected(event.target.checked ? new Set(editable.map(key)) : new Set())} /></th>
      <th>{L('date')}</th><th>{L('employee')}</th><th>{L('day_type')}</th><th>{L('overtime')}</th><th>{L('rest_work')}</th><th>{L('bank_mode')}</th><th>{L('treatment')}</th><th>{L('authorized')}</th><th>{L('actions')}</th>
    </tr></thead><tbody>{rows.map(row => <tr key={key(row)}>
      <td><input type="checkbox" aria-label={`${row.employee.employeeNo} ${row.workDate}`} disabled={row.locked} checked={selected.has(key(row))} onChange={event => setSelected(current => { const next = new Set(current); if (event.target.checked) next.add(key(row)); else next.delete(key(row)); return next; })} /></td>
      <td>{row.workDate}{row.locked ? ' 🔒' : ''}</td><td>{row.employee.employeeNo} · {row.employee.fullName}</td><td>{row.dayType ? L(`day_${row.dayType}`) : L('none')}</td>
      <td>{formatMinutes(row.overtimeMinutes)}{row.excessOvertime ? ` ⚠ ${L('v_EXCESS_OVERTIME')}` : ''}</td><td>{formatMinutes(row.restDayWorkMinutes)}</td><td>{L(`bank_${row.timeBankMode}`)}</td>
      <td>{row.decision ? L(`treat_${row.decision.treatment}`) : `${L('default_treatment')}: ${L(`treat_${row.defaultTreatment}`)}`}</td><td>{row.decision ? (row.decision.authorized ? L('yes') : L('unauthorized')) : '—'}</td>
      <td>{!row.locked && <><button disabled={busy} onClick={() => void decide([row], 'PAY', row.decision?.authorized ?? true)}>{L('treat_PAY')}</button>{row.timeBankMode !== 'NONE' && <button disabled={busy} onClick={() => void decide([row], 'BANK', row.decision?.authorized ?? true)}>{L('treat_BANK')}</button>}</>}</td>
    </tr>)}</tbody></table></div> : <p className="muted">{L('empty')}</p>)}
    {data.data && <Pager L={L} page={page} total={data.data.total} pageSize={data.data.pageSize} setPage={setPage} />}
  </>;
}

function Bank({ api, L, act, busy, revision, can }: Shared) {
  const [search, setSearch] = useState('');
  const [employeeId, setEmployeeId] = useState<string | null>(null);
  const matches = useWorkspaceData<ProfilePage>(api, search ? `/time/profiles?pageSize=20&search=${encodeURIComponent(search)}` : null, revision);
  const bank = useWorkspaceData<EmployeeTimeBank>(api, employeeId ? `/time/bank/${employeeId}` : null, revision);
  const manage = can('attendance.approve_overtime');
  return <>
    <form className="inline-form" onSubmit={event => { const form = formData(event); setSearch(text(form.search)); setEmployeeId(null); }}><label>{L('employee')}<input name="search" defaultValue={search} maxLength={100} required /></label><button disabled={busy}>{L('search')}</button></form>
    {matches.data && !employeeId && (matches.data.items.length ? <ul>{matches.data.items.map(row => <li key={row.employee.id}><button type="button" onClick={() => setEmployeeId(row.employee.id)}>{row.employee.employeeNo} · {row.employee.fullName}</button> {L(`bank_${row.profile?.timeBankMode ?? 'NONE'}`)}</li>)}</ul> : <p className="muted">{L('empty')}</p>)}
    {bank.error && <p className="notice">{bank.error}</p>}
    {bank.data && <>
      <BankCard L={L} title={`${bank.data.employee.employeeNo} · ${bank.data.employee.fullName}${bank.data.agreementRef ? ` · ${bank.data.agreementRef}` : ''}`} statement={bank.data} />
      {manage && bank.data.timeBankMode !== 'NONE' && <form className="inline-form" onSubmit={event => { const form = formData(event), node = event.currentTarget; const minutes = Number(text(form.minutes)); void act(async () => { await api('/time/bank/adjust', 'POST', { employeeId: bank.data!.employee.id, minutes, reason: text(form.reason), ...(minutes > 0 ? { expiresOn: text(form.expiresOn) } : {}) }); node.reset(); }); }}>
        <h3>{L('adjust_bank')}</h3><label>{L('minutes_signed')}<input type="number" name="minutes" min={-6000} max={30000} step={1} required /></label><label>{L('expires_on')}<input type="date" name="expiresOn" min={today()} /></label><label>{L('reason')}<input name="reason" required maxLength={500} /></label><button disabled={busy}>{L('save')}</button></form>}
      {manage && <button disabled={busy || bank.data.balanceMinutes === 0} onClick={() => { const reason = window.prompt(L('reason'))?.trim(); if (!reason) return; void act(async () => { const result = await api<{ paidMinutes: number; deficitMinutes: number }>('/time/bank/settle', 'POST', { employeeId: bank.data!.employee.id, reason }); return L('settled', { paid: formatMinutes(result.paidMinutes), deficit: formatMinutes(result.deficitMinutes) }); }); }}>{L('settle_bank')}</button>}
      <div className="table-scroll"><table><thead><tr><th>{L('date')}</th><th>{L('kind')}</th><th>{L('minutes_signed')}</th><th>{L('expires_on')}</th><th>{L('reason')}</th></tr></thead>
        <tbody>{bank.data.entries.map(entry => <tr key={entry.id}><td>{entry.workDate}</td><td>{L(`kind_${entry.kind}`)}</td><td>{formatMinutes(entry.minutes)}</td><td>{entry.expiresOn ?? '—'}</td><td>{entry.reason ?? (entry.periodId ? L('tab_periods') : '')}</td></tr>)}</tbody></table></div>
    </>}
  </>;
}