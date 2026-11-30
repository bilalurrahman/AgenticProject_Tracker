import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileDown, FileText, RotateCcw, Trash2, X } from 'lucide-react';
import type { Priority, TaskStatus, WritebackPreview } from '../../shared/types';
import { PRIORITIES, TASK_STATUSES } from '../../shared/types';
import { api } from '../lib/api';
import { useStore } from '../lib/store';
import { useOverlay } from '../lib/nav';
import { PRIORITY_LABEL, TASK_STATUS_LABEL, fmtDate, isOverdue, projectTitle, relTime } from '../lib/format';
import { NotDocumented, PriorityBadge, TaskStatusBadge } from './ui';

export function TaskDrawer() {
  const { params, close, openDoc } = useOverlay();
  const { taskById, projectById, apply } = useStore();
  const id = params.get('task');
  const task = id ? taskById.get(id) : undefined;
  const [preview, setPreview] = useState<WritebackPreview | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => setPreview(null), [id, task?.status]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && id && close('task');
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [id, close]);

  if (!id) return null;
  const project = task ? projectById.get(task.projectId) : undefined;

  const setField = async (patch: { status?: TaskStatus; priority?: Priority }) => {
    if (!task) return;
    setBusy(true);
    await apply(api.updateTask(task.id, patch), task.origin === 'doc' ? 'Saved in the dashboard — the documentation is unchanged' : 'Task updated');
    setBusy(false);
  };

  const docDiffers = task && task.origin === 'doc' && task.status !== task.docStatus;

  return (
    <>
      <div className="overlay" onClick={() => close('task')} />
      <aside className="drawer" role="dialog" aria-modal="true" aria-label="Task details">
        {!task ? (
          <div className="drawer-body">
            <div className="row">
              <b>Task not found</b>
              <button className="btn ghost icon" style={{ marginLeft: 'auto' }} onClick={() => close('task')} aria-label="Close">
                <X size={16} />
              </button>
            </div>
            <p className="muted">It may have been removed from the documentation since the last scan.</p>
          </div>
        ) : (
          <>
            <div className="drawer-head">
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="row wrap" style={{ gap: 6, marginBottom: 8 }}>
                  <TaskStatusBadge status={task.status} overridden={!!task.override?.status} />
                  <PriorityBadge priority={task.priority} />
                  {isOverdue(task) && <span className="badge" style={{ color: 'var(--danger-ink)' }}>Overdue</span>}
                </div>
                <h2>{task.title}</h2>
                {project && (
                  <Link to={`/projects/${project.id}`} className="card-link" style={{ marginTop: 6 }} onClick={() => close('task')}>
                    {projectTitle(project)}
                  </Link>
                )}
              </div>
              <button className="btn ghost icon" onClick={() => close('task')} aria-label="Close">
                <X size={16} />
              </button>
            </div>
            <div className="drawer-body">
              <div className="col" style={{ gap: 8 }}>
                <span className="muted tiny" style={{ fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Description
                </span>
                {task.description ? <div className="desc-block">{task.description}</div> : <NotDocumented />}
              </div>

              <dl className="field-grid">
                <dt>Status</dt>
                <dd>
                  <select className="select" value={task.status} disabled={busy} onChange={(e) => setField({ status: e.target.value as TaskStatus })} aria-label="Status">
                    {TASK_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {TASK_STATUS_LABEL[s]}
                      </option>
                    ))}
                  </select>
                </dd>
                <dt>Priority</dt>
                <dd>
                  <select className="select" value={task.priority} disabled={busy} onChange={(e) => setField({ priority: e.target.value as Priority })} aria-label="Priority">
                    {PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {PRIORITY_LABEL[p]}
                      </option>
                    ))}
                  </select>
                </dd>
                <dt>Category</dt>
                <dd>{task.category ?? <NotDocumented />}</dd>
                <dt>Milestone</dt>
                <dd>{task.milestone ?? <NotDocumented />}</dd>
                <dt>Dependencies</dt>
                <dd>{task.dependencies.length ? task.dependencies.map((d) => <span key={d} className="chip mono" style={{ marginRight: 4 }}>{d}</span>) : <NotDocumented />}</dd>
                <dt>Due date</dt>
                <dd>{task.dueDate ?? <NotDocumented />}</dd>
                <dt>Documented date</dt>
                <dd>{task.date ? fmtDate(task.date) : <NotDocumented />}</dd>
                <dt>Source</dt>
                <dd>
                  {task.source ? (
                    <button className="btn sm mono" onClick={() => openDoc(task.projectId, task.source!.file, task.source!.line)} style={{ maxWidth: '100%' }}>
                      <FileText size={13} />
                      <span className="ellipsis">
                        {task.source.file}:{task.source.line}
                      </span>
                    </button>
                  ) : (
                    'Created in the dashboard'
                  )}
                </dd>
                <dt>How it was read</dt>
                <dd className="small dim">{task.evidence}</dd>
                <dt>Updated</dt>
                <dd className="small">{relTime(task.updatedAt)}</dd>
              </dl>

              {task.override && (
                <div className="notice">
                  <div style={{ flex: 1 }}>
                    <b>Changed in the dashboard</b> {relTime(task.override.updatedAt)}. The documentation says{' '}
                    <b>{TASK_STATUS_LABEL[task.docStatus]}</b>
                    {task.override.priority ? <> with priority <b>{PRIORITY_LABEL[task.docPriority]}</b></> : null}. The project files were not modified.
                  </div>
                  <button className="btn sm" disabled={busy} onClick={() => apply(api.clearOverride(task.id), 'Reverted to the documented status')}>
                    <RotateCcw size={13} /> Revert
                  </button>
                </div>
              )}

              {docDiffers && (
                <div className="card" style={{ background: 'var(--surface-2)', padding: 14 }}>
                  <div className="row" style={{ marginBottom: 8 }}>
                    <FileDown size={15} />
                    <b className="small">Update the documentation (optional)</b>
                  </div>
                  {task.writeback ? (
                    <>
                      <p className="small dim" style={{ margin: '0 0 10px' }}>
                        This task is a Markdown checkbox, so its mark can be written back to the file. Nothing is written until you confirm the preview; a backup is kept in the dashboard’s data folder.
                      </p>
                      {!preview ? (
                        <button
                          className="btn sm"
                          disabled={busy}
                          onClick={async () => {
                            setBusy(true);
                            try {
                              setPreview(await api.previewWriteback(task.id));
                            } catch (e) {
                              setPreview({ taskId: task.id, file: '', line: 0, before: '', after: '', fileHash: '', supported: false, reason: (e as Error).message });
                            }
                            setBusy(false);
                          }}
                        >
                          Preview change
                        </button>
                      ) : (
                        <div className="col" style={{ gap: 10 }}>
                          {preview.before && (
                            <>
                              <div className="small mono muted">
                                {preview.file}:{preview.line}
                              </div>
                              <div className="diff">
                                <div className="del">- {preview.before}</div>
                                <div className="add">+ {preview.after}</div>
                              </div>
                            </>
                          )}
                          {preview.reason && <div className="small dim">{preview.reason}</div>}
                          <div className="row">
                            <button
                              className="btn primary sm"
                              disabled={!preview.supported || busy}
                              onClick={async () => {
                                setBusy(true);
                                await apply(api.applyWriteback(task.id, preview.fileHash), `Written to ${preview.file}:${preview.line}`);
                                setBusy(false);
                                setPreview(null);
                              }}
                            >
                              Write to file
                            </button>
                            <button className="btn ghost sm" onClick={() => setPreview(null)}>
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="small dim" style={{ margin: 0 }}>
                      Write-back is only offered for Markdown checkboxes. This item comes from a {task.source?.kind === 'table' ? 'table row' : task.source?.kind === 'heading' ? 'heading' : 'list or paragraph'}, so editing it automatically could change the meaning of the surrounding text — the change stays in the dashboard. Open the source to edit it by hand.
                    </p>
                  )}
                </div>
              )}

              {task.origin === 'dashboard' && (
                <div className="row">
                  <span className="small muted" style={{ flex: 1 }}>
                    This task exists only in the dashboard (stored in data/state.json).
                  </span>
                  <button
                    className="btn sm danger"
                    onClick={async () => {
                      if (window.confirm(`Delete the dashboard task "${task.title}"?`)) {
                        if (await apply(api.deleteLocalTask(task.id), 'Task deleted')) close('task');
                      }
                    }}
                  >
                    <Trash2 size={13} /> Delete
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </aside>
    </>
  );
}
