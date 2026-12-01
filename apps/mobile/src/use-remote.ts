import { useCallback, useEffect, useState } from 'react';
import { useSession } from './session';

export function useRemote<T>(path: string | null) {
  const { api } = useSession();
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
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : '读取失败'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [api, path, version]);
  return { data, error, loading, reload };
}
