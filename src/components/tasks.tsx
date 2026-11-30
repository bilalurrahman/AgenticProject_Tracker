import { useMemo, useState, type ReactNode } from 'react';
import { ArrowDownUp, Search, X } from 'lucide-react';
import type { Priority, Task, TaskStatus } from '../../shared/types';
import { PRIORITIES } from '../../shared/types';
import { useStore } from '../lib/store';
import { useOverlay, useParam } from '../lib/nav';
import { PRIORITY_LABEL, PRIORITY_RANK, STATUS_RANK, TASK_STATUS_LABEL, isOverdue, matches, relTime } from '../lib/format';
import { Empty, PriorityBadge, TaskStatusBadge } from './ui';

export type StatusFilter = 'all' | 'open' | 'pending' | TaskStatus;
export const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'All statuses' },
  { value: 'open', label: 'Open (not done)' },
  { value: 'pending', label: 'Pending (to do + backlog)' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'todo', label: 'To do' },
  { value: 'backlog', label: 'Backlog' },
  { value: 'blocked', label: 'Blocked' },
  { value: 'done', label: 'Done' },
];

export type SortKey = 'priority' | 'project' | 'status' | 'updated' | 'doc';
const SORTS: { value: SortKey; label: string }[] = [
  { value: 'priority', label: 'Priority' },
  { value: 'status', label: 'Status' },
  { value: 'project', label: 'Project' },
  { value: 'updated', label: 'Recently updated' },
  { value: 'doc', label: 'Document order' },
];

export function statusMatches(f: string, s: TaskStatus): boolean {
  if (f === 'all' || !f) return true;
  if (f === 'open') return s !== 'done';
  if (f === 'pending') return s === 'todo' || s === 'backlog';
  return s === f;
}

/** Filters + sort driven by URL query parameters so KPI cards and links can deep-link. */
export function useTaskFilters(tasks: Task[], opts: { withProject?: boolean; withStatus?: boolean; defaultSort?: SortKey } = {}) {
  const { projectById, projects } = useStore();
  const [q, setQ] = useParam('q');
  const [status, setStatus] = useParam('status', 'all');
  const [priority, setPriority] = useParam('priority', 'all');
  const [project, setProject] = useParam('project', 'all');
  const [tech, setTech] = useParam('tech', 'all');
  const [cat, setCat] = useParam('cat');
  const [sort, setSort] = useParam('sort', opts.defaultSort ?? 'priority');
  const [origin, setOrigin] = useParam('origin', 'all');

  const techs = useMemo(() => [...new Set(projects.flatMap((p) => p.stack))].sort(), [projects]);

  const filtered = useMemo(() => {
    const out = tasks.filter((t) => {
      const p = projectById.get(t.projectId);
      if (opts.withStatus !== false && !statusMatches(status, t.status)) return false;
      if (priority !== 'all' && t.priority !== priority) return false;
      if (opts.withProject && project !== 'all' && t.projectId !== project) return false;
      if (tech !== 'all' && !p?.stack.includes(tech)) return false;
      if (cat && !(t.category ?? '').toLowerCase().includes(cat.toLowerCase()) && !(t.milestone ?? '').toLowerCase().includes(cat.toLowerCase())) return false;
      if (origin === 'overridden' && !t.override) return false;
      if (origin === 'dashboard' && t.origin !== 'dashboard') return false;
      if (q && !matches(`${t.title} ${t.description ?? ''} ${t.category ?? ''} ${t.source?.file ?? ''} ${p?.name ?? ''}`, q)) return false;
      return true;
    });
    const name = (t: Task) => projectById.get(t.projectId)?.name ?? '';
    const upd = (t: Task) => Date.parse(t.updatedAt ?? '') || 0;
    const cmp: Record<SortKey, (a: Task, b: Task) => number> = {
      priority: (a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || STATUS_RANK[a.status] - STATUS_RANK[b.status] || name(a).localeCompare(name(b)) || a.rank - b.rank,
      status: (a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.rank - b.rank,
      project: (a, b) => name(a).localeCompare(name(b)) || STATUS_RANK[a.status] - STATUS_RANK[b.status] || a.rank - b.rank,
      updated: (a, b) => upd(b) - upd(a) || a.rank - b.rank,
      doc: (a, b) => name(a).localeCompare(name(b)) || (a.source?.file ?? '').localeCompare(b.source?.file ?? '') || a.rank - b.rank,
    };
    return out.sort(cmp[(sort as SortKey) in cmp ? (sort as SortKey) : 'priority']);
  }, [tasks, projectById, status, priority, project, tech, cat, q, sort, origin, opts.withProject, opts.withStatus]);

  const active = [q, status !== 'all', priority !== 'all', opts.withProject && project !== 'all', tech !== 'all', cat, origin !== 'all'].filter(Boolean).length;
  const reset = () => {
    setQ('');
    setStatus('all');
    setPriority('all');
    setProject('all');
    setTech('all');
    setCat('');
    setOrigin('all');
  };

  const toolbar: ReactNode = (
    <div className="toolbar">
      <label className="search-input">
        <Search size={16} />
        <input placeholder="Search tasks" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search tasks" />
        {q && (
          <button className="btn ghost sm icon" onClick={() => setQ('')} aria-label="Clear search">
            <X size={16} />
          </button>
        )}
      </label>
      {opts.withStatus !== false && (
        <select className="select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          {STATUS_FILTERS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
      )}
      <select className="select" value={priority} onChange={(e) => setPriority(e.target.value)} aria-label="Priority">
        <option value="all">All priorities</option>
        {PRIORITIES.map((p) => (
          <option key={p} value={p}>
            {PRIORITY_LABEL[p as Priority]}
          </option>
        ))}
      </select>
      {opts.withProject && (
        <select className="select" value={project} onChange={(e) => setProject(e.target.value)} aria-label="Project">
          <option value="all">All projects</option>
          {projects
            .filter((p) => p.tasks.length)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.group ? `${p.group} / ${p.name}` : p.name}
              </option>
            ))}
        </select>
      )}
      {opts.withProject && (
        <select className="select" value={tech} onChange={(e) => setTech(e.target.value)} aria-label="Technology">
          <option value="all">All technologies</option>
          {techs.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      )}
      <select className="select" value={origin} onChange={(e) => setOrigin(e.target.value)} aria-label="Source">
        <option value="all">Docs + dashboard</option>
        <option value="overridden">Changed in dashboard</option>
        <option value="dashboard">Dashboard-only tasks</option>
      </select>
      <label className="row small muted" style={{ gap: 8 }}>
        <ArrowDownUp size={16} />
        <select className="select" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort by">
          {SORTS.map((s) => (
            <option key={s.value} value={s.value}>
              Sort: {s.label}
            </option>
          ))}
        </select>
      </label>
      {cat && (
        <span className="chip">
          Category: {cat}
          <button onClick={() => setCat('')} aria-label="Clear category">
            <X size={16} />
          </button>
        </span>
      )}
      {active > 0 && (
        <button className="btn ghost sm" onClick={reset}>
          Clear filters
        </button>
      )}
    </div>
  );

  return { filtered, toolbar, setCat, setStatus };
}

export function TaskTable({ tasks, showProject = true, empty, limit = 250 }: { tasks: Task[]; showProject?: boolean; empty?: ReactNode; limit?: number }) {
  const { projectById } = useStore();
  const { openTask, openDoc } = useOverlay();
  const [shown, setShown] = useState(limit);
  if (!tasks.length) return <Empty>{empty ?? 'No tasks match these filters.'}</Empty>;
  return (
    <div className="table-wrap">
      <table className="t">
        <thead>
          <tr>
            <th style={{ width: 130 }}>Status</th>
            <th>Task</th>
            {showProject && <th style={{ width: 160 }}>Project</th>}
            <th style={{ width: 110 }}>Priority</th>
            <th style={{ width: 220 }}>Source</th>
            <th style={{ width: 110 }}>Updated</th>
          </tr>
        </thead>
        <tbody>
          {tasks.slice(0, shown).map((t) => {
            const p = projectById.get(t.projectId);
            return (
              <tr key={t.id} className="click" onClick={() => openTask(t.id)}>
                <td>
                  <TaskStatusBadge status={t.status} overridden={!!t.override?.status} />
                </td>
                <td style={{ maxWidth: 520 }}>
                  <div style={{ fontWeight: 500 }} className="ellipsis" title={t.title}>
                    {t.title}
                  </div>
                  <div className="muted tiny ellipsis">
                    {[t.category, t.milestone && `Milestone ${t.milestone}`, t.dependencies.length ? `Depends on ${t.dependencies.join(', ')}` : '', t.dueDate && `Due ${t.dueDate}`]
                      .filter(Boolean)
                      .join(' · ') || ' '}
                    {isOverdue(t) && <b style={{ color: 'var(--danger-ink)' }}> · Overdue</b>}
                  </div>
                </td>
                {showProject && <td className="ellipsis small">{p?.name}</td>}
                <td>
                  <PriorityBadge priority={t.priority} />
                </td>
                <td className="small">
                  {t.source ? (
                    <button
                      className="btn ghost sm ref ellipsis"
                      style={{ maxWidth: 210, justifyContent: 'flex-start', padding: '0 8px' }}
                      title={`${t.source.file}:${t.source.line}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        openDoc(t.projectId, t.source!.file, t.source!.line);
                      }}
                    >
                      <span className="ellipsis">
                        {t.source.file.split('/').pop()}:{t.source.line}
                      </span>
                    </button>
                  ) : (
                    <span className="muted">Dashboard</span>
                  )}
                </td>
                <td className="small muted">{relTime(t.updatedAt)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {tasks.length > shown && (
        <div style={{ padding: 12, textAlign: 'center' }}>
          <button className="btn sm" onClick={() => setShown((n) => n + 250)}>
            Show more ({tasks.length - shown} remaining)
          </button>
        </div>
      )}
    </div>
  );
}

/** Compact list rows for dashboard panels. */
export function TaskMiniList({ tasks, empty, showProject = true }: { tasks: Task[]; empty: ReactNode; showProject?: boolean }) {
  const { projectById } = useStore();
  const { openTask } = useOverlay();
  if (!tasks.length) return <Empty>{empty}</Empty>;
  return (
    <div className="list">
      {tasks.map((t) => (
        <div key={t.id} className="list-item click" onClick={() => openTask(t.id)} style={{ padding: '8px' }}>
          <span className="dot" style={{ background: `var(--st-${t.status})` }} title={TASK_STATUS_LABEL[t.status]} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="ellipsis small" style={{ fontWeight: 500 }} title={t.title}>
              {t.title}
            </div>
            <div className="muted tiny ellipsis">
              {showProject ? projectById.get(t.projectId)?.name : t.category} · {TASK_STATUS_LABEL[t.status]}
              {t.date ? ` · ${t.date}` : ''}
              {t.source && (
                <>
                  {' · '}
                  <span className="ref">
                    {t.source.file.split('/').pop()}:{t.source.line}
                  </span>
                </>
              )}
            </div>
          </div>
          <PriorityBadge priority={t.priority} quiet />
        </div>
      ))}
    </div>
  );
}
