'use client';
import { createContext, useContext, useEffect, useState } from 'react';
import type { PropsWithChildren } from 'react';
import type { UiLocale } from '@northstar/contracts';
import { t } from '@northstar/i18n';

type LocaleContextValue = { locale: UiLocale; setLocale: (locale: UiLocale) => void; t: typeof t };
const LocaleContext = createContext<LocaleContextValue | null>(null);

export function LocaleProvider({ children }: PropsWithChildren) {
  const [locale, setLocale] = useState<UiLocale>('pt-BR');
  useEffect(() => {
    const saved = window.localStorage.getItem('northstar.uiLocale');
    if (saved === 'pt-BR' || saved === 'zh-CN') setLocale(saved);
  }, []);
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  const chooseLocale = (next: UiLocale) => {
    window.localStorage.setItem('northstar.uiLocale', next);
    setLocale(next);
  };
  return <LocaleContext.Provider value={{ locale, setLocale: chooseLocale, t }}>{children}</LocaleContext.Provider>;
}

export function useLocale() {
  const value = useContext(LocaleContext);
  if (!value) throw new Error('LocaleProvider is required');
  return value;
}
