import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, GitBranch } from 'lucide-react';
import type { Milestone, Project, Task } from '../../shared/types';
import { useStore } from '../lib/store';
import {
  HEALTH_LABEL,
  HEALTH_ORDER,
  PRIORITY_RANK,
  PROJECT_STATUS_LABEL,
  PROJECT_STATUS_ORDER,
  TASK_STATUS_LABEL,
  TASK_STATUS_ORDER,
  hColor,
  psColor,
  relTime,
  stColor,
} from '../lib/format';
import { RANK_PARTS, RankedProgress, Sparkline } from '../components/charts';
import { TaskMiniList } from '../components/tasks';
import { Empty, HealthBadge, LastActivity, ProgressBar, SegmentedBar } from '../components/ui';
import { useTip } from '../components/Tip';

interface Figure {
  label: string;
  value: number;
  foot: string;
  to: string;
}

/** One labelled row of summary figures. Every figure opens the matching filtered list. */
function LedgerGroup({ caption, figures }: { caption: string; figures: Figure[] }) {
  const nav = useNavigate();
  return (
    <div className="ledger-group">
      <div className="ledger-caption">{caption}</div>
      <div className="ledger-cells">
        {figures.map((f) => (
          <button key={f.label} className="ledger-cell" onClick={() => nav(f.to)} title={`Open ${caption.toLowerCase()}: ${f.label.toLowerCase()}`}>
            <span className="label">{f.label}</span>
            <span className="value">{f.value.toLocaleString()}</span>
            <span className="foot">{f.foot}</span>
          </button>
        ))}
      </div>
    </div>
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
  const partCount: Record<(typeof RANK_PARTS)[number]['key'], number> = {
    done: stats.tc.done,
    in_progress: stats.tc.in_progress,
    blocked: stats.tc.blocked,
    open: pending,
  };
  const partLink: Record<(typeof RANK_PARTS)[number]['key'], string> = {
    done: '/tasks?status=done',
    in_progress: '/tasks?status=in_progress',
    blocked: '/tasks?status=blocked',
    open: '/tasks?status=pending',
  };

  return (
    <div className="page">
      <div className="page-head">
        <div style={{ minWidth: 0 }}>
          <h2>Portfolio</h2>
          <p>
            {projects.length} projects, {stats.byStatus.active} active. {stats.total.toLocaleString()} tasks documented in {stats.documented} of them
          </p>
          <p className="ref break" style={{ marginTop: 4 }}>
            {snapshot?.rootDir}
          </p>
        </div>
      </div>

      <section className="ledger" aria-label="Summary">
        <LedgerGroup
          caption="Projects"
          figures={[
            { label: 'Total', value: projects.length, foot: `${snapshot?.skipped.length ?? 0} folders skipped`, to: '/projects' },
            { label: 'Active', value: stats.byStatus.active, foot: 'Worked on recently', to: '/projects?status=active' },
            { label: 'Completed', value: stats.byStatus.completed, foot: 'Every task closed', to: '/projects?status=completed' },
            { label: 'On hold', value: stats.byStatus.on_hold, foot: `${stats.byStatus.archived} more archived`, to: '/projects?status=on_hold' },
          ]}
        />
        <LedgerGroup
          caption="Tasks"
          figures={[
            { label: 'Total', value: stats.total, foot: `In ${stats.documented} projects`, to: '/tasks' },
            { label: 'Done', value: stats.tc.done, foot: stats.pct === null ? 'None documented' : `${stats.pct}% of all tasks`, to: '/tasks?status=done' },
            { label: 'In progress', value: stats.tc.in_progress, foot: 'Being worked on', to: '/tasks?status=in_progress' },
            { label: 'Pending', value: pending, foot: `${stats.tc.todo} to do, ${stats.tc.backlog} backlog`, to: '/tasks?status=pending' },
            { label: 'Blocked', value: stats.tc.blocked, foot: 'Waiting on others', to: '/tasks?status=blocked' },
          ]}
        />
      </section>

      <div className="grid g-3">
        <section className="card span-2">
          <div className="card-head">
            <h2>Portfolio progress</h2>
            <span className="sub">Documented tasks marked done</span>
            <div className="right">
              <Link to="/projects?sort=progress" className="card-link">
                All projects <ArrowRight size={16} />
              </Link>
            </div>
          </div>
          <div className="grid progress-grid">
            <div className="col" style={{ gap: 24, paddingTop: 4 }}>
              <div className="col" style={{ gap: 8 }}>
                <span className="key-figure">{stats.pct === null ? '—' : `${stats.pct}%`}</span>
                <span className="small dim">
                  <span className="num">{stats.tc.done.toLocaleString()}</span> of <span className="num">{stats.total.toLocaleString()}</span> documented tasks are done
                </span>
              </div>
              <div className="col" style={{ gap: 4 }}>
                {RANK_PARTS.map((r) => (
                  <button key={r.key} className="legend-btn small" style={{ height: 28, color: 'var(--text-2)' }} onClick={() => nav(partLink[r.key])}>
                    <span className="dot" style={{ background: r.color, borderRadius: 2, boxShadow: r.key === 'open' ? 'inset 0 0 0 1px var(--border-strong)' : undefined }} />
                    {r.label}
                    <span className="num mono" style={{ marginLeft: 'auto', paddingLeft: 16, fontSize: 12, color: 'var(--text-1)' }}>
                      {partCount[r.key].toLocaleString()}
                    </span>
                  </button>
                ))}
              </div>
            </div>
            <RankedProgress projects={projects} limit={8} />
          </div>
        </section>

        <section className="card">
          <div className="card-head">
            <h2>Requires attention</h2>
            <span className="sub num">
              {attention.length} of {projects.length}
            </span>
            <div className="right">
              <Link to="/health" className="card-link">
                Health <ArrowRight size={16} />
              </Link>
            </div>
          </div>
          {attention.length === 0 ? (
            <Empty>Every project passes the health rules</Empty>
          ) : (
            <div className="list">
              {attention.slice(0, 7).map((p) => (
                <div key={p.id} className="list-item click" onClick={() => nav(`/projects/${p.id}`)} style={{ padding: '8px', alignItems: 'flex-start' }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="ellipsis" style={{ fontWeight: 500 }}>
                      {p.name}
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
            <span className="sub">By status</span>
          </div>
          <ShareRows
            rows={PROJECT_STATUS_ORDER.filter((s) => stats.byStatus[s] > 0 || s !== 'unknown').map((s) => ({
              key: s,
              label: PROJECT_STATUS_LABEL[s],
              value: stats.byStatus[s],
              dot: psColor(s),
              onClick: () => nav(`/projects?status=${s}`),
            }))}
          />
          <div className="hr" style={{ margin: '16px 0' }} />
          <div className="muted tiny" style={{ fontWeight: 500, marginBottom: 8 }}>
            By project type
          </div>
          <TypeBreakdown projects={projects} />
        </section>

        <section className="card">
          <div className="card-head">
            <h2>Task distribution</h2>
            <span className="sub">By status</span>
          </div>
          <SegmentedBar
            segments={TASK_STATUS_ORDER.map((s) => ({
              key: s,
              label: TASK_STATUS_LABEL[s],
              value: stats.tc[s],
              color: stColor(s),
              onClick: () => nav(`/tasks?status=${s}`),
            }))}
          />
          <div className="hr" style={{ margin: '16px 0' }} />
          <div className="col" style={{ gap: 0 }}>
            {projects
              .filter((p) => p.counts.total > 0)
              .sort((a, b) => b.counts.total - a.counts.total)
              .slice(0, 6)
              .map((p) => (
                <div
                  key={p.id}
                  className="row"
                  style={{ cursor: 'pointer', height: 28, gap: 12 }}
                  onClick={() => nav(`/tasks?project=${p.id}`)}
                  {...tip(
                    <span>
                      <b>{p.name}</b>
                      <br />
                      {TASK_STATUS_ORDER.map((s) => `${TASK_STATUS_LABEL[s]} ${p.counts[s]}`).join(' · ')}
                    </span>,
                  )}
                >
                  <span className="small dim ellipsis" style={{ width: 112, flex: 'none' }}>
                    {p.name}
                  </span>
                  <div className="segbar" style={{ flex: 1, height: 6 }}>
                    {TASK_STATUS_ORDER.filter((s) => p.counts[s] > 0).map((s) => (
                      <i key={s} style={{ flexGrow: p.counts[s], background: stColor(s) }} />
                    ))}
                  </div>
                  <span className="num mono muted" style={{ width: 32, textAlign: 'right', fontSize: 12 }}>
                    {p.counts.total}
                  </span>
                </div>
              ))}
          </div>
        </section>

        <section className="card">
          <div className="card-head">
            <h2>Project health</h2>
            <Link to="/settings" className="card-link" style={{ marginLeft: 'auto' }}>
              Rules <ArrowRight size={16} />
            </Link>
          </div>
          <ShareRows
            rows={HEALTH_ORDER.map((h) => ({
              key: h,
              label: HEALTH_LABEL[h],
              value: stats.health[h],
              dot: hColor(h),
              onClick: () => nav(`/health?status=${h}`),
            }))}
          />
          <p className="muted tiny" style={{ margin: '16px 0 0' }}>
            Inactivity alone never makes a project unhealthy. Stale needs open tasks and no activity past the threshold
          </p>
        </section>
      </div>

      <div className="grid g-3">
        <section className="card">
          <div className="card-head">
            <h2>Active projects</h2>
            <span className="sub num">{active.length}</span>
          </div>
          {active.length ? (
            <div className="list">
              {active.slice(0, 6).map((p) => (
                <ActiveRow key={p.id} p={p} />
              ))}
            </div>
          ) : (
            <Empty>No project had activity inside the active window</Empty>
          )}
        </section>

        <section className="card">
          <div className="card-head">
            <h2>Priority tasks</h2>
            <span className="sub" title="Open tasks with a documented priority first, then the next step of each active project">
              By priority, then next steps
            </span>
          </div>
          <TaskMiniList tasks={priorityTasks} empty="No open tasks have a documented priority" />
        </section>

        <section className="card">
          <div className="card-head">
            <h2>Recently updated</h2>
            <Link to="/activity" className="card-link" style={{ marginLeft: 'auto' }}>
              Activity <ArrowRight size={16} />
            </Link>
          </div>
          <div className="list">
            {recent.map((p) => (
              <div key={p.id} className="list-item click" onClick={() => nav(`/projects/${p.id}`)} style={{ padding: '8px' }}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="ellipsis" style={{ fontWeight: 500 }}>
                    {p.name}
                  </div>
                  <div className="muted tiny ellipsis">{p.git.lastCommit?.subject ?? (p.lastActivitySource === 'files' ? 'File changes, no Git' : '—')}</div>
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
            <h2>Blocked tasks</h2>
            <span className="sub num">{blocked.length}</span>
            <Link to="/tasks?status=blocked" className="card-link" style={{ marginLeft: 'auto' }}>
              All <ArrowRight size={16} />
            </Link>
          </div>
          <TaskMiniList tasks={blocked.slice(0, 7)} empty="Nothing is documented as blocked" />
        </section>

        <section className="card">
          <div className="card-head">
            <h2>Upcoming milestones</h2>
            <Link to="/roadmaps" className="card-link" style={{ marginLeft: 'auto' }}>
              Roadmaps <ArrowRight size={16} />
            </Link>
          </div>
          {milestones.length ? (
            <div className="list">
              {milestones.map(({ m, p }) => (
                <MilestoneRow key={m.id} m={m} p={p} />
              ))}
            </div>
          ) : (
            <Empty>No open milestones are documented</Empty>
          )}
        </section>

        <section className="card">
          <div className="card-head">
            <h2>Recently completed</h2>
            <span className="sub">Tasks with a documented date</span>
          </div>
          <TaskMiniList tasks={recentDone} empty="No completed tasks carry a date in their docs" />
        </section>
      </div>
    </div>
  );
}

interface ShareRow {
  key: string;
  label: string;
  value: number;
  dot?: string;
  onClick?: () => void;
}

/** A share drawn as a list: dot, label, a thin neutral bar and the count. */
function ShareRows({ rows }: { rows: ShareRow[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="col" style={{ gap: 0 }}>
      {rows.map((r) => (
        <div key={r.key} className={`share-row${r.onClick ? ' click' : ''}`} onClick={r.onClick} role={r.onClick ? 'button' : undefined}>
          {r.dot ? <span className="dot" style={{ background: r.dot }} /> : <span />}
          <span className="name ellipsis">{r.label}</span>
          <div>{r.value > 0 && <div className="bar" style={{ width: `${(r.value / max) * 100}%` }} />}</div>
          <span className="num mono" style={{ textAlign: 'right', fontSize: 12 }}>
            {r.value}
          </span>
        </div>
      ))}
    </div>
  );
}

function TypeBreakdown({ projects }: { projects: Project[] }) {
  const types = new Map<string, number>();
  for (const p of projects) types.set(p.type, (types.get(p.type) ?? 0) + 1);
  const rows = [...types.entries()].sort((a, b) => b[1] - a[1]);
  return <ShareRows rows={rows.map(([t, n]) => ({ key: t, label: t, value: n }))} />;
}

function ActiveRow({ p }: { p: Project }) {
  const nav = useNavigate();
  return (
    <div className="list-item click" onClick={() => nav(`/projects/${p.id}`)} style={{ padding: '12px 8px', alignItems: 'flex-start' }}>
      <div style={{ minWidth: 0, flex: 1 }} className="col">
        <div className="row">
          <span className="ellipsis" style={{ fontWeight: 500 }}>
            {p.name}
          </span>
          <span className="tiny muted" style={{ marginLeft: 'auto', whiteSpace: 'nowrap' }}>
            <LastActivity project={p} />
          </span>
        </div>
        <div className="row" style={{ gap: 12 }}>
          <div style={{ flex: 1 }}>
            <ProgressBar value={p.progress} color="var(--accent)" />
          </div>
          <span className="num mono" style={{ width: 36, textAlign: 'right', fontSize: 12 }}>
            {p.progress === null ? '—' : `${p.progress}%`}
          </span>
        </div>
        <div className="row tiny muted">
          {p.git.isRepo ? (
            <>
              <GitBranch size={14} /> <span className="mono ellipsis">{p.git.branch}</span>
            </>
          ) : (
            'No Git'
          )}
          <span style={{ marginLeft: 'auto', display: 'inline-flex' }} title="Commits per week, last 12 weeks">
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
    <div className="list-item click" onClick={() => nav(`/projects/${p.id}?tab=roadmap`)} style={{ padding: '12px 8px' }}>
      <div style={{ minWidth: 0, flex: 1 }} className="col">
        <div className="row">
          <span className="ellipsis" style={{ fontWeight: 500 }} title={m.name}>
            {m.name}
          </span>
          <span className="tiny muted" style={{ marginLeft: 'auto', whiteSpace: 'nowrap' }}>
            {p.name}
          </span>
        </div>
        <div className="row" style={{ gap: 12 }}>
          <div style={{ flex: 1 }}>
            <ProgressBar value={m.progress} color={m.status === 'blocked' ? 'var(--st-blocked)' : 'var(--accent)'} />
          </div>
          <span className={m.progress === null ? 'tiny muted' : 'tiny num mono'} style={{ whiteSpace: 'nowrap' }}>
            {m.progress === null ? TASK_STATUS_LABEL[m.status] : `${m.progress}%`}
          </span>
        </div>
      </div>
    </div>
  );
}
