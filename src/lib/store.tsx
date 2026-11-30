import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { MetaInfo, Project, Snapshot, Task } from '../../shared/types';
import { api } from './api';

export interface Toast {
  id: number;
  kind: 'info' | 'success' | 'error';
  text: string;
}

interface StoreValue {
  snapshot: Snapshot | null;
  meta: MetaInfo | null;
  loading: boolean;
  error: string | null;
  refreshing: boolean;
  projects: Project[];
  /** All projects including hidden ones. */
  allProjects: Project[];
  tasks: Task[];
  projectById: Map<string, Project>;
  taskById: Map<string, Task>;
  refresh: (projectId?: string) => Promise<void>;
  apply: (p: Promise<Snapshot>, success?: string) => Promise<boolean>;
  toasts: Toast[];
  toast: (text: string, kind?: Toast['kind']) => void;
  dismiss: (id: number) => void;
  theme: 'dark' | 'light';
  setTheme: (t: 'dark' | 'light') => void;
}

const Ctx = createContext<StoreValue | null>(null);

function initialTheme(): 'dark' | 'light' {
  try {
    const t = localStorage.getItem('tracker.theme');
    if (t === 'light' || t === 'dark') return t;
  } catch {
    /* storage unavailable */
  }
  return 'dark';
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [meta, setMeta] = useState<MetaInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [theme, setThemeState] = useState<'dark' | 'light'>(initialTheme);
  const versionRef = useRef(0);
  const toastId = useRef(0);

  const toast = useCallback((text: string, kind: Toast['kind'] = 'info') => {
    const id = ++toastId.current;
    setToasts((t) => [...t, { id, kind, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 7000 : 3800);
  }, []);
  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const accept = useCallback((s: Snapshot) => {
    versionRef.current = s.version;
    setSnapshot(s);
    setError(null);
  }, []);

  const load = useCallback(async () => {
    try {
      accept(await api.snapshot());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [accept]);

  useEffect(() => {
    load();
  }, [load]);

  // Poll the cheap meta endpoint; fetch the snapshot only when its version changes
  // (auto-refresh scans run on the server).
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const m = await api.meta();
        if (!alive) return;
        setMeta(m);
        if (m.version && m.version !== versionRef.current && !m.scanning) await load();
      } catch {
        /* server restarting; next tick will retry */
      }
    };
    tick();
    const h = setInterval(tick, 15000);
    return () => {
      alive = false;
      clearInterval(h);
    };
  }, [load]);

  const refresh = useCallback(
    async (projectId?: string) => {
      setRefreshing(true);
      try {
        accept(await api.refresh(projectId));
        toast(projectId ? 'Project rescanned' : 'Portfolio rescanned', 'success');
        setMeta(await api.meta());
      } catch (e) {
        toast(`Refresh failed: ${(e as Error).message}`, 'error');
      } finally {
        setRefreshing(false);
      }
    },
    [accept, toast],
  );

  const apply = useCallback(
    async (p: Promise<Snapshot>, success?: string) => {
      try {
        accept(await p);
        if (success) toast(success, 'success');
        return true;
      } catch (e) {
        toast((e as Error).message, 'error');
        return false;
      }
    },
    [accept, toast],
  );

  const setTheme = useCallback((t: 'dark' | 'light') => {
    setThemeState(t);
    try {
      localStorage.setItem('tracker.theme', t);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  const value = useMemo<StoreValue>(() => {
    const allProjects = snapshot?.projects ?? [];
    const projects = allProjects.filter((p) => !p.hidden);
    const tasks = projects.flatMap((p) => p.tasks);
    return {
      snapshot,
      meta,
      loading,
      error,
      refreshing: refreshing || !!meta?.scanning,
      projects,
      allProjects,
      tasks,
      projectById: new Map(allProjects.map((p) => [p.id, p])),
      taskById: new Map(allProjects.flatMap((p) => p.tasks).map((t) => [t.id, t])),
      refresh,
      apply,
      toasts,
      toast,
      dismiss,
      theme,
      setTheme,
    };
  }, [snapshot, meta, loading, error, refreshing, refresh, apply, toasts, toast, dismiss, theme, setTheme]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore(): StoreValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useStore outside provider');
  return v;
}
