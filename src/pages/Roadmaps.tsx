import { useNavigate } from 'react-router-dom';
import { Map as MapIcon } from 'lucide-react';
import { useStore } from '../lib/store';
import { TASK_STATUS_LABEL, stColor } from '../lib/format';
import { Empty, ProgressBar } from '../components/ui';

export function RoadmapsPage() {
  const { projects } = useStore();
  const nav = useNavigate();
  const withRoadmap = projects.filter((p) => p.milestones.length);
  const without = projects.filter((p) => !p.milestones.length);
  const all = withRoadmap.flatMap((p) => p.milestones);
  const done = all.filter((m) => m.status === 'done').length;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>Roadmaps &amp; milestones</h2>
          <p>
            {all.length} milestones documented across {withRoadmap.length} project{withRoadmap.length === 1 ? '' : 's'} · {done} completed · {all.length - done} upcoming or in progress
          </p>
        </div>
      </div>

      {!withRoadmap.length && (
        <div className="card">
          <Empty icon={<MapIcon size={22} />}>No project documents milestones or phases. Nothing has been invented.</Empty>
        </div>
      )}

      <div className="grid g-2">
        {withRoadmap.map((p) => {
          const upcoming = p.milestones.filter((m) => m.status !== 'done');
          const finished = p.milestones.filter((m) => m.status === 'done');
          return (
            <section key={p.id} className="card">
              <div className="card-head">
                <h3 style={{ cursor: 'pointer' }} onClick={() => nav(`/projects/${p.id}?tab=roadmap`)}>
                  {p.name}
                </h3>
                <span className="sub">
                  {finished.length}/{p.milestones.length} milestones done
                </span>
              </div>
              {/* Timeline strip: one block per milestone in document order */}
              <div className="segbar" style={{ height: 8, marginBottom: 14 }}>
                {p.milestones.map((m) => (
                  <i key={m.id} style={{ flexGrow: 1, background: m.status === 'done' ? stColor('done') : m.status === 'in_progress' ? stColor('in_progress') : 'var(--surface-3)' }} title={`${m.name}: ${TASK_STATUS_LABEL[m.status]}`} />
                ))}
              </div>
              <div className="col" style={{ gap: 12 }}>
                {[...upcoming, ...finished].map((m) => (
                  <div key={m.id} className="col" style={{ gap: 5 }}>
                    <div className="row small" style={{ gap: 8 }}>
                      <span style={{ width: 8, height: 8, borderRadius: 2, background: stColor(m.status), flex: 'none' }} />
                      <span className="ellipsis" style={{ fontWeight: 550 }} title={m.name}>
                        {m.name}
                      </span>
                      <span className="muted" style={{ marginLeft: 'auto', whiteSpace: 'nowrap' }}>
                        {m.progress === null ? TASK_STATUS_LABEL[m.status] : `${m.progress}%`}
                      </span>
                    </div>
                    <ProgressBar value={m.progress ?? (m.status === 'done' ? 100 : null)} color={stColor(m.status)} height={5} />
                    <span className="muted tiny">{m.progressBasis}{m.taskIds.length ? ` · ${m.taskIds.length} linked task(s)` : ''}</span>
                  </div>
                ))}
              </div>
            </section>
          );
        })}
      </div>

      {without.length > 0 && (
        <section className="card">
          <div className="card-head">
            <h3>No roadmap documented</h3>
            <span className="sub">{without.length} projects</span>
          </div>
          <div className="row wrap" style={{ gap: 6 }}>
            {without.map((p) => (
              <button key={p.id} className="filter-chip" onClick={() => nav(`/projects/${p.id}`)}>
                {p.name}
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
