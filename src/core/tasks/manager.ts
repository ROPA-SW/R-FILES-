import { db } from '../store/db';
import type { Task } from './types';
import { taskReducer, recoverTasksOnLoad } from './types';

// ── Task Store Abstraction ───────────────────────────────

export interface TaskStore {
  getAll(): Promise<Task[]>;
  get(id: string): Promise<Task | undefined>;
  add(task: Task): Promise<void>;
  put(task: Task): Promise<void>;
  update(id: string, changes: Partial<Task>): Promise<void>;
}

const dexieTaskStore: TaskStore = {
  getAll: () => db.tasks.toArray(),
  get: (id) => db.tasks.get(id),
  add: async (task) => { await db.tasks.add(task); },
  put: async (task) => { await db.tasks.put(task); },
  update: async (id, changes) => { await db.tasks.update(id, changes); },
};

// ── Task Manager ─────────────────────────────────────────

type TaskListener = (tasks: Task[]) => void;

interface QueuedEntry {
  taskId: string;
  onStart: () => void;
  onCancel: () => void;
}

export interface TaskRunHelpers {
  progress: (p: number) => Promise<void>;
  setCancellable: (c: boolean) => Promise<void>;
  signal: AbortSignal;
  isCancelled: () => boolean;
}

const TERMINAL_STATES = new Set<Task['state']>(['done', 'failed', 'cancelled', 'interrupted']);
const MAX_SETTLED_CACHE = 2000;
const PROGRESS_THROTTLE_MS = 100;
const PROGRESS_MIN_DELTA = 0.05;

export class TaskManager {
  private workers = new Map<string, Worker>();
  private cancelCallbacks = new Map<string, () => void>();
  private abortControllers = new Map<string, AbortController>();
  private settledTaskIds = new Set<string>();
  private lastProgressMeta = new Map<string, { at: number; value: number }>();
  private listeners = new Set<TaskListener>();
  private queue: QueuedEntry[] = [];
  private activeTaskIds = new Set<string>();
  private maxConcurrency: number;
  private store: TaskStore;
  private processing = false;
  private pumpPending = false;

  constructor(options?: { store?: TaskStore; maxConcurrency?: number }) {
    this.store = options?.store ?? dexieTaskStore;
    this.maxConcurrency = Math.max(1, options?.maxConcurrency ?? 1);
  }

  setMaxConcurrency(limit: number) {
    this.maxConcurrency = Math.max(1, Math.floor(limit));
    void this.processQueue();
  }

  async init() {
    const all = await this.store.getAll();
    const recovered = recoverTasksOnLoad(all);
    for (const t of recovered) {
      const original = all.find(a => a.id === t.id);
      if (original && t.state !== original.state) {
        await this.store.put(t);
      }
      if (TERMINAL_STATES.has(t.state)) {
        this.settledTaskIds.add(t.id);
      }
    }
    await this.notify();
  }

  subscribe(listener: TaskListener): () => void {
    this.listeners.add(listener);
    this.getAll().then(tasks => {
      if (this.listeners.has(listener)) listener(tasks);
    }).catch(() => {});
    return () => { this.listeners.delete(listener); };
  }

  private async notify() {
    if (this.listeners.size === 0) return;
    const tasks = await this.getAll();
    for (const l of this.listeners) l(tasks);
  }

  async getAll(): Promise<Task[]> {
    const all = await this.store.getAll();
    return all.sort((a, b) => b.createdAt - a.createdAt);
  }

  async getActive(): Promise<Task[]> {
    const all = await this.getAll();
    return all.filter(t => t.state === 'running' || t.state === 'queued');
  }

  private makeTask(kind: Task['kind'], label: string, runner?: 'worker' | 'main'): Task {
    return {
      id: crypto.randomUUID(),
      kind,
      label,
      state: 'queued',
      progress: 0,
      cancellable: true,
      createdAt: Date.now(),
      runner,
    };
  }

  /**
   * Enqueues a task and executes `fn` only after the queue transitions the task
   * to `'running'` within the configured concurrency limit.
   * Ensures every task reaches a terminal state and releases its slot exactly once.
   */
  async runTask<T>(
    spec: { kind: Task['kind']; label: string; runner?: 'worker' | 'main' },
    fn: (task: Task, helpers: TaskRunHelpers) => Promise<{ summary?: string; result?: T }>,
  ): Promise<{ task: Task; result?: T }> {
    const task = this.makeTask(spec.kind, spec.label, spec.runner);
    const controller = new AbortController();
    this.abortControllers.set(task.id, controller);
    await this.store.add(task);

    // Wait until the queue dispatches this task (or cancels it before start)
    await new Promise<void>((resolve, reject) => {
      this.queue.push({
        taskId: task.id,
        onStart: () => resolve(),
        onCancel: () => reject(new Error('CANCELLED')),
      });
      void this.notify();
      void this.processQueue();
    });

    const runningTask = (await this.store.get(task.id)) ?? { ...task, state: 'running' as const };
    if (controller.signal.aborted || this.settledTaskIds.has(task.id)) {
      await this.taskCancelled(task.id);
      throw new Error('CANCELLED');
    }

    try {
      const outcome = await fn(runningTask, {
        progress: (p) => this.taskProgress(task.id, p),
        setCancellable: (c) => this.setCancellable(task.id, c),
        signal: controller.signal,
        isCancelled: () => controller.signal.aborted || this.settledTaskIds.has(task.id),
      });
      if (controller.signal.aborted || this.settledTaskIds.has(task.id)) {
        await this.taskCancelled(task.id);
        throw new Error('CANCELLED');
      }
      await this.taskDone(task.id, outcome.summary);
      const updated = (await this.store.get(task.id)) ?? runningTask;
      return { task: updated, result: outcome.result };
    } catch (e) {
      const isCancel =
        controller.signal.aborted ||
        (e instanceof Error && (e.message === 'CANCELLED' || e.name === 'AbortError'));
      if (isCancel) {
        await this.taskCancelled(task.id);
        throw new Error('CANCELLED');
      }
      await this.taskFailed(
        task.id,
        e instanceof Error ? e.name : 'UNKNOWN',
        e instanceof Error ? e.message : String(e),
      );
      throw e;
    }
  }

  private async processQueue(): Promise<void> {
    if (this.processing) {
      // Ensure a follow-up drain happens when the current pump completes
      this.pumpPending = true;
      return;
    }
    this.processing = true;
    try {
      do {
        this.pumpPending = false;
        while (this.activeTaskIds.size < this.maxConcurrency && this.queue.length > 0) {
          const entry = this.queue.shift()!;
          if (this.settledTaskIds.has(entry.taskId)) {
            entry.onCancel();
            continue;
          }
          const task = await this.store.get(entry.taskId);
          if (!task || task.state !== 'queued') {
            if (task?.state === 'cancelled') entry.onCancel();
            continue;
          }
          // Check if cancelled during async store lookup
          if (this.abortControllers.get(entry.taskId)?.signal.aborted) {
            await this.settleTask(entry.taskId, { type: 'CANCEL', at: Date.now() });
            entry.onCancel();
            continue;
          }
          this.activeTaskIds.add(entry.taskId);
          const updated = taskReducer(task, { type: 'START', at: Date.now() });
          await this.store.put(updated);
          await this.notify();
          entry.onStart();
        }
      } while (this.pumpPending);
    } finally {
      this.processing = false;
    }
  }

  private markSettled(taskId: string) {
    if (this.settledTaskIds.size >= MAX_SETTLED_CACHE && !this.settledTaskIds.has(taskId)) {
      const oldest = this.settledTaskIds.values().next().value;
      if (oldest !== undefined) this.settledTaskIds.delete(oldest);
    }
    this.settledTaskIds.add(taskId);
  }

  private cleanupTaskResources(taskId: string) {
    this.activeTaskIds.delete(taskId);
    this.abortControllers.delete(taskId);
    this.cancelCallbacks.delete(taskId);
    this.workers.delete(taskId);
    this.lastProgressMeta.delete(taskId);
  }

  private async settleTask(
    taskId: string,
    event:
      | { type: 'DONE'; at: number; summary?: string }
      | { type: 'FAIL'; at: number; code: string; message: string }
      | { type: 'CANCEL'; at: number },
  ): Promise<void> {
    if (this.settledTaskIds.has(taskId)) {
      return;
    }
    this.markSettled(taskId);

    try {
      const task = await this.store.get(taskId);
      if (task && !TERMINAL_STATES.has(task.state)) {
        const updated = taskReducer(task, event);
        if (updated !== task) {
          await this.store.put(updated);
        }
      }
    } finally {
      this.cleanupTaskResources(taskId);
      void this.notify().catch(() => {});
      void this.processQueue().catch(() => {});
    }
  }

  async taskDone(taskId: string, summary?: string) {
    await this.settleTask(taskId, { type: 'DONE', at: Date.now(), summary });
  }

  async taskFailed(taskId: string, code: string, message: string) {
    await this.settleTask(taskId, { type: 'FAIL', at: Date.now(), code, message });
  }

  async taskCancelled(taskId: string) {
    await this.settleTask(taskId, { type: 'CANCEL', at: Date.now() });
  }

  async taskProgress(taskId: string, progress: number) {
    if (this.settledTaskIds.has(taskId)) return;
    const now = Date.now();
    const prev = this.lastProgressMeta.get(taskId);
    const isMilestone = progress < 0 || progress >= 1 || progress === 0;
    if (
      prev &&
      !isMilestone &&
      now - prev.at < PROGRESS_THROTTLE_MS &&
      Math.abs(progress - prev.value) < PROGRESS_MIN_DELTA
    ) {
      return;
    }
    this.lastProgressMeta.set(taskId, { at: now, value: progress });
    const task = await this.store.get(taskId);
    if (!task || task.state !== 'running') return;
    const updated = taskReducer(task, { type: 'PROGRESS', progress });
    if (updated !== task) {
      await this.store.put(updated);
      await this.notify();
    }
  }

  async setCancellable(taskId: string, cancellable: boolean) {
    if (this.settledTaskIds.has(taskId)) return;
    await this.store.update(taskId, { cancellable });
    await this.notify();
  }

  async setRunner(taskId: string, runner: 'worker' | 'main') {
    if (this.settledTaskIds.has(taskId)) return;
    await this.store.update(taskId, { runner });
    await this.notify();
  }

  getAbortSignal(taskId: string): AbortSignal | undefined {
    return this.abortControllers.get(taskId)?.signal;
  }

  registerCancelCallback(taskId: string, cb: () => void) {
    if (this.settledTaskIds.has(taskId)) return;
    this.cancelCallbacks.set(taskId, cb);
  }

  async cancelTask(taskId: string) {
    if (this.settledTaskIds.has(taskId)) return;
    const task = await this.store.get(taskId);
    if (!task || TERMINAL_STATES.has(task.state)) return;

    if (task.state === 'queued') {
      const idx = this.queue.findIndex(e => e.taskId === taskId);
      const removed = idx >= 0 ? this.queue.splice(idx, 1)[0] : undefined;
      this.abortControllers.get(taskId)?.abort();
      await this.taskCancelled(taskId);
      removed?.onCancel();
      return;
    }

    if (task.state === 'running' && task.cancellable) {
      this.abortControllers.get(taskId)?.abort();
      const cb = this.cancelCallbacks.get(taskId);
      if (cb) {
        try { cb(); } catch { /* ignore cancel callback errors */ }
      }
      const worker = this.workers.get(taskId);
      if (worker) {
        try { worker.postMessage({ type: 'cancel', taskId }); } catch { /* ignore postMessage errors */ }
      }
    }
  }

  registerWorker(taskId: string, worker: Worker) {
    if (this.settledTaskIds.has(taskId)) return;
    this.workers.set(taskId, worker);
  }

  unregisterWorker(taskId: string) {
    const w = this.workers.get(taskId);
    if (w) {
      try { w.terminate(); } catch { /* ignore terminate errors */ }
    }
    this.workers.delete(taskId);
  }
}

export const taskManager = new TaskManager();

// ── runTask Wrapper ──────────────────────────────────────

export function runTask<T>(
  spec: { kind: Task['kind']; label: string; runner?: 'worker' | 'main' },
  fn: (task: Task, helpers: TaskRunHelpers) => Promise<{ summary?: string; result?: T }>,
): Promise<{ task: Task; result?: T }> {
  return taskManager.runTask(spec, fn);
}

// Re-exports for activity functions (moved to activity/log.ts)
export { getActivity, getUndoableActivity } from '../activity/log';
