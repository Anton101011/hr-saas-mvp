import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import type { TranslationKey } from '@northstar/i18n';
import { useSession } from '../src/session';
import { useLocale } from '../src/i18n';
import { ui } from '../src/ui';
import type { Page } from './AppDrawer';

/** "Me" tab: who I am, language, personal data, permissions and the account actions. */
export function MeScreen({ onOpen }: { onOpen: (page: Page) => void }) {
  const { context, api, logout, refreshContext } = useSession();
  const { locale, setLocale, t } = useLocale();
  if (!context) return null;
  const row = (label: TranslationKey, onPress: () => void, danger = false) => <Pressable key={label} accessibilityRole="button" onPress={onPress} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: '#eef1f6' }}>
    <Text style={{ color: danger ? '#b91c1c' : '#182238', fontSize: 15 }}>{t(locale, label)}</Text><Text style={{ color: '#94a3b8', fontSize: 18 }}>›</Text>
  </Pressable>;
  const switchLanguage = async (): Promise<void> => {
    const next = locale === 'pt-BR' ? 'zh-CN' : 'pt-BR';
    try { await api?.request('/me/preferences', { method: 'PUT', body: JSON.stringify({ uiLocale: next }) }); setLocale(next); }
    catch { Alert.alert(t(locale, 'home.language_error_title'), t(locale, 'home.language_save_failed')); }
  };
  return <ScrollView style={ui.page} contentContainerStyle={ui.content}>
    <View style={[ui.card, { flexDirection: 'row', alignItems: 'center', gap: 14 }]}>
      <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: '#4f46e5', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#fff', fontSize: 22, fontWeight: '700' }}>{context.user.displayName.slice(0, 1).toUpperCase()}</Text></View>
      <View style={{ flex: 1 }}><Text style={ui.label}>{context.user.displayName}</Text><Text style={ui.subtitle}>{context.user.roleCodes.join(' · ')}</Text></View>
    </View>
    <View style={[ui.card, { gap: 0, paddingVertical: 4 }]}>
      {row('home.change_language', () => void switchLanguage())}
      {row('home.personal_data', () => onOpen('profile'))}
      {row('home.permission_sources', () => onOpen('permissions'))}
      {row('home.refresh_permissions', () => { refreshContext().catch(error => Alert.alert(t(locale, 'attendance.operation_failed'), error instanceof Error ? error.message : String(error))); })}
      {row('nav.change_password', () => onOpen('password'))}
    </View>
    <Text style={ui.subtitle}>{t(locale, 'home.permissions_help')}</Text>
    <View style={[ui.card, { gap: 0, paddingVertical: 4 }]}>{row('nav.logout', logout, true)}</View>
  </ScrollView>;
}
