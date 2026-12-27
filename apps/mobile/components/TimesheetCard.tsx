import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import type { MyTimesheet, MyTimesheets } from '@northstar/contracts';
import { formatMinutes, timeLabel } from '@northstar/i18n';
import { useSession } from '../src/session';
import { useRemote } from '../src/use-remote';
import { useLocale } from '../src/i18n';
import { Action, RemoteStatus, ui } from '../src/ui';
import { STATUS_COLOR } from './AttendanceCalendar';

const stateOf = (item: MyTimesheet): string => !item.ack ? 'PENDING' : item.ack.stale ? 'STALE' : item.ack.agreed ? 'AGREED' : 'DISPUTED';
const STATE_COLOR: Record<string, string> = { PENDING: '#f59e0b', STALE: '#f59e0b', AGREED: '#16a34a', DISPUTED: '#dc2626' };

/** Espelho de ponto: each closed period's totals and days, confirmed or disputed by the employee. */
export function TimesheetCard() {
  const { locale } = useLocale();
  const L = (key: string, values?: Record<string, string | number>): string => timeLabel(locale, key, values);
  const remote = useRemote<MyTimesheets>('/time/me/timesheets');
  const items = remote.data?.items ?? [];
  return <View style={ui.card} accessibilityLabel={L('ts_title')}>
    <Text style={ui.label}>{L('ts_title')}</Text>
    <Text style={ui.subtitle}>{L('ts_hint')}</Text>
    <RemoteStatus loading={remote.loading} error={remote.error} reload={remote.reload} />
    {remote.data && !items.length && <Text style={ui.body}>{L('ts_none')}</Text>}
    {items.map(item => <Period key={item.period.id} item={item} L={L} locale={locale} onDone={remote.reload} />)}
  </View>;
}

function Period({ item, L, locale, onDone }: { item: MyTimesheet; L: (key: string, values?: Record<string, string | number>) => string; locale: string; onDone: () => void }) {
  const { api } = useSession();
  const [open, setOpen] = useState(false);
  const [disputing, setDisputing] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const state = stateOf(item), s = item.summary;
  const time = (value: string | null): string => value ? new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(new Date(value)) : '—';
  const send = async (agreed: boolean): Promise<void> => {
    if (!api) return;
    setBusy(true); setError('');
    try { await api.request(`/time/me/timesheets/${item.period.id}/ack`, { method: 'POST', body: JSON.stringify({ agreed, contentHash: item.contentHash, ...(agreed ? {} : { comment: reason.trim() }) }) }); setDisputing(false); onDone(); }
    catch (reasonError) { setError(reasonError instanceof Error ? reasonError.message : String(reasonError)); }
    finally { setBusy(false); }
  };
  return <View style={{ gap: 8, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#eef1f6' }}>
    <View style={ui.row}>
      <Text style={[ui.label, { flex: 1 }]}>{item.period.code} · {item.period.startDate} – {item.period.endDate}</Text>
      <Text accessibilityLabel={L(`ts_${state}`)} style={{ color: STATE_COLOR[state], fontWeight: '600' }}>{L(`ts_${state}`)}</Text>
    </View>
    <Text style={ui.body}>{L('worked')} {formatMinutes(s.workedMinutes)} · {L('overtime')} {formatMinutes(s.overtimeMinutes)} · {L('night')} {formatMinutes(s.nightReducedMinutes)}</Text>
    <Text style={ui.body}>{L('absence')} {formatMinutes(s.absenceMinutes)} · {L('late')} {formatMinutes(s.lateMinutes)} · {L('absent_days')} {s.absentDays} · {L('missing_days')} {s.missingMarkDays}</Text>
    {item.ack?.comment ? <Text style={ui.subtitle}>{L('ts_comment')}: {item.ack.comment}</Text> : null}
    <Action title={open ? L('ts_hide') : L('ts_details')} secondary onPress={() => setOpen(value => !value)} />
    {open && item.days.map(day => <View key={day.workDate} style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: STATUS_COLOR[day.status] ?? '#cbd5e1' }} />
      <Text style={[ui.body, { width: 92 }]}>{day.workDate.slice(5)}</Text>
      <Text style={[ui.body, { flex: 1 }]}>{L(`status_${day.status}`)} · {time(day.firstMarkAt)}–{time(day.lastMarkAt)}</Text>
      <Text style={ui.body}>{formatMinutes(day.workedMinutes)}</Text>
    </View>)}
    {state !== 'AGREED' && !disputing && <View style={ui.row}>
      <Action title={L('ts_agree')} disabled={busy} onPress={() => void send(true)} />
      <Action title={L('ts_dispute')} secondary disabled={busy} onPress={() => setDisputing(true)} />
    </View>}
    {disputing && <>
      <TextInput style={ui.input} accessibilityLabel={L('ts_reason')} placeholder={L('ts_reason')} value={reason} onChangeText={setReason} maxLength={1000} multiline />
      <View style={ui.row}>
        <Action title={L('ts_send')} disabled={busy || reason.trim().length < 5} onPress={() => void send(false)} />
        <Action title={L('cancel')} secondary disabled={busy} onPress={() => setDisputing(false)} />
      </View>
    </>}
    {error ? <Text style={ui.error}>{error}</Text> : null}
  </View>;
}
