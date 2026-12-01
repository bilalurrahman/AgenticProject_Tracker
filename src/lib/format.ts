import type { HealthStatus, Priority, Project, ProjectStatus, Task, TaskStatus } from '../../shared/types';

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  backlog: 'Backlog',
  todo: 'To do',
  in_progress: 'In progress',
  blocked: 'Blocked',
  done: 'Done',
};
/** Display order for distributions (validated adjacent-pair order). */
export const TASK_STATUS_ORDER: TaskStatus[] = ['done', 'in_progress', 'todo', 'backlog', 'blocked'];
/** Kanban column order. */
export const KANBAN_ORDER: TaskStatus[] = ['backlog', 'todo', 'in_progress', 'blocked', 'done'];

export const PROJECT_STATUS_LABEL: Record<ProjectStatus, string> = {
  active: 'Active',
  on_hold: 'On hold',
  completed: 'Completed',
  archived: 'Archived',
  unknown: 'Unknown',
};
export const PROJECT_STATUS_ORDER: ProjectStatus[] = ['active', 'on_hold', 'completed', 'archived', 'unknown'];

export const HEALTH_LABEL: Record<HealthStatus, string> = {
  healthy: 'Healthy',
  needs_attention: 'Needs attention',
  stale: 'Stale',
  blocked: 'Blocked',
};
export const HEALTH_ORDER: HealthStatus[] = ['healthy', 'needs_attention', 'stale', 'blocked'];

export const PRIORITY_LABEL: Record<Priority, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
  none: 'Not set',
};
export const PRIORITY_RANK: Record<Priority, number> = { critical: 0, high: 1, medium: 2, low: 3, none: 4 };
export const STATUS_RANK: Record<TaskStatus, number> = { in_progress: 0, blocked: 1, todo: 2, backlog: 3, done: 4 };

export const stColor = (s: TaskStatus) => `var(--st-${s})`;
export const psColor = (s: ProjectStatus) => `var(--ps-${s})`;
export const hColor = (s: HealthStatus) => `var(--h-${s})`;
export const pColor = (p: Priority) => `var(--p-${p})`;

const DAY = 86400_000;

export function daysAgo(iso?: string): number | undefined {
  if (!iso) return undefined;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? Math.floor((Date.now() - t) / DAY) : undefined;
}

export function relTime(iso?: string): string {
  if (!iso) return '—';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '—';
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 0) return 'just now';
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 14) return `${d} day${d === 1 ? '' : 's'} ago`;
  const w = Math.round(d / 7);
  if (d < 60) return `${w} weeks ago`;
  const mo = Math.round(d / 30.4);
  if (mo < 18) return `${mo} months ago`;
  return `${(d / 365).toFixed(1)} years ago`;
}

export function fmtDate(iso?: string, withTime = false): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric', ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}) });
}

const COMPACT = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });

/** Token counts, compact and in one format everywhere: 12.4B, 345.6M, 12.3K, 950. */
export function fmtTokens(n: number): string {
  return n < 1000 ? String(n) : COMPACT.format(n);
}

/** US dollars: cents below $100, whole dollars above. */
export function fmtUSD(n: number): string {
  if (n === 0) return '$0';
  if (n < 0.01) return '<$0.01';
  if (n < 100) return `$${n.toFixed(2)}`;
  return `$${Math.round(n).toLocaleString('en-US')}`;
}

/** The share of a whole as a whole percent, with "<1%" for small non-zero parts. */
export function fmtShare(part: number, whole: number): string {
  if (!whole || !part) return '0%';
  const p = (part / whole) * 100;
  return p < 1 ? '<1%' : `${Math.round(p)}%`;
}

export function fmtNum(n: number): string {
  if (n >= 10000) return `${(n / 1000).toFixed(1)}K`;
  return n.toLocaleString();
}

export function pct(n: number | null | undefined): string {
  return n === null || n === undefined ? '—' : `${n}%`;
}

export function isOpen(t: Task): boolean {
  return t.status !== 'done';
}

export function dirtyCount(p: Project): number {
  const g = p.git;
  return g.staged + g.modified + g.deleted + g.untracked + g.conflicted;
}

export function projectTitle(p: Project): string {
  return p.group ? `${p.group} / ${p.name}` : p.name;
}

export function plural(n: number, word: string, pluralWord = `${word}s`): string {
  return `${n.toLocaleString()} ${n === 1 ? word : pluralWord}`;
}

/** Case-insensitive multi-term match. */
export function matches(haystack: string, q: string): boolean {
  if (!q.trim()) return true;
  const h = haystack.toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((term) => h.includes(term));
}

export function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export function isOverdue(t: Task): boolean {
  return !!t.dueDate && t.status !== 'done' && t.dueDate < today();
}
