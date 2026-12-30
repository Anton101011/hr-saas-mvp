import { useState } from 'react';
import type { AttendanceSettings, LeaveType, LeaveRequestPage, AttendanceCorrectionPage } from '@northstar/contracts';
import { RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { useRemote } from '../src/use-remote';
import { useSession } from '../src/session';
import { Action, RemoteStatus, ui } from '../src/ui';
import { useLocale } from '../src/i18n';
import { pickDocument, type PickedDocument } from '../src/pick-document';

type Section = 'leave' | 'correction';
const statuses: Record<string, string> = { PENDING: 'attendance.pending', APPROVED: 'attendance.approved', REJECTED: 'attendance.rejected', WITHDRAWN: 'attendance.withdrawn' };
const ledgerSources: Record<string, string> = { INITIAL_BALANCE_IMPORT: 'leave.source.initial_balance_import', MANUAL_ADMIN: 'leave.source.manual_admin', LEAVE_REQUEST: 'leave.source.leave_request', LEAVE_WITHDRAWAL: 'leave.source.leave_withdrawal', LEAVE_DECISION: 'leave.source.leave_decision' };
const date = (value: string, locale = 'pt-BR') => new Date(value).toLocaleString(locale);
export function attendanceLocalDateTime(value: string, translate: (key: string) => string = key => key === 'attendance.invalid_local_datetime' ? 'Informe a data e a hora local no formato YYYY-MM-DDTHH:mm.' : 'Data e hora inválidas ou dentro do período de horário de verão inexistente no fuso do dispositivo.') {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) throw Error(translate('attendance.invalid_local_datetime'));
  const d = new Date(value), pad = (n: number) => String(n).padStart(2, '0');
  const local = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (!Number.isFinite(d.getTime()) || local !== value) throw Error(translate('attendance.invalid_local_datetime'));
  const offset = -d.getTimezoneOffset();
  return `${local}:00${offset >= 0 ? '+' : '-'}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`;
}
function validReason(value: string, translate = () => 'O motivo deve conter de 1 a 1.000 caracteres.') {
  const text = value.trim();
  if (text.length < 1 || text.length > 1000) throw Error(translate());
  return text;
}
export function AttendanceScreen({ initialSection = 'leave' }: { initialSection?: Section } = {}) {
  const { context, api } = useSession();
  const { locale, t } = useLocale();
  const [section, setSection] = useState<Section>(initialSection);
  const [mine, setMine] = useState(true);
  const [page, setPage] = useState(1);
  const [balancePage, setBalancePage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [document, setDocument] = useState<PickedDocument | null>(null);
  const [input, setInput] = useState({ leaveTypeId: '', startAt: '', endAt: '', leaveReason: '', workDate: '', requestedAt: '', correctionReason: '' });
  const employeeId = context?.user.employeeId;
  const can = (code: string) => !!context?.permissionCodes.includes(code);
  const settings = useRemote<AttendanceSettings>('/attendance/settings');
  const types = useRemote<LeaveType[]>(['leave.read', 'leave.create', 'leave.read_self', 'attendance.read', 'attendance.correct'].some(can) ? '/leave-types' : null);
  const ownBalance = useRemote<{ linked: boolean; balances: { leaveTypeId: string; unit: string; balance: number }[]; entries: { id: string; kind: string; unit: string; delta: string | number; reason: string | null; createdAt: string; actorUserId: string | null; actor: { displayName: string } | null; sourceType: string; sourceId: string | null; leaveType: { name: string } }[]; entriesTotal: number; entriesPage: number; entriesPageSize: number }>(section === 'leave' && can('leave.read_self') ? `/me/leave-balances?page=${balancePage}&pageSize=10` : null);
  const query = `mine=${mine}&page=${page}&pageSize=20`;
  const leaves = useRemote<LeaveRequestPage>(section === 'leave' && can('leave.read') ? `/leave-requests?${query}` : null);
  const corrections = useRemote<AttendanceCorrectionPage>(section === 'correction' && can('attendance.read') ? `/attendance/corrections?${query}` : null);
  const current = section === 'leave' ? leaves : corrections;
  const reload = () => { settings.reload(); types.reload(); current.reload(); };
  const act = async (work: () => Promise<unknown>) => {
    if (busy || !api) return;
    setBusy(true); setError(''); setMessage('');
    try { await work(); reload(); setMessage(t(locale, 'attendance.saved')); }
    catch (failure) { setError(failure instanceof Error ? failure.message : t(locale, 'attendance.operation_failed')); }
    finally { setBusy(false); }
  };
  const update = (field: keyof typeof input, value: string) => setInput(previous => ({ ...previous, [field]: value }));
  const field = (label: string, key: keyof typeof input, placeholder?: string) => <View><Text style={ui.label}>{label}</Text><TextInput accessibilityLabel={label} style={ui.input} value={input[key]} onChangeText={value => update(key, value)} editable={!busy} autoCapitalize="none" maxLength={key.includes('Reason') ? 1000 : 40} placeholder={placeholder} /></View>;
  const unit = (value: string) => t(locale, value === 'WORKDAY' ? 'leave.unit_workday' : value === 'HALF_DAY' ? 'leave.unit_half_day' : value === 'HOUR' ? 'leave.unit_hour' : value);
  const ledgerKind = (value: string) => t(locale, `leave.ledger.${({ OPENING: 'opening', MANUAL_CREDIT: 'manual_credit', MANUAL_DEBIT: 'manual_debit', RESERVATION: 'reservation', RELEASE: 'release', CONSUMPTION: 'consumption' } as Record<string, string>)[value] ?? ''}`);
  const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return <ScrollView style={ui.page} contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={current.loading} onRefresh={() => { if (!busy) { setError(''); reload(); } }} />}>
    <Text style={ui.title}>{t(locale, 'attendance.title')}</Text>
    <Text style={ui.subtitle}>{t(locale, 'attendance.help', { timeZone: settings.data?.timeZone ?? t(locale, 'attendance.loading_timezone'), deviceZone: localZone })}</Text>
    {!employeeId && <Text style={ui.subtitle}>{t(locale, 'attendance.unlinked')}</Text>}
    <View style={ui.row}>{([['leave', 'attendance.leave_tab'], ['correction', 'attendance.correction_tab']] as [Section, string][]).map(([key, label]) => <Action key={key} title={t(locale, label)} secondary={section !== key} disabled={busy} onPress={() => { setSection(key); setPage(1); setError(''); setMessage(''); }} />)}</View>
    <Action title={t(locale, 'attendance.refresh')} secondary disabled={busy || current.loading} onPress={() => { setError(''); reload(); }} />
    <RemoteStatus {...settings} /><RemoteStatus {...types} /><RemoteStatus {...current} />
    {!!error && <Text accessibilityRole="alert" style={ui.error}>{error}</Text>}{!!message && <Text accessibilityLiveRegion="polite" style={ui.subtitle}>{message}</Text>}
    <Action title={t(locale, mine ? 'attendance.scope_authorized' : 'attendance.scope_self')} secondary disabled={busy} onPress={() => { setMine(value => !value); setPage(1); }} />
    {section === 'leave' && <>
      {ownBalance.data?.linked && <View style={ui.card}><Text style={ui.section}>{t(locale, 'leave.self_balance')}</Text><Text style={ui.body}>{ownBalance.data.balances.map(item => { const type = types.data?.find(value => value.id === item.leaveTypeId); return `${type?.name ?? item.leaveTypeId} (${unit(item.unit)}): ${item.balance}`; }).join(' · ') || t(locale, 'leave.no_balance')}</Text><Text style={ui.subtitle}>{t(locale, 'leave.balance_ledger', { total: ownBalance.data.entriesTotal, count: Math.min(10, ownBalance.data.entries.length) })}</Text>{ownBalance.data.entries.slice(0, 10).map(entry => <Text key={entry.id} style={ui.subtitle}>{date(entry.createdAt, locale)} · {entry.leaveType.name} ({unit(entry.unit)}) · {ledgerKind(entry.kind)} · {entry.delta}{entry.reason ? ` · ${entry.reason}` : ''} · {t(locale, 'leave.ledger_actor')}: {entry.actor?.displayName ?? entry.actorUserId ?? t(locale, 'leave.ledger_system_actor')} · {t(locale, 'leave.ledger_source')}: {t(locale, ledgerSources[entry.sourceType] ?? entry.sourceType)} {entry.sourceId ?? ''}</Text>)}<Text style={ui.subtitle}>{t(locale, 'leave.ledger_page', { page: ownBalance.data.entriesPage, pages: Math.max(1, Math.ceil(ownBalance.data.entriesTotal / ownBalance.data.entriesPageSize)) })}</Text><View style={ui.row}><Action title={t(locale, 'attendance.previous')} secondary disabled={busy || ownBalance.loading || balancePage <= 1} onPress={() => setBalancePage(value => value - 1)} /><Action title={t(locale, 'attendance.next')} secondary disabled={busy || ownBalance.loading || !ownBalance.data.entries.length || balancePage >= Math.ceil(ownBalance.data.entriesTotal / ownBalance.data.entriesPageSize)} onPress={() => setBalancePage(value => value + 1)} /></View></View>}
      {ownBalance.data?.linked === false && <Text style={ui.subtitle}>{t(locale, 'leave.unlinked')}</Text>}
      {can('leave.create') && <View style={ui.card}><Text style={ui.section}>{t(locale, 'attendance.request_leave')}</Text><Text style={ui.label}>{t(locale, 'leave.leave_type')}</Text>{types.data?.filter(type => type.active).map(type => <Action key={type.id} title={t(locale, 'attendance.leave_type_option', { type: type.name })} secondary={input.leaveTypeId !== type.id} disabled={busy} onPress={() => update('leaveTypeId', type.id)} />)}<Text style={ui.subtitle}>{t(locale, 'attendance.selected_leave', { type: types.data?.find(type => type.id === input.leaveTypeId)?.name ?? t(locale, 'attendance.choose_leave') })}</Text>
        {field(t(locale, 'attendance.start_local'), 'startAt', 'YYYY-MM-DDTHH:mm')}{field(t(locale, 'attendance.end_local'), 'endAt', 'YYYY-MM-DDTHH:mm')}{field(t(locale, 'leave.reason'), 'leaveReason')}
        <Action title={document ? `✓ ${document.name}` : t(locale, 'leave.attachment')} secondary disabled={busy} onPress={() => { setError(''); pickDocument().then(setDocument, () => setError(t(locale, 'leave.attachment_too_big'))); }} />
        {types.data?.some(type => type.active && type.requiresAttachment) && <Text style={ui.subtitle}>{t(locale, 'leave.attachment_required', { types: types.data.filter(type => type.active && type.requiresAttachment).map(type => type.name).join(', ') })}</Text>}
        <Action title={t(locale, 'attendance.submit_leave')} disabled={busy || !employeeId || !input.leaveTypeId} onPress={() => act(async () => {
          const translate = (key: string) => t(locale, key);
          const startAt = attendanceLocalDateTime(input.startAt, translate), endAt = attendanceLocalDateTime(input.endAt, translate);
          if (new Date(endAt) <= new Date(startAt)) throw Error(t(locale, 'attendance.end_after_start'));
          await api!.request('/leave-requests', { method: 'POST', body: JSON.stringify({ leaveTypeId: input.leaveTypeId, startAt, endAt, reason: validReason(input.leaveReason, () => t(locale, 'attendance.invalid_reason')), ...(document ? { attachment: { mime: document.mime, data: document.data } } : {}) }) });
          setInput(value => ({ ...value, startAt: '', endAt: '', leaveReason: '' })); setDocument(null);
        })} />
      </View>}
      {leaves.data?.items.map(item => <View key={item.id} style={ui.card}><Text style={ui.label}>{item.employee.fullName} · {item.employee.employeeNo} · {item.leaveTypeName}</Text><Text style={ui.body}>{t(locale, statuses[item.status] ?? item.status)} · {date(item.startAt, locale)} {locale === 'pt-BR' ? 'até' : '至'} {date(item.endAt, locale)}</Text><Text style={ui.body}>{item.reason}</Text>{item.employee.id === employeeId && item.status === 'PENDING' && can('leave.create') && <Action title={t(locale, 'leave.withdraw')} secondary disabled={busy} onPress={() => act(() => api!.request(`/leave-requests/${item.id}/withdraw`, { method: 'POST' }))} />}</View>)}
    </>}
    {section === 'correction' && <>
      {can('attendance.correct') && <View style={ui.card}><Text style={ui.section}>{t(locale, 'attendance.request_correction')}</Text>{field(t(locale, 'attendance.business_date'), 'workDate', 'YYYY-MM-DD')}
        {field(t(locale, 'attendance.correction_time'), 'requestedAt', 'YYYY-MM-DDTHH:mm')}{field(t(locale, 'attendance.correction_reason'), 'correctionReason')}
        <Action title={t(locale, 'attendance.submit_correction')} disabled={busy || !employeeId} onPress={() => act(async () => {
          const requestedAt = attendanceLocalDateTime(input.requestedAt, key => t(locale, key));
          if (!/^\d{4}-\d{2}-\d{2}$/.test(input.workDate) || !Number.isFinite(Date.parse(input.workDate))) throw Error(t(locale, 'attendance.invalid_company_date'));
          if (new Date(requestedAt) > new Date()) throw Error(t(locale, 'attendance.time_not_future'));
          await api!.request('/attendance/corrections', { method: 'POST', body: JSON.stringify({ workDate: input.workDate, requestedAt, reason: validReason(input.correctionReason, () => t(locale, 'attendance.invalid_reason')) }) });
          setInput(value => ({ ...value, workDate: '', requestedAt: '', correctionReason: '' }));
        })} />
      </View>}
      {corrections.data?.items.map(item => <View key={item.id} style={ui.card}><Text style={ui.label}>{item.employee.fullName} · {item.employee.employeeNo}</Text><Text style={ui.body}>{t(locale, statuses[item.status] ?? item.status)} · {date(item.requestedAt, locale)}</Text><Text style={ui.subtitle}>{t(locale, 'attendance.work_date')} {item.workDate} · {t(locale, 'attendance.timezone_snapshot')} {item.businessTimeZone ?? t(locale, 'attendance.legacy_unknown')}</Text><Text style={ui.body}>{item.reason}</Text>{item.employee.id === employeeId && item.status === 'PENDING' && can('attendance.correct') && <Action title={t(locale, 'attendance.withdraw_correction')} secondary disabled={busy} onPress={() => act(() => api!.request(`/attendance/corrections/${item.id}/withdraw`, { method: 'POST' }))} />}</View>)}
    </>}
    {current.data && <><Text style={ui.subtitle}>{t(locale, 'attendance.company_timezone')}: {current.data.timeZone} · {t(locale, mine ? 'attendance.self_records' : 'attendance.authorized_records')} · {t(locale, 'attendance.total_records', { count: current.data.total })}</Text>{!current.data.items.length && <Text style={ui.subtitle}>{t(locale, 'attendance.no_records')}</Text>}</>}
    {!current.data && !current.loading && !current.error && <Text style={ui.subtitle}>{t(locale, 'attendance.no_read_permission')}</Text>}
    <View style={ui.row}><Action title={t(locale, 'attendance.previous')} secondary disabled={busy || current.loading || page <= 1} onPress={() => setPage(value => value - 1)} /><Text style={ui.subtitle}>{t(locale, 'attendance.page', { page })}</Text><Action title={t(locale, 'attendance.next')} secondary disabled={busy || current.loading || !current.data || page * 20 >= current.data.total} onPress={() => setPage(value => value + 1)} /></View>
  </ScrollView>;
}
