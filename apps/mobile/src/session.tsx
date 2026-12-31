import { createContext, PropsWithChildren, useCallback, useContext, useMemo, useState } from 'react';
import type { UserContext, LoginResult, ChangePasswordResult } from '@northstar/contracts';
import { ApiClient } from './api';
import { mobileApiBase } from './config';
import { useLocale } from './i18n';

type Session = { token: string; baseUrl: string; context: UserContext };
type SessionValue = { context: UserContext | null; api: ApiClient | null; login: (account: string, password: string) => Promise<void>; logout: () => void; refreshContext: () => Promise<void>; passwordChangeRequired: boolean; changePassword: (currentPassword: string, newPassword: string) => Promise<void> };
const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: PropsWithChildren) {
  const { locale, setLocale } = useLocale();
  // Memory-only: remember-me requires Keychain and revocable refresh tokens.
  const [session, setSession] = useState<Session | null>(null);
  const [passwordToken, setPasswordToken] = useState<string | null>(null);
  const logout = useCallback(() => { setSession(null); setPasswordToken(null); setLocale('pt-BR'); }, [setLocale]);
  const token = session?.token;
  const baseUrl = session?.baseUrl;
  const api = useMemo(() => token && baseUrl ? new ApiClient(baseUrl, token, () => setSession(current => current?.token === token ? null : current), locale) : null, [token, baseUrl, locale]);
  const login = useCallback(async (account: string, password: string) => {
    const normalized = mobileApiBase;
    const result = await new ApiClient(normalized, null, undefined, locale).request<LoginResult>('/auth/login', { method: 'POST', body: JSON.stringify({ account: account.trim(), password }) });
    if (result.passwordChangeRequired) { setSession(null); setPasswordToken(result.accessToken); return; }
    setPasswordToken(null);
    const context = await new ApiClient(normalized, result.accessToken, undefined, locale).request<UserContext>('/me');
    if (context.user.uiLocale) setLocale(context.user.uiLocale);
    setSession({ token: result.accessToken, baseUrl: normalized, context });
  }, [locale, setLocale]);
  const refreshContext = useCallback(async () => {
    if (!api || !token) return;
    const context = await api.request<UserContext>('/me');
    setSession(current => current?.token === token ? { ...current, context } : current);
  }, [api, token]);
  const changePassword = useCallback(async (currentPassword: string, newPassword: string) => {
    const access = passwordToken || token;
    const pt = locale === 'pt-BR';
    if (!access) throw Error(pt ? 'Entre novamente para alterar a senha.' : '请重新登录后修改密码。');
    const client = new ApiClient(mobileApiBase, access, () => { setPasswordToken(current => current === access ? null : current); setSession(current => current?.token === access ? null : current); }, locale);
    const result = await client.request<ChangePasswordResult>('/auth/password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) });
    if (!result.changed || !result.reauthenticate) throw Error(pt ? 'Não foi possível confirmar a troca de senha. Entre novamente.' : '密码修改结果无效，请重新登录确认。');
    setPasswordToken(current => current === access ? null : current); setSession(current => current?.token === access ? null : current);
  }, [locale, passwordToken, token]);
  return <SessionContext.Provider value={{ context: session?.context ?? null, api, login, logout, refreshContext, passwordChangeRequired: !!passwordToken, changePassword }}>{children}</SessionContext.Provider>;
}
export function useSession() {
  const value = useContext(SessionContext);
  if (!value) throw new Error('SessionProvider is required');
  return value;
}
