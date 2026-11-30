import { useNavigate } from 'react-router-dom';
import type { Project } from '../../shared/types';
import { projectTitle } from '../lib/format';
import { useTip } from './Tip';

/** Ring gauge for the single headline percentage. */
export function ProgressRing({ value, size = 132, stroke = 8, color = 'var(--accent)' }: { value: number | null; size?: number; stroke?: number; color?: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = value ?? 0;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${value ?? 0}% complete`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--track)" strokeWidth={stroke} />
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
      />
      <text x="50%" y="47%" textAnchor="middle" dominantBaseline="middle" fill="var(--text-1)" fontSize={Math.round(size * 0.22)} fontWeight={500} style={{ fontVariantNumeric: 'tabular-nums' }}>
        {value === null ? '—' : `${value}%`}
      </text>
      <text x="50%" y="67%" textAnchor="middle" fill="var(--text-3)" fontSize={12}>
        done
      </text>
    </svg>
  );
}

/** The parts of a project's documented tasks the main progress chart draws, in order. */
export const RANK_PARTS = [
  { key: 'done', label: 'Done', color: 'var(--accent)' },
  { key: 'in_progress', label: 'In progress', color: 'var(--np-progress)' },
  { key: 'blocked', label: 'Blocked', color: 'var(--st-blocked)' },
  { key: 'open', label: 'To do and backlog', color: 'var(--track)' },
] as const;

/**
 * Ranked progress: one row per project, its documented tasks as one bar. Done carries the accent,
 * in-progress work is a neutral step, blocked work is red because red means something, and the
 * rest is the track.
 */
export function RankedProgress({ projects, limit = 10 }: { projects: Project[]; limit?: number }) {
  const nav = useNavigate();
  const tip = useTip();
  const rows = projects
    .filter((p) => p.progress !== null)
    .sort((a, b) => (b.progress ?? 0) - (a.progress ?? 0) || b.counts.total - a.counts.total)
    .slice(0, limit);
  const undocumented = projects.filter((p) => p.progress === null).length;
  return (
    <div className="col" style={{ gap: 0 }}>
      {rows.map((p) => (
        <div
          key={p.id}
          className="rank-row"
          onClick={() => nav(`/projects/${p.id}`)}
          {...tip(
            <span>
              <b>{projectTitle(p)}</b>
              <br />
              {p.counts.done} of {p.counts.total} documented tasks done · {p.counts.in_progress} in progress · {p.counts.blocked} blocked
            </span>,
          )}
        >
          <span className="ellipsis">{p.name}</span>
          <div className="rank-bar" role="img" aria-label={`${p.progress}% done`}>
            {(['done', 'in_progress', 'blocked'] as const)
              .filter((k) => p.counts[k] > 0)
              .map((k) => (
                <i key={k} style={{ width: `${(p.counts[k] / p.counts.total) * 100}%`, background: RANK_PARTS.find((r) => r.key === k)!.color }} />
              ))}
          </div>
          <span className="num mono" style={{ textAlign: 'right', fontSize: 12 }}>
            <span style={{ color: 'var(--text-1)' }}>{p.progress}%</span> <span className="muted">{p.counts.done}/{p.counts.total}</span>
          </span>
        </div>
      ))}
      {undocumented > 0 && (
        <div className="muted tiny" style={{ padding: '12px 8px 0' }}>
          {undocumented} project{undocumented === 1 ? ' has' : 's have'} no documented tasks, so no percentage is shown for {undocumented === 1 ? 'it' : 'them'}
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
    <div className="col" style={{ gap: 12 }}>
      <div className="heat" style={{ gridTemplateColumns: 'minmax(112px, 160px) repeat(12, 1fr) 44px' }}>
        <span />
        {Array.from({ length: 12 }, (_, i) => (
          <span key={i} className="muted mono" style={{ fontSize: 12, textAlign: 'left', whiteSpace: 'nowrap' }}>
            {i % 3 === 0 ? weekStart(i) : ''}
          </span>
        ))}
        <span className="muted mono" style={{ fontSize: 12, textAlign: 'right' }}>
          12 wk
        </span>
        {rows.map((p) => (
          <FragmentRow key={p.id}>
            <span className="ellipsis small" style={{ cursor: 'pointer' }} onClick={() => nav(`/projects/${p.id}`)}>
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
            <span className="num mono" style={{ textAlign: 'right', fontSize: 12 }}>
              {p.git.commitWeeks.reduce((a, b) => a + b, 0)}
            </span>
          </FragmentRow>
        ))}
      </div>
      <div className="row muted tiny" style={{ gap: 4 }}>
        Fewer
        {SEQ.map((c) => (
          <span key={c} style={{ width: 12, height: 12, borderRadius: 2, background: c, display: 'inline-block' }} />
        ))}
        More, at most {max} commits in one week
      </div>
    </div>
  );
}

function FragmentRow({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

/**
 * Commit rhythm: one column per week, oldest to newest. Past weeks are a neutral step; the current
 * week carries the accent when it has commits, so the eye lands on "is it moving now".
 */
export function Sparkline({ values, width = 96, height = 24 }: { values: number[]; width?: number; height?: number }) {
  const max = Math.max(1, ...values);
  const bw = width / values.length;
  const last = values.length - 1;
  return (
    <svg width={width} height={height} role="img" aria-label={`Commits per week, last ${values.length} weeks: ${values.join(', ')}`}>
      {values.map((v, i) => {
        const h = v === 0 ? 2 : Math.max(3, (v / max) * height);
        const fill = v === 0 ? 'var(--track)' : i === last ? 'var(--accent)' : 'var(--np-progress)';
        return <rect key={i} x={i * bw + 1} y={height - h} width={Math.max(2, bw - 2)} height={h} rx={1} fill={fill} />;
      })}
    </svg>
  );
}
