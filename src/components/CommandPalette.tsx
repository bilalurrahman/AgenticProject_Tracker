import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FolderGit2, ListTodo, Search } from 'lucide-react';
import { useStore } from '../lib/store';
import { useOverlay } from '../lib/nav';
import { TASK_STATUS_LABEL, matches, projectTitle } from '../lib/format';

/** Global search across projects and tasks (Ctrl/⌘+K). */
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { projects, tasks, projectById } = useStore();
  const nav = useNavigate();
  const { openTask } = useOverlay();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQ('');
      setSel(0);
      setTimeout(() => input.current?.focus(), 0);
    }
  }, [open]);

  const results = useMemo(() => {
    const ps = projects
      .filter((p) => matches(`${p.name} ${p.group ?? ''} ${p.description ?? ''} ${p.stack.join(' ')} ${p.git.branch ?? ''}`, q))
      .slice(0, q ? 8 : 6)
      .map((p) => ({ kind: 'project' as const, id: p.id, title: projectTitle(p), sub: p.description ?? p.type }));
    const ts = q
      ? tasks
          .filter((t) => matches(`${t.title} ${t.category ?? ''} ${t.description ?? ''}`, q))
          .slice(0, 30)
          .map((t) => ({ kind: 'task' as const, id: t.id, title: t.title, sub: `${projectById.get(t.projectId)?.name} · ${TASK_STATUS_LABEL[t.status]}${t.category ? ` · ${t.category}` : ''}` }))
      : [];
    return [...ps, ...ts];
  }, [q, projects, tasks, projectById]);

  if (!open) return null;

  const go = (i: number) => {
    const r = results[i];
    if (!r) return;
    onClose();
    if (r.kind === 'project') nav(`/projects/${r.id}`);
    else openTask(r.id);
  };

  return (
    <>
      <div className="overlay" style={{ zIndex: 49 }} onClick={onClose} />
      <div className="palette" role="dialog" aria-label="Search">
        <div className="palette-input">
          <Search size={17} />
          <input
            ref={input}
            value={q}
            placeholder="Search projects and tasks…"
            onChange={(e) => {
              setQ(e.target.value);
              setSel(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSel((s) => Math.min(results.length - 1, s + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSel((s) => Math.max(0, s - 1));
              } else if (e.key === 'Enter') go(sel);
              else if (e.key === 'Escape') onClose();
            }}
            aria-label="Search projects and tasks"
          />
          <kbd>Esc</kbd>
        </div>
        <div className="palette-results">
          {!results.length && <div className="empty">No projects or tasks match “{q}”.</div>}
          {results.map((r, i) => (
            <div key={`${r.kind}:${r.id}`}>
              {(i === 0 || results[i - 1].kind !== r.kind) && <div className="palette-group">{r.kind === 'project' ? 'Projects' : 'Tasks'}</div>}
              <div className={`palette-item${i === sel ? ' sel' : ''}`} onMouseEnter={() => setSel(i)} onClick={() => go(i)}>
                {r.kind === 'project' ? <FolderGit2 size={16} className="muted" /> : <ListTodo size={16} className="muted" />}
                <div style={{ minWidth: 0 }}>
                  <div className="ellipsis" style={{ fontWeight: 550 }}>
                    {r.title}
                  </div>
                  <div className="muted tiny ellipsis">{r.sub}</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
