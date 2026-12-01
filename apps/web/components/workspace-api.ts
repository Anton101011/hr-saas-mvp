import { useEffect, useState } from 'react';
export type WorkspaceApi = <T>(path: string, method?: string, body?: unknown) => Promise<T>;
export type WorkspaceMutation = (work: () => Promise<unknown>) => Promise<void>;
export type ApiFieldError = { field: string; rules: string[] };
export class WorkspaceApiError extends Error {
  constructor(message: string, public readonly status: number, public readonly code: string, public readonly fieldErrors: ApiFieldError[] = []) { super(message); }
}
export function useWorkspaceData<T>(api: WorkspaceApi, path: string | null, revision = 0) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    let active = true;
    setData(null); setError('');
    if (!path) return;
    setLoading(true);
    api<T>(path).then(value => { if (active) setData(value); }).catch(reason => { if (active) setError(reason.message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [api, path, revision]);
  return { data, error, loading };
}
export function formData(event: React.FormEvent<HTMLFormElement>) {
  event.preventDefault(); return Object.fromEntries(new FormData(event.currentTarget));
}
