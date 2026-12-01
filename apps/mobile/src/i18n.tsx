import { createContext, PropsWithChildren, useContext, useMemo, useState } from 'react';
import { formatDate, formatNumber, t, type Locale } from '@northstar/i18n';

type LocaleContextValue = { locale: Locale; setLocale: (locale: Locale) => void; t: typeof import('@northstar/i18n').t; formatDate: typeof formatDate; formatNumber: typeof formatNumber };
const LocaleContext = createContext<LocaleContextValue | null>(null);

export function LocaleProvider({ children }: PropsWithChildren) {
  const [locale, setLocale] = useState<Locale>('pt-BR');
  const value = useMemo(() => ({ locale, setLocale, t, formatDate, formatNumber }), [locale]);
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale() {
  const value = useContext(LocaleContext);
  if (!value) throw new Error('LocaleProvider is required');
  return value;
}
