import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, FileText, GitCommitHorizontal, MousePointerClick, ScanLine } from 'lucide-react';
import type { ActivityKind } from '../../shared/types';
import { useStore } from '../lib/store';
import { useOverlay, useParam } from '../lib/nav';
import { fmtDate } from '../lib/format';
import { CommitHeatmap } from '../components/charts';
import { Empty } from '../components/ui';

const KIND: Record<ActivityKind, { label: string; icon: typeof FileText }> = {
  commit: { label: 'Commit', icon: GitCommitHorizontal },
  doc: { label: 'Doc update', icon: FileText },
  task_done: { label: 'Task completed', icon: CheckCircle2 },
  dashboard: { label: 'Dashboard change', icon: MousePointerClick },
  scan: { label: 'Scan', icon: ScanLine },
};

export function ActivityPage() {
  const { snapshot, projects, projectById } = useStore();
  const nav = useNavigate();
  const { openTask } = useOverlay();
  const [kind, setKind] = useParam('kind', 'all');
  const [project, setProject] = useParam('project', 'all');
  const [limit, setLimit] = useState(150);

  const events = useMemo(
    () => (snapshot?.activity ?? []).filter((e) => (kind === 'all' || e.kind === kind) && (project === 'all' || e.projectId === project)),
    [snapshot, kind, project],
  );

  const days = useMemo(() => {
    const out: { day: string; items: typeof events }[] = [];
    for (const e of events.slice(0, limit)) {
      const day = e.date.slice(0, 10);
      if (!out.length || out[out.length - 1].day !== day) out.push({ day, items: [] });
      out[out.length - 1].items.push(e);
    }
    return out;
  }, [events, limit]);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>Activity</h2>
          <p>Commits on the current branches, documentation updates, completed tasks with documented dates, and changes made in this dashboard.</p>
        </div>
      </div>

      <section className="card">
        <div className="card-head">
          <h3>Commit activity</h3>
          <span className="sub">commits per week on local branches · last 12 weeks</span>
        </div>
        <CommitHeatmap projects={projects} />
      </section>

      <div className="toolbar">
        <select className="select" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Event type">
          <option value="all">All events</option>
          {(Object.keys(KIND) as ActivityKind[])
            .filter((k) => k !== 'scan')
            .map((k) => (
              <option key={k} value={k}>
                {KIND[k].label}
              </option>
            ))}
        </select>
        <select className="select" value={project} onChange={(e) => setProject(e.target.value)} aria-label="Project">
          <option value="all">All projects</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <span className="muted small">{events.length.toLocaleString()} events</span>
      </div>

      <section className="card">
        {!days.length ? (
          <Empty>No activity matches.</Empty>
        ) : (
          <div className="timeline">
            {days.map((d) => (
              <div key={d.day}>
                <div className="tl-day">{fmtDate(d.day)}</div>
                {d.items.map((e) => {
                  const K = KIND[e.kind];
                  const p = e.projectId ? projectById.get(e.projectId) : undefined;
                  return (
                    <div key={e.id} className="tl-item">
                      <span className="tl-icon" title={K.label}>
                        <K.icon size={14} />
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div
                          className="small"
                          style={{ fontWeight: 550, cursor: e.kind === 'task_done' || p ? 'pointer' : 'default' }}
                          onClick={() => (e.kind === 'task_done' ? openTask(e.id.slice(2)) : p && nav(`/projects/${p.id}`))}
                        >
                          {e.title}
                        </div>
                        <div className="muted tiny ellipsis">
                          {p ? `${p.name} · ` : ''}
                          {K.label}
                          {e.detail ? ` · ${e.detail}` : ''}
                        </div>
                      </div>
                      <span className="muted tiny" style={{ whiteSpace: 'nowrap' }}>
                        {e.kind === 'task_done' ? 'documented date' : new Date(e.date).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                  );
                })}
              </div>
            ))}
            {events.length > limit && (
              <div style={{ paddingTop: 12, textAlign: 'center' }}>
                <button className="btn sm" onClick={() => setLimit((n) => n + 200)}>
                  Show more
                </button>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
