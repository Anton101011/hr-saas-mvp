import { useCallback, useEffect, useState } from 'react';
import { useSession } from './session';
import { useLocale } from './i18n';

export function useRemote<T>(path: string | null) {
  const { api } = useSession();
  const failed = useLocale().locale === 'pt-BR' ? 'Falha ao carregar' : '读取失败';
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion(value => value + 1), []);
  useEffect(() => {
    if (!api || !path) { setData(null); setError(''); setLoading(false); return; }
    const controller = new AbortController();
    let active = true;
    setLoading(true); setError(''); setData(null);
    api.request<T>(path, { signal: controller.signal }).then(result => { if (active) setData(result); })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : failed); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [api, path, version, failed]);
  return { data, error, loading, reload };
}
