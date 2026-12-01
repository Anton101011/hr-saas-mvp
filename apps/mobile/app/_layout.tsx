import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SessionProvider } from '../src/session';
import { LocaleProvider } from '../src/i18n';

export default function RootLayout() {
  return <SafeAreaProvider><LocaleProvider><SessionProvider><StatusBar style="auto" /><Stack screenOptions={{ headerShown: false }} /></SessionProvider></LocaleProvider></SafeAreaProvider>;
}
