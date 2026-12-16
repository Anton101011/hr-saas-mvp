import { catalogs, type Locale, type TranslationKey } from './catalogs.js';

export { catalogs };
export type { Locale, TranslationKey };
export { payrollLabel, payrollStatus } from './payroll.js';
export { approvalLabel } from './approval.js';
export { timeLabel, formatMinutes } from './time.js';
export { brPayrollLabel, formatBrl } from './payroll-br.js';

export function t(locale: Locale, key: string, values: Record<string, string | number> = {}): string {
  const catalog = catalogs[locale] as Record<string, string>;
  const fallback = catalogs['pt-BR'] as Record<string, string>;
  const message = catalog[key] ?? fallback[key] ?? key;
  return message.replace(/\{([^}]+)\}/g, (placeholder, name: string) => String(values[name] ?? placeholder));
}

export function formatDate(locale: Locale, value: Date | string | number, options?: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(locale, options).format(value instanceof Date ? value : new Date(value));
}

export function formatNumber(locale: Locale, value: number, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(locale, options).format(value);
}

const apiErrorKeys: Record<string, string> = {
  VALIDATION_ERROR: 'api.error.validation',
  UNAUTHENTICATED: 'api.error.unauthenticated',
  FORBIDDEN: 'api.error.forbidden',
  NOT_FOUND: 'api.error.not_found',
  CONFLICT: 'api.error.conflict',
  RATE_LIMITED: 'api.error.rate_limited',
  INTERNAL_ERROR: 'api.error.internal',
  REQUEST_ERROR: 'api.error.request',
  NETWORK_ERROR: 'api.error.network',
  TIMEOUT: 'api.error.timeout',
  SESSION_CHANGED: 'api.error.session_changed',
};

const apiErrorByStatus: Record<number, string> = {
  400: 'VALIDATION_ERROR', 401: 'UNAUTHENTICATED', 403: 'FORBIDDEN', 404: 'NOT_FOUND',
  409: 'CONFLICT', 422: 'VALIDATION_ERROR', 429: 'RATE_LIMITED',
};

export function apiErrorMessage(locale: Locale, codeOrStatus: string | number): string {
  const code = typeof codeOrStatus === 'number'
    ? apiErrorByStatus[codeOrStatus] ?? (codeOrStatus >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR')
    : codeOrStatus;
  return t(locale, apiErrorKeys[code] ?? 'api.error.request');
}
