import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { useSession } from '../src/session';
import { Action, ui } from '../src/ui';
import { PasswordChangeScreen } from './PasswordChangeScreen';
import { useLocale } from '../src/i18n';
export function LoginScreen() {
  const { login, passwordChangeRequired } = useSession();
  const { locale, setLocale, t } = useLocale();
  const [account, setAccount] = useState(''), [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const submit = async () => {
    if (busy) return;
    setBusy(true); setError('');
    try { await login(account, password); setPassword(''); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Login failed'); }
    finally { setBusy(false); }
  };
  if (passwordChangeRequired) return <PasswordChangeScreen />;
  return <KeyboardAvoidingView style={ui.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[ui.content, { paddingTop: 64 }]}>
    <Text style={ui.subtitle}>NORTHSTAR HR</Text><Text style={ui.title}>{t(locale, 'auth.employee_portal')}</Text><Action title={t(locale, 'auth.language')} secondary onPress={()=>setLocale(locale==='pt-BR'?'zh-CN':'pt-BR')} /><Text style={ui.subtitle}>{t(locale, 'auth.subtitle')}</Text>
    <View style={ui.card}>
      <Text style={ui.label}>{t(locale, 'auth.account')}</Text><TextInput accessibilityLabel={t(locale, 'auth.account')} placeholder={t(locale, 'auth.account_placeholder')} style={ui.input} value={account} onChangeText={setAccount} autoCapitalize="none" autoCorrect={false} textContentType="username" maxLength={254} editable={!busy} />
      <Text style={ui.label}>{t(locale, 'auth.password')}</Text><TextInput accessibilityLabel={t(locale, 'auth.password')} placeholder={t(locale, 'auth.password_placeholder')} style={ui.input} value={password} onChangeText={setPassword} secureTextEntry textContentType="password" autoCapitalize="none" maxLength={256} editable={!busy} onSubmitEditing={submit} />
      {!!error && <Text accessibilityRole="alert" style={ui.error}>{error}</Text>}<Action title={busy ? t(locale, 'auth.login_progress') : t(locale, 'auth.login')} onPress={submit} disabled={busy || !account.trim() || password.length < 8} />
    </View><Text style={ui.subtitle}>{t(locale, 'auth.login_help')}</Text>
  </ScrollView></KeyboardAvoidingView>;
}
