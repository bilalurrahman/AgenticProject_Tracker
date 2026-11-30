import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { LayoutGrid, Rows3, Search, X } from 'lucide-react';
import type { Project } from '../../shared/types';
import { useStore } from '../lib/store';
import { useParam } from '../lib/nav';
import { HEALTH_LABEL, HEALTH_ORDER, PRIORITY_RANK, PROJECT_STATUS_LABEL, PROJECT_STATUS_ORDER, matches, pct } from '../lib/format';
import { Empty, GitChip, HealthBadge, LastActivity, NotDocumented, PriorityBadge, ProgressBar, ProjectStatusBadge, StackChips } from '../components/ui';

type SortKey = 'name' | 'progress' | 'activity' | 'open' | 'priority';

export function ProjectsPage() {
  const { projects, allProjects } = useStore();
  const nav = useNavigate();
  const [q, setQ] = useParam('q');
  const [status, setStatus] = useParam('status', 'all');
  const [health, setHealth] = useParam('health', 'all');
  const [tech, setTech] = useParam('tech', 'all');
  const [sort, setSort] = useParam('sort', 'activity');
  const [view, setView] = useParam('view', 'cards');
  const [showHidden, setShowHidden] = useParam('hidden', '0');

  const base = showHidden === '1' ? allProjects : projects;
  const techs = useMemo(() => [...new Set(allProjects.flatMap((p) => p.stack))].sort(), [allProjects]);

  const list = useMemo(() => {
    const open = (p: Project) => p.counts.total - p.counts.done;
    const out = base.filter(
      (p) =>
        (status === 'all' || p.status === status) &&
        (health === 'all' || p.health.status === health) &&
        (tech === 'all' || p.stack.includes(tech)) &&
        matches(`${p.name} ${p.group ?? ''} ${p.description ?? ''} ${p.stack.join(' ')} ${p.type} ${p.git.branch ?? ''}`, q),
    );
    const cmp: Record<SortKey, (a: Project, b: Project) => number> = {
      name: (a, b) => (a.group ?? a.name).localeCompare(b.group ?? b.name) || a.name.localeCompare(b.name),
      progress: (a, b) => (b.progress ?? -1) - (a.progress ?? -1),
      activity: (a, b) => (Date.parse(b.lastActivity ?? '') || 0) - (Date.parse(a.lastActivity ?? '') || 0),
      open: (a, b) => open(b) - open(a),
      priority: (a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || open(b) - open(a),
    };
    return out.sort(cmp[(sort as SortKey) in cmp ? (sort as SortKey) : 'activity']);
  }, [base, status, health, tech, q, sort]);

  const filtersOn = q || status !== 'all' || health !== 'all' || tech !== 'all';

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>All projects</h2>
          <p>
            {list.length} of {base.length} projects{allProjects.length !== projects.length && showHidden !== '1' ? ` · ${allProjects.length - projects.length} hidden` : ''}
          </p>
        </div>
        <div className="right">
          <div className="seg" role="tablist" aria-label="View">
            <button className={view === 'cards' ? 'on' : ''} onClick={() => setView('cards')}>
              <LayoutGrid size={14} /> Cards
            </button>
            <button className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}>
              <Rows3 size={14} /> Table
            </button>
          </div>
        </div>
      </div>

      <div className="toolbar">
        <label className="search-input">
          <Search size={14} />
          <input placeholder="Search name, stack, branch…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search projects" />
          {q && (
            <button className="btn ghost sm icon" onClick={() => setQ('')} aria-label="Clear">
              <X size={13} />
            </button>
          )}
        </label>
        <select className="select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option value="all">All statuses</option>
          {PROJECT_STATUS_ORDER.map((s) => (
            <option key={s} value={s}>
              {PROJECT_STATUS_LABEL[s]}
            </option>
          ))}
        </select>
        <select className="select" value={health} onChange={(e) => setHealth(e.target.value)} aria-label="Health">
          <option value="all">All health</option>
          {HEALTH_ORDER.map((h) => (
            <option key={h} value={h}>
              {HEALTH_LABEL[h]}
            </option>
          ))}
        </select>
        <select className="select" value={tech} onChange={(e) => setTech(e.target.value)} aria-label="Technology">
          <option value="all">All technologies</option>
          {techs.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <select className="select" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
          <option value="activity">Sort: Last activity</option>
          <option value="progress">Sort: Progress</option>
          <option value="open">Sort: Open tasks</option>
          <option value="priority">Sort: Priority</option>
          <option value="name">Sort: Name</option>
        </select>
        <label className="row small dim" style={{ gap: 6, cursor: 'pointer' }}>
          <input type="checkbox" checked={showHidden === '1'} onChange={(e) => setShowHidden(e.target.checked ? '1' : '0')} /> Show hidden
        </label>
        {filtersOn && (
          <button
            className="btn ghost sm"
            onClick={() => {
              setQ('');
              setStatus('all');
              setHealth('all');
              setTech('all');
            }}
          >
            Clear filters
          </button>
        )}
      </div>

      {!list.length ? (
        <div className="card">
          <Empty>No projects match these filters.</Empty>
        </div>
      ) : view === 'table' ? (
        <div className="card flush">
          <div className="table-wrap">
            <table className="t">
              <thead>
                <tr>
                  <th>Project</th>
                  <th>Status</th>
                  <th>Health</th>
                  <th style={{ width: 170 }}>Progress</th>
                  <th>Branch / working tree</th>
                  <th>Last activity</th>
                  <th>Next task</th>
                  <th>Priority</th>
                </tr>
              </thead>
              <tbody>
                {list.map((p) => {
                  const next = p.tasks.find((t) => t.id === p.nextTaskIds[0]);
                  return (
                    <tr key={p.id} className="click" onClick={() => nav(`/projects/${p.id}`)}>
                      <td style={{ maxWidth: 260 }}>
                        <div style={{ fontWeight: 600 }}>{p.name}</div>
                        <div className="muted tiny ellipsis">{p.group ? `${p.group} · ` : ''}{p.stack.slice(0, 3).join(', ') || p.type}</div>
                      </td>
                      <td>
                        <ProjectStatusBadge status={p.status} overridden={p.statusOverridden} />
                      </td>
                      <td>
                        <HealthBadge status={p.health.status} title={p.health.summary} />
                      </td>
                      <td>
                        <div className="row" style={{ gap: 8 }}>
                          <div style={{ flex: 1 }}>
                            <ProgressBar value={p.progress} />
                          </div>
                          <span className="small num">{pct(p.progress)}</span>
                        </div>
                        <div className="muted tiny">
                          {p.counts.done}/{p.counts.total} tasks
                        </div>
                      </td>
                      <td>
                        <GitChip project={p} />
                      </td>
                      <td className="small">
                        <LastActivity project={p} />
                      </td>
                      <td className="small ellipsis" style={{ maxWidth: 260 }} title={next?.title}>
                        {next ? next.title : <NotDocumented />}
                      </td>
                      <td>
                        <PriorityBadge priority={p.priority} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="proj-grid">
          {list.map((p) => (
            <ProjectCard key={p.id} p={p} />
          ))}
        </div>
      )}
    </div>
  );
}

export function ProjectCard({ p }: { p: Project }) {
  const nav = useNavigate();
  const next = p.tasks.find((t) => t.id === p.nextTaskIds[0]);
  return (
    <article className="proj-card" onClick={() => nav(`/projects/${p.id}`)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && nav(`/projects/${p.id}`)}>
      <div className="row" style={{ alignItems: 'flex-start', gap: 8 }}>
        <div style={{ minWidth: 0, flex: 1 }}>
          {p.group && <div className="muted tiny">{p.group}</div>}
          <h3 className="ellipsis">{p.name}</h3>
        </div>
        <ProjectStatusBadge status={p.status} overridden={p.statusOverridden} />
      </div>
      <div className="desc">{p.description ?? <NotDocumented>No description documented</NotDocumented>}</div>
      <StackChips stack={p.stack} max={4} />
      <div className="col" style={{ gap: 6 }}>
        <div className="row small" style={{ gap: 8 }}>
          <span className="muted">Progress</span>
          <span style={{ marginLeft: 'auto' }} className="num">
            {p.progress === null ? <NotDocumented>No documented tasks</NotDocumented> : <><b>{p.progress}%</b> <span className="muted">· {p.counts.done}/{p.counts.total} tasks</span></>}
          </span>
        </div>
        <ProgressBar value={p.progress} />
      </div>
      <dl className="meta">
        <dt>Git</dt>
        <dd>
          <GitChip project={p} />
        </dd>
        <dt>Activity</dt>
        <dd>
          <LastActivity project={p} />
        </dd>
        <dt>Next</dt>
        <dd title={next?.title}>{next ? next.title : <NotDocumented>No documented next step</NotDocumented>}</dd>
        <dt>Priority</dt>
        <dd>
          <PriorityBadge priority={p.priority} />
        </dd>
      </dl>
      <div className="row" style={{ marginTop: 'auto' }}>
        <HealthBadge status={p.health.status} title={p.health.summary} />
        <span className="muted tiny" style={{ marginLeft: 'auto' }}>
          {p.type}
        </span>
      </div>
    </article>
  );
}
