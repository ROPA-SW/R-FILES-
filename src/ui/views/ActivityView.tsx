import { useEffect, useState } from 'react';
import { getActivity, executeUndo } from '../../core/activity/log';
import { taskManager } from '../../core/tasks/manager';
import type { ActivityEntry, Task } from '../../core/tasks/types';
import { formatDateTime } from '../../core/utils/format';
import { formatErrorMessage } from '../../core/fs/errors';
import { IconRotateCcw, IconCheck, IconAlertTriangle } from '../components/Icons';

export function ActivityView() {
  const [tab, setTab] = useState<'tasks' | 'history'>('history');
  const [entries, setEntries] = useState<ActivityEntry[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [error, setError] = useState<string | null>(null);

  const loadHistory = async () => {
    try {
      setEntries(await getActivity(100));
    } catch (err) {
      setError(formatErrorMessage(err));
    }
  };

  useEffect(() => {
    void loadHistory();
    taskManager.getAll().then(setTasks).catch((err) => {
      setError(formatErrorMessage(err));
    });
    const unsub = taskManager.subscribe((nextTasks) => setTasks(nextTasks));
    const onRefresh = () => { void loadHistory(); };
    window.addEventListener('rfiles:refresh', onRefresh);
    return () => {
      unsub();
      window.removeEventListener('rfiles:refresh', onRefresh);
    };
  }, []);

  const handleUndo = async (entry: ActivityEntry) => {
    setError(null);
    try {
      const result = await executeUndo(entry);
      if (!result.success) {
        setError(result.message);
      }
      await loadHistory();
      window.dispatchEvent(new CustomEvent('rfiles:refresh'));
    } catch (err) {
      setError(formatErrorMessage(err));
    }
  };

  const activeCount = tasks.filter(t => t.state === 'queued' || t.state === 'running').length;

  return (
    <div className="hub-view">
      <div className="hub-header">
        <h1>Activity</h1>
        <p>Background tasks, operation history, and undo recovery in one place.</p>
      </div>

      <div className="segmented-tabs" role="tablist">
        <button
          role="tab"
          aria-selected={tab === 'history'}
          className={`segmented-tab ${tab === 'history' ? 'active' : ''}`}
          onClick={() => setTab('history')}
        >
          History ({entries.length})
        </button>
        <button
          role="tab"
          aria-selected={tab === 'tasks'}
          className={`segmented-tab ${tab === 'tasks' ? 'active' : ''}`}
          onClick={() => setTab('tasks')}
        >
          Tasks {activeCount > 0 ? `(${activeCount} active)` : `(${tasks.length})`}
        </button>
      </div>

      {error && (
        <div className="alert alert-error" style={{ marginBottom: 14 }}>
          <IconAlertTriangle size={16} /> {error}
        </div>
      )}

      {tab === 'history' && (
        entries.length === 0 ? (
          <div className="vault-card" style={{ textAlign: 'center' }}>
            <IconCheck size={28} />
            <h3>No recent activity</h3>
            <p className="muted">File operations and undoable actions will appear here.</p>
          </div>
        ) : (
          <div className="vault-list">
            {entries.map(entry => (
              <div key={entry.id} className="vault-item">
                <div className="vault-item-main">
                  <div style={{ minWidth: 0 }}>
                    <div className="vault-item-name">{entry.label}</div>
                    <div className="vault-item-meta">
                      {entry.action} · {formatDateTime(entry.at)}{entry.undoneAt ? ' · Undone' : ''}
                    </div>
                  </div>
                </div>
                {entry.undo && entry.action !== 'undo' && !entry.undoneAt && (
                  <button className="btn btn-sm" onClick={() => void handleUndo(entry)}>
                    <IconRotateCcw size={14} /> Undo
                  </button>
                )}
              </div>
            ))}
          </div>
        )
      )}

      {tab === 'tasks' && (
        tasks.length === 0 ? (
          <div className="vault-card" style={{ textAlign: 'center' }}>
            <IconCheck size={28} />
            <h3>No background tasks</h3>
            <p className="muted">Imports, archive extractions, compressions, and bulk operations run here.</p>
          </div>
        ) : (
          <div className="vault-list">
            {tasks.map(task => (
              <div key={task.id} className="vault-item">
                <div className="vault-item-main">
                  <div style={{ minWidth: 0 }}>
                    <div className="vault-item-name">{task.label}</div>
                    <div className="vault-item-meta">
                      {task.state} · {task.runner ?? 'main'}
                      {task.errorMessage ? ` · ${task.errorMessage}` : ''}
                      {task.resultSummary ? ` · ${task.resultSummary}` : ''}
                    </div>
                  </div>
                </div>
                {(task.state === 'queued' || task.state === 'running') && task.cancellable && (
                  <button className="btn btn-sm" onClick={() => void taskManager.cancelTask(task.id)}>
                    Cancel
                  </button>
                )}
              </div>
            ))}
          </div>
        )
      )}
    </div>
  );
}
