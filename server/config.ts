import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Settings, Thresholds, ProjectOverride, ProjectStatus, Priority, UsageSettings } from '../shared/types.ts';
import { PROJECT_STATUSES, PRIORITIES } from '../shared/types.ts';
import { APP_DIR } from './paths.ts';
import { readJson, writeJson } from './store.ts';

const SETTINGS_FILE = 'settings.json';

export const DEFAULT_THRESHOLDS: Thresholds = {
  activeDays: 60,
  archiveDays: 365,
  staleDays: 90,
  noCommitDays: 60,
  docLagDays: 45,
  backlogThreshold: 30,
  uncommittedDays: 14,
};

/** Folders never descended into while discovering projects or reading docs. */
export const DEFAULT_EXCLUDE_DIRS = [
  'node_modules', '.git', '.hg', '.svn', 'dist', 'build', 'out', 'bin', 'obj', 'target',
  'venv', '.venv', 'env', '__pycache__', '.angular', '.next', '.nuxt', '.cache', 'coverage',
  '.idea', '.vs', '.vscode', 'packages', 'vendor', 'graphify-out', '.sonarqube', '.sonarlint',
  'publish', 'wwwroot', 'TestResults', '.pytest_cache', '.mypy_cache',
];

/** Folders whose Markdown is reference/sample content rather than project documentation. */
export const DEFAULT_DOC_EXCLUDE_DIRS = [
  'samples', 'sample', 'fixtures', 'seed', 'test-data', 'testdata', 'examples', 'artifacts',
  'signed-artifacts', '.claude', '.impeccable', '.github', 'archive', 'ckeditor5-41', 'e2e',
];

/** Claude Code keeps one JSONL transcript per session here (CLAUDE_CONFIG_DIR moves it). */
export function defaultTranscriptsDir(): string {
  const base = process.env.CLAUDE_CONFIG_DIR ? path.resolve(process.env.CLAUDE_CONFIG_DIR) : path.join(os.homedir(), '.claude');
  return path.join(base, 'projects');
}

function sanitizeUsage(v: unknown): UsageSettings {
  const u = (v && typeof v === 'object' ? v : {}) as Partial<UsageSettings>;
  const dir = typeof u.transcriptsDir === 'string' && u.transcriptsDir.trim() && !u.transcriptsDir.includes('\0') ? path.resolve(u.transcriptsDir.trim()) : defaultTranscriptsDir();
  return { enabled: typeof u.enabled === 'boolean' ? u.enabled : true, transcriptsDir: dir };
}

export function defaultSettings(): Settings {
  return {
    // The tracker lives inside the projects root by convention; override in Settings or with
    // the PROJECT_ROOT environment variable.
    rootDir: process.env.PROJECT_ROOT ? path.resolve(process.env.PROJECT_ROOT) : path.resolve(APP_DIR, '..'),
    scanDepth: 4,
    excludeDirs: [...DEFAULT_EXCLUDE_DIRS],
    docExcludeDirs: [...DEFAULT_DOC_EXCLUDE_DIRS],
    excludeProjects: [],
    maxDocBytes: 1_500_000,
    autoRefreshMinutes: 15,
    thresholds: { ...DEFAULT_THRESHOLDS },
    projectOverrides: {},
    usage: { enabled: true, transcriptsDir: defaultTranscriptsDir() },
  };
}

let current: Settings | null = null;

export function getSettings(): Settings {
  if (!current) {
    const stored = readJson<Partial<Settings>>(SETTINGS_FILE, {});
    current = sanitize({ ...defaultSettings(), ...stored, thresholds: { ...DEFAULT_THRESHOLDS, ...(stored.thresholds ?? {}) } });
    if (process.env.PROJECT_ROOT) current.rootDir = path.resolve(process.env.PROJECT_ROOT);
  }
  return current;
}

export class SettingsError extends Error {
  status = 400;
}

function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function stringList(v: unknown, fallback: string[]): string[] {
  if (!Array.isArray(v)) return fallback;
  return v
    .filter((s): s is string => typeof s === 'string')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s.length < 260 && !s.includes('\0'))
    .slice(0, 200);
}

function sanitizeOverrides(v: unknown): Record<string, ProjectOverride> {
  const out: Record<string, ProjectOverride> = {};
  if (!v || typeof v !== 'object') return out;
  for (const [id, raw] of Object.entries(v as Record<string, unknown>)) {
    if (!raw || typeof raw !== 'object' || id.length > 300) continue;
    const o = raw as Record<string, unknown>;
    const ov: ProjectOverride = {};
    if (PROJECT_STATUSES.includes(o.status as ProjectStatus)) ov.status = o.status as ProjectStatus;
    if (PRIORITIES.includes(o.priority as Priority)) ov.priority = o.priority as Priority;
    if (typeof o.hidden === 'boolean') ov.hidden = o.hidden;
    if (typeof o.note === 'string') ov.note = o.note.slice(0, 2000);
    if (Object.keys(ov).length) out[id] = ov;
  }
  return out;
}

function sanitize(s: Settings): Settings {
  const d = defaultSettings();
  const t = (s.thresholds ?? {}) as Partial<Thresholds>;
  return {
    rootDir: typeof s.rootDir === 'string' && s.rootDir.trim() ? path.resolve(s.rootDir.trim()) : d.rootDir,
    scanDepth: clampInt(s.scanDepth, 1, 6, d.scanDepth),
    excludeDirs: stringList(s.excludeDirs, d.excludeDirs),
    docExcludeDirs: stringList(s.docExcludeDirs, d.docExcludeDirs),
    excludeProjects: stringList(s.excludeProjects, []),
    maxDocBytes: clampInt(s.maxDocBytes, 10_000, 10_000_000, d.maxDocBytes),
    autoRefreshMinutes: clampInt(s.autoRefreshMinutes, 0, 1440, d.autoRefreshMinutes),
    thresholds: {
      activeDays: clampInt(t.activeDays, 1, 3650, DEFAULT_THRESHOLDS.activeDays),
      archiveDays: clampInt(t.archiveDays, 1, 3650 * 2, DEFAULT_THRESHOLDS.archiveDays),
      staleDays: clampInt(t.staleDays, 1, 3650, DEFAULT_THRESHOLDS.staleDays),
      noCommitDays: clampInt(t.noCommitDays, 1, 3650, DEFAULT_THRESHOLDS.noCommitDays),
      docLagDays: clampInt(t.docLagDays, 1, 3650, DEFAULT_THRESHOLDS.docLagDays),
      backlogThreshold: clampInt(t.backlogThreshold, 1, 100_000, DEFAULT_THRESHOLDS.backlogThreshold),
      uncommittedDays: clampInt(t.uncommittedDays, 1, 3650, DEFAULT_THRESHOLDS.uncommittedDays),
    },
    projectOverrides: sanitizeOverrides(s.projectOverrides),
    usage: sanitizeUsage(s.usage),
  };
}

/** Validate and persist a partial settings update. Returns the new settings. */
export function updateSettings(patch: Partial<Settings>): Settings {
  const base = getSettings();
  const merged = sanitize({
    ...base,
    ...patch,
    thresholds: { ...base.thresholds, ...(patch.thresholds ?? {}) },
    projectOverrides: patch.projectOverrides ?? base.projectOverrides,
    usage: { ...base.usage, ...(patch.usage ?? {}) },
  });
  if (!fs.existsSync(merged.rootDir) || !fs.statSync(merged.rootDir).isDirectory()) {
    throw new SettingsError(`Root directory does not exist: ${merged.rootDir}`);
  }
  current = merged;
  writeJson(SETTINGS_FILE, merged);
  return merged;
}

/** Replace a project's override (null or empty clears it). */
export function setProjectOverride(projectId: string, ov: ProjectOverride | null): Settings {
  const s = getSettings();
  const overrides = { ...s.projectOverrides };
  if (!ov || Object.keys(ov).length === 0) delete overrides[projectId];
  else overrides[projectId] = ov;
  return updateSettings({ projectOverrides: sanitizeOverrides(overrides) });
}
