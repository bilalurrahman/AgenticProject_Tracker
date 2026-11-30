import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

/** Overlays (task drawer, document viewer) live in the URL so they are linkable and survive refresh. */
export function useOverlay() {
  const [sp, setSp] = useSearchParams();
  const openTask = useCallback(
    (id: string) => {
      const n = new URLSearchParams(sp);
      n.set('task', id);
      n.delete('doc');
      setSp(n);
    },
    [sp, setSp],
  );
  const openDoc = useCallback(
    (projectId: string, path: string, line?: number) => {
      const n = new URLSearchParams(sp);
      n.set('doc', `${projectId}|${path}|${line ?? ''}`);
      setSp(n);
    },
    [sp, setSp],
  );
  const close = useCallback(
    (key: 'task' | 'doc') => {
      const n = new URLSearchParams(sp);
      n.delete(key);
      setSp(n);
    },
    [sp, setSp],
  );
  return { openTask, openDoc, close, params: sp };
}

/** A single URL query parameter as state. */
export function useParam(key: string, fallback = ''): [string, (v: string) => void] {
  const [sp, setSp] = useSearchParams();
  const value = sp.get(key) ?? fallback;
  const set = useCallback(
    (v: string) => {
      const n = new URLSearchParams(sp);
      if (!v || v === fallback) n.delete(key);
      else n.set(key, v);
      setSp(n, { replace: true });
    },
    [sp, setSp, key, fallback],
  );
  return [value, set];
}
