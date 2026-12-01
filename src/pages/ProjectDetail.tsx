import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  EyeOff,
  FileText,
  Gauge,
  GitBranch,
  GitCommitHorizontal,
  Info,
  KanbanSquare,
  List,
  ListChecks,
  Lock,
  Map as MapIcon,
  Plus,
  RefreshCw,
  Rows3,
  BarChart3,
} from 'lucide-react';
import type { Priority, Project, ProjectStatus, Task, TaskStatus } from '../../shared/types';
import { PRIORITIES, PROJECT_STATUSES, TASK_STATUSES } from '../../shared/types';
import { api } from '../lib/api';
import { useStore } from '../lib/store';
import { useOverlay, useParam } from '../lib/nav';
import {
  PRIORITY_LABEL,
  PROJECT_STATUS_LABEL,
  TASK_STATUS_LABEL,
  TASK_STATUS_ORDER,
  dirtyCount,
  fmtDate,
  hColor,
  relTime,
  stColor,
} from '../lib/format';
import { ProgressRing, Sparkline } from '../components/charts';
import { KanbanBoard } from '../components/Kanban';
import { TaskMiniList, TaskTable, useTaskFilters } from '../components/tasks';
import { Empty, GitChip, HealthBadge, NotDocumented, ProgressBar, SegmentedBar, Stat, StackChips } from '../components/ui';
import { ProjectUsageTab, UsageStat } from './Usage';

type Tab = 'overview' | 'tasks' | 'roadmap' | 'git' | 'docs' | 'usage';

export function ProjectDetailPage() {
  const { id } = useParams();
  const { projectById, refresh, refreshing } = useStore();
  const [tab, setTab] = useParam('tab', 'overview');
  const p = id ? projectById.get(id) : undefined;

  if (!p) {
    return (
      <div className="page">
        <Link to="/projects" className="card-link">
          <ArrowLeft size={16} /> All projects
        </Link>
        <div className="card">
          <Empty>Project not found. It may have been excluded or renamed — try Refresh.</Empty>
        </div>
      </div>
    );
  }

  const open = p.counts.total - p.counts.done;
  const tabs: { key: Tab; label: string; icon: typeof List; n?: number }[] = [
    { key: 'overview', label: 'Overview', icon: Info },
    { key: 'tasks', label: 'Tasks', icon: ListChecks, n: p.counts.total },
    { key: 'roadmap', label: 'Roadmap', icon: MapIcon, n: p.milestones.length },
    { key: 'git', label: 'Git', icon: GitBranch },
    { key: 'docs', label: 'Documentation', icon: BookOpen, n: p.docs.length },
    { key: 'usage', label: 'Token usage', icon: Gauge },
  ];

  return (
    <div className="page">
      <Link to="/projects" className="card-link">
        <ArrowLeft size={16} /> All projects
      </Link>
      <ProjectHeader p={p} open={open} onRescan={() => refresh(p.id)} refreshing={refreshing} />

      <div className="tabs" role="tablist">
        {tabs.map((t) => (
          <button key={t.key} className={tab === t.key ? 'on' : ''} onClick={() => setTab(t.key)} role="tab" aria-selected={tab === t.key}>
            <t.icon size={16} /> {t.label} {t.n !== undefined && <span className="n">{t.n}</span>}
          </button>
        ))}
      </div>

      {tab === 'overview' && <OverviewTab p={p} />}
      {tab === 'tasks' && <TasksTab p={p} />}
      {tab === 'roadmap' && <RoadmapTab p={p} />}
      {tab === 'git' && <GitTab p={p} />}
      {tab === 'docs' && <DocsTab p={p} />}
      {tab === 'usage' && <ProjectUsageTab projectId={p.id} />}
    </div>
  );
}

function ProjectHeader({ p, open, onRescan, refreshing }: { p: Project; open: number; onRescan: () => void; refreshing: boolean }) {
  const { apply } = useStore();
  const { openDoc } = useOverlay();
  const g = p.git;
  return (
    <section className="card" style={{ padding: 24 }}>
      <div className="row" style={{ alignItems: 'flex-start', gap: 24, flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 420px', minWidth: 0 }} className="col">
          <div className="muted small">
            {p.group ? `${p.group} · ` : ''}
            <span className="mono">{p.relPath}</span>
          </div>
          <h2 style={{ margin: 0, fontSize: 28, lineHeight: '32px', fontWeight: 500 }}>{p.name}</h2>
          <div className="dim" style={{ maxWidth: 780 }}>
            {p.description ?? <NotDocumented>No description is documented (README, docs or manifest).</NotDocumented>}
            {p.descriptionSource && (
              <span className="muted tiny">
                {' '}
                —{' '}
                {p.descriptionSource.endsWith('.md') ? (
                  <button className="btn ghost sm" style={{ padding: '0 4px', display: 'inline' }} onClick={() => openDoc(p.id, p.descriptionSource!)}>
                    {p.descriptionSource}
                  </button>
                ) : (
                  p.descriptionSource
                )}
              </span>
            )}
          </div>
          <StackChips stack={p.stack} max={12} />
          <div className="row wrap" style={{ gap: 16, marginTop: 8 }}>
            <Stat label="Type" value={p.type} sub={<span title={p.typeReason}>detected</span>} />
            <Stat label="Last activity" value={relTime(p.lastActivity)} sub={p.lastActivity ? `${fmtDate(p.lastActivity)} · ${p.lastActivitySource === 'git' ? 'Git' : 'file dates'}` : 'Unknown'} />
            <Stat label="Open tasks" value={open} sub={`${p.counts.blocked} blocked`} />
            <UsageStat projectId={p.id} />
            <Stat label="Last commit" value={g.lastCommit ? <span className="ellipsis" style={{ maxWidth: 'min(320px, 62vw)', display: 'inline-block', verticalAlign: 'bottom' }} title={g.lastCommit.subject}>{g.lastCommit.subject}</span> : g.isRepo ? '—' : 'Not a Git repository'} sub={g.lastCommit ? `${g.lastCommit.hash.slice(0, 8)} · ${fmtDate(g.lastCommit.date, true)}` : undefined} />
          </div>
        </div>
        <div className="col" style={{ alignItems: 'center', gap: 8 }}>
          <ProgressRing value={p.progress} size={116} stroke={8} />
          <span className="muted tiny">
            {p.counts.done}/{p.counts.total} documented tasks
          </span>
        </div>
      </div>
      <div className="hr" style={{ margin: '16px 0' }} />
      <div className="row wrap" style={{ gap: 16 }}>
        <label className="row small" style={{ gap: 8 }}>
          <span className="muted">Status</span>
          <select
            className="select"
            value={p.statusOverridden ? p.status : ''}
            onChange={(e) => apply(api.projectOverride(p.id, { status: e.target.value || null }), 'Project status saved in the dashboard')}
            aria-label="Project status"
          >
            <option value="">Derived · {PROJECT_STATUS_LABEL[p.status]}</option>
            {PROJECT_STATUSES.map((s) => (
              <option key={s} value={s}>
                Set: {PROJECT_STATUS_LABEL[s as ProjectStatus]}
              </option>
            ))}
          </select>
        </label>
        <label className="row small" style={{ gap: 8 }}>
          <span className="muted">Priority</span>
          <select
            className="select"
            value={p.priorityReason === 'Set manually in the dashboard' ? p.priority : ''}
            onChange={(e) => apply(api.projectOverride(p.id, { priority: e.target.value || null }), 'Project priority saved')}
            aria-label="Project priority"
          >
            <option value="">Derived · {PRIORITY_LABEL[p.priority]}</option>
            {PRIORITIES.map((x) => (
              <option key={x} value={x}>
                Set: {PRIORITY_LABEL[x as Priority]}
              </option>
            ))}
          </select>
        </label>
        <HealthBadge status={p.health.status} title={p.health.summary} />
        <GitChip project={p} />
        <div className="row" style={{ marginLeft: 'auto', gap: 8 }}>
          <button className="btn sm ghost" onClick={() => apply(api.projectOverride(p.id, { hidden: !p.hidden }), p.hidden ? 'Project shown again' : 'Project hidden from dashboards')}>
            <EyeOff size={16} /> {p.hidden ? 'Unhide' : 'Hide'}
          </button>
          <button className="btn sm" onClick={onRescan} disabled={refreshing}>
            <RefreshCw size={16} className={refreshing ? 'spin' : ''} /> Rescan
          </button>
        </div>
      </div>
      <div className="muted tiny" style={{ marginTop: 12 }}>
        Status: {p.statusReason}. Priority: {p.priorityReason}.
        {p.documentedStatus && (
          <>
            {' '}
            Documented status: “{p.documentedStatus.text}” ({p.documentedStatus.source.file}:{p.documentedStatus.source.line}).
          </>
        )}
      </div>
    </section>
  );
}

function OverviewTab({ p }: { p: Project }) {
  const { openDoc } = useOverlay();
  const next = p.nextTaskIds.map((id) => p.tasks.find((t) => t.id === id)).filter((t): t is Task => !!t);
  return (
    <div className="grid g-3">
      <section className="card span-2">
        <div className="card-head">
          <h3>Recommended next tasks</h3>
          <span className="sub">in progress → to do → backlog · documented priority · newest doc · document order</span>
        </div>
        <TaskMiniList tasks={next.slice(0, 6)} showProject={false} empty="No open tasks are documented — add a TODO list, roadmap or “Next steps” section to the docs" />
        <div className="hr" style={{ margin: '16px 0' }} />
        <SegmentedBar segments={TASK_STATUS_ORDER.map((s) => ({ key: s, label: TASK_STATUS_LABEL[s], value: p.counts[s], color: stColor(s) }))} />
      </section>

      <section className="card">
        <div className="card-head">
          <h3>Health</h3>
          <div className="right">
            <HealthBadge status={p.health.status} />
          </div>
        </div>
        {p.health.indicators.length === 0 ? (
          <Empty>No health rules triggered</Empty>
        ) : (
          <div className="col" style={{ gap: 12 }}>
            {p.health.indicators.map((i) => (
              <div key={i.id} className="row" style={{ alignItems: 'flex-start', gap: 12 }}>
                <span className="dot" style={{ marginTop: 6, background: i.severity === 'critical' ? hColor('blocked') : i.severity === 'warn' ? hColor('needs_attention') : 'var(--text-3)' }} />
                <div className="small">
                  <b>{i.label}</b> <span className="muted tiny">({i.severity === 'info' ? 'info' : i.severity === 'warn' ? 'warning' : 'critical'})</span>
                  <div className="dim">{i.detail}</div>
                  <div className="muted tiny">Rule: {i.rule}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <h3>Docs vs Git</h3>
          <span className="sub">{p.discrepancies.length}</span>
        </div>
        {p.discrepancies.length === 0 ? (
          <Empty>No discrepancies detected between documentation and Git</Empty>
        ) : (
          <div className="col" style={{ gap: 12 }}>
            {p.discrepancies.map((d) => (
              <div key={d.id} className={`notice${d.severity === 'warn' ? ' warn' : ''}`}>
                <div>
                  <b>{d.kind}</b>
                  <div>{d.message}</div>
                  {d.source && (
                    <button className="btn ghost sm mono" style={{ padding: '0 4px', marginTop: 4 }} onClick={() => openDoc(p.id, d.source!.file, d.source!.line)}>
                      <FileText size={16} /> {d.source.file}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <h3>Known issues</h3>
          <span className="sub">{p.issues.length}</span>
        </div>
        {p.issues.length === 0 ? (
          <Empty>No known issues, gaps or limitations are documented</Empty>
        ) : (
          <div className="list" style={{ maxHeight: 360, overflowY: 'auto' }}>
            {p.issues.map((i) => (
              <div key={i.id} className="list-item click" style={{ padding: '8px', alignItems: 'flex-start' }} onClick={() => openDoc(p.id, i.source.file, i.source.line)}>
                <div style={{ minWidth: 0 }}>
                  <div className="small" style={{ fontWeight: 500 }}>
                    {i.title}
                  </div>
                  <div className="muted tiny ellipsis">
                    <span className="ref">
                      {i.source.file}:{i.source.line}
                    </span>
                    {i.category ? ` · ${i.category}` : ''}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <h3>Detection notes</h3>
        </div>
        <div className="col small dim" style={{ gap: 8 }}>
          <div>{p.typeReason}.</div>
          {p.notes.map((n) => (
            <div key={n}>{n}.</div>
          ))}
          {p.scanErrors.map((e) => (
            <div key={e} style={{ color: 'var(--danger-ink)' }}>
              {e}
            </div>
          ))}
          <div className="muted tiny">Scanned in {p.scanMs} ms</div>
        </div>
      </section>
    </div>
  );
}

function TasksTab({ p }: { p: Project }) {
  const [view, setView] = useParam('view', 'list');
  const { filtered, toolbar, setCat } = useTaskFilters(p.tasks, { withStatus: view !== 'kanban' });
  const [adding, setAdding] = useState(false);
  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="row wrap" style={{ gap: 12 }}>
        <div className="seg" role="tablist" aria-label="Task view">
          <button className={view === 'list' ? 'on' : ''} onClick={() => setView('list')}>
            <Rows3 size={16} /> List
          </button>
          <button className={view === 'kanban' ? 'on' : ''} onClick={() => setView('kanban')}>
            <KanbanSquare size={16} /> Kanban
          </button>
          <button className={view === 'progress' ? 'on' : ''} onClick={() => setView('progress')}>
            <BarChart3 size={16} /> Progress
          </button>
        </div>
        <button className="btn sm" style={{ marginLeft: 'auto' }} onClick={() => setAdding((v) => !v)}>
          <Plus size={16} /> Add task
        </button>
      </div>
      {adding && <AddTaskForm projectId={p.id} onDone={() => setAdding(false)} />}
      {view !== 'progress' && toolbar}
      {view === 'list' && (
        <div className="card flush">
          <TaskTable tasks={filtered} showProject={false} empty={p.tasks.length ? 'No tasks match these filters.' : 'No tasks are documented for this project.'} />
        </div>
      )}
      {view === 'kanban' && <KanbanBoard tasks={filtered} showProject={false} />}
      {view === 'progress' && <ProgressView p={p} onCategory={(c) => { setCat(c); setView('list'); }} />}
    </div>
  );
}

function AddTaskForm({ projectId, onDone }: { projectId: string; onDone: () => void }) {
  const { apply } = useStore();
  const [title, setTitle] = useState('');
  const [status, setStatus] = useState<TaskStatus>('todo');
  const [priority, setPriority] = useState<Priority>('none');
  const [dueDate, setDue] = useState('');
  const [description, setDesc] = useState('');
  return (
    <form
      className="card col"
      style={{ gap: 12 }}
      onSubmit={async (e) => {
        e.preventDefault();
        if (!title.trim()) return;
        if (await apply(api.addTask({ projectId, title, status, priority, dueDate: dueDate || undefined, description }), 'Task added (stored in the dashboard only)')) onDone();
      }}
    >
      <div className="row wrap">
        <input className="input" style={{ flex: '1 1 320px' }} placeholder="Task title" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus aria-label="Title" />
        <select className="select" value={status} onChange={(e) => setStatus(e.target.value as TaskStatus)} aria-label="Status">
          {TASK_STATUSES.map((s) => (
            <option key={s} value={s}>
              {TASK_STATUS_LABEL[s]}
            </option>
          ))}
        </select>
        <select className="select" value={priority} onChange={(e) => setPriority(e.target.value as Priority)} aria-label="Priority">
          {PRIORITIES.map((x) => (
            <option key={x} value={x}>
              {PRIORITY_LABEL[x]}
            </option>
          ))}
        </select>
        <input className="input" type="date" value={dueDate} onChange={(e) => setDue(e.target.value)} aria-label="Due date" />
      </div>
      <textarea className="input" rows={2} placeholder="Description (optional)" value={description} onChange={(e) => setDesc(e.target.value)} />
      <div className="row">
        <span className="muted tiny" style={{ flex: 1 }}>
          Dashboard tasks live in the tracker’s data folder; project files are not touched.
        </span>
        <button type="button" className="btn ghost sm" onClick={onDone}>
          Cancel
        </button>
        <button className="btn primary sm" disabled={!title.trim()}>
          Add task
        </button>
      </div>
    </form>
  );
}

function ProgressView({ p, onCategory }: { p: Project; onCategory: (c: string) => void }) {
  const groups = useMemo(() => {
    const by = (key: (t: Task) => string) => {
      const m = new Map<string, Task[]>();
      for (const t of p.tasks) {
        const k = key(t);
        m.set(k, [...(m.get(k) ?? []), t]);
      }
      return [...m.entries()].sort((a, b) => b[1].length - a[1].length);
    };
    return {
      category: by((t) => t.category ?? 'Uncategorised'),
      doc: by((t) => t.source?.file ?? 'Dashboard'),
    };
  }, [p.tasks]);

  if (!p.tasks.length) return <div className="card"><Empty>No tasks are documented for this project</Empty></div>;

  const Rows = ({ rows, clickable }: { rows: [string, Task[]][]; clickable?: boolean }) => (
    <div className="col" style={{ gap: 12 }}>
      {rows.map(([k, ts]) => {
        const counts = Object.fromEntries(TASK_STATUS_ORDER.map((s) => [s, ts.filter((t) => t.status === s).length])) as Record<TaskStatus, number>;
        const done = counts.done;
        return (
          <div key={k} className="col" style={{ gap: 4, cursor: clickable ? 'pointer' : 'default' }} onClick={clickable ? () => onCategory(k) : undefined}>
            <div className="row small">
              <span className="ellipsis" style={{ fontWeight: 500 }} title={k}>
                {k}
              </span>
              <span className="muted num" style={{ marginLeft: 'auto', whiteSpace: 'nowrap' }}>
                {done}/{ts.length} · {Math.round((done / ts.length) * 100)}%
              </span>
            </div>
            <div className="segbar" style={{ height: 8 }}>
              {TASK_STATUS_ORDER.filter((s) => counts[s] > 0).map((s) => (
                <i key={s} style={{ flexGrow: counts[s], background: stColor(s) }} title={`${TASK_STATUS_LABEL[s]}: ${counts[s]}`} />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="grid g-2">
      <section className="card">
        <div className="card-head">
          <h3>By section</h3>
          <span className="sub">heading the task was found under · click to filter</span>
        </div>
        <Rows rows={groups.category} clickable />
      </section>
      <section className="card">
        <div className="card-head">
          <h3>By source document</h3>
        </div>
        <Rows rows={groups.doc} />
        <div className="hr" style={{ margin: '16px 0' }} />
        <SegmentedBar segments={TASK_STATUS_ORDER.map((s) => ({ key: s, label: TASK_STATUS_LABEL[s], value: p.counts[s], color: stColor(s) }))} />
      </section>
    </div>
  );
}

function RoadmapTab({ p }: { p: Project }) {
  const { openDoc } = useOverlay();
  const { taskById } = useStore();
  if (!p.milestones.length) {
    return (
      <div className="card">
        <Empty icon={<MapIcon size={20} />}>
          No roadmap or milestones are documented for this project.
          <div className="tiny" style={{ marginTop: 8 }}>
            Milestones are read from tables or headings named like “Milestones”, “Phase 2”, “M3”, “v1.2”. Nothing is invented when none exist.
          </div>
        </Empty>
      </div>
    );
  }
  const done = p.milestones.filter((m) => m.status === 'done');
  const upcoming = p.milestones.filter((m) => m.status !== 'done');
  return (
    <div className="grid g-2">
      {[
        { title: 'Upcoming & in progress', list: upcoming },
        { title: 'Completed', list: done },
      ].map((sec) => (
        <section key={sec.title} className="card">
          <div className="card-head">
            <h3>{sec.title}</h3>
            <span className="sub">{sec.list.length}</span>
          </div>
          {!sec.list.length ? (
            <Empty>None</Empty>
          ) : (
            <div className="col" style={{ gap: 16 }}>
              {sec.list.map((m) => (
                <div key={m.id} className="col" style={{ gap: 8 }}>
                  <div className="row" style={{ gap: 8 }}>
                    <span className="sw" style={{ width: 9, height: 9, borderRadius: 3, background: stColor(m.status), display: 'inline-block', flex: 'none' }} />
                    <b className="small">{m.name}</b>
                    <span className="small muted" style={{ marginLeft: 'auto' }}>
                      {m.progress === null ? TASK_STATUS_LABEL[m.status] : `${m.progress}%`}
                    </span>
                  </div>
                  <ProgressBar value={m.progress ?? (m.status === 'done' ? 100 : null)} color={stColor(m.status)} />
                  <div className="muted tiny">
                    {m.progressBasis}
                    {m.date ? ` · ${m.date}` : ''} ·{' '}
                    <button className="btn ghost sm mono" style={{ padding: '0 4px', display: 'inline' }} onClick={() => openDoc(p.id, m.source.file, m.source.line)}>
                      {m.source.file}:{m.source.line}
                    </button>
                  </div>
                  {m.detail && m.detail.length > 30 && <div className="small dim">{m.detail}</div>}
                  {m.taskIds.length > 0 && (
                    <TaskMiniList tasks={m.taskIds.map((id) => taskById.get(id)).filter((t): t is Task => !!t)} showProject={false} empty="" />
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      ))}
    </div>
  );
}

function GitTab({ p }: { p: Project }) {
  const g = p.git;
  if (!g.isRepo) {
    return (
      <div className="card">
        <Empty icon={<GitBranch size={20} />}>This folder is not a Git repository{p.lastActivitySource === 'files' ? '; last activity is taken from file modification times' : ''}.</Empty>
      </div>
    );
  }
  const dirty = dirtyCount(p);
  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="notice">
        <Lock size={16} />
        <div>
          Read-only. The dashboard runs only <code>git status</code>, <code>git log</code>, <code>git for-each-ref</code> and <code>git stash list</code>; it never fetches, commits, pushes, pulls, checks out or resets.
          Ahead/behind uses the local tracking ref, so it reflects your last fetch.
        </div>
      </div>
      {g.error && (
        <div className="notice crit">
          <AlertTriangle size={16} /> {g.error}
        </div>
      )}
      <div className="grid g-4">
        <section className="card">
          <Stat label="Current branch" value={<span className="mono">{g.branch ?? '—'}</span>} sub={g.upstream ? `tracks ${g.upstream}` : 'No upstream configured'} />
        </section>
        <section className="card">
          <Stat label="Ahead / behind" value={g.upstream ? `↑${g.ahead ?? 0}  ↓${g.behind ?? 0}` : '—'} sub="vs. local tracking ref" />
        </section>
        <section className="card">
          <Stat label="Working tree" value={dirty ? `${dirty} changed` : 'Clean'} sub={`${g.modified} modified · ${g.staged} staged · ${g.untracked} untracked · ${g.deleted} deleted${g.conflicted ? ` · ${g.conflicted} conflicted` : ''}`} />
        </section>
        <section className="card">
          <Stat label="Commits (12 weeks)" value={g.commitWeeks.reduce((a, b) => a + b, 0)} sub={<Sparkline values={g.commitWeeks} width={120} height={22} />} />
        </section>
      </div>
      <div className="grid g-2">
        <section className="card">
          <div className="card-head">
            <GitCommitHorizontal size={16} className="muted" />
            <h3>Recent commits</h3>
            <span className="sub">on {g.branch}</span>
          </div>
          <div className="list">
            {g.recentCommits.map((c) => (
              <div key={c.hash} className="list-item" style={{ alignItems: 'flex-start' }}>
                <span className="chip mono">{c.hash.slice(0, 7)}</span>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="small">{c.subject}</div>
                  <div className="muted tiny">
                    {c.author} · {fmtDate(c.date, true)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
        <div className="col" style={{ gap: 16 }}>
          <section className="card">
            <div className="card-head">
              <h3>Uncommitted changes</h3>
              <span className="sub">{dirty}</span>
              {g.oldestChangeMtime && <span className="sub" style={{ marginLeft: 'auto' }}>oldest modified {relTime(g.oldestChangeMtime)}</span>}
            </div>
            {!g.changedFiles.length ? (
              <Empty>Working tree is clean</Empty>
            ) : (
              <div className="col" style={{ gap: 4, maxHeight: 280, overflowY: 'auto' }}>
                {g.changedFiles.map((f) => (
                  <div key={f.path} className="row small" style={{ gap: 8 }}>
                    <span className="chip mono" style={{ width: 34, justifyContent: 'center' }} title={codeLabel(f.code)}>
                      {f.code.replace(/ /g, '·')}
                    </span>
                    <span className="mono ellipsis" title={f.path}>
                      {f.path}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
          <section className="card">
            <div className="card-head">
              <h3>Local branches</h3>
              <span className="sub">{g.branches.length}</span>
              {g.stashCount > 0 && <span className="chip" style={{ marginLeft: 'auto' }}>{g.stashCount} stash entr{g.stashCount === 1 ? 'y' : 'ies'}</span>}
            </div>
            <div className="col" style={{ gap: 8, maxHeight: 260, overflowY: 'auto' }}>
              {g.branches.map((b) => (
                <div key={b.name} className="row small" style={{ gap: 8 }}>
                  <GitBranch size={16} className="muted" />
                  <span className={`mono ellipsis${b.name === g.branch ? '' : ' dim'}`} style={{ fontWeight: b.name === g.branch ? 650 : 400 }}>
                    {b.name}
                  </span>
                  <span className="muted tiny" style={{ marginLeft: 'auto', whiteSpace: 'nowrap' }}>
                    {relTime(b.date)}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

function codeLabel(code: string): string {
  if (code === '??') return 'Untracked';
  const map: Record<string, string> = { M: 'modified', A: 'added', D: 'deleted', R: 'renamed', C: 'copied', U: 'unmerged', T: 'type changed' };
  const [x, y] = code;
  return [x !== ' ' ? `staged ${map[x] ?? x}` : '', y !== ' ' ? `${map[y] ?? y} in working tree` : ''].filter(Boolean).join(', ');
}

function DocsTab({ p }: { p: Project }) {
  const { openDoc } = useOverlay();
  const docs = [...p.docs].sort((a, b) => Number(b.isProgressDoc) - Number(a.isProgressDoc) || b.taskCount - a.taskCount || a.path.localeCompare(b.path));
  if (!docs.length) return <div className="card"><Empty icon={<BookOpen size={20} />}>No Markdown documentation was found in this project</Empty></div>;
  return (
    <div className="card flush">
      <div className="table-wrap">
        <table className="t">
          <thead>
            <tr>
              <th>Document</th>
              <th>Role</th>
              <th>Lines</th>
              <th>Tasks</th>
              <th>Issues</th>
              <th>Last changed</th>
              <th>Git</th>
            </tr>
          </thead>
          <tbody>
            {docs.map((d) => (
              <tr key={d.path} className="click" onClick={() => openDoc(p.id, d.path)}>
                <td style={{ maxWidth: 420 }}>
                  <div className="mono small ellipsis" style={{ fontWeight: 500 }}>
                    {d.path}
                  </div>
                  <div className="muted tiny ellipsis">{d.skippedReason ?? d.title ?? ''}{d.asOf ? ` · status as of ${d.asOf}` : ''}</div>
                </td>
                <td>
                  <span className="chip">{d.role}</span> {d.isProgressDoc && <span className="chip">progress</span>}
                </td>
                <td className="num small">{d.lines || '—'}</td>
                <td className="num small">{d.taskCount || ''}</td>
                <td className="num small">{d.issueCount || ''}</td>
                <td className="small" title={d.lastCommitDate ? 'Last commit touching this file' : 'File modification time'}>
                  {fmtDate(d.lastCommitDate ?? d.modified)}
                </td>
                <td className="small">{d.gitState === 'untracked-repo' ? <span className="muted">—</span> : d.gitState === 'clean' ? <span className="muted">clean</span> : <span className="chip">{d.gitState}</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
