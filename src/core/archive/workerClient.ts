// Worker client — single worker, pending map, progress + cancellation + clean crash recovery

interface PendingEntry {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  onProgress?: (progress: number, label?: string) => void;
}

let worker: Worker | null = null;
const pending = new Map<string, PendingEntry>();

function resetWorker(errMessage: string) {
  if (worker) {
    try {
      worker.terminate();
    } catch {
      // Ignore terminate errors
    }
    worker = null;
  }
  for (const entry of pending.values()) {
    entry.reject(new Error(errMessage));
  }
  pending.clear();
}

function getWorker(): Worker {
  if (worker) return worker;
  if (typeof Worker === 'undefined') {
    throw new Error('Web Workers are not available in this environment');
  }
  worker = new Worker(new URL('../archive/worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (event: MessageEvent) => {
    const msg = event.data as {
      type: 'done' | 'failed' | 'progress' | 'cancelled';
      taskId: string;
      result?: unknown;
      code?: string;
      message?: string;
      progress?: number;
      label?: string;
    };
    const entry = pending.get(msg.taskId);
    if (!entry) return;
    if (msg.type === 'done') {
      pending.delete(msg.taskId);
      entry.resolve(msg.result);
    } else if (msg.type === 'failed') {
      pending.delete(msg.taskId);
      entry.reject(new Error(msg.message || msg.code || 'Worker failed'));
    } else if (msg.type === 'progress') {
      if (entry.onProgress && typeof msg.progress === 'number') {
        entry.onProgress(msg.progress, msg.label);
      }
    } else if (msg.type === 'cancelled') {
      pending.delete(msg.taskId);
      entry.reject(new Error('CANCELLED'));
    }
  };
  worker.onerror = () => {
    resetWorker('Worker crashed');
  };
  return worker;
}

function sendTask<T>(
  taskId: string,
  payload: Record<string, unknown>,
  transfer: Transferable[],
  options?: {
    signal?: AbortSignal;
    onProgress?: (progress: number, label?: string) => void;
    timeoutMs?: number;
  },
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (options?.signal?.aborted) {
      reject(new Error('CANCELLED'));
      return;
    }

    const onAbort = () => {
      cancelWorkerTask(taskId);
    };

    const timeoutMs = options?.timeoutMs ?? 120_000;
    const timer = timeoutMs > 0
      ? setTimeout(() => {
          cleanup();
          pending.delete(taskId);
          resetWorker('Worker timed out');
          reject(new Error('Worker timed out'));
        }, timeoutMs)
      : null;

    const cleanup = () => {
      if (timer !== null) clearTimeout(timer);
      if (options?.signal) {
        options.signal.removeEventListener('abort', onAbort);
      }
    };

    pending.set(taskId, {
      resolve: (value) => {
        cleanup();
        resolve(value as T);
      },
      reject: (err) => {
        cleanup();
        reject(err);
      },
      onProgress: options?.onProgress,
    });

    if (options?.signal) {
      options.signal.addEventListener('abort', onAbort, { once: true });
    }

    try {
      getWorker().postMessage(payload, transfer);
    } catch (e) {
      cleanup();
      pending.delete(taskId);
      reject(e instanceof Error ? e : new Error(String(e)));
    }
  });
}

export function cancelWorkerTask(taskId: string): void {
  const entry = pending.get(taskId);
  if (!entry) return;
  if (worker) {
    try {
      worker.postMessage({ type: 'cancel', taskId });
    } catch {
      // Fall through to reject pending entry
    }
  }
  pending.delete(taskId);
  entry.reject(new Error('CANCELLED'));
}

export function workerHash(
  taskId: string,
  bytes: ArrayBuffer,
  options?: { signal?: AbortSignal; onProgress?: (progress: number, label?: string) => void },
): Promise<string> {
  const copy = bytes.slice(0);
  return sendTask<string>(taskId, { type: 'hash', taskId, data: copy }, [copy], options);
}

export function workerInspect(
  taskId: string,
  bytes: ArrayBuffer,
  name: string,
  options?: { signal?: AbortSignal; onProgress?: (progress: number, label?: string) => void },
): Promise<{ format: string; capability: string; entries: import('./safety').ArchiveEntry[] }> {
  const copy = bytes.slice(0);
  return sendTask(taskId, { type: 'inspect', taskId, bytes: copy, name }, [copy], options);
}

export function workerExtract(
  taskId: string,
  bytes: ArrayBuffer,
  name: string,
  wanted: string[],
  options?: { signal?: AbortSignal; onProgress?: (progress: number, label?: string) => void },
): Promise<{ files: { path: string; data: ArrayBuffer }[] }> {
  const copy = bytes.slice(0);
  return sendTask(taskId, { type: 'extract', taskId, bytes: copy, name, wanted }, [copy], options);
}

export function workerCompress(
  taskId: string,
  files: { path: string; data: Uint8Array }[],
  level: 0 | 6 | 9,
  options?: { signal?: AbortSignal; onProgress?: (progress: number, label?: string) => void },
): Promise<{ data: ArrayBuffer }> {
  const prepared: { path: string; data: ArrayBuffer }[] = [];
  const transfer: ArrayBuffer[] = [];
  for (const f of files) {
    const owned = f.data.slice().buffer as ArrayBuffer;
    prepared.push({ path: f.path, data: owned });
    transfer.push(owned);
  }
  return sendTask(taskId, { type: 'compress', taskId, files: prepared, level }, transfer, options);
}

export function isWorkerAvailable(): boolean {
  try {
    getWorker();
    return true;
  } catch {
    return false;
  }
}
