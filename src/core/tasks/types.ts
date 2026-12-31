// Stage 4 — Task model and activity history

// ── Task Model ───────────────────────────────────────────

export type TaskKind = 'extract' | 'compress' | 'hash' | 'import' | 'bulk';
export type TaskState = 'queued' | 'running' | 'done' | 'failed' | 'cancelled' | 'interrupted';

export interface Task {
  id: string;
  kind: TaskKind;
  label: string;
  state: TaskState;
  progress: number; // 0 to 1, -1 indeterminate
  cancellable: boolean;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
  errorCode?: string;
  errorMessage?: string;
  resultSummary?: string;
  runner?: 'worker' | 'main';
}

// Pure reducer — only legal transitions allowed
export type TaskEvent =
  | { type: 'START'; at: number }
  | { type: 'PROGRESS'; progress: number }
  | { type: 'DONE'; at: number; summary?: string }
  | { type: 'FAIL'; at: number; code: string; message: string }
  | { type: 'CANCEL'; at: number }
  | { type: 'INTERRUPT' }
  | { type: 'CANCEL_QUEUED' };

export function taskReducer(task: Task, event: TaskEvent): Task {
  switch (event.type) {
    case 'START':
      if (task.state !== 'queued') return task; // illegal: can only start from queued
      return { ...task, state: 'running', startedAt: event.at, progress: 0 };
    case 'PROGRESS':
      if (task.state !== 'running') return task; // illegal: can only progress when running
      if (event.progress < 0) return { ...task, progress: -1 };
      return { ...task, progress: Math.max(0, Math.min(1, event.progress)) };
    case 'DONE':
      if (task.state !== 'running') return task; // illegal: can only finish from running
      return { ...task, state: 'done', finishedAt: event.at, progress: 1, resultSummary: event.summary };
    case 'FAIL':
      if (task.state !== 'running' && task.state !== 'queued') return task; // illegal
      return { ...task, state: 'failed', finishedAt: event.at, errorCode: event.code, errorMessage: event.message };
    case 'CANCEL':
      if (task.state !== 'running' && task.state !== 'queued') return task; // illegal
      return { ...task, state: 'cancelled', finishedAt: event.at };
    case 'INTERRUPT':
      if (task.state !== 'running') return task; // only running tasks become interrupted on load
      return { ...task, state: 'interrupted', finishedAt: Date.now() };
    case 'CANCEL_QUEUED':
      if (task.state !== 'queued') return task; // only queued tasks cancelled on load
      return { ...task, state: 'cancelled', finishedAt: Date.now() };
    default:
      return task;
  }
}

// On app load: running → interrupted, queued → cancelled
export function recoverTasksOnLoad(tasks: Task[]): Task[] {
  return tasks.map(t => {
    if (t.state === 'running') return taskReducer(t, { type: 'INTERRUPT' });
    if (t.state === 'queued') return taskReducer(t, { type: 'CANCEL_QUEUED' });
    return t;
  });
}

// ── Activity History + Undo ──────────────────────────────

export interface ActivityEntry {
  id: string;
  at: number;
  action: 'create' | 'rename' | 'copy' | 'move' | 'trash' | 'restore'
    | 'permanent-delete' | 'favorite' | 'extract' | 'compress' | 'import' | 'undo';
  nodeIds: string[];
  label: string;
  undo?: UndoPayload;
  undoneAt?: number;
}

export type UndoPayload =
  | { type: 'rename'; id: string; from: string; to: string }
  | { type: 'batch-rename'; changes: { id: string; from: string; to: string }[] }
  | { type: 'move'; moves: { id: string; fromParentId: string | null; fromName?: string }[] }
  | { type: 'trash'; ids: string[] }
  | { type: 'restore'; ids: string[] }
  | { type: 'favorite'; changes: { id: string; was: boolean }[] }
  | { type: 'create'; ids: string[] };

export const ACTIVITY_LIMIT = 500;

// Pure function: generate undo payload from action context
export function makeUndoPayload(
  action: ActivityEntry['action'],
  context: {
    nodeIds: string[];
    previousName?: string;
    newName?: string;
    moves?: { id: string; fromParentId: string | null; fromName?: string }[];
    favoriteChanges?: { id: string; was: boolean }[];
  },
): UndoPayload | undefined {
  switch (action) {
    case 'rename':
      if (context.nodeIds[0] && context.previousName && context.newName) {
        return { type: 'rename', id: context.nodeIds[0], from: context.newName, to: context.previousName };
      }
      return undefined;
    case 'move':
      if (context.moves && context.moves.length > 0) {
        return { type: 'move', moves: context.moves };
      }
      return undefined;
    case 'trash':
      return { type: 'trash', ids: context.nodeIds };
    case 'restore':
      return { type: 'restore', ids: context.nodeIds };
    case 'favorite':
      if (context.favoriteChanges && context.favoriteChanges.length > 0) {
        return { type: 'favorite', changes: context.favoriteChanges };
      }
      return undefined;
    case 'create':
    case 'copy':
    case 'extract':
    case 'compress':
    case 'import':
      return { type: 'create', ids: context.nodeIds }; // undo = trash what was created
    case 'permanent-delete':
    case 'undo':
      return undefined; // not undoable
    default:
      return undefined;
  }
}

// Prune activity to latest N entries (pure)
export function pruneActivity(entries: ActivityEntry[], limit = ACTIVITY_LIMIT): ActivityEntry[] {
  if (entries.length <= limit) return entries;
  return [...entries]
    .sort((a, b) => b.at - a.at)
    .slice(0, limit);
}
