// Dashboard-owned state: task status overrides, tasks created in the dashboard, and an activity
// log of dashboard actions. Stored in data/state.json — never in the scanned projects.

import crypto from 'node:crypto';
import type { ActivityEvent, LocalTask, Priority, TaskOverride, TaskStatus } from '../shared/types.ts';
import { PRIORITIES, TASK_STATUSES } from '../shared/types.ts';
import { readJson, writeJson } from './store.ts';

export interface StoredOverride extends TaskOverride {
  projectId: string;
  title: string;
}

export interface DashboardState {
  taskOverrides: Record<string, StoredOverride>;
  localTasks: LocalTask[];
  activity: ActivityEvent[];
}

const FILE = 'state.json';
let state: DashboardState | null = null;

export function getState(): DashboardState {
  if (!state) {
    const s = readJson<Partial<DashboardState>>(FILE, {});
    state = {
      taskOverrides: s.taskOverrides && typeof s.taskOverrides === 'object' ? s.taskOverrides : {},
      localTasks: Array.isArray(s.localTasks) ? s.localTasks : [],
      activity: Array.isArray(s.activity) ? s.activity : [],
    };
  }
  return state;
}

function save(): void {
  writeJson(FILE, getState());
}

export class ValidationError extends Error {
  status = 400;
}

export function validStatus(v: unknown): v is TaskStatus {
  return TASK_STATUSES.includes(v as TaskStatus);
}
export function validPriority(v: unknown): v is Priority {
  return PRIORITIES.includes(v as Priority);
}

function cleanText(v: unknown, max: number): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();
  return s ? s.slice(0, max) : undefined;
}

export function logActivity(evt: Omit<ActivityEvent, 'id' | 'date'> & { date?: string }): void {
  const s = getState();
  s.activity.unshift({ id: crypto.randomUUID(), date: evt.date ?? new Date().toISOString(), ...evt });
  if (s.activity.length > 1000) s.activity.length = 1000;
  save();
}

export function setTaskOverride(
  taskId: string,
  meta: { projectId: string; title: string; docStatus: TaskStatus; docPriority: Priority },
  patch: { status?: unknown; priority?: unknown; note?: unknown },
): StoredOverride | null {
  const s = getState();
  const prev = s.taskOverrides[taskId];
  const next: StoredOverride = { ...(prev ?? { projectId: meta.projectId, title: meta.title }), updatedAt: new Date().toISOString() };
  if (patch.status !== undefined) {
    if (!validStatus(patch.status)) throw new ValidationError('Invalid status');
    next.status = patch.status;
  }
  if (patch.priority !== undefined) {
    if (!validPriority(patch.priority)) throw new ValidationError('Invalid priority');
    next.priority = patch.priority;
  }
  if (patch.note !== undefined) next.note = cleanText(patch.note, 2000);
  // An override equal to the documentation is no override at all.
  if (next.status === meta.docStatus) delete next.status;
  if (next.priority === meta.docPriority) delete next.priority;
  if (!next.status && !next.priority && !next.note) {
    delete s.taskOverrides[taskId];
    save();
    return null;
  }
  s.taskOverrides[taskId] = next;
  save();
  return next;
}

export function clearTaskOverride(taskId: string): void {
  const s = getState();
  delete s.taskOverrides[taskId];
  save();
}

export function clearAllOverrides(): number {
  const s = getState();
  const n = Object.keys(s.taskOverrides).length;
  s.taskOverrides = {};
  save();
  return n;
}

export function addLocalTask(input: Record<string, unknown>, projectIds: Set<string>): LocalTask {
  const projectId = typeof input.projectId === 'string' ? input.projectId : '';
  if (!projectIds.has(projectId)) throw new ValidationError('Unknown project');
  const title = cleanText(input.title, 300);
  if (!title) throw new ValidationError('Title is required');
  const status = input.status === undefined ? 'todo' : input.status;
  const priority = input.priority === undefined ? 'none' : input.priority;
  if (!validStatus(status)) throw new ValidationError('Invalid status');
  if (!validPriority(priority)) throw new ValidationError('Invalid priority');
  const due = typeof input.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.dueDate) ? input.dueDate : undefined;
  const now = new Date().toISOString();
  const t: LocalTask = {
    id: 'local-' + crypto.randomUUID(),
    projectId,
    title,
    description: cleanText(input.description, 4000),
    status,
    priority,
    category: cleanText(input.category, 200),
    dueDate: due,
    createdAt: now,
    updatedAt: now,
  };
  getState().localTasks.push(t);
  save();
  return t;
}

export function updateLocalTask(id: string, patch: Record<string, unknown>): LocalTask {
  const t = getState().localTasks.find((x) => x.id === id);
  if (!t) throw new ValidationError('Unknown task');
  if (patch.title !== undefined) {
    const title = cleanText(patch.title, 300);
    if (!title) throw new ValidationError('Title is required');
    t.title = title;
  }
  if (patch.description !== undefined) t.description = cleanText(patch.description, 4000);
  if (patch.status !== undefined) {
    if (!validStatus(patch.status)) throw new ValidationError('Invalid status');
    t.status = patch.status;
  }
  if (patch.priority !== undefined) {
    if (!validPriority(patch.priority)) throw new ValidationError('Invalid priority');
    t.priority = patch.priority;
  }
  if (patch.dueDate !== undefined) {
    t.dueDate = typeof patch.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(patch.dueDate) ? patch.dueDate : undefined;
  }
  if (patch.category !== undefined) t.category = cleanText(patch.category, 200);
  t.updatedAt = new Date().toISOString();
  save();
  return t;
}

export function deleteLocalTask(id: string): LocalTask {
  const s = getState();
  const i = s.localTasks.findIndex((x) => x.id === id);
  if (i < 0) throw new ValidationError('Unknown task');
  const [t] = s.localTasks.splice(i, 1);
  save();
  return t;
}
