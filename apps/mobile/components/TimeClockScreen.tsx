import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { uuid } from 'expo';
import * as Location from 'expo-location';
import { File, Paths } from 'expo-file-system';
import type { KioskPinStatus, MyAttendanceDays, MyTimeBank, MyTimeProfile, TimeMark, TimeMarkReceipt, TimeMarkSyncResult } from '@northstar/contracts';
import { formatMinutes, timeLabel } from '@northstar/i18n';
import { ApiError } from '../src/api';
import { useSession } from '../src/session';
import { useRemote } from '../src/use-remote';
import { useLocale } from '../src/i18n';
import { Action, RemoteStatus, ui } from '../src/ui';
import { applySyncResult, deviceTimestamp, enqueue, loadQueue, saveQueue, type QueuedMark, type QueueStorage } from '../src/time-queue';

type Fix = { latitude: number; longitude: number; accuracyMeters: number } | null;

const queueFile = (): File => new File(Paths.document, 'northstar-time-queue.json');
export const fileQueueStorage: QueueStorage = {
  read: async () => { const file = queueFile(); return file.exists ? file.text() : null; },
  write: async value => { const file = queueFile(); if (!file.exists) file.create(); await file.write(value); },
};

const localDay = (offsetDays = 0): string => deviceTimestamp(new Date(Date.now() + offsetDays * 86_400_000)).slice(0, 10);

/** Best-effort GPS fix; a refused permission or timeout never blocks the mark (Portaria 671 forbids restricting it). */
async function currentFix(): Promise<Fix> {
  try {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (permission.status !== 'granted') return null;
    const position = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
      new Promise<null>(resolve => setTimeout(() => resolve(null), 8000)),
    ]);
    const fix = position ?? await Location.getLastKnownPositionAsync({ maxAge: 120_000 });
    return fix ? { latitude: fix.coords.latitude, longitude: fix.coords.longitude, accuracyMeters: Math.round(fix.coords.accuracy ?? 0) } : null;
  } catch { return null; }
}

export function TimeClockScreen({ storage = fileQueueStorage }: { storage?: QueueStorage }) {
  const { api, context } = useSession();
  const { locale } = useLocale();
  const L = useCallback((key: string, values?: Record<string, string | number>) => timeLabel(locale, key, values), [locale]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [receipt, setReceipt] = useState<TimeMarkReceipt | null>(null);
  const [queue, setQueue] = useState<QueuedMark[]>([]);
  const [rejected, setRejected] = useState<QueuedMark[]>([]);
  const nonce = useRef<string | null>(null);
  const employeeId = context?.user.employeeId ?? null;
  const today = useMemo(() => localDay(), []);
  const profile = useRemote<MyTimeProfile>(employeeId ? '/time/me/profile' : null);
  const marks = useRemote<{ items: TimeMark[]; linked: boolean }>(employeeId ? `/time/me/marks?from=${today}&to=${today}` : null);
  const days = useRemote<MyAttendanceDays>(employeeId ? `/time/me/days?from=${localDay(-30)}&to=${today}` : null);
  const bank = useRemote<MyTimeBank>(employeeId ? '/time/me/bank' : null);
  const pinStatus = useRemote<KioskPinStatus>(employeeId ? '/time/me/kiosk-pin' : null);
  const [pin, setPin] = useState('');
  const savePin = async (): Promise<void> => {
    if (!api || busy || !/^\d{6}$/.test(pin)) return;
    setBusy(true); setError(''); setMessage('');
    try { await api.request('/time/me/kiosk-pin', { method: 'PUT', body: JSON.stringify({ pin }) }); setPin(''); setMessage(L('pin_set')); pinStatus.reload(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  };

  const sync = useCallback(async (pending: QueuedMark[]): Promise<void> => {
    if (!api || !pending.length) return;
    try {
      const result = await api.request<TimeMarkSyncResult>('/time/marks/sync', { method: 'POST', body: JSON.stringify({ marks: pending.map(({ queuedAt: _queuedAt, attempts: _attempts, lastError: _lastError, ...mark }) => mark) }) });
      const next = applySyncResult(pending, result);
      await saveQueue(storage, next.queue); setQueue(next.queue);
      if (next.rejected.length) setRejected(value => [...value, ...next.rejected]);
      if (next.accepted) { setMessage(L('saved')); marks.reload(); days.reload(); }
    } catch { /* still offline: keep the queue for the next attempt */ }
  }, [api, storage, L, marks, days]);

  useEffect(() => { void loadQueue(storage).then(saved => { setQueue(saved); return sync(saved); }); }, [storage]);

  const markNow = async (): Promise<void> => {
    if (!api || busy) return;
    setBusy(true); setError(''); setMessage('');
    const key = nonce.current ?? uuid.v4();
    nonce.current = key;
    const tappedAt = new Date();
    const fix = await currentFix();
    const body = { idempotencyKey: key, source: 'MOBILE' as const, deviceId: 'mobile', ...(fix ?? {}) };
    try {
      const result = await api.request<TimeMarkReceipt>('/time/marks', { method: 'POST', body: JSON.stringify(body) });
      nonce.current = null; setReceipt(result); setMessage(L('receipt')); marks.reload(); days.reload();
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 0 && profile.data?.profile?.allowOffline !== false) {
        const next = enqueue(queue, { ...body, markedAt: deviceTimestamp(tappedAt) });
        await saveQueue(storage, next); setQueue(next); nonce.current = null;
        setMessage(`${L('w_OFFLINE')}: ${next.length}`);
      } else setError(reason instanceof Error ? reason.message : String(reason));
    } finally { setBusy(false); }
  };

  if (!employeeId) return <ScrollView contentContainerStyle={ui.content}><Text style={ui.error}>{L('unlinked')}</Text></ScrollView>;
  const shift = profile.data?.profile?.defaultShift;
  const summary = days.data?.summary;
  return <ScrollView contentContainerStyle={ui.content} refreshControl={<RefreshControl refreshing={profile.loading || marks.loading} onRefresh={() => { profile.reload(); marks.reload(); days.reload(); bank.reload(); void sync(queue); }} />}>
    <Text style={ui.title}>{L('my_clock')}</Text>
    {shift && <Text style={ui.subtitle}>{L('shift')}: {shift.name} · {shift.startTime}–{shift.endTime}</Text>}
    <Action title={busy ? L('loading') : L('mark_now')} disabled={busy} onPress={() => void markNow()} />
    {!!error && <Text accessibilityRole="alert" style={ui.error}>{error}</Text>}
    {!!message && <Text accessibilityRole="text" style={ui.body}>{message}</Text>}
    {receipt && <View style={ui.card} accessibilityLabel={L('receipt')}>
      <Text style={ui.label}>{L('receipt')} · {L('nsr')} {receipt.receipt.nsr}</Text>
      <Text style={ui.body}>{receipt.receipt.employerName ?? ''} {receipt.receipt.employerDocument ?? ''}</Text>
      <Text style={ui.body}>{receipt.receipt.employeeName} {receipt.receipt.employeeDocument ?? ''}</Text>
      <Text style={ui.body}>{receipt.receipt.localTime} · {receipt.warnings.map(w => L(`w_${w}`)).join(', ')}</Text>
      <Text style={ui.subtitle} selectable>{receipt.receipt.hash}</Text>
    </View>}
    {queue.length > 0 && <View style={ui.card}><Text style={ui.label}>{L('w_OFFLINE')}: {queue.length}</Text>{queue.map(item => <Text key={item.idempotencyKey} style={ui.body}>{item.markedAt.slice(0, 16).replace('T', ' ')}</Text>)}<Action title="↻" secondary disabled={busy} onPress={() => void sync(queue)} /></View>}
    {rejected.length > 0 && <View style={ui.card}>{rejected.map(item => <Text key={item.idempotencyKey} style={ui.error}>{item.markedAt.slice(0, 16).replace('T', ' ')} · {item.lastError ?? ''}</Text>)}</View>}
    <Text style={ui.section}>{L('marks')} · {today}</Text>
    <RemoteStatus loading={marks.loading} error={marks.error} reload={marks.reload} />
    {marks.data?.items.map(mark => <View key={mark.id} style={ui.card}><Text style={ui.label}>{new Intl.DateTimeFormat(locale, { timeStyle: 'short', timeZone: mark.timeZone }).format(new Date(mark.markedAt))} · {L('nsr')} {mark.nsr}</Text><Text style={ui.body}>{L(`src_${mark.source}`)}{mark.warnings.length ? ` · ${mark.warnings.map(w => L(`w_${w}`)).join(', ')}` : ''}{mark.status === 'DISREGARDED' ? ` · ${L('disregarded')}` : ''}</Text></View>)}
    {marks.data && !marks.data.items.length && <Text style={ui.subtitle}>{L('empty')}</Text>}
    <Text style={ui.section}>{L('my_days')}</Text>
    <RemoteStatus loading={days.loading} error={days.error} reload={days.reload} />
    {summary && <View style={ui.card}><Text style={ui.body}>{L('worked')}: {formatMinutes(summary.workedMinutes)} · {L('overtime')}: {formatMinutes(summary.overtimeMinutes)} · {L('night')}: {formatMinutes(summary.nightReducedMinutes)}</Text><Text style={ui.body}>{L('absent_days')}: {summary.absentDays} · {L('missing_days')}: {summary.missingMarkDays}</Text></View>}
    {bank.data?.linked && bank.data.timeBankMode !== 'NONE' && <View style={ui.card} accessibilityLabel={L('my_bank')}>
      <Text style={ui.label}>{L('my_bank')} · {L('balance')} {formatMinutes(bank.data.balanceMinutes)}</Text>
      <Text style={ui.body}>{L(`bank_${bank.data.timeBankMode}`)}{bank.data.expiringWithin30DaysMinutes > 0 ? ` · ${L('expiring_30')}: ${formatMinutes(bank.data.expiringWithin30DaysMinutes)}` : ''}</Text>
      {bank.data.lots.slice(0, 3).map(lot => <Text key={`${lot.earnedOn}${lot.expiresOn}`} style={ui.subtitle}>{formatMinutes(lot.remaining)} · {L('expires_on')} {lot.expiresOn}</Text>)}
    </View>}
    {pinStatus.data?.linked && <View style={ui.card} accessibilityLabel={L('my_pin')}>
      <Text style={ui.label}>{L('my_pin')} · {pinStatus.data.pinSet ? L('pin_set') : L('pin_not_set')}</Text>
      <TextInput style={ui.input} value={pin} onChangeText={value => setPin(value.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" secureTextEntry maxLength={6} accessibilityLabel={L('kiosk_pin')} placeholder="••••••" />
      <Text style={ui.subtitle}>{L('pin_rule')}</Text>
      <Action title={L('set_pin')} secondary disabled={busy || pin.length !== 6} onPress={() => void savePin()} />
    </View>}
    {days.data?.items.slice().reverse().map(day => <View key={day.workDate} style={ui.card}><Text style={ui.label}>{day.workDate} · {L(`status_${day.status}`)}</Text><Text style={ui.body}>{L('worked')} {formatMinutes(day.workedMinutes)} / {L('scheduled')} {formatMinutes(day.scheduledMinutes)}{day.overtimeMinutes ? ` · ${L('overtime')} ${formatMinutes(day.overtimeMinutes)}` : ''}</Text>{day.violations.length > 0 && <Text style={ui.subtitle}>{day.violations.map(v => L(`v_${v.code}`)).join('; ')}</Text>}</View>)}
  </ScrollView>;
}
