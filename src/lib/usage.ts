import { useCallback, useEffect, useState } from 'react';
import type { UsageReport } from '../../shared/types';
import { api } from './api';
import { useStore } from './store';

const FRESH_MS = 30_000;
let cache: { at: number; version: number; report: UsageReport } | null = null;
let pending: Promise<UsageReport> | null = null;

function fetchUsage(): Promise<UsageReport> {
  pending ??= api.usage().finally(() => {
    pending = null;
  });
  return pending;
}

/**
 * Token usage, shared by every page that shows it. Fetched again when the scan changes or the
 * copy is older than 30 seconds (the server only rereads transcripts that grew).
 */
export function useUsage(): { report: UsageReport | null; error: string | null; reload: () => void; reloading: boolean } {
  const { snapshot } = useStore();
  const version = snapshot?.version ?? 0;
  const [report, setReport] = useState<UsageReport | null>(cache?.report ?? null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [reloading, setReloading] = useState(false);

  useEffect(() => {
    if (!snapshot) return;
    if (tick === 0 && cache && cache.version === version && Date.now() - cache.at < FRESH_MS) {
      setReport(cache.report);
      return;
    }
    let live = true;
    setReloading(true);
    fetchUsage()
      .then((r) => {
        cache = { at: Date.now(), version, report: r };
        if (live) {
          setReport(r);
          setError(null);
        }
      })
      .catch((e: Error) => live && setError(e.message))
      .finally(() => live && setReloading(false));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, tick, !!snapshot]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { report, error, reload, reloading };
}

export type UsageMetric = 'tokens' | 'cost';
const METRIC_KEY = 'tracker.usageMetric';

/** Whether usage charts and rankings show tokens or estimated cost; remembered per browser. */
export function useUsageMetric(): [UsageMetric, (m: UsageMetric) => void] {
  const [metric, setMetric] = useState<UsageMetric>(() => {
    try {
      return localStorage.getItem(METRIC_KEY) === 'cost' ? 'cost' : 'tokens';
    } catch {
      return 'tokens';
    }
  });
  const set = useCallback((m: UsageMetric) => {
    setMetric(m);
    try {
      localStorage.setItem(METRIC_KEY, m);
    } catch {
      /* storage unavailable: the choice lasts until the page closes */
    }
  }, []);
  return [metric, set];
}
