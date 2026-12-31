import { apiErrorMessage, type Locale } from '@northstar/i18n';

export class ApiError extends Error {
  constructor(message: string, public readonly status = 0, public readonly code?: string, public readonly fieldErrors: { field: string; rules: string[] }[] = []) { super(message); }
}

export function normalizeApiBase(value: string): string {
  const url = new URL(value.trim());
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('Endereço de API inválido / 请输入有效的 API 地址');
  return url.toString().replace(/\/+$/, '');
}

export class ApiClient {
  constructor(private readonly baseUrl: string, private readonly token: string | null, private readonly onUnauthorized: () => void = () => {}, private readonly locale: Locale = 'pt-BR') {}
  async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const controller = new AbortController();
    const abort = () => controller.abort();
    init.signal?.addEventListener('abort', abort);
    if (init.signal?.aborted) controller.abort();
    const timeout = setTimeout(abort, 15000);
    try {
      const response = await fetch(`${this.baseUrl}${path}`, { ...init, signal: controller.signal,
        headers: { Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}), ...init.headers } });
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        if (response.status === 401 && this.token) this.onUnauthorized();
        const code = typeof body?.code === 'string' ? body.code : undefined;
        throw new ApiError(apiErrorMessage(this.locale, code ?? response.status), response.status, code, Array.isArray(body?.fieldErrors) ? body.fieldErrors : []);
      }
      return body as T;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      const code = controller.signal.aborted ? 'TIMEOUT' : 'NETWORK_ERROR';
      throw new ApiError(apiErrorMessage(this.locale, code), 0, code);
    } finally { clearTimeout(timeout); init.signal?.removeEventListener('abort', abort); }
  }
}
