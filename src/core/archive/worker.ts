/// <reference lib="webworker" />
import {
  detectFormat,
  inspectZip,
  parseTar,
  extractGzip,
  extractArchiveEntries,
  createZip,
  getCapability,
  gzipOutputName,
} from './engine';
import { ArchiveError, type ArchiveEntry } from './safety';

// ── Protocol ─────────────────────────────────────────────

export type WorkerRequest =
  | { type: 'inspect'; taskId: string; bytes: ArrayBuffer; name: string }
  | { type: 'extract'; taskId: string; bytes: ArrayBuffer; name: string; wanted: string[] }
  | { type: 'compress'; taskId: string; files: { path: string; data: ArrayBuffer }[]; level: number }
  | { type: 'hash'; taskId: string; data: ArrayBuffer }
  | { type: 'cancel'; taskId: string };

export type WorkerResponse =
  | { type: 'progress'; taskId: string; progress: number; label?: string }
  | { type: 'done'; taskId: string; result: unknown }
  | { type: 'failed'; taskId: string; code: string; message: string }
  | { type: 'cancelled'; taskId: string };

// ── State ────────────────────────────────────────────────

const cancelledTasks = new Set<string>();

function post(msg: WorkerResponse, transfer?: Transferable[]) {
  (self as unknown as Worker).postMessage(msg, transfer ?? []);
}

function isCancelled(taskId: string): boolean {
  return cancelledTasks.has(taskId);
}

function toOwnedArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.slice().buffer as ArrayBuffer;
}

// ── Message Handler ──────────────────────────────────────

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data;

  if (msg.type === 'cancel') {
    cancelledTasks.add(msg.taskId);
    post({ type: 'cancelled', taskId: msg.taskId });
    return;
  }

  if (isCancelled(msg.taskId)) {
    cancelledTasks.delete(msg.taskId);
    post({ type: 'cancelled', taskId: msg.taskId });
    return;
  }

  try {
    switch (msg.type) {
      case 'inspect':
        handleInspect(msg.taskId, msg.bytes, msg.name);
        break;
      case 'extract':
        handleExtract(msg.taskId, msg.bytes, msg.name, msg.wanted);
        break;
      case 'compress':
        handleCompress(msg.taskId, msg.files, msg.level);
        break;
      case 'hash':
        await handleHash(msg.taskId, msg.data);
        break;
    }
  } catch (err) {
    if (isCancelled(msg.taskId)) {
      post({ type: 'cancelled', taskId: msg.taskId });
    } else if (err instanceof ArchiveError) {
      post({
        type: 'failed',
        taskId: msg.taskId,
        code: err.code,
        message: err.message,
      });
    } else {
      post({
        type: 'failed',
        taskId: msg.taskId,
        code: err instanceof Error ? err.name : 'UNKNOWN',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  } finally {
    cancelledTasks.delete(msg.taskId);
  }
};

// ── Inspect ──────────────────────────────────────────────

function handleInspect(taskId: string, buffer: ArrayBuffer, name: string) {
  const bytes = new Uint8Array(buffer);
  const format = detectFormat(bytes, name);
  const capability = getCapability(format);

  post({ type: 'progress', taskId, progress: -1, label: 'Reading archive…' });

  if (capability === 'identify' || capability === 'none') {
    post({ type: 'done', taskId, result: { format, capability, entries: [] } });
    return;
  }

  if (isCancelled(taskId)) {
    post({ type: 'cancelled', taskId });
    return;
  }

  let entries: ArchiveEntry[] = [];
  if (format === 'zip') {
    entries = inspectZip(bytes);
  } else if (format === 'tar') {
    entries = parseTar(bytes).entries;
  } else if (format === 'tar.gz' || format === 'tgz') {
    const decompressed = extractGzip(bytes);
    entries = parseTar(decompressed).entries;
  } else if (format === 'gzip') {
    const decompressed = extractGzip(bytes);
    const outName = gzipOutputName(name);
    entries = [{
      path: outName,
      rawPath: outName,
      size: decompressed.length,
      isDirectory: false,
      safe: true,
    }];
  }

  if (isCancelled(taskId)) {
    post({ type: 'cancelled', taskId });
    return;
  }

  post({ type: 'progress', taskId, progress: 1 });
  post({ type: 'done', taskId, result: { format, capability, entries } });
}

// ── Extract ──────────────────────────────────────────────

function handleExtract(taskId: string, buffer: ArrayBuffer, name: string, wanted: string[]) {
  const bytes = new Uint8Array(buffer);
  const format = detectFormat(bytes, name);
  const wantedSet = new Set(wanted);

  post({ type: 'progress', taskId, progress: -1, label: 'Extracting…' });

  if (isCancelled(taskId)) {
    post({ type: 'cancelled', taskId });
    return;
  }

  const fileMap = extractArchiveEntries(bytes, format, name, wantedSet);
  const files: { path: string; data: ArrayBuffer }[] = [];
  const transferList: ArrayBuffer[] = [];

  for (const [path, data] of fileMap.entries()) {
    if (isCancelled(taskId)) {
      post({ type: 'cancelled', taskId });
      return;
    }
    const owned = toOwnedArrayBuffer(data);
    files.push({ path, data: owned });
    transferList.push(owned);
  }

  post({ type: 'progress', taskId, progress: 1 });
  post({ type: 'done', taskId, result: { files } }, transferList);
}

// ── Compress ─────────────────────────────────────────────

function handleCompress(
  taskId: string,
  files: { path: string; data: ArrayBuffer }[],
  level: number,
) {
  if (isCancelled(taskId)) {
    post({ type: 'cancelled', taskId });
    return;
  }

  const prepared: { path: string; data: Uint8Array }[] = [];
  let doneFiles = 0;

  for (const f of files) {
    if (isCancelled(taskId)) {
      post({ type: 'cancelled', taskId });
      return;
    }
    prepared.push({ path: f.path, data: new Uint8Array(f.data) });
    doneFiles++;
    post({ type: 'progress', taskId, progress: doneFiles / Math.max(files.length, 1), label: f.path });
  }

  if (isCancelled(taskId)) {
    post({ type: 'cancelled', taskId });
    return;
  }

  post({ type: 'progress', taskId, progress: -1, label: 'Compressing…' });
  const compressed = createZip(prepared, level as 0 | 6 | 9);

  if (isCancelled(taskId)) {
    post({ type: 'cancelled', taskId });
    return;
  }

  const owned = toOwnedArrayBuffer(compressed);
  post({ type: 'progress', taskId, progress: 1 });
  post({ type: 'done', taskId, result: { data: owned } }, [owned]);
}

// ── Hash ─────────────────────────────────────────────────

async function handleHash(taskId: string, buffer: ArrayBuffer) {
  if (!globalThis.crypto?.subtle) {
    post({
      type: 'failed',
      taskId,
      code: 'SECURE_CONTEXT_REQUIRED',
      message: 'Fingerprinting needs HTTPS or localhost. Open R-Files through a secure address and try again.',
    });
    return;
  }
  const hash = await crypto.subtle.digest('SHA-256', buffer);
  if (isCancelled(taskId)) {
    post({ type: 'cancelled', taskId });
    return;
  }
  const hashArray = Array.from(new Uint8Array(hash))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
  post({ type: 'done', taskId, result: hashArray });
}

export {};
