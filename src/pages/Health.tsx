import { Fragment, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronDown, ChevronRight, SlidersHorizontal } from 'lucide-react';
import { useStore } from '../lib/store';
import { useParam } from '../lib/nav';
import { HEALTH_LABEL, HEALTH_ORDER, hColor, relTime } from '../lib/format';
import { Empty, HealthBadge, ProjectStatusBadge } from '../components/ui';

export function HealthPage() {
  const { projects } = useStore();
  const nav = useNavigate();
  const [status, setStatus] = useParam('status', 'all');
  const [openRows, setOpen] = useState<Set<string>>(new Set());
  const list = projects
    .filter((p) => status === 'all' || p.health.status === status)
    .sort((a, b) => HEALTH_ORDER.indexOf(b.health.status) - HEALTH_ORDER.indexOf(a.health.status) || a.name.localeCompare(b.name));
  const discrepancies = projects.flatMap((p) => p.discrepancies.map((d) => ({ d, p })));
  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>Project health</h2>
          <p>Each status lists the rules that produced it. The thresholds live in Settings.</p>
        </div>
        <div className="right">
          <Link to="/settings#thresholds" className="btn sm">
            <SlidersHorizontal size={16} /> Thresholds
          </Link>
        </div>
      </div>

      <div className="row wrap" style={{ gap: 8 }}>
        <button className={`filter-chip${status === 'all' ? ' on' : ''}`} onClick={() => setStatus('all')}>
          All <b>{projects.length}</b>
        </button>
        {HEALTH_ORDER.map((h) => (
          <button key={h} className={`filter-chip${status === h ? ' on' : ''}`} onClick={() => setStatus(h)}>
            <span style={{ width: 8, height: 8, borderRadius: 9, background: hColor(h) }} />
            {HEALTH_LABEL[h]} <b>{projects.filter((p) => p.health.status === h).length}</b>
          </button>
        ))}
      </div>

      <div className="card flush">
        <div className="table-wrap">
          <table className="t">
            <thead>
              <tr>
                <th style={{ width: 28 }} />
                <th>Project</th>
                <th>Health</th>
                <th>Status</th>
                <th>Why</th>
                <th>Last activity</th>
              </tr>
            </thead>
            <tbody>
              {list.map((p) => {
                const isOpen = openRows.has(p.id);
                return (
                  <Fragment key={p.id}>
                    <tr className="click" onClick={() => toggle(p.id)}>
                      <td>{isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</td>
                      <td>
                        <b>{p.name}</b>
                        {p.group && <div className="muted tiny">{p.group}</div>}
                      </td>
                      <td>
                        <HealthBadge status={p.health.status} />
                      </td>
                      <td>
                        <ProjectStatusBadge status={p.status} overridden={p.statusOverridden} />
                      </td>
                      <td className="small dim" style={{ maxWidth: 460 }}>
                        {p.health.summary}
                      </td>
                      <td className="small muted">{relTime(p.lastActivity)}</td>
                    </tr>
                    {isOpen && (
                      <tr>
                        <td />
                        <td colSpan={5} style={{ background: 'var(--surface-2)' }}>
                          <div className="col" style={{ gap: 8, padding: '4px 0' }}>
                            {p.health.indicators.length === 0 && <span className="small muted">No rule triggered</span>}
                            {p.health.indicators.map((i) => (
                              <div key={i.id} className="small">
                                <span className="chip" style={{ marginRight: 8 }}>
                                  {i.severity}
                                </span>
                                <b>{i.label}</b> — {i.detail}
                                <div className="muted tiny" style={{ marginLeft: 0 }}>
                                  Rule: {i.rule}
                                </div>
                              </div>
                            ))}
                            <div className="small muted">Status: {p.statusReason}.</div>
                            <div>
                              <button className="btn sm" onClick={() => nav(`/projects/${p.id}`)}>
                                Open project
                              </button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid g-2">
        <section className="card">
          <div className="card-head">
            <h3>How health is decided</h3>
          </div>
          <ol className="small dim" style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <li>
              <span className='dot' style={{ background: hColor('blocked'), marginRight: 8 }} /><b>Blocked</b> — at least one open task is documented as blocked / waiting on others.
            </li>
            <li>
              <span className='dot' style={{ background: hColor('stale'), marginRight: 8 }} /><b>Stale</b> — open tasks remain and there has been no activity beyond the stale threshold. Projects you mark On hold, Archived or Completed are exempt.
            </li>
            <li>
              <span className='dot' style={{ background: hColor('needs_attention'), marginRight: 8 }} /><b>Needs attention</b> — any warning rule: large backlog, no documented next step on an active project, missing/minimal README, progress docs lagging the code, uncommitted changes ageing, Git errors.
            </li>
            <li>
              <span className='dot' style={{ background: hColor('healthy'), marginRight: 8 }} /><b>Healthy</b> — none of the above. “No recent commits” is informational and never makes a project unhealthy on its own.
            </li>
          </ol>
        </section>
        <section className="card">
          <div className="card-head">
            <h3>Documentation vs Git</h3>
            <span className="sub">{discrepancies.length}</span>
          </div>
          {!discrepancies.length ? (
            <Empty>No discrepancies detected</Empty>
          ) : (
            <div className="list" style={{ maxHeight: 380, overflowY: 'auto' }}>
              {discrepancies.map(({ d, p }) => (
                <div key={`${p.id}:${d.id}`} className="list-item click" style={{ alignItems: 'flex-start', padding: '8px' }} onClick={() => nav(`/projects/${p.id}`)}>
                  <div style={{ minWidth: 0 }}>
                    <div className="small">
                      <b>{p.name}</b> · {d.kind}
                    </div>
                    <div className="muted tiny">{d.message}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
