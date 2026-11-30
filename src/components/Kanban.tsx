import { useState } from 'react';
import { FileText, PencilLine } from 'lucide-react';
import type { Task, TaskStatus } from '../../shared/types';
import { api } from '../lib/api';
import { useStore } from '../lib/store';
import { useOverlay } from '../lib/nav';
import { KANBAN_ORDER, PRIORITY_RANK, TASK_STATUS_LABEL, stColor } from '../lib/format';
import { PriorityBadge } from './ui';

const DONE_LIMIT = 30;

export function KanbanBoard({ tasks, showProject = true }: { tasks: Task[]; showProject?: boolean }) {
  const { apply, projectById } = useStore();
  const { openTask } = useOverlay();
  const [over, setOver] = useState<TaskStatus | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [allDone, setAllDone] = useState(false);

  const byStatus = new Map<TaskStatus, Task[]>(KANBAN_ORDER.map((s) => [s, []]));
  for (const t of tasks) byStatus.get(t.status)!.push(t);
  for (const [s, list] of byStatus) {
    list.sort((a, b) =>
      s === 'done'
        ? (Date.parse(b.updatedAt ?? '') || 0) - (Date.parse(a.updatedAt ?? '') || 0)
        : PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.rank - b.rank,
    );
  }

  const drop = async (status: TaskStatus, id: string) => {
    setOver(null);
    setDragging(null);
    const t = tasks.find((x) => x.id === id);
    if (!t || t.status === status) return;
    await apply(api.updateTask(id, { status }), `Moved to ${TASK_STATUS_LABEL[status]} — saved in the dashboard (docs unchanged)`);
  };

  return (
    <div className="kanban">
      {KANBAN_ORDER.map((s) => {
        const list = byStatus.get(s)!;
        const visible = s === 'done' && !allDone ? list.slice(0, DONE_LIMIT) : list;
        return (
          <section
            key={s}
            className={`kcol${over === s ? ' over' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              if (over !== s) setOver(s);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              const id = e.dataTransfer.getData('text/task-id');
              if (id) drop(s, id);
            }}
            aria-label={`${TASK_STATUS_LABEL[s]} column`}
          >
            <header className="kcol-head">
              <span style={{ width: 9, height: 9, borderRadius: 3, background: stColor(s) }} />
              {TASK_STATUS_LABEL[s]}
              <span className="n">{list.length}</span>
            </header>
            <div className="kcol-body">
              {visible.map((t) => (
                <article
                  key={t.id}
                  className={`kcard${dragging === t.id ? ' dragging' : ''}`}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData('text/task-id', t.id);
                    e.dataTransfer.effectAllowed = 'move';
                    setDragging(t.id);
                  }}
                  onDragEnd={() => {
                    setDragging(null);
                    setOver(null);
                  }}
                  onClick={() => openTask(t.id)}
                  tabIndex={0}
                  onKeyDown={(e) => e.key === 'Enter' && openTask(t.id)}
                >
                  <div className="t">{t.title}</div>
                  <div className="row wrap" style={{ gap: 6 }}>
                    {showProject && <span className="chip">{projectById.get(t.projectId)?.name}</span>}
                    <PriorityBadge priority={t.priority} quiet />
                    {t.override?.status && (
                      <span className="chip" title={`Documentation says "${TASK_STATUS_LABEL[t.docStatus]}"`}>
                        <PencilLine size={11} /> moved
                      </span>
                    )}
                  </div>
                  {t.source && (
                    <div className="muted tiny ellipsis row" style={{ gap: 4 }}>
                      <FileText size={11} />
                      {t.source.file.split('/').pop()}:{t.source.line}
                    </div>
                  )}
                </article>
              ))}
              {s === 'done' && list.length > DONE_LIMIT && (
                <button className="btn ghost sm" onClick={() => setAllDone((v) => !v)}>
                  {allDone ? 'Show fewer' : `Show all ${list.length}`}
                </button>
              )}
              {!list.length && <div className="muted tiny" style={{ textAlign: 'center', padding: 14 }}>Drop tasks here</div>}
            </div>
          </section>
        );
      })}
    </div>
  );
}
