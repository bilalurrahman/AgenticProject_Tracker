import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import type { SessionUsage, TokenCounts, UsageBucket, UsageReport } from '../../shared/types';
import { useStore } from '../lib/store';
import { useUsage, useUsageMetric, type UsageMetric } from '../lib/usage';
import { fmtDate, fmtShare, fmtTokens, fmtUSD, relTime } from '../lib/format';
import { WeekBars } from '../components/charts';
import { LedgerGroup, ShareRows, type Figure } from '../components/summary';
import { Empty, Stat } from '../components/ui';
import { useTip } from '../components/Tip';

const exact = (n: number) => `${n.toLocaleString()} tokens`;
const exactUSD = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} at API list prices`;
const sessionName = (s: SessionUsage) => s.title ?? `Session ${s.id.slice(0, 8)}`;
const usageLink = (projectId: string) => `/projects/${encodeURIComponent(projectId)}?tab=usage`;

/** The value a metric reads from any token count, how to print it, and its hover text. */
function measure(metric: UsageMetric) {
  return metric === 'cost'
    ? { of: (x: TokenCounts) => x.cost, weeks: (b: UsageBucket) => b.costWeeks, fmt: fmtUSD, axis: usdAxis, exact: exactUSD, unit: 'estimated' }
    : { of: (x: TokenCounts) => x.total, weeks: (b: UsageBucket) => b.weeks, fmt: fmtTokens, axis: fmtTokens, exact, unit: 'tokens' };
}

/** Chart grid labels in whole dollars once they reach $10 ($50, not $50.00). */
const usdAxis = (n: number) => (n >= 10 ? `$${Math.round(n).toLocaleString('en-US')}` : fmtUSD(n));

function MetricToggle({ metric, onChange }: { metric: UsageMetric; onChange: (m: UsageMetric) => void }) {
  return (
    <div className="seg" aria-label="Show tokens or estimated cost">
      {(['tokens', 'cost'] as const).map((m) => (
        <button key={m} className={metric === m ? 'on' : ''} aria-pressed={metric === m} onClick={() => onChange(m)}>
          {m === 'tokens' ? 'Tokens' : 'Cost'}
        </button>
      ))}
    </div>
  );
}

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

/** The estimated cost of a bucket and where it went, as one ledger row. */
function costFigures(b: UsageBucket, last: Figure): Figure[] {
  const part = (label: string, v: number, foot?: string): Figure => ({ label, value: fmtUSD(v), title: exactUSD(v), foot: foot ?? `${fmtShare(v, b.cost)} of the cost` });
  return [
    { label: 'Estimated', value: fmtUSD(b.cost), title: exactUSD(b.cost), foot: 'At API list prices' },
    part('Cache read', b.costParts.cacheRead),
    part('Cache write', b.costParts.cacheWrite),
    part('Output', b.costParts.output),
    last,
  ];
}

function weekChange(weeks: number[]): string {
  const [prev, cur] = weeks.slice(-2);
  if (!prev) return cur ? 'None the week before' : 'None this week or last';
  const pct = Math.round(((cur - prev) / prev) * 100);
  return `${pct > 0 ? '+' : ''}${pct}% vs last week`;
}

/** How the cost is estimated, and what it is not. */
function PricingNote({ report }: { report: UsageReport }) {
  const { asOf, source, unpricedModels } = report.pricing;
  return (
    <p className="muted tiny" style={{ margin: 0 }}>
      Costs are estimates at Anthropic API list prices as of {fmtDate(asOf)} (
      <a href={source} target="_blank" rel="noreferrer">
        pricing
      </a>
      ), using each model's rates for input, 5-minute and 1-hour cache writes, cache reads and output. On a Claude Pro or Max plan you are not billed per token: this is what the same usage
      would cost on the API.
      {unpricedModels.length > 0 && ` No price is known for ${unpricedModels.join(', ')}; those calls are left out of the cost.`}
    </p>
  );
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
  const [metric, setMetric] = useUsageMetric();
  const { projects } = useStore();
  const nav = useNavigate();
  const tip = useTip();
  const m = measure(metric);

  const view = useMemo(() => {
    if (!report?.found) return null;
    const projectRows = report.buckets.filter((b) => b.projectId).sort((a, b) => m.of(b) - m.of(a));
    const elsewhere = report.buckets.filter((b) => !b.projectId);
    const sessions = report.buckets
      .flatMap((b) => b.sessionList.map((s) => ({ s, b })))
      .sort((x, y) => m.of(y.s) - m.of(x.s))
      .slice(0, 8);
    return { projectRows, elsewhere, sessions, elsewhereValue: elsewhere.reduce((n, b) => n + m.of(b), 0) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [report, metric]);

  const head = (
    <div className="page-head">
      <div style={{ minWidth: 0 }}>
        <h2>Token usage</h2>
        <p>Claude Code tokens and estimated cost by project, read from the session transcripts on this machine. Only counts, models, times and session titles are kept</p>
        {report?.found && (
          <p className="ref break" style={{ marginTop: 4 }}>
            {report.source} · {report.files} transcripts
          </p>
        )}
      </div>
      <div className="right row" style={{ gap: 8 }}>
        {report?.found && <MetricToggle metric={metric} onChange={setMetric} />}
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
  const weeks = m.weeks(t);
  const topThisWeek = (i: number) =>
    report.buckets
      .filter((b) => m.weeks(b)[i] > 0)
      .sort((a, b) => m.weeks(b)[i] - m.weeks(a)[i])
      .slice(0, 3)
      .map((b) => (
        <span key={b.key}>
          <br />
          {b.label} · {m.fmt(m.weeks(b)[i])}
        </span>
      ));
  const max = Math.max(1e-9, ...view.projectRows.map(m.of));
  const thisWeek = t.costWeeks[t.costWeeks.length - 1];

  return (
    <div className="page">
      {head}

      <section className="ledger" aria-label="Summary">
        <LedgerGroup caption="Tokens" figures={tokenFigures(t)} />
        <LedgerGroup caption="Cost" figures={costFigures(t, { label: 'This week', value: fmtUSD(thisWeek), title: exactUSD(thisWeek), foot: weekChange(t.costWeeks) })} />
        <LedgerGroup
          caption="Activity"
          figures={[
            { label: 'Sessions', value: t.sessions, foot: 'Subagents included' },
            { label: 'API calls', value: t.calls, foot: 'Each response counted once' },
            { label: 'Projects', value: view.projectRows.length, foot: `Of ${projects.length} tracked` },
            { label: 'Per session', value: fmtUSD(t.sessions ? t.cost / t.sessions : 0), foot: 'Average estimated cost' },
            { label: 'Last used', value: relTime(t.lastAt), foot: fmtDate(t.lastAt, true) },
          ]}
        />
      </section>
      <PricingNote report={report} />

      <div className="grid g-3">
        <section className="card span-2">
          <div className="card-head">
            <h2>{metric === 'cost' ? 'Estimated cost per week' : 'Tokens per week'}</h2>
            <span className="sub">Last {weeks.length} weeks, all projects</span>
          </div>
          <WeekBars values={weeks} weekStarts={report.weekStarts} format={m.fmt} axisFormat={m.axis} unit={m.unit} detail={topThisWeek} height={232} />
          <p className="muted tiny" style={{ margin: '16px 0 0' }}>
            {metric === 'cost'
              ? `Cache reads are ${fmtShare(t.costParts.cacheRead, t.cost)} of the estimated cost and cache writes ${fmtShare(t.costParts.cacheWrite, t.cost)}: long sessions resend their whole context with every request`
              : 'Most of the total is cache reads: the conversation so far, sent again with every request and served from the prompt cache'}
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
                      {fmtTokens(b.total)} tokens · about {fmtUSD(b.cost)} · {b.sessions} session{b.sessions === 1 ? '' : 's'} · last used {relTime(b.lastAt)}
                    </span>,
                  )}
                >
                  <span className="ellipsis">{b.label}</span>
                  <div className="rank-bar">
                    <i style={{ width: `${(m.of(b) / max) * 100}%`, background: 'var(--np-progress)' }} />
                  </div>
                  <span className="num mono" style={{ textAlign: 'right', fontSize: 12 }}>
                    <span style={{ color: 'var(--text-1)' }}>{m.fmt(m.of(b))}</span> <span className="muted">{fmtShare(m.of(b), m.of(t))}</span>
                  </span>
                </div>
              ))}
              {view.elsewhere.length > 0 && (
                <a className="muted tiny" href="#all-usage" style={{ padding: '12px 8px 0' }}>
                  {m.fmt(view.elsewhereValue)} more ran outside tracked projects, in {view.elsewhere.length} folder{view.elsewhere.length === 1 ? '' : 's'}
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
            format={m.fmt}
            rows={[...t.models]
              .sort((a, b) => m.of(b) - m.of(a))
              .map((x) => ({ key: x.model, label: x.model, value: m.of(x), title: `${exact(x.total)} · ${exactUSD(x.cost)} · ${x.calls.toLocaleString()} API calls` }))}
          />
        </section>

        <section className="card span-2">
          <div className="card-head">
            <h2>{metric === 'cost' ? 'Most expensive sessions' : 'Largest sessions'}</h2>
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
                <div className="col" style={{ gap: 0, alignItems: 'flex-end' }}>
                  <span className="num mono" style={{ fontSize: 12, color: 'var(--text-1)' }} title={exactUSD(s.cost)}>
                    {fmtUSD(s.cost)}
                  </span>
                  <span className="num mono muted" style={{ fontSize: 12 }} title={exact(s.total)}>
                    {fmtTokens(s.total)}
                  </span>
                </div>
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

const right = { textAlign: 'right', fontSize: 12 } as const;

function UsageTable({ buckets, whole }: { buckets: UsageBucket[]; whole: UsageBucket }) {
  const nav = useNavigate();
  const n = (v: number) => (
    <td className="num mono" style={right} title={exact(v)}>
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
            <th style={{ textAlign: 'right' }}>Est. cost</th>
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
              <td className="num mono" style={right}>
                {b.sessions}
              </td>
              <td className="num mono" style={right}>
                {b.calls.toLocaleString()}
              </td>
              {n(b.input)}
              {n(b.cacheWrite)}
              {n(b.cacheRead)}
              {n(b.output)}
              <td className="num mono" style={{ ...right, color: 'var(--text-1)' }} title={exact(b.total)}>
                {fmtTokens(b.total)}
              </td>
              <td className="num mono" style={{ ...right, color: 'var(--text-1)' }} title={exactUSD(b.cost)}>
                {fmtUSD(b.cost)}
              </td>
              <td className="num mono muted" style={right} title="Share of the estimated cost">
                {fmtShare(b.cost, whole.cost)}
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

/** A project's token total and estimated cost for its header. */
export function UsageStat({ projectId }: { projectId: string }) {
  const { report } = useUsage();
  if (!report?.found) return null;
  const b = report.buckets.find((x) => x.projectId === projectId);
  return (
    <Stat
      label="Claude Code"
      value={b ? <span title={`${exact(b.total)} · ${exactUSD(b.cost)}`}>{fmtTokens(b.total)} tokens</span> : '—'}
      sub={b ? `About ${fmtUSD(b.cost)} at API prices · ${b.sessions} session${b.sessions === 1 ? '' : 's'}` : 'No sessions in this folder'}
    />
  );
}

/** The Token usage tab of a project. */
export function ProjectUsageTab({ projectId }: { projectId: string }) {
  const { report, error } = useUsage();
  const [metric, setMetric] = useUsageMetric();
  if (!report?.found) return <UsageState report={report} error={error} />;
  const b = report.buckets.find((x) => x.projectId === projectId);
  if (!b) {
    return (
      <div className="card">
        <Empty>No Claude Code session ran in this project's folder</Empty>
      </div>
    );
  }
  const m = measure(metric);
  return (
    <>
      <section className="ledger" aria-label="Token summary">
        <LedgerGroup caption="Tokens" figures={tokenFigures(b, report.totals)} />
        <LedgerGroup caption="Cost" figures={costFigures(b, { label: 'Share', value: fmtShare(b.cost, report.totals.cost), foot: 'Of all estimated cost' })} />
      </section>
      <PricingNote report={report} />

      <div className="grid g-3">
        <section className="card span-2">
          <div className="card-head">
            <h3>{metric === 'cost' ? 'Estimated cost per week' : 'Tokens per week'}</h3>
            <span className="sub">Last used {relTime(b.lastAt)}</span>
            <div className="right">
              <MetricToggle metric={metric} onChange={setMetric} />
            </div>
          </div>
          <WeekBars values={m.weeks(b)} weekStarts={report.weekStarts} format={m.fmt} axisFormat={m.axis} unit={m.unit} height={144} />
        </section>
        <section className="card">
          <div className="card-head">
            <h3>By model</h3>
          </div>
          <ShareRows
            mono
            format={m.fmt}
            rows={[...b.models]
              .sort((x, y) => m.of(y) - m.of(x))
              .map((x) => ({ key: x.model, label: x.model, value: m.of(x), title: `${exact(x.total)} · ${exactUSD(x.cost)} · ${x.calls.toLocaleString()} API calls` }))}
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
                <th style={{ textAlign: 'right' }}>Est. cost</th>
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
                  <td className="num mono" style={right}>
                    {s.calls.toLocaleString()}
                  </td>
                  <td className="num mono" style={right} title={exact(s.output)}>
                    {fmtTokens(s.output)}
                  </td>
                  <td className="num mono" style={right} title={exact(s.total)}>
                    {fmtTokens(s.total)}
                  </td>
                  <td className="num mono" style={{ ...right, color: 'var(--text-1)' }} title={exactUSD(s.cost)}>
                    {fmtUSD(s.cost)}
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
