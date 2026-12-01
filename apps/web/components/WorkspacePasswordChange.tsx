'use client';
import { useState } from 'react';
import { formData } from './workspace-api';
export function WorkspacePasswordChange({ changePassword, cancel, force = true }: { force?: boolean; changePassword: (currentPassword: string, newPassword: string) => Promise<void>; cancel: () => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const content = <div className={force ? "login-card" : undefined}>
    <h2>{force ? '必须修改密码' : '修改登录密码'}</h2><p>新密码需为 9 至 128 个字符，且与当前密码不同。密码中的空格会保留。</p>
    {error && <p role="alert" className="notice">{error}</p>}
    <form aria-label="修改登录密码" onSubmit={async event => {
      const data = formData(event), currentPassword = String(data.currentPassword ?? ''), newPassword = String(data.newPassword ?? ''), confirmation = String(data.confirmation ?? '');
      if (busy) return;
      setError('');
      if (!currentPassword || currentPassword.length > 256 || newPassword.length < 9 || newPassword.length > 128 || !newPassword.trim() || newPassword === currentPassword) { setError('请填写当前密码，并设置与当前不同的 9 至 128 字符新密码。'); return; }
      if (newPassword !== confirmation) { setError('两次填写的新密码不一致。'); return; }
      setBusy(true);
      try { await changePassword(currentPassword, newPassword); }
      catch (failure) { setError(failure instanceof Error ? failure.message : '修改失败，请重试'); }
      finally { setBusy(false); }
    }}>
      <label htmlFor="change-current">当前密码</label><input id="change-current" name="currentPassword" type="password" autoComplete="current-password" required minLength={1} maxLength={256} disabled={busy} />
      <label htmlFor="change-new">新密码</label><input id="change-new" name="newPassword" type="password" autoComplete="new-password" required minLength={9} maxLength={128} disabled={busy} />
      <label htmlFor="change-confirm">确认新密码</label><input id="change-confirm" name="confirmation" type="password" autoComplete="new-password" required minLength={9} maxLength={128} disabled={busy} />
      <button className="primary" disabled={busy}>{busy ? '正在修改…' : '修改密码并重新登录'}</button>
      <button type="button" disabled={busy} onClick={cancel}>{force ? '返回登录' : '取消修改'}</button>
    </form>
  </div>;
  return force ? <main className="login-shell"><section className="login-intro"><h1>设置新密码</h1><p>首次登录或密码重置后，请先设置自己的密码，然后重新登录。</p></section><section className="login-main">{content}</section></main> : <section className="panel" aria-label="修改登录密码">{content}</section>;
}
