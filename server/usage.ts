// Token usage from Claude Code's local session transcripts.
//
// Claude Code writes one JSONL file per session (and one per subagent) under ~/.claude/projects.
// Each assistant record carries the API response's token usage, the model, the time and the
// folder the session ran in. This module reads those files read-only and keeps only numbers,
// model names, times, session ids, session titles and folders. Message text is never kept, and
// nothing found in a transcript is executed or followed.
//
// Counting rules, checked against real transcripts:
// - One API response is written as several records (one per content block). Early records carry
//   a partial output count, so each response is counted once, with the largest value seen for
//   every field.
// - Resumed sessions copy earlier responses into a new file, so responses are de-duplicated
//   across all files, not just within one.
// - Subagent transcripts carry their parent's session id, so a session includes its agents.
// - The files are append-only: a file that grew is read from where the last read stopped.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ModelUsage, Project, SessionUsage, UsageBucket, UsageReport } from '../shared/types.ts';
import { getSettings } from './config.ts';
import { readJson, writeJson } from './store.ts';
import { log } from './logger.ts';

const CACHE_FILE = 'usage-cache.json';
const CACHE_VERSION = 1;
/** Half a year of weekly totals. */
export const USAGE_WEEKS = 26;
const WEEK = 7 * 86400_000;
// <project>/<session>/subagents/workflows/<run>/agent-*.jsonl sits five folders down.
const MAX_DEPTH = 8;
const MAX_FILES = 50_000;
const CHUNK = 4 * 1024 * 1024;
const PERSIST_EVERY_MS = 60_000;

/** One API response. */
export interface Call {
  key: string;
  t: number;
  model: string;
  cwd: string;
  session: string;
  input: number;
  cacheWrite: number;
  cacheRead: number;
  output: number;
}

interface Titles {
  ai?: string;
  custom?: string;
}

/** Collects calls and session titles from transcript lines. */
export class TranscriptReader {
  calls = new Map<string, Call>();
  titles = new Map<string, Titles>();

  line(text: string): void {
    if (text.includes('"usage"')) this.usage(text);
    else if (text.includes('Title"')) this.title(text);
  }

  private usage(text: string): void {
    let r: Record<string, any>;
    try {
      r = JSON.parse(text);
    } catch {
      return;
    }
    if (r?.type !== 'assistant') return;
    const m = r.message;
    const u = m?.usage;
    if (!u || typeof u !== 'object') return;
    const model = typeof m.model === 'string' ? m.model.slice(0, 80) : 'unknown';
    if (model === '<synthetic>') return; // written locally, no API call behind it
    const t = Date.parse(r.timestamp);
    if (!Number.isFinite(t)) return;
    const c: Call = {
      key: `${typeof m.id === 'string' ? m.id : r.uuid}:${typeof r.requestId === 'string' ? r.requestId : ''}`,
      t,
      model,
      cwd: typeof r.cwd === 'string' ? r.cwd.slice(0, 1024) : '',
      session: typeof r.sessionId === 'string' ? r.sessionId.slice(0, 80) : '',
      input: count(u.input_tokens),
      cacheWrite: count(u.cache_creation_input_tokens),
      cacheRead: count(u.cache_read_input_tokens),
      output: count(u.output_tokens),
    };
    if (c.input + c.cacheWrite + c.cacheRead + c.output === 0) return;
    mergeCall(this.calls, c, false);
  }

  private title(text: string): void {
    let r: Record<string, any>;
    try {
      r = JSON.parse(text);
    } catch {
      return;
    }
    if (typeof r?.sessionId !== 'string') return;
    const kind = r.type === 'custom-title' ? 'custom' : r.type === 'ai-title' ? 'ai' : null;
    const value = kind === 'custom' ? r.customTitle : kind === 'ai' ? r.aiTitle : null;
    if (!kind || typeof value !== 'string' || !value.trim()) return;
    const cur = this.titles.get(r.sessionId) ?? {};
    cur[kind] = value.trim().slice(0, 160);
    this.titles.set(r.sessionId, cur);
  }
}

function count(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : 0;
}

/** Keep one entry per response, with the largest value seen for each field. */
function mergeCall(map: Map<string, Call>, c: Call, copy: boolean): void {
  const e = map.get(c.key);
  if (!e) {
    map.set(c.key, copy ? { ...c } : c);
    return;
  }
  e.input = Math.max(e.input, c.input);
  e.cacheWrite = Math.max(e.cacheWrite, c.cacheWrite);
  e.cacheRead = Math.max(e.cacheRead, c.cacheRead);
  e.output = Math.max(e.output, c.output);
  if (c.t < e.t) e.t = c.t;
}

/**
 * Read complete lines of a file from byte offset `start`. Returns the offset just past the last
 * complete line, so a half-written last line is read again next time. Exported for tests.
 */
export async function readLinesFrom(file: string, start: number, onLine: (line: string) => void): Promise<number> {
  const fh = await fs.promises.open(file, 'r');
  try {
    const buf = Buffer.allocUnsafe(CHUNK);
    let pos = start;
    let consumed = start;
    let carry: Buffer = Buffer.alloc(0);
    for (;;) {
      const { bytesRead } = await fh.read(buf, 0, CHUNK, pos);
      if (bytesRead === 0) break;
      pos += bytesRead;
      const data = carry.length ? Buffer.concat([carry, buf.subarray(0, bytesRead)]) : buf.subarray(0, bytesRead);
      const lastNl = data.lastIndexOf(10);
      if (lastNl === -1) {
        carry = Buffer.from(data);
        continue;
      }
      // Everything up to the last newline is whole lines, so it is safe to decode as UTF-8.
      for (const line of data.toString('utf8', 0, lastNl).split('\n')) if (line) onLine(line);
      // `data` ends at file offset `pos`; the bytes after its last newline are not consumed yet.
      consumed = pos - (data.length - lastNl - 1);
      carry = Buffer.from(data.subarray(lastNl + 1));
    }
    // A last line without its newline yet: count it if it is already complete JSON, but read it
    // again next time (responses are merged by key, so reading a line twice changes nothing).
    if (carry.length) onLine(carry.toString('utf8'));
    return consumed;
  } finally {
    await fh.close();
  }
}

// ---------------------------------------------------------------------------------------------
// Attribution: which project a session's folder belongs to.

export interface ProjectPath {
  id: string;
  name: string;
  abs: string;
}

export interface Attribution {
  key: string;
  projectId?: string;
  label: string;
  reason?: string;
  /** Normalised folder, for usage not tied to a project. */
  folder?: string;
}

const foldCase = process.platform === 'win32' || process.platform === 'darwin';
function norm(p: string): string {
  const r = path.resolve(p).replace(/[\\/]+$/, '');
  return foldCase ? r.toLowerCase() : r;
}
function inside(parent: string, child: string): boolean {
  return child === parent || child.startsWith(parent + path.sep);
}

/** Tie a session folder to a project. Exported for tests. */
export function attributeFolder(cwd: string, projects: ProjectPath[], rootDir: string): Attribution {
  if (!cwd) return { key: 'folder:unknown', label: 'Unknown folder', reason: 'The transcript does not say where the session ran' };
  const c = norm(cwd);
  // The deepest project that contains the folder (sessions in a sub-folder or a worktree inside it).
  let best: ProjectPath | undefined;
  let bestLen = -1;
  for (const p of projects) {
    const a = norm(p.abs);
    if (inside(a, c) && a.length > bestLen) {
      best = p;
      bestLen = a.length;
    }
  }
  if (best) return { key: `project:${best.id}`, projectId: best.id, label: best.name };

  const root = norm(rootDir);
  if (inside(root, c)) {
    const below = projects.filter((p) => inside(c, norm(p.abs)));
    const rel = path.relative(path.resolve(rootDir), path.resolve(cwd)) || path.basename(path.resolve(rootDir));
    // A parent folder holding exactly one project (e.g. a wrapper folder around a repository).
    if (below.length === 1) return { key: `project:${below[0].id}`, projectId: below[0].id, label: below[0].name };
    if (below.length > 1) return { key: `folder:${c}`, label: rel, reason: `Folder above ${below.length} projects`, folder: c };
    return { key: `folder:${c}`, label: rel, reason: 'Not a tracked project', folder: c };
  }
  // The Claude desktop app runs ad-hoc sessions in throwaway scratch folders: one row for all.
  if (/[\\/]claude[\\/]scratch-workspaces([\\/]|$)/i.test(c)) {
    return { key: 'folder:claude-scratch', label: 'Claude scratch workspaces', reason: 'Outside the projects root' };
  }
  const home = os.homedir();
  const shown = inside(norm(home), c) ? '~' + path.resolve(cwd).slice(home.length) : path.resolve(cwd);
  return { key: `folder:${c}`, label: shown, reason: 'Outside the projects root', folder: c };
}

/**
 * Sessions often run in a sub-folder of the folder they belong to (C:\app and C:\app\ui). A
 * folder row is folded into an ancestor folder's row when both have the same reason.
 */
function rollUp(byCwd: Map<string, Attribution>): void {
  const folders = [...new Map([...byCwd.values()].filter((a) => a.folder).map((a) => [a.key, a])).values()];
  for (const [cwd, a] of byCwd) {
    if (!a.folder) continue;
    let top = a;
    for (const f of folders) {
      if (f.reason === a.reason && f.folder!.length < top.folder!.length && inside(f.folder!, a.folder)) top = f;
    }
    if (top !== a) byCwd.set(cwd, top);
  }
}

// ---------------------------------------------------------------------------------------------
// Aggregation.

function bucket(key: string, label: string, extra: Partial<UsageBucket> = {}): UsageBucket {
  return {
    key,
    label,
    input: 0,
    cacheWrite: 0,
    cacheRead: 0,
    output: 0,
    total: 0,
    calls: 0,
    sessions: 0,
    weeks: new Array(USAGE_WEEKS).fill(0),
    models: [],
    sessionList: [],
    ...extra,
  };
}

interface Work {
  b: UsageBucket;
  models: Map<string, ModelUsage>;
  sessions: Map<string, SessionUsage & { modelSet: Set<string> }>;
}

function add(w: Work, c: Call, week: number): void {
  const total = c.input + c.cacheWrite + c.cacheRead + c.output;
  const b = w.b;
  b.input += c.input;
  b.cacheWrite += c.cacheWrite;
  b.cacheRead += c.cacheRead;
  b.output += c.output;
  b.total += total;
  b.calls++;
  if (week >= 0) b.weeks[week] += total;
  const iso = new Date(c.t).toISOString();
  if (!b.firstAt || iso < b.firstAt) b.firstAt = iso;
  if (!b.lastAt || iso > b.lastAt) b.lastAt = iso;

  let m = w.models.get(c.model);
  if (!m) w.models.set(c.model, (m = { model: c.model, input: 0, cacheWrite: 0, cacheRead: 0, output: 0, total: 0, calls: 0 }));
  m.input += c.input;
  m.cacheWrite += c.cacheWrite;
  m.cacheRead += c.cacheRead;
  m.output += c.output;
  m.total += total;
  m.calls++;

  const sid = c.session || 'unknown';
  let s = w.sessions.get(sid);
  if (!s) w.sessions.set(sid, (s = { id: sid, input: 0, cacheWrite: 0, cacheRead: 0, output: 0, total: 0, calls: 0, firstAt: iso, lastAt: iso, models: [], modelSet: new Set() }));
  s.input += c.input;
  s.cacheWrite += c.cacheWrite;
  s.cacheRead += c.cacheRead;
  s.output += c.output;
  s.total += total;
  s.calls++;
  if (iso < s.firstAt) s.firstAt = iso;
  if (iso > s.lastAt) s.lastAt = iso;
  s.modelSet.add(c.model);
}

function finish(w: Work, titles: Map<string, Titles>): UsageBucket {
  const b = w.b;
  b.models = [...w.models.values()].sort((x, y) => y.total - x.total);
  b.sessions = w.sessions.size;
  b.sessionList = [...w.sessions.values()]
    .map(({ modelSet, ...s }) => {
      const t = titles.get(s.id);
      return { ...s, title: t?.custom ?? t?.ai, models: [...modelSet].sort() };
    })
    .sort((x, y) => (x.lastAt < y.lastAt ? 1 : -1));
  return b;
}

/** Turn de-duplicated calls into per-project buckets. Exported for tests. */
export function aggregate(
  calls: Iterable<Call>,
  titles: Map<string, Titles>,
  projects: ProjectPath[],
  rootDir: string,
  now = Date.now(),
): Pick<UsageReport, 'weekStarts' | 'totals' | 'buckets'> {
  const weekStarts = Array.from({ length: USAGE_WEEKS }, (_, i) => new Date(now - (USAGE_WEEKS - i) * WEEK).toISOString());
  const totals: Work = { b: bucket('all', 'All usage'), models: new Map(), sessions: new Map() };
  const works = new Map<string, Work>();
  const list = [...calls];
  const where = new Map<string, Attribution>();
  for (const c of list) if (!where.has(c.cwd)) where.set(c.cwd, attributeFolder(c.cwd, projects, rootDir));
  rollUp(where);
  for (const c of list) {
    const a = where.get(c.cwd)!;
    let w = works.get(a.key);
    if (!w) works.set(a.key, (w = { b: bucket(a.key, a.label, { projectId: a.projectId, reason: a.reason }), models: new Map(), sessions: new Map() }));
    const age = Math.floor((now - c.t) / WEEK);
    const week = age >= 0 && age < USAGE_WEEKS ? USAGE_WEEKS - 1 - age : -1;
    add(w, c, week);
    add(totals, c, week);
  }
  const buckets = [...works.values()].map((w) => finish(w, titles));
  buckets.sort((x, y) => Number(!!x.reason) - Number(!!y.reason) || y.total - x.total);
  return { weekStarts, totals: finish(totals, titles), buckets };
}

// ---------------------------------------------------------------------------------------------
// File cache and the public entry point.

interface FileEntry {
  size: number;
  mtimeMs: number;
  consumed: number;
  reader: TranscriptReader;
}

/** On disk, calls are stored as compact rows with string tables. */
interface StoredFile {
  size: number;
  mtimeMs: number;
  consumed: number;
  m: string[];
  d: string[];
  s: string[];
  c: [string, number, number, number, number, number, number, number, number][];
  titles: Record<string, Titles>;
}

let files = new Map<string, FileEntry>();
let loadedFor: string | null = null;
let inflight: Promise<UsageReport> | null = null;
let lastPersist = 0;
let dirty = false;

function encode(e: FileEntry): StoredFile {
  const tables = { m: new Map<string, number>(), d: new Map<string, number>(), s: new Map<string, number>() };
  const idx = (t: Map<string, number>, v: string) => {
    let i = t.get(v);
    if (i === undefined) t.set(v, (i = t.size));
    return i;
  };
  const c = [...e.reader.calls.values()].map((x) => [x.key, x.t, idx(tables.m, x.model), idx(tables.d, x.cwd), idx(tables.s, x.session), x.input, x.cacheWrite, x.cacheRead, x.output] as StoredFile['c'][number]);
  return { size: e.size, mtimeMs: e.mtimeMs, consumed: e.consumed, m: [...tables.m.keys()], d: [...tables.d.keys()], s: [...tables.s.keys()], c, titles: Object.fromEntries(e.reader.titles) };
}

function decode(s: StoredFile): FileEntry {
  const reader = new TranscriptReader();
  for (const [key, t, mi, di, si, input, cacheWrite, cacheRead, output] of s.c) {
    reader.calls.set(key, { key, t, model: s.m[mi], cwd: s.d[di], session: s.s[si], input, cacheWrite, cacheRead, output });
  }
  for (const [id, t] of Object.entries(s.titles ?? {})) reader.titles.set(id, t);
  return { size: s.size, mtimeMs: s.mtimeMs, consumed: s.consumed, reader };
}

function loadCache(dir: string): void {
  files = new Map();
  const cached = readJson<{ v?: number; dir?: string; files?: Record<string, StoredFile> } | null>(CACHE_FILE, null);
  if (cached?.v === CACHE_VERSION && cached.dir === dir && cached.files) {
    for (const [rel, s] of Object.entries(cached.files)) {
      try {
        files.set(rel, decode(s));
      } catch {
        /* a damaged entry is simply read again */
      }
    }
  }
  loadedFor = dir;
}

function persist(dir: string): void {
  try {
    writeJson(CACHE_FILE, { v: CACHE_VERSION, dir, savedAt: new Date().toISOString(), files: Object.fromEntries([...files].map(([rel, e]) => [rel, encode(e)])) }, false);
    lastPersist = Date.now();
    dirty = false;
  } catch (e) {
    log.warn('Could not cache token usage', e);
  }
}

interface Listed {
  rel: string;
  abs: string;
  size: number;
  mtimeMs: number;
}

/** Every .jsonl file under the transcripts folder. Links and junctions are never followed. */
function listTranscripts(dir: string): Listed[] {
  const out: Listed[] = [];
  const walk = (d: string, depth: number) => {
    if (depth > MAX_DEPTH || out.length >= MAX_FILES) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.isSymbolicLink()) continue;
      const abs = path.join(d, e.name);
      if (e.isDirectory()) walk(abs, depth + 1);
      else if (e.isFile() && e.name.endsWith('.jsonl')) {
        try {
          const st = fs.lstatSync(abs);
          out.push({ rel: path.relative(dir, abs), abs, size: st.size, mtimeMs: st.mtimeMs });
        } catch {
          /* vanished between listing and stat */
        }
      }
    }
  };
  walk(dir, 0);
  return out;
}

async function refreshFiles(dir: string): Promise<number> {
  const listed = listTranscripts(dir);
  const present = new Set(listed.map((f) => f.rel));
  for (const rel of [...files.keys()]) {
    if (!present.has(rel)) {
      files.delete(rel);
      dirty = true;
    }
  }
  for (const f of listed) {
    const e = files.get(f.rel);
    if (e && e.size === f.size && e.mtimeMs === f.mtimeMs) continue;
    try {
      if (e && f.size > e.consumed && f.size >= e.size) {
        // Appended since the last read: read only the new part.
        e.consumed = await readLinesFrom(f.abs, e.consumed, (l) => e.reader.line(l));
        e.size = f.size;
        e.mtimeMs = f.mtimeMs;
      } else if (!e || f.size !== e.size || f.mtimeMs !== e.mtimeMs) {
        const reader = new TranscriptReader();
        const consumed = await readLinesFrom(f.abs, 0, (l) => reader.line(l));
        files.set(f.rel, { size: f.size, mtimeMs: f.mtimeMs, consumed, reader });
      }
      dirty = true;
    } catch (err) {
      log.warn(`Could not read transcript ${f.rel}`, err);
    }
  }
  return listed.length;
}

function projectPaths(projects: Project[], rootDir: string): ProjectPath[] {
  return projects.map((p) => ({ id: p.id, name: p.name, abs: path.join(rootDir, p.relPath) }));
}

/** Current token usage, attributed to the given projects. Concurrent calls share one read. */
export function getUsage(projects: Project[], rootDir: string): Promise<UsageReport> {
  if (inflight) return inflight;
  inflight = (async (): Promise<UsageReport> => {
    const t0 = Date.now();
    const { enabled, transcriptsDir } = getSettings().usage;
    const base = { enabled, source: transcriptsDir, generatedAt: new Date().toISOString() };
    const empty = aggregate([], new Map(), [], rootDir);
    if (!enabled) return { ...base, found: false, files: 0, durationMs: 0, ...empty };
    if (!fs.existsSync(transcriptsDir) || !fs.statSync(transcriptsDir).isDirectory()) {
      return { ...base, found: false, files: 0, durationMs: Date.now() - t0, ...empty };
    }
    if (loadedFor !== transcriptsDir) loadCache(transcriptsDir);
    const first = lastPersist === 0;
    const count = await refreshFiles(transcriptsDir);
    if (dirty && (first || Date.now() - lastPersist > PERSIST_EVERY_MS)) persist(transcriptsDir);

    const all = new Map<string, Call>();
    const titles = new Map<string, Titles>();
    for (const e of files.values()) {
      for (const c of e.reader.calls.values()) mergeCall(all, c, true);
      for (const [id, t] of e.reader.titles) titles.set(id, { ...titles.get(id), ...t });
    }
    const report = aggregate(all.values(), titles, projectPaths(projects, rootDir), rootDir);
    const durationMs = Date.now() - t0;
    if (durationMs > 2000) log.info(`Token usage read in ${durationMs} ms (${count} transcripts, ${all.size} API calls)`);
    return { ...base, found: true, files: count, durationMs, ...report };
  })().finally(() => {
    inflight = null;
  });
  return inflight;
}

/** Forget the in-memory cache (the transcripts folder setting changed). */
export function resetUsage(): void {
  loadedFor = null;
  files = new Map();
  lastPersist = 0;
}
