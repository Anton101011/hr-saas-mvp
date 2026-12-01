import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { useSession } from '../src/session';
import { Action, ui } from '../src/ui';
import { useLocale } from '../src/i18n';
export function PasswordChangeScreen({ force = true, onCancel }: { force?: boolean; onCancel?: () => void } = {}) {
  const { changePassword, logout } = useSession();
  const { locale, t } = useLocale();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const submit = async () => {
    if (busy) return;
    setError('');
    if (!currentPassword || currentPassword.length > 256 || newPassword.length < 9 || newPassword.length > 128 || !newPassword.trim() || currentPassword === newPassword) { setError(t(locale, 'password.invalid')); return; }
    if (newPassword !== confirmation) { setError(t(locale, 'password.mismatch')); return; }
    setBusy(true);
    try { await changePassword(currentPassword, newPassword); if (!force) onCancel?.(); }
    catch { setError(t(locale, 'password.operation_failed')); }
    finally { setBusy(false); }
  };
  return <KeyboardAvoidingView style={ui.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><ScrollView contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
    <Text style={ui.title}>{t(locale, force ? 'password.force_title' : 'password.title')}</Text><Text style={ui.subtitle}>{t(locale, 'password.help')}</Text>
    <View style={ui.card}>
      <Text style={ui.label}>{t(locale, 'password.current')}</Text><TextInput accessibilityLabel={t(locale, 'password.current')} style={ui.input} secureTextEntry autoCapitalize="none" autoCorrect={false} textContentType="password" value={currentPassword} onChangeText={setCurrentPassword} maxLength={256} editable={!busy} />
      <Text style={ui.label}>{t(locale, 'password.new')}</Text><TextInput accessibilityLabel={t(locale, 'password.new')} style={ui.input} secureTextEntry autoCapitalize="none" autoCorrect={false} textContentType="newPassword" value={newPassword} onChangeText={setNewPassword} maxLength={128} editable={!busy} />
      <Text style={ui.label}>{t(locale, 'password.confirm')}</Text><TextInput accessibilityLabel={t(locale, 'password.confirm')} style={ui.input} secureTextEntry autoCapitalize="none" autoCorrect={false} textContentType="newPassword" value={confirmation} onChangeText={setConfirmation} maxLength={128} editable={!busy} onSubmitEditing={submit} />
      {!!error && <Text accessibilityRole="alert" style={ui.error}>{error}</Text>}
      <Action title={busy ? t(locale, 'password.saving') : t(locale, 'password.submit')} disabled={busy} onPress={submit} />{(force || onCancel) && <Action title={force ? t(locale, 'password.return_login') : t(locale, 'password.cancel')} secondary disabled={busy} onPress={force ? logout : onCancel!} />}
    </View>
  </ScrollView></KeyboardAvoidingView>;
}
