import { Info } from 'lucide-react';
import { useStore } from '../lib/store';
import { KanbanBoard } from '../components/Kanban';
import { useTaskFilters } from '../components/tasks';

export function KanbanPage() {
  const { tasks } = useStore();
  const { filtered, toolbar } = useTaskFilters(tasks, { withProject: true, withStatus: false });
  return (
    <div className="page" style={{ maxWidth: 'none' }}>
      <div className="page-head">
        <div>
          <h2>Kanban board</h2>
          <p>Statuses start from the documentation. Drag a card to change it — the change is stored in the dashboard and never written to your files unless you choose to from the task panel.</p>
        </div>
      </div>
      {toolbar}
      <div className="notice small">
        <Info size={15} />
        <div>
          Backlog = documented as backlog / not built / open follow-ups · To do = next steps, remaining, unchecked boxes · In progress · Blocked = blocked or waiting on others · Done.
        </div>
      </div>
      <KanbanBoard tasks={filtered} />
    </div>
  );
}
