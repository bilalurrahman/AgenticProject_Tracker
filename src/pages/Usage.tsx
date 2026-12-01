import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import type { SessionUsage, UsageBucket, UsageReport } from '../../shared/types';
import { useStore } from '../lib/store';
import { useUsage } from '../lib/usage';
import { fmtDate, fmtShare, fmtTokens, relTime } from '../lib/format';
import { WeekBars } from '../components/charts';
import { LedgerGroup, ShareRows, type Figure } from '../components/summary';
import { Empty, Stat } from '../components/ui';
import { useTip } from '../components/Tip';

const exact = (n: number) => `${n.toLocaleString()} tokens`;
const sessionName = (s: SessionUsage) => s.title ?? `Session ${s.id.slice(0, 8)}`;
const usageLink = (projectId: string) => `/projects/${encodeURIComponent(projectId)}?tab=usage`;

/** The five token figures for a bucket, as one ledger row. */
function tokenFigures(b: UsageBucket, whole?: UsageBucket): Figure[] {
  return [
    { label: 'Total', value: fmtTokens(b.total), title: exact(b.total), foot: whole ? `${fmtShare(b.total, whole.total)} of all usage` : b.firstAt ? `Since ${fmtDate(b.firstAt)}` : undefined },
    { label: 'Output', value: fmtTokens(b.output), title: exact(b.output), foot: 'Written by the model' },
    { label: 'Input', value: fmtTokens(b.input), title: exact(b.input), foot: 'Sent without the cache' },
    { label: 'Cache write', value: fmtTokens(b.cacheWrite), title: exact(b.cacheWrite), foot: 'Stored for reuse' },
    { label: 'Cache read', value: fmtTokens(b.cacheRead), title: exact(b.cacheRead), foot: `${fmtShare(b.cacheRead, b.total)} of the total` },
  ];
}

function weekChange(weeks: number[]): string {
  const [prev, cur] = weeks.slice(-2);
  if (!prev) return cur ? 'None the week before' : 'None this week or last';
  const pct = Math.round(((cur - prev) / prev) * 100);
  return `${pct > 0 ? '+' : ''}${pct}% vs last week`;
}

/** Shown in place of the page while usage cannot be displayed. */
function UsageState({ report, error }: { report: UsageReport | null; error: string | null }) {
  if (error) return <div className="notice crit">Token usage could not be read: {error}</div>;
  if (!report) return <div className="skeleton" style={{ height: 240 }} />;
  if (!report.enabled)
    return (
      <div className="card">
        <Empty>
          Token usage is off. Turn it on in <Link to="/settings#usage">Settings</Link>
        </Empty>
      </div>
    );
  return (
    <div className="card">
      <Empty>
        No Claude Code transcripts were found in <span className="mono">{report.source}</span>. Change the folder in <Link to="/settings#usage">Settings</Link>
      </Empty>
    </div>
  );
}

export function UsagePage() {
  const { report, error, reload, reloading } = useUsage();
  const { projects } = useStore();
  const nav = useNavigate();
  const tip = useTip();

  const view = useMemo(() => {
    if (!report?.found) return null;
    const projectRows = report.buckets.filter((b) => b.projectId);
    const elsewhere = report.buckets.filter((b) => !b.projectId);
    const sessions = report.buckets
      .flatMap((b) => b.sessionList.map((s) => ({ s, b })))
      .sort((x, y) => y.s.total - x.s.total)
      .slice(0, 8);
    return { projectRows, elsewhere, sessions, elsewhereTotal: elsewhere.reduce((n, b) => n + b.total, 0) };
  }, [report]);

  const head = (
    <div className="page-head">
      <div style={{ minWidth: 0 }}>
        <h2>Token usage</h2>
        <p>Claude Code tokens by project, read from the session transcripts on this machine. Only counts, models, times and session titles are kept</p>
        {report?.found && (
          <p className="ref break" style={{ marginTop: 4 }}>
            {report.source} · {report.files} transcripts
          </p>
        )}
      </div>
      <div className="right">
        <button className="btn sm" onClick={reload} disabled={reloading}>
          <RefreshCw size={16} className={reloading ? 'spin' : ''} /> Reload
        </button>
      </div>
    </div>
  );

  if (!report?.found || !view) {
    return (
      <div className="page">
        {head}
        <UsageState report={report} error={error} />
      </div>
    );
  }

  const t = report.totals;
  const thisWeek = t.weeks[t.weeks.length - 1];
  const topThisWeek = (i: number) =>
    report.buckets
      .filter((b) => b.weeks[i] > 0)
      .sort((a, b) => b.weeks[i] - a.weeks[i])
      .slice(0, 3)
      .map((b) => (
        <span key={b.key}>
          <br />
          {b.label} · {fmtTokens(b.weeks[i])}
        </span>
      ));
  const max = Math.max(1, ...view.projectRows.map((b) => b.total));

  return (
    <div className="page">
      {head}

      <section className="ledger" aria-label="Summary">
        <LedgerGroup caption="Tokens" figures={tokenFigures(t)} />
        <LedgerGroup
          caption="Activity"
          figures={[
            { label: 'Sessions', value: t.sessions, foot: 'Subagents included' },
            { label: 'API calls', value: t.calls, foot: 'Each response counted once' },
            { label: 'Projects', value: view.projectRows.length, foot: `Of ${projects.length} tracked` },
            { label: 'This week', value: fmtTokens(thisWeek), title: exact(thisWeek), foot: weekChange(t.weeks) },
            { label: 'Last used', value: relTime(t.lastAt), foot: fmtDate(t.lastAt, true) },
          ]}
        />
      </section>

      <div className="grid g-3">
        <section className="card span-2">
          <div className="card-head">
            <h2>Tokens per week</h2>
            <span className="sub">Last {t.weeks.length} weeks, all projects</span>
          </div>
          <WeekBars values={t.weeks} weekStarts={report.weekStarts} format={fmtTokens} unit="tokens" detail={topThisWeek} height={232} />
          <p className="muted tiny" style={{ margin: '16px 0 0' }}>
            Most of the total is cache reads: the conversation so far, sent again with every request and served from the prompt cache
          </p>
        </section>

        <section className="card">
          <div className="card-head">
            <h2>By project</h2>
            <span className="sub num">{view.projectRows.length}</span>
          </div>
          {view.projectRows.length === 0 ? (
            <Empty>No session ran inside a tracked project</Empty>
          ) : (
            <div className="col" style={{ gap: 0 }}>
              {view.projectRows.slice(0, 8).map((b) => (
                <div
                  key={b.key}
                  className="rank-row fit"
                  onClick={() => nav(usageLink(b.projectId!))}
                  {...tip(
                    <span>
                      <b>{b.label}</b>
                      <br />
                      {exact(b.total)} · {b.sessions} session{b.sessions === 1 ? '' : 's'} · last used {relTime(b.lastAt)}
                    </span>,
                  )}
                >
                  <span className="ellipsis">{b.label}</span>
                  <div className="rank-bar">
                    <i style={{ width: `${(b.total / max) * 100}%`, background: 'var(--np-progress)' }} />
                  </div>
                  <span className="num mono" style={{ textAlign: 'right', fontSize: 12 }}>
                    <span style={{ color: 'var(--text-1)' }}>{fmtTokens(b.total)}</span> <span className="muted">{fmtShare(b.total, t.total)}</span>
                  </span>
                </div>
              ))}
              {view.elsewhere.length > 0 && (
                <a className="muted tiny" href="#all-usage" style={{ padding: '12px 8px 0' }}>
                  {fmtTokens(view.elsewhereTotal)} more ran outside tracked projects, in {view.elsewhere.length} folder{view.elsewhere.length === 1 ? '' : 's'}
                </a>
              )}
            </div>
          )}
        </section>
      </div>

      <div className="grid g-3" style={{ alignItems: 'start' }}>
        <section className="card">
          <div className="card-head">
            <h2>By model</h2>
          </div>
          <ShareRows
            mono
            format={fmtTokens}
            rows={t.models.map((m) => ({ key: m.model, label: m.model, value: m.total, title: `${exact(m.total)} · ${m.calls.toLocaleString()} API calls` }))}
          />
        </section>

        <section className="card span-2">
          <div className="card-head">
            <h2>Largest sessions</h2>
            <span className="sub">All time</span>
          </div>
          <div className="list">
            {view.sessions.map(({ s, b }) => (
              <div
                key={s.id + b.key}
                className={`list-item${b.projectId ? ' click' : ''}`}
                style={{ padding: '8px' }}
                onClick={b.projectId ? () => nav(usageLink(b.projectId!)) : undefined}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="ellipsis" style={{ fontWeight: 500 }} title={sessionName(s)}>
                    {sessionName(s)}
                  </div>
                  <div className="muted tiny ellipsis">
                    {b.label} · {fmtDate(s.firstAt)} · {s.calls.toLocaleString()} calls · <span className="ref">{s.models.join(', ')}</span>
                  </div>
                </div>
                <span className="num mono" style={{ fontSize: 12 }} title={exact(s.total)}>
                  {fmtTokens(s.total)}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      <section className="card" id="all-usage">
        <div className="card-head">
          <h2>All projects and folders</h2>
          <span className="sub">Sessions are tied to the project folder they ran in</span>
        </div>
        <UsageTable buckets={report.buckets} whole={t} />
      </section>
    </div>
  );
}

function UsageTable({ buckets, whole }: { buckets: UsageBucket[]; whole: UsageBucket }) {
  const nav = useNavigate();
  const n = (v: number) => (
    <td className="num mono" style={{ textAlign: 'right', fontSize: 12 }} title={exact(v)}>
      {fmtTokens(v)}
    </td>
  );
  return (
    <div className="table-wrap">
      <table className="t">
        <thead>
          <tr>
            <th>Project or folder</th>
            <th style={{ textAlign: 'right' }}>Sessions</th>
            <th style={{ textAlign: 'right' }}>API calls</th>
            <th style={{ textAlign: 'right' }}>Input</th>
            <th style={{ textAlign: 'right' }}>Cache write</th>
            <th style={{ textAlign: 'right' }}>Cache read</th>
            <th style={{ textAlign: 'right' }}>Output</th>
            <th style={{ textAlign: 'right' }}>Total</th>
            <th style={{ textAlign: 'right' }}>Share</th>
            <th>Last used</th>
          </tr>
        </thead>
        <tbody>
          {buckets.map((b) => (
            <tr key={b.key} className={b.projectId ? 'click' : undefined} onClick={b.projectId ? () => nav(usageLink(b.projectId!)) : undefined}>
              <td style={{ maxWidth: 320 }}>
                <div className={`ellipsis${b.projectId ? '' : ' mono small'}`} style={{ fontWeight: b.projectId ? 500 : 400 }} title={b.label}>
                  {b.label}
                </div>
                {b.reason && <div className="muted tiny">{b.reason}</div>}
              </td>
              <td className="num mono" style={{ textAlign: 'right', fontSize: 12 }}>
                {b.sessions}
              </td>
              <td className="num mono" style={{ textAlign: 'right', fontSize: 12 }}>
                {b.calls.toLocaleString()}
              </td>
              {n(b.input)}
              {n(b.cacheWrite)}
              {n(b.cacheRead)}
              {n(b.output)}
              <td className="num mono" style={{ textAlign: 'right', fontSize: 12, color: 'var(--text-1)' }} title={exact(b.total)}>
                {fmtTokens(b.total)}
              </td>
              <td className="num mono muted" style={{ textAlign: 'right', fontSize: 12 }}>
                {fmtShare(b.total, whole.total)}
              </td>
              <td className="small dim" style={{ whiteSpace: 'nowrap' }} title={fmtDate(b.lastAt, true)}>
                {relTime(b.lastAt)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A project's token total for its header. */
export function UsageStat({ projectId }: { projectId: string }) {
  const { report } = useUsage();
  if (!report?.found) return null;
  const b = report.buckets.find((x) => x.projectId === projectId);
  return (
    <Stat
      label="Tokens"
      value={b ? <span title={exact(b.total)}>{fmtTokens(b.total)}</span> : '—'}
      sub={b ? `${b.sessions} Claude Code session${b.sessions === 1 ? '' : 's'}` : 'No Claude Code sessions'}
    />
  );
}

/** The Token usage tab of a project. */
export function ProjectUsageTab({ projectId }: { projectId: string }) {
  const { report, error } = useUsage();
  if (!report?.found) return <UsageState report={report} error={error} />;
  const b = report.buckets.find((x) => x.projectId === projectId);
  if (!b) {
    return (
      <div className="card">
        <Empty>No Claude Code session ran in this project's folder</Empty>
      </div>
    );
  }
  return (
    <>
      <section className="ledger" aria-label="Token summary">
        <LedgerGroup caption="Tokens" figures={tokenFigures(b, report.totals)} />
      </section>

      <div className="grid g-3">
        <section className="card span-2">
          <div className="card-head">
            <h3>Tokens per week</h3>
            <span className="sub">
              Last {b.weeks.length} weeks · last used {relTime(b.lastAt)}
            </span>
          </div>
          <WeekBars values={b.weeks} weekStarts={report.weekStarts} format={fmtTokens} unit="tokens" height={144} />
        </section>
        <section className="card">
          <div className="card-head">
            <h3>By model</h3>
          </div>
          <ShareRows
            mono
            format={fmtTokens}
            rows={b.models.map((m) => ({ key: m.model, label: m.model, value: m.total, title: `${exact(m.total)} · ${m.calls.toLocaleString()} API calls` }))}
          />
        </section>
      </div>

      <section className="card">
        <div className="card-head">
          <h3>Sessions</h3>
          <span className="sub num">{b.sessions}</span>
          <div className="right">
            <Link to="/usage" className="card-link">
              All usage
            </Link>
          </div>
        </div>
        <div className="table-wrap">
          <table className="t">
            <thead>
              <tr>
                <th>Session</th>
                <th>Started</th>
                <th>Last activity</th>
                <th>Models</th>
                <th style={{ textAlign: 'right' }}>API calls</th>
                <th style={{ textAlign: 'right' }}>Output</th>
                <th style={{ textAlign: 'right' }}>Total</th>
              </tr>
            </thead>
            <tbody>
              {b.sessionList.map((s) => (
                <tr key={s.id}>
                  <td style={{ maxWidth: 360 }}>
                    <div className="ellipsis" title={sessionName(s)}>
                      {sessionName(s)}
                    </div>
                    <div className="ref">{s.id.slice(0, 8)}</div>
                  </td>
                  <td className="small dim" style={{ whiteSpace: 'nowrap' }}>
                    {fmtDate(s.firstAt, true)}
                  </td>
                  <td className="small dim" style={{ whiteSpace: 'nowrap' }}>
                    {relTime(s.lastAt)}
                  </td>
                  <td className="ref">{s.models.join(', ')}</td>
                  <td className="num mono" style={{ textAlign: 'right', fontSize: 12 }}>
                    {s.calls.toLocaleString()}
                  </td>
                  <td className="num mono" style={{ textAlign: 'right', fontSize: 12 }} title={exact(s.output)}>
                    {fmtTokens(s.output)}
                  </td>
                  <td className="num mono" style={{ textAlign: 'right', fontSize: 12, color: 'var(--text-1)' }} title={exact(s.total)}>
                    {fmtTokens(s.total)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
