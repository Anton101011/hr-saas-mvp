import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useSession } from '../src/session';
import { useLocale } from '../src/i18n';
import { ui } from '../src/ui';
import { useTimeClock } from './TimeClockScreen';
import { AttendanceCalendar } from './AttendanceCalendar';
import { AppDrawer, AppGrid, appsFor, type Page } from './AppDrawer';

/**
 * One tap marks the time (REP-P, Portaria 671). The mark itself has no type; "entrada" / "saída" is only the label
 * the employee sees, from the count of today's valid marks, as the law pairs them in order.
 */
function PunchCard() {
  const { L, locale, busy, error, message, receipt, queue, employeeId, profile, marks, markNow } = useTimeClock(undefined, false);
  const { t } = useLocale();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const id = setInterval(() => setNow(new Date()), 15_000); return () => clearInterval(id); }, []);
  if (!employeeId) return <View style={ui.card}><Text style={ui.subtitle}>{L('unlinked')}</Text></View>;
  const valid = (marks.data?.items ?? []).filter(mark => mark.status !== 'DISREGARDED');
  const entering = valid.length % 2 === 0, color = entering ? '#4f46e5' : '#ea580c';
  const shift = profile.data?.profile?.defaultShift;
  const time = (at: Date, zone?: string): string => new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', ...(zone ? { timeZone: zone } : {}) }).format(at);
  return <View style={[ui.card, { alignItems: 'center', gap: 12, paddingVertical: 22 }]} accessibilityLabel={t(locale, entering ? 'home.punch_in' : 'home.punch_out')}>
    {shift && <Text style={ui.subtitle}>{L('shift')}: {shift.name} · {shift.startTime}–{shift.endTime}</Text>}
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy} onPress={() => void markNow()}
      style={({ pressed }) => ({ width: 156, height: 156, borderRadius: 78, backgroundColor: color, alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.6 : pressed ? 0.85 : 1, shadowColor: color, shadowOpacity: 0.35, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 6 })}>
      <Text style={{ color: '#fff', fontSize: 19, fontWeight: '700' }}>{busy ? L('loading') : t(locale, entering ? 'home.punch_in' : 'home.punch_out')}</Text>
      <Text style={{ color: '#e0e7ff', fontSize: 26, fontWeight: '600', marginTop: 4 }}>{time(now)}</Text>
    </Pressable>
    <Text style={ui.subtitle}>{t(locale, 'home.punch_hint')}</Text>
    {!!error && <Text accessibilityRole="alert" style={ui.error}>{error}</Text>}
    {receipt ? <Text style={[ui.body, { color: '#15803d', fontWeight: '600' }]}>{t(locale, 'home.punched', { time: time(new Date(receipt.markedAt), receipt.timeZone), nsr: receipt.receipt.nsr ?? '—' })}</Text> : !!message && <Text style={ui.body}>{message}</Text>}
    {queue.length > 0 && <Text style={ui.subtitle}>{L('w_OFFLINE')}: {queue.length}</Text>}
    <Text style={ui.body}>{valid.length ? t(locale, 'home.today_marks', { marks: valid.map(mark => time(new Date(mark.markedAt), mark.timeZone)).join(' · ') }) : t(locale, 'home.no_marks')}</Text>
  </View>;
}

/** Home: the mark, the month at a glance and the most used apps; everything else is one tap away in the drawer. */
export function HomeScreen({ onOpen, onAttendance }: { onOpen: (page: Page) => void; onAttendance: () => void }) {
  const { context } = useSession();
  const { locale, t, formatDate } = useLocale();
  const [drawer, setDrawer] = useState(false);
  const codes = context?.permissionCodes ?? [];
  const shortcuts = appsFor(codes).filter(app => app.page !== 'clock').slice(0, 7);
  return <ScrollView style={ui.page} contentContainerStyle={ui.content}>
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
      <View style={{ flex: 1 }}>
        <Text style={ui.title} numberOfLines={1}>{t(locale, 'home.greeting', { name: context?.user.displayName ?? '' })}</Text>
        <Text style={ui.subtitle}>{formatDate(locale, new Date(), { dateStyle: 'full' })}</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={t(locale, 'apps.title')} onPress={() => setDrawer(true)} hitSlop={10} style={{ width: 44, height: 44, borderRadius: 12, backgroundColor: '#eef2ff', alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontSize: 22, color: '#4338ca' }}>☰</Text>
      </Pressable>
    </View>
    {codes.includes('attendance.punch') && <PunchCard />}
    {!!context?.user.employeeId && <><Text style={ui.section}>{t(locale, 'home.calendar')}</Text><AttendanceCalendar compact onOpen={onAttendance} /></>}
    <Text style={ui.section}>{t(locale, 'home.common_apps')}</Text>
    <View style={ui.card}><AppGrid apps={shortcuts} onOpen={onOpen} extra={{ label: t(locale, 'home.all_apps'), onPress: () => setDrawer(true) }} /></View>
    <AppDrawer visible={drawer} codes={codes} onClose={() => setDrawer(false)} onOpen={onOpen} />
  </ScrollView>;
}
