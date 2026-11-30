import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertOctagon, ArrowRight, ArrowUpRight, Flag, FolderGit2, GitBranch } from 'lucide-react';
import type { Milestone, Project, Task } from '../../shared/types';
import { useStore } from '../lib/store';
import {
  HEALTH_ORDER,
  PRIORITY_RANK,
  PROJECT_STATUS_LABEL,
  PROJECT_STATUS_ORDER,
  TASK_STATUS_LABEL,
  TASK_STATUS_ORDER,
  psColor,
  relTime,
  stColor,
} from '../lib/format';
import { RankedProgress, ProgressRing, Sparkline } from '../components/charts';
import { TaskMiniList } from '../components/tasks';
import { Empty, HealthBadge, LastActivity, ProgressBar, SegmentedBar } from '../components/ui';
import { useTip } from '../components/Tip';

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

function Kpi({ label, value, foot, color, to }: { label: string; value: number; foot: string; color?: string; to: string }) {
  const nav = useNavigate();
  return (
    <button className="kpi" onClick={() => nav(to)} title={`Open: ${label}`}>
      <span className="label">
        {color && <span className="dot" style={{ background: color }} />}
        {label}
      </span>
      <span className="value">{value.toLocaleString()}</span>
      <span className="foot">{foot}</span>
      <ArrowUpRight size={14} className="arrow" />
    </button>
  );
}

export function DashboardPage() {
  const { projects, tasks, snapshot } = useStore();
  const nav = useNavigate();
  const tip = useTip();

  const stats = useMemo(() => {
    const byStatus = Object.fromEntries(PROJECT_STATUS_ORDER.map((s) => [s, projects.filter((p) => p.status === s).length])) as Record<string, number>;
    const tc = { done: 0, in_progress: 0, todo: 0, backlog: 0, blocked: 0 } as Record<string, number>;
    for (const t of tasks) tc[t.status]++;
    const health = Object.fromEntries(HEALTH_ORDER.map((h) => [h, projects.filter((p) => p.health.status === h).length])) as Record<string, number>;
    const documented = projects.filter((p) => p.counts.total > 0).length;
    return { byStatus, tc, health, documented, total: tasks.length, pct: tasks.length ? Math.round((tc.done / tasks.length) * 100) : null };
  }, [projects, tasks]);

  const priorityTasks = useMemo(() => {
    const open = tasks.filter((t) => t.status !== 'done' && t.status !== 'blocked');
    const prioritised = open.filter((t) => t.priority !== 'none').sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.rank - b.rank);
    const out: Task[] = prioritised.slice(0, 7);
    // Then the documented next step of each active project.
    for (const p of projects.filter((x) => x.status === 'active')) {
      if (out.length >= 7) break;
      const next = p.nextTaskIds.map((id) => p.tasks.find((t) => t.id === id)).find((t) => t && !out.includes(t));
      if (next) out.push(next);
    }
    return out;
  }, [tasks, projects]);

  const blocked = tasks.filter((t) => t.status === 'blocked').sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]);
  const attention = projects
    .filter((p) => p.health.status !== 'healthy')
    .sort((a, b) => HEALTH_ORDER.indexOf(b.health.status) - HEALTH_ORDER.indexOf(a.health.status));
  const active = projects.filter((p) => p.status === 'active').sort((a, b) => Date.parse(b.lastActivity ?? '') - Date.parse(a.lastActivity ?? ''));
  const recent = [...projects].filter((p) => p.lastActivity).sort((a, b) => Date.parse(b.lastActivity!) - Date.parse(a.lastActivity!)).slice(0, 6);
  const milestones = projects
    .flatMap((p) => p.milestones.filter((m) => m.status !== 'done').map((m) => ({ m, p })))
    .sort((a, b) => (b.m.progress ?? -1) - (a.m.progress ?? -1))
    .slice(0, 6);
  const recentDone = tasks
    .filter((t) => t.status === 'done' && (t.date || t.override))
    .sort((a, b) => (Date.parse(b.override?.updatedAt ?? b.date ?? '') || 0) - (Date.parse(a.override?.updatedAt ?? a.date ?? '') || 0))
    .slice(0, 6);

  const pending = stats.tc.todo + stats.tc.backlog;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>{greeting()}</h2>
          <p>
            {projects.length} projects · {stats.total.toLocaleString()} documented tasks across {stats.documented} projects · {stats.byStatus.active} active ·{' '}
            {stats.tc.blocked} blocked
          </p>
          <p className="muted small mono break" style={{ marginTop: 2 }}>
            {snapshot?.rootDir}
          </p>
        </div>
      </div>

      <section className="kpis" aria-label="Summary">
        <Kpi label="Total projects" value={projects.length} foot={`${snapshot?.skipped.length ?? 0} folders skipped`} to="/projects" />
        <Kpi label="Active" value={stats.byStatus.active} foot="Recent activity" color={psColor('active')} to="/projects?status=active" />
        <Kpi label="Completed" value={stats.byStatus.completed} foot="Done or all tasks closed" color={psColor('completed')} to="/projects?status=completed" />
        <Kpi label="On hold" value={stats.byStatus.on_hold} foot={`+${stats.byStatus.archived} archived`} color={psColor('on_hold')} to="/projects?status=on_hold" />
        <Kpi label="Total tasks" value={stats.total} foot={`${stats.documented} projects documented`} to="/tasks" />
        <Kpi label="Completed tasks" value={stats.tc.done} foot={stats.pct === null ? '—' : `${stats.pct}% of all tasks`} color={stColor('done')} to="/tasks?status=done" />
        <Kpi label="In progress" value={stats.tc.in_progress} foot="Being worked on" color={stColor('in_progress')} to="/tasks?status=in_progress" />
        <Kpi label="Pending" value={pending} foot={`${stats.tc.todo} to do · ${stats.tc.backlog} backlog`} color={stColor('todo')} to="/tasks?status=pending" />
        <Kpi label="Blocked" value={stats.tc.blocked} foot="Waiting on others" color={stColor('blocked')} to="/tasks?status=blocked" />
      </section>

      <div className="grid g-3">
        <section className="card span-2">
          <div className="card-head">
            <h2>Portfolio progress</h2>
            <span className="sub">Share of documented tasks marked done</span>
            <div className="right">
              <Link to="/projects?sort=progress" className="card-link">
                All projects <ArrowRight size={13} />
              </Link>
            </div>
          </div>
          <div className="grid progress-grid">
            <div className="col" style={{ alignItems: 'center', gap: 14 }}>
              <ProgressRing value={stats.pct} />
              <div className="small dim" style={{ textAlign: 'center' }}>
                <b className="num" style={{ color: 'var(--text-1)' }}>
                  {stats.tc.done.toLocaleString()}
                </b>{' '}
                of <b className="num">{stats.total.toLocaleString()}</b> tasks done
              </div>
              <div style={{ width: '100%' }}>
                <SegmentedBar
                  showLegend={false}
                  segments={TASK_STATUS_ORDER.map((s) => ({ key: s, label: TASK_STATUS_LABEL[s], value: stats.tc[s], color: stColor(s) }))}
                />
              </div>
            </div>
            <div>
              <div className="muted tiny" style={{ fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', margin: '2px 6px 6px' }}>
                Projects ranked by progress
              </div>
              <RankedProgress projects={projects} limit={8} />
            </div>
          </div>
        </section>

        <section className="card">
          <div className="card-head">
            <h2>Requires attention</h2>
            <span className="sub">{attention.length} of {projects.length}</span>
            <div className="right">
              <Link to="/health" className="card-link">
                Health <ArrowRight size={13} />
              </Link>
            </div>
          </div>
          {attention.length === 0 ? (
            <Empty>Every project passes the health rules.</Empty>
          ) : (
            <div className="list">
              {attention.slice(0, 7).map((p) => (
                <div key={p.id} className="list-item click" onClick={() => nav(`/projects/${p.id}`)} style={{ padding: '9px 6px', alignItems: 'flex-start' }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="row" style={{ gap: 8 }}>
                      <b className="small ellipsis">{p.name}</b>
                    </div>
                    <div className="muted tiny ellipsis" title={p.health.summary}>
                      {p.health.summary}
                    </div>
                  </div>
                  <HealthBadge status={p.health.status} />
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <div className="grid g-3">
        <section className="card">
          <div className="card-head">
            <h2>Project distribution</h2>
            <span className="sub">by status</span>
          </div>
          <SegmentedBar
            tall
            segments={PROJECT_STATUS_ORDER.filter((s) => stats.byStatus[s] > 0 || s !== 'unknown').map((s) => ({
              key: s,
              label: PROJECT_STATUS_LABEL[s],
              value: stats.byStatus[s],
              color: psColor(s),
              onClick: () => nav(`/projects?status=${s}`),
            }))}
          />
          <div className="hr" style={{ margin: '16px 0 12px' }} />
          <TypeBreakdown projects={projects} />
        </section>

        <section className="card">
          <div className="card-head">
            <h2>Task distribution</h2>
            <span className="sub">by status · click to filter</span>
          </div>
          <SegmentedBar
            tall
            segments={TASK_STATUS_ORDER.map((s) => ({
              key: s,
              label: TASK_STATUS_LABEL[s],
              value: stats.tc[s],
              color: stColor(s),
              onClick: () => nav(`/tasks?status=${s}`),
            }))}
          />
          <div className="hr" style={{ margin: '16px 0 12px' }} />
          <div className="col" style={{ gap: 8 }}>
            {projects
              .filter((p) => p.counts.total > 0)
              .sort((a, b) => b.counts.total - a.counts.total)
              .slice(0, 6)
              .map((p) => (
                <div
                  key={p.id}
                  className="row"
                  style={{ cursor: 'pointer' }}
                  onClick={() => nav(`/tasks?project=${p.id}`)}
                  {...tip(
                    <span>
                      <b>{p.name}</b>
                      <br />
                      {TASK_STATUS_ORDER.map((s) => `${TASK_STATUS_LABEL[s]} ${p.counts[s]}`).join(' · ')}
                    </span>,
                  )}
                >
                  <span className="small ellipsis" style={{ width: 110, flex: 'none' }}>
                    {p.name}
                  </span>
                  <div className="segbar" style={{ flex: 1, height: 8 }}>
                    {TASK_STATUS_ORDER.filter((s) => p.counts[s] > 0).map((s) => (
                      <i key={s} style={{ flexGrow: p.counts[s], background: stColor(s) }} />
                    ))}
                  </div>
                  <span className="small num muted" style={{ width: 32, textAlign: 'right' }}>
                    {p.counts.total}
                  </span>
                </div>
              ))}
          </div>
        </section>

        <section className="card">
          <div className="card-head">
            <h2>Project health</h2>
            <span className="sub">rule-based · configurable</span>
          </div>
          <div className="grid g-2" style={{ gap: 10 }}>
            {HEALTH_ORDER.map((h) => (
              <button key={h} className="kpi" style={{ padding: 12 }} onClick={() => nav(`/health?status=${h}`)}>
                <span className="label">
                  <HealthBadge status={h} />
                </span>
                <span className="value" style={{ fontSize: 24 }}>
                  {stats.health[h]}
                </span>
              </button>
            ))}
          </div>
          <p className="muted tiny" style={{ margin: '12px 0 0' }}>
            Inactivity alone never makes a project unhealthy — “Stale” needs open tasks <i>and</i> no activity beyond the threshold.{' '}
            <Link to="/settings" className="card-link" style={{ display: 'inline' }}>
              Thresholds
            </Link>
          </p>
        </section>
      </div>

      <div className="grid g-3">
        <section className="card">
          <div className="card-head">
            <h2>Active projects</h2>
            <span className="sub">{active.length}</span>
          </div>
          {active.length ? (
            <div className="list">
              {active.slice(0, 6).map((p) => (
                <ActiveRow key={p.id} p={p} />
              ))}
            </div>
          ) : (
            <Empty>No project had activity inside the Active window.</Empty>
          )}
        </section>

        <section className="card">
          <div className="card-head">
            <h2>Priority tasks</h2>
            <span className="sub" title="Open tasks with a documented priority first, then the next step of each active project">by priority, then next steps</span>
          </div>
          <TaskMiniList tasks={priorityTasks} empty="No open tasks with a documented priority." />
        </section>

        <section className="card">
          <div className="card-head">
            <h2>Recently updated</h2>
            <Link to="/activity" className="card-link" style={{ marginLeft: 'auto' }}>
              Activity <ArrowRight size={13} />
            </Link>
          </div>
          <div className="list">
            {recent.map((p) => (
              <div key={p.id} className="list-item click" onClick={() => nav(`/projects/${p.id}`)} style={{ padding: '9px 6px' }}>
                <FolderGit2 size={16} className="muted" style={{ flex: 'none' }} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="small ellipsis" style={{ fontWeight: 550 }}>
                    {p.name}
                  </div>
                  <div className="muted tiny ellipsis">{p.git.lastCommit?.subject ?? (p.lastActivitySource === 'files' ? 'File changes (no Git)' : '—')}</div>
                </div>
                <span className="tiny muted" style={{ whiteSpace: 'nowrap' }}>
                  {relTime(p.lastActivity)}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="grid g-3">
        <section className="card">
          <div className="card-head">
            <AlertOctagon size={15} color="var(--st-blocked)" />
            <h2>Blocked tasks</h2>
            <span className="sub">{blocked.length}</span>
            <Link to="/tasks?status=blocked" className="card-link" style={{ marginLeft: 'auto' }}>
              All <ArrowRight size={13} />
            </Link>
          </div>
          <TaskMiniList tasks={blocked.slice(0, 7)} empty="Nothing is documented as blocked." />
        </section>

        <section className="card">
          <div className="card-head">
            <Flag size={15} className="muted" />
            <h2>Upcoming milestones</h2>
            <Link to="/roadmaps" className="card-link" style={{ marginLeft: 'auto' }}>
              Roadmaps <ArrowRight size={13} />
            </Link>
          </div>
          {milestones.length ? (
            <div className="list">
              {milestones.map(({ m, p }) => (
                <MilestoneRow key={m.id} m={m} p={p} />
              ))}
            </div>
          ) : (
            <Empty>No open milestones are documented.</Empty>
          )}
        </section>

        <section className="card">
          <div className="card-head">
            <h2>Recently completed</h2>
            <span className="sub">tasks with a documented date</span>
          </div>
          <TaskMiniList tasks={recentDone} empty="No completed tasks carry a date in their docs." />
        </section>
      </div>
    </div>
  );
}

function TypeBreakdown({ projects }: { projects: Project[] }) {
  const types = new Map<string, number>();
  for (const p of projects) types.set(p.type, (types.get(p.type) ?? 0) + 1);
  const rows = [...types.entries()].sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return (
    <div className="col" style={{ gap: 7 }}>
      <span className="muted tiny" style={{ fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
        By project type
      </span>
      {rows.map(([t, n]) => (
        <div key={t} className="row small">
          <span className="ellipsis" style={{ width: 150, flex: 'none' }}>
            {t}
          </span>
          <div style={{ flex: 1 }}>
            <div className="pbar" style={{ height: 8, background: 'transparent' }}>
              <i style={{ width: `${(n / max) * 100}%`, background: 'var(--accent)', borderRadius: '0 4px 4px 0', opacity: 0.85 }} />
            </div>
          </div>
          <span className="num" style={{ width: 20, textAlign: 'right' }}>
            {n}
          </span>
        </div>
      ))}
    </div>
  );
}

function ActiveRow({ p }: { p: Project }) {
  const nav = useNavigate();
  return (
    <div className="list-item click" onClick={() => nav(`/projects/${p.id}`)} style={{ padding: '10px 6px', alignItems: 'flex-start' }}>
      <div style={{ minWidth: 0, flex: 1 }} className="col">
        <div className="row" style={{ gap: 8 }}>
          <b className="small ellipsis">{p.name}</b>
          <span className="tiny muted" style={{ marginLeft: 'auto' }}>
            <LastActivity project={p} />
          </span>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <div style={{ flex: 1 }}>
            <ProgressBar value={p.progress} />
          </div>
          <span className="tiny num" style={{ width: 34, textAlign: 'right' }}>
            {p.progress === null ? '—' : `${p.progress}%`}
          </span>
        </div>
        <div className="row tiny muted" style={{ gap: 6 }}>
          {p.git.isRepo ? (
            <>
              <GitBranch size={11} /> <span className="mono ellipsis">{p.git.branch}</span>
            </>
          ) : (
            'No Git'
          )}
          <span style={{ marginLeft: 'auto' }}>
            <Sparkline values={p.git.commitWeeks} width={72} height={16} />
          </span>
        </div>
      </div>
    </div>
  );
}

function MilestoneRow({ m, p }: { m: Milestone; p: Project }) {
  const nav = useNavigate();
  return (
    <div className="list-item click" onClick={() => nav(`/projects/${p.id}?tab=roadmap`)} style={{ padding: '9px 6px' }}>
      <div style={{ minWidth: 0, flex: 1 }} className="col">
        <div className="row" style={{ gap: 8 }}>
          <span className="small ellipsis" style={{ fontWeight: 550 }} title={m.name}>
            {m.name}
          </span>
          <span className="tiny muted" style={{ marginLeft: 'auto', whiteSpace: 'nowrap' }}>
            {p.name}
          </span>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <div style={{ flex: 1 }}>
            <ProgressBar value={m.progress} color={`var(--st-${m.status})`} />
          </div>
          <span className="tiny" style={{ whiteSpace: 'nowrap' }}>
            {m.progress === null ? TASK_STATUS_LABEL[m.status] : `${m.progress}%`}
          </span>
        </div>
      </div>
    </div>
  );
}
