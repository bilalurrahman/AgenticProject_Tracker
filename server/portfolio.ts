// Scan orchestration: discovery → per-project analysis (bounded concurrency) → finalize with
// dashboard state → snapshot. Raw scans are kept in memory so overrides can be re-applied
// instantly, and the last snapshot is cached on disk for a fast start.

import type { ActivityEvent, MetaInfo, Project, Snapshot } from '../shared/types.ts';
import { getSettings } from './config.ts';
import { discoverProjects, type DiscoveredProject } from './scanner/discovery.ts';
import { analyzeProject, type RawProject } from './scanner/analyze.ts';
import { finalizeProject } from './scanner/finalize.ts';
import { getState } from './state.ts';
import { readJson, writeJson } from './store.ts';
import { log } from './logger.ts';

const SNAPSHOT_FILE = 'snapshot.json';
const CONCURRENCY = 4;

let raws = new Map<string, RawProject>();
let snapshot: Snapshot | null = null;
let scanning: Promise<Snapshot> | null = null;
let lastError: string | undefined;
let version = 0;
let skippedCache: Snapshot['skipped'] = [];
let scanDuration = 0;
let scanErrors: string[] = [];

async function pool<T, R>(items: T[], n: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx]);
    }
  });
  await Promise.all(workers);
  return out;
}

function buildActivity(projects: Project[]): ActivityEvent[] {
  const events: ActivityEvent[] = [];
  const horizon = Date.now() - 365 * 86400_000;
  for (const p of projects) {
    for (const c of p.git.recentCommits) {
      if (Date.parse(c.date) < horizon) continue;
      events.push({ id: `c:${p.id}:${c.hash}`, date: c.date, kind: 'commit', projectId: p.id, title: c.subject, detail: `${c.hash.slice(0, 8)} · ${c.author} · ${p.git.branch ?? ''}` });
    }
    for (const d of p.docs) {
      const date = d.lastCommitDate ?? d.modified;
      if (!d.isProgressDoc || Date.parse(date) < horizon) continue;
      events.push({ id: `d:${p.id}:${d.path}`, date, kind: 'doc', projectId: p.id, title: `${d.path} updated`, detail: d.lastCommitDate ? 'Last commit touching this file' : 'File modification time' });
    }
    const done = p.tasks.filter((t) => t.status === 'done' && t.date && Date.parse(t.date) >= horizon);
    for (const t of done.slice(0, 80)) {
      events.push({ id: `t:${t.id}`, date: t.date!, kind: 'task_done', projectId: p.id, title: t.title, detail: t.source ? `${t.source.file}:${t.source.line}` : undefined });
    }
  }
  for (const a of getState().activity) events.push(a);
  return events.sort((a, b) => Date.parse(b.date) - Date.parse(a.date)).slice(0, 2000);
}

function assemble(): Snapshot {
  const settings = getSettings();
  const state = getState();
  const projects = [...raws.values()].map((r) => finalizeProject(r, state, settings));
  projects.sort((a, b) => (a.group ?? a.name).localeCompare(b.group ?? b.name) || a.name.localeCompare(b.name));
  version++;
  snapshot = {
    version,
    generatedAt: new Date().toISOString(),
    durationMs: scanDuration,
    rootDir: settings.rootDir,
    projects,
    skipped: skippedCache,
    activity: buildActivity(projects),
    errors: scanErrors,
  };
  return snapshot;
}

function persist(): void {
  try {
    writeJson(SNAPSHOT_FILE, { savedAt: new Date().toISOString(), rootDir: getSettings().rootDir, skipped: skippedCache, durationMs: scanDuration, raws: [...raws.values()] });
  } catch (e) {
    log.warn('Could not cache snapshot', e);
  }
}

/** Load the cached raw scan from disk (if it matches the configured root). */
export function loadCache(): boolean {
  const cached = readJson<{ rootDir?: string; raws?: RawProject[]; skipped?: Snapshot['skipped']; durationMs?: number } | null>(SNAPSHOT_FILE, null);
  if (!cached?.raws || cached.rootDir !== getSettings().rootDir) return false;
  raws = new Map(cached.raws.map((r) => [r.disc.id, r]));
  skippedCache = cached.skipped ?? [];
  scanDuration = cached.durationMs ?? 0;
  assemble();
  log.info(`Loaded cached scan of ${raws.size} projects`);
  return true;
}

export function scanAll(reason = 'manual'): Promise<Snapshot> {
  if (scanning) return scanning;
  scanning = (async () => {
    const t0 = Date.now();
    const settings = getSettings();
    log.info(`Scan started (${reason}) — root: ${settings.rootDir}`);
    try {
      const { projects, skipped } = discoverProjects(settings);
      const errors: string[] = [];
      const results = await pool(projects, CONCURRENCY, async (d: DiscoveredProject) => {
        try {
          return await analyzeProject(d, settings);
        } catch (e) {
          errors.push(`${d.relPath}: ${(e as Error).message}`);
          log.error(`Scan failed for ${d.relPath}`, e);
          return null;
        }
      });
      raws = new Map(results.filter((r): r is RawProject => !!r).map((r) => [r.disc.id, r]));
      skippedCache = skipped;
      scanErrors = errors;
      scanDuration = Date.now() - t0;
      lastError = undefined;
      const snap = assemble();
      persist();
      log.info(`Scan finished in ${scanDuration} ms — ${snap.projects.length} projects, ${snap.projects.reduce((n, p) => n + p.tasks.length, 0)} tasks`);
      return snap;
    } catch (e) {
      lastError = (e as Error).message;
      log.error('Scan failed', e);
      throw e;
    } finally {
      scanning = null;
    }
  })();
  return scanning;
}

export async function scanOne(projectId: string): Promise<Snapshot> {
  const settings = getSettings();
  const existing = raws.get(projectId);
  if (!existing) return scanAll('project not in cache');
  const { projects } = discoverProjects(settings);
  const disc = projects.find((p) => p.id === projectId);
  if (!disc) {
    raws.delete(projectId);
  } else {
    raws.set(projectId, await analyzeProject(disc, settings));
  }
  const snap = assemble();
  persist();
  return snap;
}

/** Re-apply dashboard state (overrides, local tasks) without touching the filesystem. */
export function reassemble(): Snapshot {
  return assemble();
}

export async function getSnapshot(): Promise<Snapshot> {
  if (snapshot) return snapshot;
  if (!loadCache()) return scanAll('first run');
  return snapshot!;
}

export function currentSnapshot(): Snapshot | null {
  return snapshot;
}

export function meta(nextScanAt?: string): MetaInfo {
  return {
    version: snapshot?.version ?? 0,
    generatedAt: snapshot?.generatedAt,
    scanning: !!scanning,
    lastError,
    autoRefreshMinutes: getSettings().autoRefreshMinutes,
    nextScanAt,
  };
}

export function getRaw(projectId: string): RawProject | undefined {
  return raws.get(projectId);
}
