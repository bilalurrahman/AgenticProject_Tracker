import type { ReactNode } from 'react';
import { AlertOctagon, AlertTriangle, CheckCircle2, Clock3, GitBranch, Hourglass, Inbox } from 'lucide-react';
import type { HealthStatus, Priority, Project, ProjectStatus, TaskStatus } from '../../shared/types';
import {
  HEALTH_LABEL,
  PRIORITY_LABEL,
  PROJECT_STATUS_LABEL,
  TASK_STATUS_LABEL,
  dirtyCount,
  hColor,
  pColor,
  psColor,
  stColor,
} from '../lib/format';
import { useTip } from './Tip';

export function TaskStatusBadge({ status, overridden }: { status: TaskStatus; overridden?: boolean }) {
  return (
    <span className="badge" title={overridden ? 'Changed in the dashboard' : undefined}>
      <span className="sw" style={{ background: stColor(status) }} />
      {TASK_STATUS_LABEL[status]}
      {overridden && <span className="muted">•</span>}
    </span>
  );
}

export function ProjectStatusBadge({ status, overridden }: { status: ProjectStatus; overridden?: boolean }) {
  return (
    <span className="badge">
      <span className="sw" style={{ background: psColor(status) }} />
      {PROJECT_STATUS_LABEL[status]}
      {overridden && <span className="muted tiny">(set)</span>}
    </span>
  );
}

const HEALTH_ICON: Record<HealthStatus, typeof CheckCircle2> = {
  healthy: CheckCircle2,
  needs_attention: AlertTriangle,
  stale: Hourglass,
  blocked: AlertOctagon,
};

export function HealthBadge({ status, title }: { status: HealthStatus; title?: string }) {
  const Icon = HEALTH_ICON[status];
  return (
    <span className="badge" title={title}>
      <Icon size={13} color={hColor(status)} />
      {HEALTH_LABEL[status]}
    </span>
  );
}

export function PriorityBadge({ priority, quiet }: { priority: Priority; quiet?: boolean }) {
  if (priority === 'none' && quiet) return null;
  return (
    <span className="badge plain" style={{ borderColor: 'var(--border)' }}>
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
        {[0, 1, 2].map((i) => (
          <rect
            key={i}
            x={i * 3.5}
            y={7 - i * 2.5}
            width="2.5"
            height={3 + i * 2.5}
            rx="0.8"
            fill={i < ({ critical: 3, high: 3, medium: 2, low: 1, none: 0 } as const)[priority] ? pColor(priority) : 'var(--surface-3)'}
          />
        ))}
      </svg>
      {PRIORITY_LABEL[priority]}
    </span>
  );
}

export function ProgressBar({ value, color = 'var(--st-done)', height = 6 }: { value: number | null; color?: string; height?: number }) {
  return (
    <div className="pbar" style={{ height }} role="progressbar" aria-valuenow={value ?? undefined} aria-valuemin={0} aria-valuemax={100}>
      {value !== null && <i style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: color }} />}
    </div>
  );
}

export interface Segment {
  key: string;
  label: string;
  value: number;
  color: string;
  onClick?: () => void;
}

/** One whole split into parts (thin or tall), with hover tooltips and a legend. */
export function SegmentedBar({ segments, tall, showLegend = true, total }: { segments: Segment[]; tall?: boolean; showLegend?: boolean; total?: number }) {
  const tip = useTip();
  const sum = total ?? segments.reduce((n, s) => n + s.value, 0);
  return (
    <div className="col" style={{ gap: 10 }}>
      <div className={`segbar${tall ? ' tall' : ''}`} role="img" aria-label={segments.map((s) => `${s.label}: ${s.value}`).join(', ')}>
        {sum === 0 ? (
          <i style={{ flexGrow: 1, background: 'var(--surface-3)' }} />
        ) : (
          segments
            .filter((s) => s.value > 0)
            .map((s) => {
              const share = Math.round((s.value / sum) * 100);
              return (
                <i
                  key={s.key}
                  style={{ flexGrow: s.value, background: s.color, cursor: s.onClick ? 'pointer' : 'default', color: s.key === 'todo' ? '#0b0b0b' : undefined }}
                  onClick={s.onClick}
                  {...tip(
                    <span>
                      <b>{s.label}</b> · {s.value.toLocaleString()} ({share}%)
                    </span>,
                  )}
                >
                  {tall && share >= 9 ? `${share}%` : ''}
                </i>
              );
            })
        )}
      </div>
      {showLegend && (
        <div className="legend">
          {segments.map((s) => (
            <button key={s.key} className="legend-btn it" onClick={s.onClick} disabled={!s.onClick} style={{ cursor: s.onClick ? 'pointer' : 'default' }}>
              <span className="sw" style={{ background: s.color }} />
              {s.label} <b>{s.value.toLocaleString()}</b>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function Empty({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <div className="empty">
      {icon ?? <Inbox size={22} />}
      <div>{children}</div>
    </div>
  );
}

export function GitChip({ project, showDirty = true }: { project: Project; showDirty?: boolean }) {
  const g = project.git;
  if (!g.isRepo) return <span className="chip">No Git repository</span>;
  const dirty = dirtyCount(project);
  return (
    <span className="row" style={{ gap: 6, minWidth: 0 }}>
      <span className="chip mono ellipsis" style={{ maxWidth: 220 }} title={g.branch}>
        <GitBranch size={11} />
        {g.branch ?? '—'}
      </span>
      {showDirty &&
        (dirty > 0 ? (
          <span className="chip" title={`${g.modified} modified · ${g.staged} staged · ${g.untracked} untracked · ${g.deleted} deleted`}>
            <span className="sw" style={{ width: 6, height: 6, borderRadius: 9, background: 'var(--h-needs_attention)', display: 'inline-block' }} />
            {dirty} changed
          </span>
        ) : (
          <span className="chip">Clean</span>
        ))}
      {(g.ahead ?? 0) > 0 && <span className="chip" title="Commits not on the upstream (local tracking ref)">↑{g.ahead}</span>}
      {(g.behind ?? 0) > 0 && <span className="chip" title="Upstream commits not merged locally (as of last fetch)">↓{g.behind}</span>}
    </span>
  );
}

export function StackChips({ stack, max = 5 }: { stack: string[]; max?: number }) {
  if (!stack.length) return <span className="muted small">Unknown</span>;
  return (
    <span className="stack">
      {stack.slice(0, max).map((s) => (
        <span key={s} className="chip">
          {s}
        </span>
      ))}
      {stack.length > max && (
        <span className="chip" title={stack.slice(max).join(', ')}>
          +{stack.length - max}
        </span>
      )}
    </span>
  );
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="col" style={{ gap: 2 }}>
      <span className="muted tiny" style={{ textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 600 }}>
        {label}
      </span>
      <span style={{ fontWeight: 600, fontSize: 15 }}>{value}</span>
      {sub && <span className="muted tiny">{sub}</span>}
    </div>
  );
}

export function NotDocumented({ children = 'Not documented' }: { children?: ReactNode }) {
  return <span className="muted" style={{ fontStyle: 'italic' }}>{children}</span>;
}

export function LastActivity({ project }: { project: Project }) {
  if (!project.lastActivity) return <NotDocumented>Unknown</NotDocumented>;
  return (
    <span className="row" style={{ gap: 5 }} title={`${new Date(project.lastActivity).toLocaleString()} (from ${project.lastActivitySource === 'git' ? 'Git' : 'file dates'})`}>
      <Clock3 size={12} className="muted" />
      {relativeShort(project.lastActivity)}
    </span>
  );
}

function relativeShort(iso: string): string {
  const d = Math.floor((Date.now() - Date.parse(iso)) / 86400_000);
  if (d <= 0) return 'Today';
  if (d === 1) return 'Yesterday';
  if (d < 60) return `${d} days ago`;
  if (d < 730) return `${Math.round(d / 30.4)} months ago`;
  return `${(d / 365).toFixed(1)} years ago`;
}
