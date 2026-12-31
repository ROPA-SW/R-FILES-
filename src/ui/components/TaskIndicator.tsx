import { useEffect, useState } from 'react';
import { taskManager } from '../../core/tasks/manager';
import type { Task } from '../../core/tasks/types';
import { IconX } from './Icons';

export function TaskIndicator() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [panelOpen, setPanelOpen] = useState(false);

  useEffect(() => {
    return taskManager.subscribe(setTasks);
  }, []);

  const active = tasks.filter(t => t.state === 'running' || t.state === 'queued');
  if (active.length === 0) return null;

  const current = active.find(t => t.state === 'running') ?? active[0];

  return (
    <>
      <button className="task-indicator" onClick={() => setPanelOpen(true)}>
        <span className="task-spinner" />
        <span className="task-label">{current.label}</span>
        {current.progress >= 0 && (
          <span className="task-progress-mini">
            <span style={{ width: `${current.progress * 100}%` }} />
          </span>
        )}
        <span className="task-count">{active.length}</span>
      </button>
      {panelOpen && <TaskPanel tasks={tasks} onClose={() => setPanelOpen(false)} />}
    </>
  );
}

function TaskPanel({ tasks, onClose }: { tasks: Task[]; onClose: () => void }) {
  const active = tasks.filter(t => t.state === 'running' || t.state === 'queued');
  const recent = tasks.filter(t => ['done', 'failed', 'cancelled', 'interrupted'].includes(t.state)).slice(0, 10);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal task-panel" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Tasks</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><IconX size={18} /></button>
        </div>
        <div className="task-panel-body">
          {active.length > 0 && (
            <section>
              <h4>Active</h4>
              {active.map(t => (
                <TaskItem key={t.id} task={t} />
              ))}
            </section>
          )}
          {recent.length > 0 && (
            <section>
              <h4>Recent</h4>
              {recent.map(t => (
                <TaskItem key={t.id} task={t} />
              ))}
            </section>
          )}
          {active.length === 0 && recent.length === 0 && (
            <p className="text-secondary">No tasks</p>
          )}
        </div>
      </div>
    </div>
  );
}

function TaskItem({ task }: { task: Task }) {
  const duration = task.startedAt && task.finishedAt
    ? `${((task.finishedAt - task.startedAt) / 1000).toFixed(1)}s`
    : task.startedAt
      ? `${((Date.now() - task.startedAt) / 1000).toFixed(1)}s`
      : '';

  return (
    <div className={`task-item state-${task.state}`}>
      <div className="task-item-header">
        <span className="task-item-label">{task.label}</span>
        <span className={`task-state-badge state-${task.state}`}>{task.state}</span>
      </div>
      {task.state === 'running' && task.progress >= 0 && (
        <div className="task-progress-bar">
          <span style={{ width: `${task.progress * 100}%` }} />
        </div>
      )}
      <div className="task-item-meta">
        {duration && <span>{duration}</span>}
        {task.resultSummary && <span className="task-result">{task.resultSummary}</span>}
        {task.errorMessage && <span className="task-error">{task.errorMessage}</span>}
      </div>
      {(task.state === 'queued' || (task.state === 'running' && task.cancellable)) && (
        <button
          className="btn btn-sm btn-secondary"
          onClick={() => taskManager.cancelTask(task.id)}
        >
          Cancel
        </button>
      )}
      {task.state === 'running' && !task.cancellable && (
        <button className="btn btn-sm btn-secondary" disabled>
          Finishing current step
        </button>
      )}
      {task.state === 'running' && task.progress < 0 && (
        <span className="task-indeterminate">Progress unavailable for this operation</span>
      )}
    </div>
  );
}
