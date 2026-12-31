import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocale } from './i18n';

export const ui = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#f6f8fc' }, content: { padding: 20, paddingBottom: 40, gap: 14 },
  title: { color: '#182238', fontSize: 26, fontWeight: '700' }, subtitle: { color: '#64748b', fontSize: 14, lineHeight: 21 },
  section: { color: '#182238', fontSize: 18, fontWeight: '700', marginTop: 12 },
  card: { padding: 18, borderRadius: 14, backgroundColor: '#fff', borderWidth: 1, borderColor: '#e5e9f2', gap: 8 },
  label: { color: '#312e81', fontSize: 16, fontWeight: '600' }, body: { color: '#475569', fontSize: 14, lineHeight: 21 },
  input: { minHeight: 48, borderWidth: 1, borderColor: '#d8dfeb', borderRadius: 10, paddingHorizontal: 13, paddingVertical: 11, backgroundColor: '#fff', color: '#182238', fontSize: 15 },
  row: { flexDirection: 'row', gap: 10, flexWrap: 'wrap', alignItems: 'center' }, error: { padding: 14, color: '#9a2e25', backgroundColor: '#fff0eb', borderRadius: 10, lineHeight: 20 },
});
export function Action({ title, onPress, disabled = false, secondary = false }: { title: string; onPress: () => void; disabled?: boolean; secondary?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} onPress={onPress} disabled={disabled} style={({ pressed }) => ({ minHeight: 44, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 10, backgroundColor: secondary ? '#eef2ff' : '#4f46e5', opacity: disabled ? 0.45 : pressed ? 0.7 : 1, alignItems: 'center', justifyContent: 'center' })}><Text style={{ color: secondary ? '#4338ca' : '#fff', fontWeight: '600' }}>{title}</Text></Pressable>;
}
export function RemoteStatus({ loading, error, reload }: { loading: boolean; error: string; reload: () => void }) {
  const pt = useLocale().locale === 'pt-BR';
  return <View style={{ gap: 10 }}>{loading && <ActivityIndicator accessibilityLabel={pt ? 'Carregando' : '加载中'} color="#4f46e5" />}{!!error && <><Text accessibilityRole="alert" style={ui.error}>{error}</Text><Action title={pt ? 'Recarregar' : '重新加载'} onPress={reload} secondary /></>}</View>;
}
