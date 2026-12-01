import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Eraser, FolderSearch, Moon, Save, ShieldCheck, Sun } from 'lucide-react';
import type { Settings, Thresholds } from '../../shared/types';
import { api, type SettingsPayload } from '../lib/api';
import { useStore } from '../lib/store';
import { Empty } from '../components/ui';

const THRESHOLD_FIELDS: { key: keyof Thresholds; label: string; help: string; unit: string }[] = [
  { key: 'activeDays', label: 'Active window', help: 'Activity within this many days → Active. Older → On hold (derived).', unit: 'days' },
  { key: 'archiveDays', label: 'Archive after', help: 'No activity for longer than this → Archived.', unit: 'days' },
  { key: 'staleDays', label: 'Stale after', help: 'Open tasks and no activity for longer than this → Stale health.', unit: 'days' },
  { key: 'noCommitDays', label: '“No recent commits” note', help: 'Informational only; never changes health on its own.', unit: 'days' },
  { key: 'docLagDays', label: 'Docs lag tolerance', help: 'Progress docs older than the latest commit by more than this → stale docs.', unit: 'days' },
  { key: 'backlogThreshold', label: 'Large backlog', help: 'This many open tasks or more → warning.', unit: 'tasks' },
  { key: 'uncommittedDays', label: 'Ageing changes', help: 'Uncommitted changes older than this → warning.', unit: 'days' },
];

export function SettingsPage() {
  const { apply, snapshot, theme, setTheme, toast } = useStore();
  const nav = useNavigate();
  const [data, setData] = useState<SettingsPayload | null>(null);
  const [draft, setDraft] = useState<Settings | null>(null);
  const [lists, setLists] = useState({ excludeDirs: '', docExcludeDirs: '', excludeProjects: '' });
  const [saving, setSaving] = useState(false);

  const load = () =>
    api.settings().then((d) => {
      setData(d);
      setDraft(d.settings);
      setLists({ excludeDirs: d.settings.excludeDirs.join('\n'), docExcludeDirs: d.settings.docExcludeDirs.join('\n'), excludeProjects: d.settings.excludeProjects.join('\n') });
    });
  useEffect(() => {
    load().catch((e) => toast(e.message, 'error'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (data && window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
  }, [data]);

  if (!data || !draft) return <div className="page"><div className="skeleton" style={{ height: 300 }} /></div>;

  const split = (s: string) => s.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  const save = async () => {
    setSaving(true);
    const ok = await apply(
      api
        .saveSettings({
          rootDir: draft.rootDir,
          scanDepth: draft.scanDepth,
          autoRefreshMinutes: draft.autoRefreshMinutes,
          maxDocBytes: draft.maxDocBytes,
          thresholds: draft.thresholds,
          usage: draft.usage,
          excludeDirs: split(lists.excludeDirs),
          docExcludeDirs: split(lists.docExcludeDirs),
          excludeProjects: split(lists.excludeProjects),
        })
        .then((r) => r.snapshot),
      'Settings saved',
    );
    if (ok) await load();
    setSaving(false);
  };
  const setT = (k: keyof Thresholds, v: string) => setDraft({ ...draft, thresholds: { ...draft.thresholds, [k]: Number(v) } });

  return (
    <div className="page" style={{ maxWidth: 1100 }}>
      <div className="page-head">
        <div>
          <h2>Settings</h2>
          <p>Stored locally in <span className="mono">{data.dataDir}</span>. Nothing leaves this machine.</p>
        </div>
        <div className="right">
          <button className="btn primary" onClick={save} disabled={saving}>
            <Save size={16} /> {saving ? 'Saving…' : 'Save & apply'}
          </button>
        </div>
      </div>

      <section className="card">
        <div className="card-head">
          <h3>Scanning</h3>
        </div>
        <div className="form-row">
          <label>
            Projects root
            <div className="help">Every project file read is confined to this folder (path traversal and links outside it are refused).</div>
          </label>
          <input className="input mono" value={draft.rootDir} onChange={(e) => setDraft({ ...draft, rootDir: e.target.value })} aria-label="Projects root" />
        </div>
        <div className="form-row">
          <label>
            Search depth
            <div className="help">How deep to look for nested projects under a top-level folder (1–6).</div>
          </label>
          <input className="input" type="number" min={1} max={6} value={draft.scanDepth} onChange={(e) => setDraft({ ...draft, scanDepth: Number(e.target.value) })} style={{ width: 100 }} />
        </div>
        <div className="form-row">
          <label>
            Automatic refresh
            <div className="help">Rescan every N minutes while the server runs. 0 turns it off; Refresh is always available.</div>
          </label>
          <div className="row">
            <input className="input" type="number" min={0} max={1440} value={draft.autoRefreshMinutes} onChange={(e) => setDraft({ ...draft, autoRefreshMinutes: Number(e.target.value) })} style={{ width: 100 }} />
            <span className="muted small">minutes</span>
          </div>
        </div>
        <div className="form-row">
          <label>
            Skipped folders
            <div className="help">Never descended into (dependencies, build output…). One per line.</div>
          </label>
          <textarea className="input mono" rows={5} value={lists.excludeDirs} onChange={(e) => setLists({ ...lists, excludeDirs: e.target.value })} />
        </div>
        <div className="form-row">
          <label>
            Folders whose docs are ignored
            <div className="help">Markdown here is sample/reference content, not project status. One per line.</div>
          </label>
          <textarea className="input mono" rows={4} value={lists.docExcludeDirs} onChange={(e) => setLists({ ...lists, docExcludeDirs: e.target.value })} />
        </div>
        <div className="form-row">
          <label>
            Excluded projects
            <div className="help">Relative paths under the root, e.g. <span className="mono">Apps</span> or <span className="mono">ClientWork/legacy-backend</span>.</div>
          </label>
          <textarea className="input mono" rows={3} value={lists.excludeProjects} onChange={(e) => setLists({ ...lists, excludeProjects: e.target.value })} />
        </div>
      </section>

      <section className="card" id="usage">
        <div className="card-head">
          <h3>Token usage</h3>
        </div>
        <div className="form-row">
          <label>
            Read Claude Code transcripts
            <div className="help">Counts tokens per project from Claude Code's session files. Read-only. Only counts, models, times and session titles are kept; message text is not.</div>
          </label>
          <div className="seg" style={{ justifySelf: 'start' }}>
            <button className={draft.usage.enabled ? 'on' : ''} onClick={() => setDraft({ ...draft, usage: { ...draft.usage, enabled: true } })}>
              On
            </button>
            <button className={draft.usage.enabled ? '' : 'on'} onClick={() => setDraft({ ...draft, usage: { ...draft.usage, enabled: false } })}>
              Off
            </button>
          </div>
        </div>
        <div className="form-row">
          <label>
            Transcripts folder
            <div className="help">Claude Code writes one file per session here. It is the only folder outside the projects root that the dashboard reads.</div>
          </label>
          <input className="input mono" value={draft.usage.transcriptsDir} onChange={(e) => setDraft({ ...draft, usage: { ...draft.usage, transcriptsDir: e.target.value } })} aria-label="Transcripts folder" />
        </div>
      </section>

      <section className="card" id="thresholds">
        <div className="card-head">
          <h3>Status &amp; health thresholds</h3>
          <button className="btn ghost sm" style={{ marginLeft: 'auto' }} onClick={() => setDraft({ ...draft, thresholds: { ...data.defaults.thresholds } })}>
            Reset to defaults
          </button>
        </div>
        {THRESHOLD_FIELDS.map((f) => (
          <div key={f.key} className="form-row">
            <label>
              {f.label}
              <div className="help">{f.help}</div>
            </label>
            <div className="row">
              <input className="input" type="number" min={1} value={draft.thresholds[f.key]} onChange={(e) => setT(f.key, e.target.value)} style={{ width: 110 }} />
              <span className="muted small">{f.unit}</span>
              <span className="muted tiny">default {data.defaults.thresholds[f.key]}</span>
            </div>
          </div>
        ))}
      </section>

      <section className="card">
        <div className="card-head">
          <h3>Appearance</h3>
        </div>
        <div className="seg">
          <button className={theme === 'dark' ? 'on' : ''} onClick={() => setTheme('dark')}>
            <Moon size={16} /> Dark
          </button>
          <button className={theme === 'light' ? 'on' : ''} onClick={() => setTheme('light')}>
            <Sun size={16} /> Light
          </button>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <FolderSearch size={16} className="muted" />
          <h3>Discovery report</h3>
          <span className="sub">
            {snapshot?.projects.length} projects · {snapshot?.skipped.length} skipped · last scan {snapshot?.durationMs ? `${(snapshot.durationMs / 1000).toFixed(1)} s` : '—'}
          </span>
        </div>
        <div className="table-wrap">
          <table className="t">
            <thead>
              <tr>
                <th>Folder</th>
                <th>Result</th>
                <th>Why</th>
              </tr>
            </thead>
            <tbody>
              {snapshot?.projects.map((p) => (
                <tr key={p.id} className="click" onClick={() => nav(`/projects/${p.id}`)}>
                  <td className="mono small">{p.relPath}</td>
                  <td>
                    <span className="chip">{p.hidden ? 'Project (hidden)' : 'Project'}</span>
                  </td>
                  <td className="small dim">{p.notes.join(' · ')}</td>
                </tr>
              ))}
              {snapshot?.skipped.map((s) => (
                <tr key={s.path}>
                  <td className="mono small">{s.path}</td>
                  <td>
                    <span className="chip">Skipped</span>
                  </td>
                  <td className="small dim">{s.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!!snapshot?.errors.length && <div className="notice crit" style={{ marginTop: 12 }}>{snapshot.errors.join(' · ')}</div>}
      </section>

      <section className="card">
        <div className="card-head">
          <h3>How documentation is read</h3>
        </div>
        <p className="small dim" style={{ marginTop: 0 }}>
          A list item becomes a task only when the document marks it: a checkbox, a section heading below, a status column in a table, or a plan ID (R1, T-12…) marked ✅/done elsewhere in the
          same file. Every task shows the exact rule that set its status, and links to its source line. Code blocks are ignored, and nothing found in a document is ever executed.
        </p>
        {data.sectionRules.length ? (
          <table className="t">
            <thead>
              <tr>
                <th>Section kind</th>
                <th>Headings that trigger it</th>
              </tr>
            </thead>
            <tbody>
              {data.sectionRules.map((r) => (
                <tr key={r.kind}>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <b>{r.label}</b>
                  </td>
                  <td className="small dim">{r.examples}</td>
                </tr>
              ))}
              <tr>
                <td>
                  <b>Item markers</b>
                </td>
                <td className="small dim">[x] done · [ ] open · [~] / [/] in progress · [!] blocked · [-] cancelled · ~~struck through~~ done · ✅ done · ⏳/🚧 in progress · ❌ blocked · “Done 2026-08-20”</td>
              </tr>
              <tr>
                <td>
                  <b>Priority</b>
                </td>
                <td className="small dim">P0–P3 · Tier 1–4 · “priority: high” · [high] · priority columns. Otherwise “Not set” — never guessed.</td>
              </tr>
            </tbody>
          </table>
        ) : (
          <Empty>No rules loaded</Empty>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <ShieldCheck size={16} className="muted" />
          <h3>Local data</h3>
        </div>
        <div className="col small dim" style={{ gap: 8 }}>
          <div>
            {data.overrideCount} task status/priority change(s) made in the dashboard · {data.localTaskCount} dashboard-only task(s). These live in <span className="mono">data/state.json</span>, not in your projects.
          </div>
          <div>
            Log file: <span className="mono">{data.logFile}</span>
          </div>
          <div className="row">
            <button
              className="btn sm danger"
              disabled={!data.overrideCount}
              onClick={async () => {
                if (window.confirm(`Revert all ${data.overrideCount} dashboard status/priority changes to what the documentation says?`)) {
                  await apply(api.clearAllOverrides(), 'All dashboard changes reverted');
                  load();
                }
              }}
            >
              <Eraser size={16} /> Revert all dashboard changes
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
