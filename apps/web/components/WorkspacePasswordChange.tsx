'use client';
import { useState } from 'react';
import { formData } from './workspace-api';
import { useLocale } from './i18n/LocaleProvider';
export function WorkspacePasswordChange({ changePassword, cancel, force = true }: { force?: boolean; changePassword: (currentPassword: string, newPassword: string) => Promise<void>; cancel: () => void }) {
  const { locale, t } = useLocale(), m = (key: string) => t(locale, `password.${key}`);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const content = <div className={force ? "login-card" : undefined}>
    <h2>{force ? m('force_title') : m('title')}</h2><p>{m('help')}</p>
    {error && <p role="alert" className="notice">{error}</p>}
    <form aria-label={m('title')} onSubmit={async event => {
      const data = formData(event), currentPassword = String(data.currentPassword ?? ''), newPassword = String(data.newPassword ?? ''), confirmation = String(data.confirmation ?? '');
      if (busy) return;
      setError('');
      if (!currentPassword || currentPassword.length > 256 || newPassword.length < 9 || newPassword.length > 128 || !newPassword.trim() || newPassword === currentPassword) { setError(m('invalid')); return; }
      if (newPassword !== confirmation) { setError(m('mismatch')); return; }
      setBusy(true);
      try { await changePassword(currentPassword, newPassword); }
      catch (failure) { setError(failure instanceof Error ? failure.message : m('operation_failed')); }
      finally { setBusy(false); }
    }}>
      <label htmlFor="change-current">{m('current')}</label><input id="change-current" name="currentPassword" type="password" autoComplete="current-password" required minLength={1} maxLength={256} disabled={busy} />
      <label htmlFor="change-new">{m('new')}</label><input id="change-new" name="newPassword" type="password" autoComplete="new-password" required minLength={9} maxLength={128} disabled={busy} />
      <label htmlFor="change-confirm">{m('confirm')}</label><input id="change-confirm" name="confirmation" type="password" autoComplete="new-password" required minLength={9} maxLength={128} disabled={busy} />
      <button className="primary" disabled={busy}>{busy ? m('saving') : m('submit')}</button>
      <button type="button" disabled={busy} onClick={cancel}>{force ? m('return_login') : m('cancel')}</button>
    </form>
  </div>;
  return force ? <main className="login-shell"><section className="login-intro"><h1>{m('set_title')}</h1><p>{m('set_hint')}</p></section><section className="login-main">{content}</section></main> : <section className="panel" aria-label={m('title')}>{content}</section>;
}
