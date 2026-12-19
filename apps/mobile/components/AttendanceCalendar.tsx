import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { MyAttendanceDays } from '@northstar/contracts';
import { formatMinutes, timeLabel } from '@northstar/i18n';
import { useRemote } from '../src/use-remote';
import { useLocale } from '../src/i18n';
import { RemoteStatus, ui } from '../src/ui';

/** Day result colors: worked as planned, needs attention, absent, justified, rest. */
export const STATUS_COLOR: Record<string, string> = { NORMAL: '#16a34a', IRREGULAR: '#f59e0b', MISSING_MARK: '#f59e0b', ABSENT: '#dc2626', LEAVE: '#7c3aed', HOLIDAY: '#2563eb', REST: '#94a3b8', UNSCHEDULED: '#cbd5e1' };
const pad = (value: number): string => String(value).padStart(2, '0');
const todayString = (): string => { const now = new Date(); return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`; };

/** Month grid of the employee's day results (Sunday first, as Brazilian calendars), with the chosen day's detail. */
export function AttendanceCalendar({ compact = false, onOpen }: { compact?: boolean; onOpen?: () => void }) {
  const { locale, t } = useLocale();
  const L = (key: string): string => timeLabel(locale, key);
  const today = todayString();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [selected, setSelected] = useState(today);
  const [year, monthIndex] = month.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(year, monthIndex, 0)).getUTCDate(), firstWeekday = new Date(Date.UTC(year, monthIndex - 1, 1)).getUTCDay();
  const last = `${month}-${pad(daysInMonth)}`, to = last < today ? last : today;
  const remote = useRemote<MyAttendanceDays>(`${month}-01` <= today ? `/time/me/days?from=${month}-01&to=${to}` : null);
  const byDay = new Map((remote.data?.items ?? []).map(day => [day.workDate, day]));
  const shift = (delta: number): void => { const at = new Date(Date.UTC(year, monthIndex - 1 + delta, 1)); setMonth(`${at.getUTCFullYear()}-${pad(at.getUTCMonth() + 1)}`); };
  const weekdays = Array.from({ length: 7 }, (_, index) => new Intl.DateTimeFormat(locale, { weekday: 'narrow', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, 7 + index))));
  const cells = [...Array.from({ length: firstWeekday }, () => null), ...Array.from({ length: daysInMonth }, (_, index) => `${month}-${pad(index + 1)}`)];
  const chosen = byDay.get(selected);
  return <View style={ui.card} accessibilityLabel={t(locale, 'home.calendar')}>
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <Pressable accessibilityRole="button" accessibilityLabel={t(locale, 'cal.prev')} onPress={() => shift(-1)} hitSlop={12}><Text style={[ui.label, { paddingHorizontal: 8 }]}>‹</Text></Pressable>
      <Text style={ui.label}>{new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(year, monthIndex - 1, 1)))}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={t(locale, 'cal.next')} onPress={() => shift(1)} hitSlop={12}><Text style={[ui.label, { paddingHorizontal: 8 }]}>›</Text></Pressable>
    </View>
    <View style={{ flexDirection: 'row' }}>{weekdays.map((day, index) => <Text key={index} style={[ui.subtitle, { flex: 1, textAlign: 'center' }]}>{day}</Text>)}</View>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>{cells.map((day, index) => {
      if (!day) return <View key={`empty${index}`} style={{ width: `${100 / 7}%`, height: 44 }} />;
      const result = byDay.get(day), active = day === selected;
      return <Pressable key={day} accessibilityRole="button" accessibilityLabel={`${day}${result ? ` ${L(`status_${result.status}`)}` : ''}`} accessibilityState={{ selected: active }} onPress={() => { setSelected(day); if (compact) onOpen?.(); }}
        style={{ width: `${100 / 7}%`, height: 44, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: active ? '#4f46e5' : 'transparent' }}>
          <Text style={{ color: active ? '#fff' : day === today ? '#4f46e5' : day > today ? '#cbd5e1' : '#182238', fontWeight: day === today ? '700' : '400' }}>{Number(day.slice(8))}</Text>
        </View>
        <View style={{ width: 6, height: 6, borderRadius: 3, marginTop: 1, backgroundColor: result ? STATUS_COLOR[result.status] ?? '#cbd5e1' : 'transparent' }} />
      </Pressable>;
    })}</View>
    <RemoteStatus loading={remote.loading} error={remote.error} reload={remote.reload} />
    {!compact && <>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>{['NORMAL', 'IRREGULAR', 'ABSENT', 'LEAVE', 'HOLIDAY', 'REST'].map(status => <View key={status} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: STATUS_COLOR[status] }} /><Text style={ui.subtitle}>{L(`status_${status}`)}</Text></View>)}</View>
      <Text style={ui.label}>{selected}{chosen ? ` · ${L(`status_${chosen.status}`)}` : ''}</Text>
      {chosen ? <>
        <Text style={ui.body}>{L('worked')} {formatMinutes(chosen.workedMinutes)} / {L('scheduled')} {formatMinutes(chosen.scheduledMinutes)}{chosen.overtimeMinutes ? ` · ${L('overtime')} ${formatMinutes(chosen.overtimeMinutes)}` : ''}</Text>
        {chosen.violations.length > 0 && <Text style={ui.subtitle}>{chosen.violations.map(v => L(`v_${v.code}`)).join('; ')}</Text>}
      </> : <Text style={ui.subtitle}>{t(locale, 'cal.no_data')}</Text>}
    </>}
  </View>;
}
