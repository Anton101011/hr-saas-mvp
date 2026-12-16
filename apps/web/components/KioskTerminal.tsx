'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { KioskSession, TimeMarkReceipt } from '@northstar/contracts';
import { timeLabel } from '@northstar/i18n';
import { useLocale } from './i18n/LocaleProvider';

export const KIOSK_TOKEN_KEY = 'northstar.kiosk.token';
const RECEIPT_MS = 10_000;

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem' | 'removeItem'>;
type Fetcher = typeof fetch;

/** Calls the kiosk API with the device token; errors carry the server message (already user-facing). */
export async function kioskRequest<T>(fetcher: Fetcher, token: string, path: string, body?: unknown): Promise<T> {
  const response = await fetcher(`/api/v1/time/kiosk/${path}`, { method: body ? 'POST' : 'GET', headers: { 'x-kiosk-token': token, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
  const payload = await response.json().catch(() => ({})) as { message?: string | string[] };
  if (!response.ok) throw Object.assign(new Error(Array.isArray(payload.message) ? payload.message.join('; ') : payload.message ?? `HTTP ${response.status}`), { status: response.status });
  return payload as T;
}

/**
 * Hub tablet terminal: shows the clock and identifies employees by employee number and PIN. Marks are online only:
 * the PIN is checked by the server, so no PIN is ever stored on the tablet.
 */
export function KioskTerminal({ fetcher = fetch, storage }: { fetcher?: Fetcher; storage?: Storage }) {
  const { locale } = useLocale();
  const L = (key: string, values?: Record<string, string | number>): string => timeLabel(locale, key, values);
  const store = storage ?? (typeof window === 'undefined' ? null : window.localStorage);
  const [token, setToken] = useState<string>(() => store?.getItem(KIOSK_TOKEN_KEY) ?? '');
  const [session, setSession] = useState<KioskSession | null>(null);
  const [employeeNo, setEmployeeNo] = useState('');
  const [pin, setPin] = useState('');
  const [receipt, setReceipt] = useState<TimeMarkReceipt | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const nonce = useRef<string | null>(null);

  useEffect(() => { const timer = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(timer); }, []);
  useEffect(() => {
    if (!token) return;
    kioskRequest<KioskSession>(fetcher, token, 'session').then(setSession).catch((reason: Error & { status?: number }) => {
      setError(reason.message);
      if (reason.status === 401) { store?.removeItem(KIOSK_TOKEN_KEY); setToken(''); }
    });
  }, [token, fetcher, store]);
  useEffect(() => { if (!receipt) return; const timer = setTimeout(() => setReceipt(null), RECEIPT_MS); return () => clearTimeout(timer); }, [receipt]);

  const activate = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get('token') ?? '').trim();
    if (!value) return;
    store?.setItem(KIOSK_TOKEN_KEY, value); setError(''); setToken(value);
  };
  const clear = (): void => { setEmployeeNo(''); setPin(''); nonce.current = null; };
  const mark = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (busy || !employeeNo.trim() || pin.length !== 6) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { setError(L('kiosk_offline')); return; }
    // The same key is reused if the request is retried, so a lost response never creates a second mark.
    nonce.current ??= crypto.randomUUID();
    setBusy(true); setError('');
    try {
      const result = await kioskRequest<TimeMarkReceipt>(fetcher, token, 'marks', { employeeNo: employeeNo.trim(), pin, idempotencyKey: nonce.current });
      setReceipt(result); clear();
    } catch (reason) { setError((reason as Error).message); setPin(''); if ((reason as { status?: number }).status !== undefined) nonce.current = null; }
    finally { setBusy(false); }
  };
  const zone = session?.timeZone;
  const clockText = new Intl.DateTimeFormat(locale, { timeStyle: 'medium', ...(zone ? { timeZone: zone } : {}) }).format(now);
  const dateText = new Intl.DateTimeFormat(locale, { dateStyle: 'full', ...(zone ? { timeZone: zone } : {}) }).format(now);

  if (!token) return <main className="kiosk" aria-label={L('kiosk_title')}><section className="panel"><h1>{L('kiosk_title')}</h1><p>{L('kiosk_not_activated')}</p>
    {error && <p role="alert" className="notice">{error}</p>}
    <form className="form-grid" onSubmit={activate}><label>{L('kiosk_token')}<input name="token" autoComplete="off" required /></label><button className="primary">{L('kiosk_activate')}</button></form></section></main>;

  return <main className="kiosk" aria-label={L('kiosk_title')}><section className="panel">
    <h1>{L('kiosk_title')}{session ? ` · ${session.site?.name ?? session.name}` : ''}</h1>
    {session && <p className="muted">{session.clock.employerName ?? ''} · REP-P {session.clock.code}</p>}
    <p style={{ fontSize: '3rem', fontWeight: 700, margin: '8px 0' }} aria-live="off">{clockText}</p><p className="muted">{dateText}</p>
    {receipt ? <article className="budget-card" role="status" aria-label={L('receipt')}>
      <h2>{L('kiosk_done')} · {L('nsr')} {receipt.receipt.nsr}</h2>
      <p>{receipt.receipt.employeeName} {receipt.receipt.employeeDocument ?? ''}</p>
      <p>{receipt.receipt.localTime} · {receipt.receipt.employerName ?? ''} {receipt.receipt.employerDocument ?? ''}</p>
      <p className="muted"><code>{receipt.receipt.hash}</code></p>
      <button className="primary" onClick={() => setReceipt(null)}>OK</button>
    </article> : <form className="form-grid" onSubmit={event => void mark(event)}>
      <label>{L('kiosk_employee_no')}<input name="employeeNo" value={employeeNo} onChange={event => setEmployeeNo(event.target.value)} autoComplete="off" maxLength={40} required /></label>
      <label>{L('kiosk_pin')}<input name="pin" type="password" inputMode="numeric" pattern="\d{6}" maxLength={6} value={pin} onChange={event => setPin(event.target.value.replace(/\D/g, '').slice(0, 6))} autoComplete="off" required /></label>
      <div className="chart-toolbar" aria-label={L('kiosk_pin')}>{['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'].map(digit => <button type="button" key={digit} disabled={busy || pin.length >= 6} onClick={() => setPin(value => (value + digit).slice(0, 6))}>{digit}</button>)}<button type="button" onClick={() => setPin(value => value.slice(0, -1))}>⌫</button></div>
      <button className="primary" disabled={busy || !employeeNo.trim() || pin.length !== 6}>{L('kiosk_mark')}</button><button type="button" onClick={clear}>{L('kiosk_clear')}</button>
    </form>}
    {error && <p role="alert" className="notice">{error}</p>}
    <p><button type="button" className="link" onClick={() => { if (window.confirm(L('kiosk_unlink'))) { store?.removeItem(KIOSK_TOKEN_KEY); setToken(''); setSession(null); } }}>{L('kiosk_unlink')}</button></p>
  </section></main>;
}
