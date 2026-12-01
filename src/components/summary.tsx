import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';

export interface Figure {
  label: string;
  value: ReactNode;
  foot?: ReactNode;
  /** Opens this path when clicked. Without it the figure is plain text. */
  to?: string;
  /** Hover text, e.g. the exact number behind a compact one. */
  title?: string;
}

/** One labelled row of summary figures. */
export function LedgerGroup({ caption, figures }: { caption: string; figures: Figure[] }) {
  const nav = useNavigate();
  return (
    <div className="ledger-group">
      <div className="ledger-caption">{caption}</div>
      <div className="ledger-cells">
        {figures.map((f) => {
          const body = (
            <>
              <span className="label">{f.label}</span>
              <span className="value">{typeof f.value === 'number' ? f.value.toLocaleString() : f.value}</span>
              {f.foot !== undefined && <span className="foot">{f.foot}</span>}
            </>
          );
          return f.to ? (
            <button key={f.label} className="ledger-cell" onClick={() => nav(f.to!)} title={f.title ?? `Open ${caption.toLowerCase()}: ${f.label.toLowerCase()}`}>
              {body}
            </button>
          ) : (
            <div key={f.label} className="ledger-cell static" title={f.title}>
              {body}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export interface ShareRow {
  key: string;
  label: string;
  value: number;
  dot?: string;
  onClick?: () => void;
  title?: string;
}

/** A share drawn as a list: dot, label, a thin neutral bar and the value. */
export function ShareRows({ rows, format, mono }: { rows: ShareRow[]; format?: (n: number) => string; mono?: boolean }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="col" style={{ gap: 0 }}>
      {rows.map((r) => (
        <div key={r.key} className={`share-row${r.onClick ? ' click' : ''}${format ? ' wide' : ''}`} onClick={r.onClick} role={r.onClick ? 'button' : undefined} title={r.title}>
          {r.dot ? <span className="dot" style={{ background: r.dot }} /> : <span />}
          <span className={`name ellipsis${mono ? ' mono' : ''}`} style={mono ? { fontSize: 12 } : undefined}>
            {r.label}
          </span>
          <div>{r.value > 0 && <div className="bar" style={{ width: `${(r.value / max) * 100}%` }} />}</div>
          <span className="num mono" style={{ textAlign: 'right', fontSize: 12 }}>
            {format ? format(r.value) : r.value}
          </span>
        </div>
      ))}
    </div>
  );
}
