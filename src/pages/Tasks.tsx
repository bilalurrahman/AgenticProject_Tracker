import { useMemo } from 'react';
import { AlertOctagon, CalendarClock, CheckCheck, Flame, StepForward } from 'lucide-react';
import type { Task } from '../../shared/types';
import { useStore } from '../lib/store';
import { PRIORITY_RANK, isOverdue } from '../lib/format';
import { TaskMiniList, TaskTable, useTaskFilters } from '../components/tasks';

export function TasksPage() {
  const { tasks, projects } = useStore();
  const { filtered, toolbar } = useTaskFilters(tasks, { withProject: true });

  const sections = useMemo(() => {
    const open = tasks.filter((t) => t.status !== 'done');
    const high = open
      .filter((t) => t.priority === 'critical' || t.priority === 'high')
      .sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.rank - b.rank);
    const withDue = tasks.filter((t) => t.dueDate);
    const overdue = open.filter(isOverdue).sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''));
    const blocked = open.filter((t) => t.status === 'blocked');
    const next: Task[] = [];
    for (const p of projects.filter((x) => x.status === 'active' || x.status === 'on_hold')) {
      const t = p.tasks.find((x) => x.id === p.nextTaskIds[0]);
      if (t) next.push(t);
    }
    const done = tasks
      .filter((t) => t.status === 'done' && (t.date || t.override))
      .sort((a, b) => (Date.parse(b.override?.updatedAt ?? b.date ?? '') || 0) - (Date.parse(a.override?.updatedAt ?? a.date ?? '') || 0));
    return { high, overdue, hasDue: withDue.length > 0, blocked, next, done };
  }, [tasks, projects]);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>All tasks</h2>
          <p>
            {tasks.length.toLocaleString()} tasks from {projects.filter((p) => p.tasks.length).length} projects — read from their Markdown documentation, plus any added here.
          </p>
        </div>
      </div>

      <div className="grid g-4">
        <section className="card">
          <div className="card-head">
            <Flame size={15} color="var(--p-high)" />
            <h3>High priority</h3>
            <span className="sub">{sections.high.length}</span>
          </div>
          <TaskMiniList tasks={sections.high.slice(0, 6)} empty="No open task carries a high or critical priority in its docs." />
        </section>
        <section className="card">
          <div className="card-head">
            <StepForward size={15} color="var(--accent)" />
            <h3>Tackle next</h3>
            <span className="sub">top next step per project</span>
          </div>
          <TaskMiniList tasks={sections.next.slice(0, 6)} empty="No documented next steps." />
        </section>
        <section className="card">
          <div className="card-head">
            <AlertOctagon size={15} color="var(--st-blocked)" />
            <h3>Blocked</h3>
            <span className="sub">{sections.blocked.length}</span>
          </div>
          <TaskMiniList tasks={sections.blocked.slice(0, 6)} empty="Nothing is documented as blocked." />
        </section>
        <section className="card">
          <div className="card-head">
            <CheckCheck size={15} color="var(--st-done)" />
            <h3>Recently completed</h3>
          </div>
          <TaskMiniList tasks={sections.done.slice(0, 6)} empty="No dated completions in the docs." />
        </section>
      </div>

      {sections.hasDue && (
        <section className="card">
          <div className="card-head">
            <CalendarClock size={15} color="var(--danger-ink)" />
            <h3>Overdue</h3>
            <span className="sub">open tasks past a documented due date</span>
          </div>
          <TaskMiniList tasks={sections.overdue} empty="No overdue tasks." />
        </section>
      )}
      {!sections.hasDue && <p className="muted tiny" style={{ margin: '-6px 0 0' }}>No task documents a due date, so no “Overdue” list is shown.</p>}

      {toolbar}
      <div className="card flush">
        <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--border)' }} className="small muted">
          {filtered.length.toLocaleString()} matching task{filtered.length === 1 ? '' : 's'}
        </div>
        <TaskTable tasks={filtered} />
      </div>
    </div>
  );
}
