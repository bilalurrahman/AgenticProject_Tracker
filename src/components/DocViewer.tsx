import { useEffect, useRef, useState } from 'react';
import { FileText, X } from 'lucide-react';
import { api } from '../lib/api';
import { useOverlay } from '../lib/nav';
import { useStore } from '../lib/store';
import { fmtDate } from '../lib/format';

/**
 * Read-only document viewer. Text is shown verbatim (never rendered as HTML), with the
 * referenced line highlighted — documentation is untrusted input.
 */
export function DocViewer() {
  const { params, close } = useOverlay();
  const { projectById } = useStore();
  const raw = params.get('doc');
  const [state, setState] = useState<{ text?: string; modified?: string; error?: string }>({});
  const target = useRef<HTMLDivElement | null>(null);

  const [projectId, path, lineStr] = raw ? raw.split('|') : [];
  const line = Number(lineStr) || 0;

  useEffect(() => {
    if (!raw) return;
    setState({});
    api
      .doc(projectId, path)
      .then((d) => setState({ text: d.text, modified: d.modified }))
      .catch((e) => setState({ error: (e as Error).message }));
  }, [raw, projectId, path]);

  useEffect(() => {
    if (state.text && target.current) target.current.scrollIntoView({ block: 'center' });
  }, [state.text]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && raw && close('doc');
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [raw, close]);

  if (!raw) return null;
  const project = projectById.get(projectId);
  const lines = state.text?.split(/\r?\n/) ?? [];

  return (
    <>
      <div className="overlay" style={{ zIndex: 45 }} onClick={() => close('doc')} />
      <div className="modal" style={{ zIndex: 46 }} role="dialog" aria-modal="true" aria-label="Document viewer">
        <div className="modal-head">
          <FileText size={16} />
          <div style={{ minWidth: 0 }}>
            <div className="mono small ellipsis" style={{ fontWeight: 500 }}>
              {path}
              {line ? `:${line}` : ''}
            </div>
            <div className="muted tiny">
              {project?.name} · {project?.relPath}/{path}
              {state.modified ? ` · modified ${fmtDate(state.modified, true)}` : ''} · read-only
            </div>
          </div>
          <button className="btn ghost icon" style={{ marginLeft: 'auto' }} onClick={() => close('doc')} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">
          {state.error && <div className="empty">{state.error}</div>}
          {!state.text && !state.error && <div className="empty">Loading…</div>}
          {state.text !== undefined && (
            <div className="doc-lines" style={{ padding: '12px 0' }}>
              {lines.map((l, i) => {
                const n = i + 1;
                const cls = /^#{1,6}\s/.test(l) ? 'h' : /^\s*>/.test(l) ? 'q' : '';
                return (
                  <div key={i} className={`doc-line${n === line ? ' hl' : ''}`} ref={n === line ? target : undefined}>
                    <span className="ln">{n}</span>
                    <span className={`tx ${cls}`}>{l || ' '}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
