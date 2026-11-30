import { useNavigate } from 'react-router-dom';
import type { Project } from '../../shared/types';
import { projectTitle } from '../lib/format';
import { useTip } from './Tip';

/** Ring gauge for the single headline percentage. */
export function ProgressRing({ value, size = 132, stroke = 12, color = 'var(--st-done)' }: { value: number | null; size?: number; stroke?: number; color?: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = value ?? 0;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${value ?? 0}% complete`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-3)" strokeWidth={stroke} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={color}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={`${(v / 100) * c} ${c}`}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
        style={{ transition: 'stroke-dasharray 0.6s ease' }}
      />
      <text x="50%" y="48%" textAnchor="middle" dominantBaseline="middle" fill="var(--text-1)" fontSize={size * 0.22} fontWeight={680} letterSpacing="-0.02em">
        {value === null ? '—' : `${value}%`}
      </text>
      <text x="50%" y="66%" textAnchor="middle" fill="var(--text-3)" fontSize={11}>
        complete
      </text>
    </svg>
  );
}

/** Horizontal ranked bars: one row per project, done share of its documented tasks. */
export function RankedProgress({ projects, limit = 10 }: { projects: Project[]; limit?: number }) {
  const nav = useNavigate();
  const tip = useTip();
  const rows = projects
    .filter((p) => p.progress !== null)
    .sort((a, b) => (b.progress ?? 0) - (a.progress ?? 0) || b.counts.total - a.counts.total)
    .slice(0, limit);
  const undocumented = projects.filter((p) => p.progress === null).length;
  return (
    <div className="col" style={{ gap: 2 }}>
      {rows.map((p) => (
        <div
          key={p.id}
          className="list-item click"
          style={{ border: 'none', padding: '6px 6px', display: 'grid', gridTemplateColumns: 'minmax(110px, 170px) 1fr 74px', gap: 12 }}
          onClick={() => nav(`/projects/${p.id}`)}
          {...tip(
            <span>
              <b>{projectTitle(p)}</b>
              <br />
              {p.counts.done} of {p.counts.total} documented tasks done · {p.counts.in_progress} in progress · {p.counts.blocked} blocked
            </span>,
          )}
        >
          <span className="ellipsis small" style={{ fontWeight: 550 }}>
            {p.name}
          </span>
          <div className="pbar" style={{ height: 8, background: 'var(--surface-3)' }}>
            <i style={{ width: `${p.progress}%`, background: 'var(--st-done)', borderRadius: '0 4px 4px 0' }} />
          </div>
          <span className="small num" style={{ textAlign: 'right' }}>
            <b>{p.progress}%</b> <span className="muted">{p.counts.done}/{p.counts.total}</span>
          </span>
        </div>
      ))}
      {undocumented > 0 && (
        <div className="muted tiny" style={{ padding: '8px 6px 0' }}>
          {undocumented} project{undocumented === 1 ? '' : 's'} with no documented tasks — no percentage shown rather than 0%.
        </div>
      )}
    </div>
  );
}

const SEQ = ['var(--seq-0)', 'var(--seq-1)', 'var(--seq-2)', 'var(--seq-3)', 'var(--seq-4)'];

function seqStep(n: number, max: number): string {
  if (n === 0) return SEQ[0];
  const r = n / Math.max(1, max);
  return SEQ[r > 0.75 ? 4 : r > 0.45 ? 3 : r > 0.2 ? 2 : 1];
}

/** Commits per week (last 12 weeks) for each Git project — sequential single-hue scale. */
export function CommitHeatmap({ projects }: { projects: Project[] }) {
  const tip = useTip();
  const nav = useNavigate();
  const rows = projects
    .filter((p) => p.git.isRepo)
    .sort((a, b) => b.git.commitWeeks.reduce((x, y) => x + y, 0) - a.git.commitWeeks.reduce((x, y) => x + y, 0));
  const max = Math.max(1, ...rows.flatMap((p) => p.git.commitWeeks));
  const weekStart = (i: number) => {
    const d = new Date(Date.now() - (11 - i) * 7 * 86400_000 - 6 * 86400_000);
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  };
  return (
    <div className="col" style={{ gap: 10 }}>
      <div className="heat" style={{ gridTemplateColumns: 'minmax(110px, 160px) repeat(12, 1fr) 44px' }}>
        <span />
        {Array.from({ length: 12 }, (_, i) => (
          <span key={i} className="muted" style={{ fontSize: 10, textAlign: 'center' }}>
            {i % 3 === 0 ? weekStart(i) : ''}
          </span>
        ))}
        <span className="muted" style={{ fontSize: 10, textAlign: 'right' }}>
          12 wk
        </span>
        {rows.map((p) => (
          <FragmentRow key={p.id}>
            <span className="ellipsis small" style={{ cursor: 'pointer', fontWeight: 500 }} onClick={() => nav(`/projects/${p.id}`)}>
              {p.name}
            </span>
            {p.git.commitWeeks.map((n, i) => (
              <span
                key={i}
                className="cell"
                style={{ background: seqStep(n, max) }}
                {...tip(
                  <span>
                    <b>{p.name}</b> · week of {weekStart(i)}
                    <br />
                    {n} commit{n === 1 ? '' : 's'} (local branches)
                  </span>,
                )}
              />
            ))}
            <span className="small num" style={{ textAlign: 'right' }}>
              {p.git.commitWeeks.reduce((a, b) => a + b, 0)}
            </span>
          </FragmentRow>
        ))}
      </div>
      <div className="row muted tiny" style={{ gap: 6 }}>
        Fewer
        {SEQ.map((c) => (
          <span key={c} style={{ width: 12, height: 12, borderRadius: 3, background: c, display: 'inline-block' }} />
        ))}
        More · max {max} commits in one week
      </div>
    </div>
  );
}

function FragmentRow({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

/** Tiny column sparkline (no axes) for card footers. */
export function Sparkline({ values, width = 96, height = 24, color = 'var(--accent)' }: { values: number[]; width?: number; height?: number; color?: string }) {
  const max = Math.max(1, ...values);
  const bw = width / values.length;
  return (
    <svg width={width} height={height} aria-hidden>
      {values.map((v, i) => {
        const h = v === 0 ? 1.5 : Math.max(2, (v / max) * (height - 2));
        return <rect key={i} x={i * bw + 1} y={height - h} width={Math.max(2, bw - 2)} height={h} rx={1} fill={v === 0 ? 'var(--surface-3)' : color} />;
      })}
    </svg>
  );
}
