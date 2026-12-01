import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import type { Project, ProjectOverride, Settings, Task } from '../shared/types.ts';
import { PRIORITIES, PROJECT_STATUSES } from '../shared/types.ts';
import { getSettings, setProjectOverride, updateSettings, DEFAULT_THRESHOLDS, DEFAULT_EXCLUDE_DIRS, DEFAULT_DOC_EXCLUDE_DIRS } from './config.ts';
import { getSnapshot, meta, reassemble, scanAll, scanOne } from './portfolio.ts';
import {
  addLocalTask,
  clearAllOverrides,
  clearTaskOverride,
  deleteLocalTask,
  getState,
  logActivity,
  setTaskOverride,
  updateLocalTask,
} from './state.ts';
import { applyWriteback, previewWriteback } from './writeback.ts';
import { assertMarkdown, resolveInsideRoot } from './safety.ts';
import { readText } from './scanner/fswalk.ts';
import { SECTION_RULES } from './scanner/extract.ts';
import { log } from './logger.ts';
import { DATA_DIR } from './paths.ts';
import { getUsage, resetUsage } from './usage.ts';

export interface Scheduler {
  nextScanAt(): string | undefined;
  reset(): void;
}

type Handler = (req: Request, res: Response) => Promise<unknown> | unknown;
const wrap = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => {
  Promise.resolve(fn(req, res)).catch(next);
};

class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function findTask(taskId: string): Promise<{ project: Project; task: Task }> {
  const snap = await getSnapshot();
  for (const p of snap.projects) {
    const t = p.tasks.find((x) => x.id === taskId);
    if (t) return { project: p, task: t };
  }
  throw new HttpError(404, 'Task not found');
}

async function findProject(id: string): Promise<Project> {
  const snap = await getSnapshot();
  const p = snap.projects.find((x) => x.id === id);
  if (!p) throw new HttpError(404, 'Project not found');
  return p;
}

export function apiRouter(scheduler: Scheduler): express.Router {
  const r = express.Router();

  r.get('/meta', (_req, res) => {
    res.json(meta(scheduler.nextScanAt()));
  });

  r.get(
    '/snapshot',
    wrap(async (_req, res) => {
      res.json(await getSnapshot());
    }),
  );

  r.post(
    '/refresh',
    wrap(async (req, res) => {
      const projectId = typeof req.body?.projectId === 'string' ? req.body.projectId : undefined;
      const snap = projectId ? await scanOne(projectId) : await scanAll('manual refresh');
      if (!projectId) scheduler.reset();
      res.json(snap);
    }),
  );

  r.get(
    '/usage',
    wrap(async (_req, res) => {
      const snap = await getSnapshot();
      res.json(await getUsage(snap.projects, snap.rootDir));
    }),
  );

  r.get('/settings', (_req, res) => {
    res.json({
      settings: getSettings(),
      defaults: { thresholds: DEFAULT_THRESHOLDS, excludeDirs: DEFAULT_EXCLUDE_DIRS, docExcludeDirs: DEFAULT_DOC_EXCLUDE_DIRS },
      dataDir: DATA_DIR,
      logFile: log.file,
      sectionRules: SECTION_RULES.map((s) => ({ kind: s.kind, label: s.label, examples: s.examples })),
      overrideCount: Object.keys(getState().taskOverrides).length,
      localTaskCount: getState().localTasks.length,
    });
  });

  r.put(
    '/settings',
    wrap(async (req, res) => {
      const body = (req.body ?? {}) as Partial<Settings>;
      const before = getSettings();
      const patch: Partial<Settings> = {};
      for (const k of ['rootDir', 'scanDepth', 'excludeDirs', 'docExcludeDirs', 'excludeProjects', 'maxDocBytes', 'autoRefreshMinutes', 'thresholds', 'usage'] as const) {
        if (body[k] !== undefined) (patch as Record<string, unknown>)[k] = body[k];
      }
      const next = updateSettings(patch);
      if (next.usage.transcriptsDir !== before.usage.transcriptsDir) resetUsage();
      logActivity({ kind: 'dashboard', title: 'Settings updated' });
      const needsScan =
        next.rootDir !== before.rootDir ||
        next.scanDepth !== before.scanDepth ||
        JSON.stringify(next.excludeDirs) !== JSON.stringify(before.excludeDirs) ||
        JSON.stringify(next.docExcludeDirs) !== JSON.stringify(before.docExcludeDirs) ||
        JSON.stringify(next.excludeProjects) !== JSON.stringify(before.excludeProjects) ||
        next.maxDocBytes !== before.maxDocBytes;
      scheduler.reset();
      const snap = needsScan ? await scanAll('settings changed') : reassemble();
      res.json({ settings: next, snapshot: snap });
    }),
  );

  r.put(
    '/projects/:id/override',
    wrap(async (req, res) => {
      const p = await findProject(req.params.id);
      const body = (req.body ?? {}) as Record<string, unknown>;
      const cur: ProjectOverride = { ...(getSettings().projectOverrides[p.id] ?? {}) };
      if ('status' in body) {
        if (body.status === null) delete cur.status;
        else if (PROJECT_STATUSES.includes(body.status as never)) cur.status = body.status as ProjectOverride['status'];
        else throw new HttpError(400, 'Invalid status');
      }
      if ('priority' in body) {
        if (body.priority === null) delete cur.priority;
        else if (PRIORITIES.includes(body.priority as never)) cur.priority = body.priority as ProjectOverride['priority'];
        else throw new HttpError(400, 'Invalid priority');
      }
      if ('hidden' in body) {
        if (body.hidden) cur.hidden = true;
        else delete cur.hidden;
      }
      if ('note' in body) {
        if (typeof body.note === 'string' && body.note.trim()) cur.note = body.note.trim().slice(0, 2000);
        else delete cur.note;
      }
      setProjectOverride(p.id, cur);
      logActivity({ kind: 'dashboard', projectId: p.id, title: `Project overrides updated`, detail: JSON.stringify(cur) });
      res.json(reassemble());
    }),
  );

  r.patch(
    '/tasks/:id',
    wrap(async (req, res) => {
      const { project, task } = await findTask(req.params.id);
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (task.origin === 'dashboard') {
        updateLocalTask(task.id, body);
      } else {
        setTaskOverride(task.id, { projectId: project.id, title: task.title, docStatus: task.docStatus, docPriority: task.docPriority }, body);
      }
      const what = [body.status ? `status → ${String(body.status).replace('_', ' ')}` : '', body.priority ? `priority → ${body.priority}` : ''].filter(Boolean).join(', ');
      logActivity({ kind: 'dashboard', projectId: project.id, title: `Task updated: ${task.title}`, detail: what || 'edited' });
      res.json(reassemble());
    }),
  );

  r.delete(
    '/tasks/:id/override',
    wrap(async (req, res) => {
      const { project, task } = await findTask(req.params.id);
      clearTaskOverride(task.id);
      logActivity({ kind: 'dashboard', projectId: project.id, title: `Override cleared: ${task.title}`, detail: `back to documented status "${task.docStatus}"` });
      res.json(reassemble());
    }),
  );

  r.post(
    '/tasks',
    wrap(async (req, res) => {
      const snap = await getSnapshot();
      const t = addLocalTask(req.body ?? {}, new Set(snap.projects.map((p) => p.id)));
      logActivity({ kind: 'dashboard', projectId: t.projectId, title: `Task added: ${t.title}`, detail: 'Stored in the dashboard only' });
      res.json(reassemble());
    }),
  );

  r.delete(
    '/local-tasks/:id',
    wrap(async (req, res) => {
      const t = deleteLocalTask(req.params.id);
      logActivity({ kind: 'dashboard', projectId: t.projectId, title: `Task deleted: ${t.title}`, detail: 'Dashboard-only task' });
      res.json(reassemble());
    }),
  );

  r.post('/overrides/clear', (_req, res) => {
    const n = clearAllOverrides();
    logActivity({ kind: 'dashboard', title: `Cleared ${n} task override(s)` });
    res.json(reassemble());
  });

  r.post(
    '/tasks/:id/writeback/preview',
    wrap(async (req, res) => {
      const { project, task } = await findTask(req.params.id);
      res.json(previewWriteback(project, task));
    }),
  );

  r.post(
    '/tasks/:id/writeback/apply',
    wrap(async (req, res) => {
      const { project, task } = await findTask(req.params.id);
      const hash = typeof req.body?.fileHash === 'string' ? req.body.fileHash : '';
      if (!/^[a-f0-9]{64}$/.test(hash)) throw new HttpError(400, 'fileHash is required');
      const result = applyWriteback(project, task, hash);
      // The document now agrees with the dashboard, so the override is no longer needed.
      clearTaskOverride(task.id);
      logActivity({
        kind: 'dashboard',
        projectId: project.id,
        title: `Wrote "${task.status === 'done' ? '[x]' : '[ ]'}" to ${result.file}:${result.line}`,
        detail: `${task.title} — backup saved in data/backups`,
      });
      log.info(`Write-back: ${project.relPath}/${result.file}:${result.line} (backup ${result.backup})`);
      res.json(await scanOne(project.id));
    }),
  );

  r.get(
    '/projects/:id/doc',
    wrap(async (req, res) => {
      const p = await findProject(req.params.id);
      const rel = String(req.query.path ?? '');
      // Only documents the scanner itself listed for this project can be opened.
      const doc = p.docs.find((d) => d.path === rel);
      if (!doc) throw new HttpError(404, 'Document not found in this project');
      const abs = resolveInsideRoot(getSettings().rootDir, `${p.relPath}/${doc.path}`);
      assertMarkdown(abs);
      const st = fs.statSync(abs);
      if (st.size > 3_000_000) throw new HttpError(413, 'Document too large to display');
      const { text } = readText(abs);
      res.json({ path: doc.path, text, modified: st.mtime.toISOString() });
    }),
  );

  r.use((err: Error & { status?: number }, _req: Request, res: Response, _next: NextFunction) => {
    void _next;
    const status = err.status ?? (err instanceof HttpError ? err.status : 500);
    if (status >= 500) log.error('API error', err);
    else log.warn(`API ${status}: ${err.message}`);
    res.status(status).json({ error: status >= 500 ? 'Internal error — see data/logs/tracker.log' : err.message });
  });

  return r;
}
