import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import type { TranslationKey } from '@northstar/i18n';
import { useLocale } from '../src/i18n';
import { ui } from '../src/ui';

export type Page = 'clock' | 'leave' | 'correction' | 'payroll' | 'certificates' | 'learning' | 'training' | 'performance' | 'talent' | 'risk' | 'services'
  | 'organization' | 'employment' | 'standards' | 'hc' | 'costs' | 'projects' | 'profile' | 'permissions' | 'password';
export type AppEntry = { page: Page; label: TranslationKey; icon: string; color: string; allowed: (codes: string[]) => boolean };

const any = (): boolean => true, has = (code: string) => (codes: string[]): boolean => codes.includes(code), prefixed = (prefix: string) => (codes: string[]): boolean => codes.some(code => code.startsWith(prefix));
/** Every function of the app, by area: the single list behind the home shortcuts and the drawer. */
export const APP_GROUPS: { title: TranslationKey; apps: AppEntry[] }[] = [
  { title: 'apps.attendance', apps: [
    { page: 'clock', label: 'nav.time_clock', icon: '◷', color: '#4f46e5', allowed: has('attendance.punch') },
    { page: 'leave', label: 'attendance.leave_tab', icon: '✈', color: '#0891b2', allowed: any },
    { page: 'correction', label: 'attendance.correction_tab', icon: '✎', color: '#d97706', allowed: any },
  ] },
  { title: 'apps.pay', apps: [
    { page: 'payroll', label: 'nav.payroll', icon: 'R$', color: '#059669', allowed: has('payroll.read_self') },
    { page: 'certificates', label: 'home.certificate_request', icon: '▤', color: '#2563eb', allowed: prefixed('certificates.') },
  ] },
  { title: 'apps.growth', apps: [
    { page: 'training', label: 'nav.training', icon: '✦', color: '#7c3aed', allowed: has('training.read') },
    { page: 'learning', label: 'nav.learning', icon: '❏', color: '#9333ea', allowed: has('learning.read') },
    { page: 'performance', label: 'nav.performance', icon: '★', color: '#ea580c', allowed: has('performance.read_self') },
    { page: 'talent', label: 'nav.talent', icon: '▲', color: '#db2777', allowed: has('talent.read_self') },
  ] },
  { title: 'apps.org', apps: [
    { page: 'organization', label: 'nav.organization', icon: '⌘', color: '#0f766e', allowed: any },
    { page: 'employment', label: 'home.employment', icon: '◫', color: '#0369a1', allowed: any },
    { page: 'standards', label: 'nav.org_standards', icon: '≡', color: '#475569', allowed: any },
    { page: 'hc', label: 'nav.hc', icon: '＋', color: '#4338ca', allowed: any },
    { page: 'costs', label: 'nav.my_cost_allocations', icon: '◔', color: '#b45309', allowed: any },
    { page: 'projects', label: 'nav.my_projects', icon: '◇', color: '#be123c', allowed: any },
  ] },
  { title: 'apps.relations', apps: [
    { page: 'services', label: 'nav.services', icon: '☏', color: '#0284c7', allowed: prefixed('services.') },
    { page: 'risk', label: 'nav.people_risk', icon: '⚑', color: '#b91c1c', allowed: codes => codes.some(code => ['warning.read_self', 'report.submit'].includes(code)) },
  ] },
];
export const appsFor = (codes: string[]): AppEntry[] => APP_GROUPS.flatMap(group => group.apps).filter(app => app.allowed(codes));

/** A 4-column grid of app tiles; `extra` adds a last tile (the "all apps" entry on the home screen). */
export function AppGrid({ apps, onOpen, extra }: { apps: AppEntry[]; onOpen: (page: Page) => void; extra?: { label: string; onPress: () => void } }) {
  const { locale, t } = useLocale();
  const tile = (key: string, label: string, icon: string, color: string, onPress: () => void) => <Pressable key={key} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={{ width: '25%', alignItems: 'center', paddingVertical: 10, gap: 6 }}>
    <View style={{ width: 46, height: 46, borderRadius: 14, backgroundColor: `${color}1a`, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color, fontSize: 20, fontWeight: '700' }}>{icon}</Text></View>
    <Text style={{ color: '#334155', fontSize: 12, textAlign: 'center' }} numberOfLines={2}>{label}</Text>
  </Pressable>;
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
    {apps.map(app => tile(app.page, t(locale, app.label), app.icon, app.color, () => onOpen(app.page)))}
    {extra && tile('all', extra.label, '⋯', '#64748b', extra.onPress)}
  </View>;
}

/** Side drawer with every function the account may use, grouped by area. */
export function AppDrawer({ visible, codes, onClose, onOpen }: { visible: boolean; codes: string[]; onClose: () => void; onOpen: (page: Page) => void }) {
  const { locale, t } = useLocale();
  return <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
    <View style={{ flex: 1, flexDirection: 'row' }}>
      <View style={{ width: '84%', maxWidth: 420, backgroundColor: '#f6f8fc', paddingTop: 48 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingBottom: 8 }}>
          <Text style={ui.title}>{t(locale, 'apps.title')}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={t(locale, 'apps.close')} onPress={onClose} hitSlop={12}><Text style={{ fontSize: 26, color: '#64748b' }}>×</Text></Pressable>
        </View>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }}>
          {APP_GROUPS.map(group => ({ group, apps: group.apps.filter(app => app.allowed(codes)) })).filter(entry => entry.apps.length).map(({ group, apps }) => <View key={group.title} style={ui.card}>
            <Text style={ui.label}>{t(locale, group.title)}</Text>
            <AppGrid apps={apps} onOpen={page => { onClose(); onOpen(page); }} />
          </View>)}
        </ScrollView>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={t(locale, 'apps.close')} onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(15,23,42,0.45)' }} />
    </View>
  </Modal>;
}
