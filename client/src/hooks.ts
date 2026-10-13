import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from './api';

export interface Loadable<T> {
  data: T | null;
  error: ApiError | null;
  loading: boolean;
  reload: () => Promise<void>;
}

/** Fetches a GET endpoint; re-fetches when the path changes. Pass null to skip. */
export function useApi<T = any>(path: string | null): Loadable<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState<boolean>(!!path);
  const latest = useRef(path);
  latest.current = path;

  const load = useCallback(async () => {
    if (!path) return;
    setLoading(true);
    try {
      const d = await api<T>(path);
      if (latest.current === path) {
        setData(d);
        setError(null);
      }
    } catch (e) {
      if (latest.current === path) setError(e as ApiError);
    } finally {
      if (latest.current === path) setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    void load();
  }, [load]);

  return { data, error, loading, reload: load };
}

/**
 * After a failed save, move keyboard focus to the first invalid field, or to the error
 * message when no single field is at fault. Runs after React has rendered the errors.
 */
export function focusFirstError() {
  setTimeout(() => {
    const target = document.querySelector<HTMLElement>('main [aria-invalid="true"], .login-form [aria-invalid="true"]') ?? document.querySelector<HTMLElement>('main [role="alert"], .login-form [role="alert"]');
    if (!target) return;
    if (!target.matches('input, select, textarea, button, a')) target.tabIndex = -1;
    target.focus();
  }, 50);
}

/** Wraps a mutation: tracks pending state and field errors; returns true only on success. */
export function useMutation() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const run = useCallback(async (fn: () => Promise<unknown>): Promise<boolean> => {
    setPending(true);
    setError(null);
    try {
      await fn();
      return true;
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(0, (e as Error).message ?? 'Network error. Nothing was saved.', 'network'));
      focusFirstError();
      return false;
    } finally {
      setPending(false);
    }
  }, []);
  return { pending, error, setError, run, fieldError: (k: string) => error?.fields?.[k] };
}
