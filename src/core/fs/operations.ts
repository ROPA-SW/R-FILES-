import { adapter } from './adapter';
import type { Node, SavedView } from '../../types';
import { runTask, taskManager } from '../tasks/manager';
import { logActivity, showUndoToast } from '../activity/log';
import type { ArchiveEntry } from '../archive/safety';
import { ArchiveError } from '../archive/safety';
import {
  RecoveryError,
  formatErrorMessage,
  type RollbackFailure,
  type MultiItemResult,
} from './errors';
import {
  createWithConflictResolution,
  renameWithConflictResolution,
  copyWithConflictResolution,
  moveWithConflictResolution,
  importFiles,
} from './operations-base';
import {
  detectFormat,
  extractArchiveEntries,
  createZip,
  type ArchiveLimits,
} from '../archive/engine';
import { sha256Hex } from './integrity';
import { findDuplicates } from './duplicates';

const BULK_TASK_THRESHOLD = 20;
const WORKER_THRESHOLD = 1024 * 1024; // 1 MB

function notifyRefresh() {
  if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
    window.dispatchEvent(new CustomEvent('rfiles:refresh'));
  }
}

/**
 * Strictly rolls back created node IDs in reverse order.
 * Never swallows rollback errors: returns a list of any failed steps so the caller
 * can throw a RecoveryError preserving the original error and unrecovered IDs.
 */
async function rollbackCreated(createdIds: string[]): Promise<RollbackFailure[]> {
  const failedSteps: RollbackFailure[] = [];
  for (let i = createdIds.length - 1; i >= 0; i--) {
    const id = createdIds[i];
    try {
      await adapter.permanentlyDelete(id);
    } catch (rbErr) {
      failedSteps.push({
        id,
        step: 'delete-created',
        error: formatErrorMessage(rbErr),
      });
    }
  }
  return failedSteps;
}

function throwWithRollback(
  operation: string,
  originalError: unknown,
  failedSteps: RollbackFailure[],
  completedIds: string[],
): never {
  if (failedSteps.length > 0) {
    throw new RecoveryError(operation, originalError, failedSteps, completedIds);
  }
  throw originalError instanceof Error ? originalError : new Error(formatErrorMessage(originalError));
}

// ── Helper: load node bytes ──────────────────────────────

async function loadNodeBytes(node: Node): Promise<ArrayBuffer> {
  if (!node.contentId) throw new ArchiveError('NO_CONTENT', 'Demo file, no real content');
  const blob = await adapter.getContent(node.contentId);
  if (!blob) throw new ArchiveError('NO_CONTENT', 'Content not found');
  return blob.arrayBuffer();
}

// ── Single Operations ────────────────────────────────────

export async function opCreateFolder(parentId: string | null, name: string): Promise<Node> {
  const { node, resolvedName } = await createWithConflictResolution(parentId, name, 'folder');
  const entry = await logActivity(
    'create', [node.id], `Created folder ${resolvedName}`,
    { type: 'create', ids: [node.id] },
  );
  showUndoToast(entry);
  notifyRefresh();
  return node;
}

export async function opCreateFile(parentId: string | null, name: string, blob?: Blob): Promise<Node> {
  const { node } = await createWithConflictResolution(parentId, name, 'file');
  if (blob) {
    try {
      const contentId = await adapter.saveContent(node.id, blob);
      node.contentId = contentId;
      node.size = blob.size;
    } catch (err) {
      const failedSteps = await rollbackCreated([node.id]);
      throwWithRollback('Create file', err, failedSteps, [node.id]);
    }
  }
  const entry = await logActivity(
    'create', [node.id], `Created file ${node.name}`,
    { type: 'create', ids: [node.id] },
  );
  showUndoToast(entry);
  notifyRefresh();
  return node;
}

export async function opRename(id: string, newName: string): Promise<Node> {
  const before = await adapter.getNode(id);
  if (!before) throw new Error('File not found');
  const { node, resolvedName } = await renameWithConflictResolution(id, newName);
  const entry = await logActivity(
    'rename', [id], `Renamed ${before.name} to ${resolvedName}`,
    { type: 'rename', id, from: resolvedName, to: before.name },
  );
  showUndoToast(entry);
  notifyRefresh();
  return node;
}

export async function opCopy(id: string, targetParentId: string | null): Promise<Node> {
  const src = await adapter.getNode(id);
  if (!src) throw new Error('Source not found');
  const { node, resolvedName } = await copyWithConflictResolution(id, targetParentId);
  const entry = await logActivity(
    'copy', [node.id], `Copied ${src.name} to ${resolvedName}`,
    { type: 'create', ids: [node.id] },
  );
  showUndoToast(entry);
  notifyRefresh();
  return node;
}

export async function opMove(id: string, targetParentId: string | null): Promise<Node> {
  const before = await adapter.getNode(id);
  if (!before) throw new Error('File not found');
  const fromParentId = before.parentId;
  const fromName = before.name;
  const result = await moveWithConflictResolution(id, targetParentId);
  const entry = await logActivity(
    'move', [id], `Moved ${before.name}`,
    { type: 'move', moves: [{ id, fromParentId, fromName }] },
  );
  showUndoToast(entry);
  notifyRefresh();
  return result.node;
}

async function runTrashWithRollback(
  ids: string[],
  progress?: (p: number) => Promise<void>,
  signal?: AbortSignal,
): Promise<string[]> {
  const trashedIds: string[] = [];
  let done = 0;
  try {
    for (const id of ids) {
      if (signal?.aborted) throw new Error('CANCELLED');
      await adapter.trash(id);
      trashedIds.push(id);
      done++;
      if (progress) await progress(done / Math.max(ids.length, 1));
    }
    return trashedIds;
  } catch (err) {
    const failedSteps: RollbackFailure[] = [];
    for (let i = trashedIds.length - 1; i >= 0; i--) {
      const id = trashedIds[i];
      try {
        await adapter.restore(id);
      } catch (rbErr) {
        failedSteps.push({ id, step: 'restore-trashed', error: formatErrorMessage(rbErr) });
      }
    }
    throwWithRollback('Move to trash', err, failedSteps, trashedIds);
  }
}

export async function opTrash(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const trashedIds = await runTrashWithRollback(ids);
  const entry = await logActivity(
    'trash', trashedIds, `Moved ${trashedIds.length} item(s) to trash`,
    { type: 'trash', ids: trashedIds },
  );
  showUndoToast(entry);
  notifyRefresh();
}

export async function opRestore(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const restoredIds: string[] = [];
  try {
    for (const id of ids) {
      await adapter.restore(id);
      restoredIds.push(id);
    }
  } catch (err) {
    const failedSteps: RollbackFailure[] = [];
    for (let i = restoredIds.length - 1; i >= 0; i--) {
      const id = restoredIds[i];
      try {
        await adapter.trash(id);
      } catch (rbErr) {
        failedSteps.push({ id, step: 're-trash-restored', error: formatErrorMessage(rbErr) });
      }
    }
    throwWithRollback('Restore', err, failedSteps, restoredIds);
  }
  const entry = await logActivity(
    'restore', restoredIds, `Restored ${restoredIds.length} item(s)`,
    { type: 'restore', ids: restoredIds },
  );
  showUndoToast(entry);
  notifyRefresh();
}

/**
 * Permanently deletes items. Permanent deletion is NOT undoable and cannot be rolled back.
 * Returns a MultiItemResult describing which deletions succeeded vs failed.
 */
export async function opPermanentDelete(ids: string[]): Promise<MultiItemResult> {
  const nodes = await Promise.all(ids.map(id => adapter.getNode(id)));
  const namesById = new Map<string, string>();
  nodes.forEach((n, idx) => {
    if (n) namesById.set(ids[idx], n.name);
  });

  const succeededIds: string[] = [];
  const failedItems: { id: string; error: string }[] = [];

  for (const id of ids) {
    try {
      await adapter.permanentlyDelete(id);
      succeededIds.push(id);
    } catch (err) {
      failedItems.push({ id, error: formatErrorMessage(err) });
    }
  }

  if (succeededIds.length > 0) {
    const deletedNames = succeededIds.map(id => namesById.get(id) ?? id).join(', ');
    await logActivity('permanent-delete', succeededIds, `Permanently deleted: ${deletedNames}`);
    notifyRefresh();
  }

  if (failedItems.length > 0 && succeededIds.length === 0) {
    throw new Error(`Permanent delete failed: ${failedItems.map(f => f.error).join('; ')}`);
  }

  return { succeededIds, failedItems, rolledBack: false };
}

export async function opToggleFavorite(id: string): Promise<Node> {
  const before = await adapter.getNode(id);
  if (!before) throw new Error('File not found');
  const node = await adapter.toggleFavorite(id);
  const entry = await logActivity(
    'favorite', [id],
    node.favorite ? `Favorited ${node.name}` : `Unfavorited ${node.name}`,
    { type: 'favorite', changes: [{ id, was: before.favorite }] },
  );
  showUndoToast(entry);
  notifyRefresh();
  return node;
}

// ── Bulk Operations ──────────────────────────────────────

export async function opBulkTrash(nodes: Node[]): Promise<void> {
  if (nodes.length === 0) return;
  const ids = nodes.map(n => n.id);
  if (nodes.length >= BULK_TASK_THRESHOLD) {
    await runTask(
      { kind: 'bulk', label: `Trashing ${nodes.length} items` },
      async (_task, { progress, signal }) => {
        await runTrashWithRollback(ids, progress, signal);
        return { summary: `${nodes.length} items trashed` };
      },
    );
  } else {
    await runTrashWithRollback(ids);
  }
  const entry = await logActivity(
    'trash', ids, `Moved ${ids.length} item(s) to trash`,
    { type: 'trash', ids },
  );
  showUndoToast(entry);
  notifyRefresh();
}

async function runBulkFavoriteWithRollback(
  nodes: Node[],
  targetState?: boolean,
  progress?: (p: number) => Promise<void>,
  signal?: AbortSignal,
): Promise<{ id: string; was: boolean }[]> {
  const applied: { id: string; was: boolean; label: string }[] = [];
  let done = 0;
  try {
    for (const node of nodes) {
      if (signal?.aborted) throw new Error('CANCELLED');
      const current = await adapter.getNode(node.id);
      if (!current) throw new Error(`Item "${node.name}" no longer exists`);
      const nextFav = targetState !== undefined ? targetState : !current.favorite;
      await adapter.updateNode(node.id, { favorite: nextFav });
      applied.push({ id: node.id, was: current.favorite, label: current.name });
      done++;
      if (progress) await progress(done / Math.max(nodes.length, 1));
    }
    return applied.map(({ id, was }) => ({ id, was }));
  } catch (err) {
    const failedSteps: RollbackFailure[] = [];
    for (let i = applied.length - 1; i >= 0; i--) {
      const rec = applied[i];
      try {
        await adapter.updateNode(rec.id, { favorite: rec.was });
      } catch (rbErr) {
        failedSteps.push({
          id: rec.id,
          label: rec.label,
          step: 'restore-favorite',
          error: formatErrorMessage(rbErr),
        });
      }
    }
    throwWithRollback('Bulk favorite', err, failedSteps, applied.map(a => a.id));
  }
}

export async function opBulkFavorite(nodes: Node[], targetState?: boolean): Promise<void> {
  if (nodes.length === 0) return;
  let changes: { id: string; was: boolean }[];
  if (nodes.length >= BULK_TASK_THRESHOLD) {
    const outcome = await runTask(
      { kind: 'bulk', label: `Updating favorites for ${nodes.length} items` },
      async (_task, { progress, signal }) => {
        const applied = await runBulkFavoriteWithRollback(nodes, targetState, progress, signal);
        return { summary: `${applied.length} items updated`, result: applied };
      },
    );
    changes = outcome.result ?? [];
  } else {
    changes = await runBulkFavoriteWithRollback(nodes, targetState);
  }
  const entry = await logActivity(
    'favorite', changes.map(c => c.id), `Updated favorite status for ${changes.length} item(s)`,
    { type: 'favorite', changes },
  );
  showUndoToast(entry);
  notifyRefresh();
}

export async function opBulkMove(nodes: Node[], targetParentId: string | null): Promise<void> {
  if (nodes.length === 0) return;
  const executeMoves = async (
    progress?: (p: number) => Promise<void>,
    signal?: AbortSignal,
  ) => {
    const movedRecords: { id: string; fromParentId: string | null; fromName: string; label: string }[] = [];
    let done = 0;
    try {
      for (const node of nodes) {
        if (signal?.aborted) throw new Error('CANCELLED');
        const current = await adapter.getNode(node.id);
        if (!current) throw new Error(`Item "${node.name}" no longer exists`);
        const prevParentId = current.parentId;
        const prevName = current.name;
        await moveWithConflictResolution(node.id, targetParentId);
        movedRecords.push({ id: node.id, fromParentId: prevParentId, fromName: prevName, label: prevName });
        done++;
        if (progress) await progress(done / Math.max(nodes.length, 1));
      }
      return movedRecords.map(({ id, fromParentId, fromName }) => ({ id, fromParentId, fromName }));
    } catch (err) {
      const failedSteps: RollbackFailure[] = [];
      for (let i = movedRecords.length - 1; i >= 0; i--) {
        const rec = movedRecords[i];
        try {
          await adapter.move(rec.id, rec.fromParentId, rec.fromName);
        } catch (rbErr) {
          failedSteps.push({
            id: rec.id,
            label: rec.label,
            step: 'restore-move',
            error: formatErrorMessage(rbErr),
          });
        }
      }
      throwWithRollback('Bulk move', err, failedSteps, movedRecords.map(m => m.id));
    }
  };

  let moves: { id: string; fromParentId: string | null; fromName: string }[];
  if (nodes.length >= BULK_TASK_THRESHOLD) {
    const outcome = await runTask(
      { kind: 'bulk', label: `Moving ${nodes.length} items` },
      async (_task, { progress, signal }) => {
        const moved = await executeMoves(progress, signal);
        return { summary: `${moved.length} items moved`, result: moved };
      },
    );
    moves = outcome.result ?? [];
  } else {
    moves = await executeMoves();
  }

  const entry = await logActivity(
    'move', moves.map(m => m.id), `Moved ${moves.length} item(s)`,
    { type: 'move', moves },
  );
  showUndoToast(entry);
  notifyRefresh();
}

// ── Import ───────────────────────────────────────────────

export async function opImport(parentId: string | null, files: FileList): Promise<Node[]> {
  const fileArray = Array.from(files);
  const outcome = await runTask(
    { kind: 'import', label: `Importing ${fileArray.length} file(s)` },
    async (_task, { progress, signal }) => {
      const imported: Node[] = [];
      const createdIds: string[] = [];
      let done = 0;
      try {
        for (const file of fileArray) {
          if (signal.aborted) throw new Error('CANCELLED');
          const { node } = await createWithConflictResolution(parentId, file.name, 'file');
          createdIds.push(node.id);
          const contentId = await adapter.saveContent(node.id, file);
          node.contentId = contentId;
          node.size = file.size;
          imported.push(node);
          done++;
          await progress(done / Math.max(fileArray.length, 1));
        }
      } catch (err) {
        const failedSteps = await rollbackCreated(createdIds);
        throwWithRollback('Import', err, failedSteps, createdIds);
      }
      const entry = await logActivity(
        'import', imported.map(n => n.id), `Imported ${imported.length} file(s)`,
        { type: 'create', ids: imported.map(n => n.id) },
      );
      showUndoToast(entry);
      notifyRefresh();
      return { summary: `${imported.length} file(s) imported`, result: imported };
    },
  );
  return outcome.result ?? [];
}

// ── Extract Archive (worker-offloaded when available, strict rollback) ──

async function collectFolderFiles(
  folderId: string,
  visited = new Set<string>(),
): Promise<{ path: string; node: Node }[]> {
  if (visited.has(folderId)) return [];
  visited.add(folderId);

  const result: { path: string; node: Node }[] = [];
  const children = await adapter.listChildren(folderId);
  for (const child of children) {
    if (child.kind === 'folder') {
      const subFiles = await collectFolderFiles(child.id, visited);
      for (const f of subFiles) result.push({ path: `${child.name}/${f.path}`, node: f.node });
    } else {
      result.push({ path: child.name, node: child });
    }
  }
  return result;
}

export async function opExtract(
  archiveNode: Node,
  entries: ArchiveEntry[],
  destMode: 'new-folder' | 'here',
  currentFolderId: string | null,
  options?: { limits?: ArchiveLimits },
): Promise<{ extracted: Node[]; skipped: { name: string; reason: string }[] }> {
  const outcome = await runTask(
    { kind: 'extract', label: `Extracting ${archiveNode.name}` },
    async (task, { progress, signal }) => {
      const rawBuf = await loadNodeBytes(archiveNode);
      const bytes = new Uint8Array(rawBuf);
      const format = detectFormat(bytes, archiveNode.name);
      const wanted = new Set(entries.filter(e => e.safe && !e.isDirectory).map(e => e.rawPath));

      await progress(-1);
      if (signal.aborted) throw new Error('CANCELLED');

      let fileMap: Map<string, Uint8Array>;
      const useWorker = !options?.limits && typeof Worker !== 'undefined';
      if (useWorker) {
        try {
          await taskManager.setRunner(task.id, 'worker');
          const { workerExtract, cancelWorkerTask } = await import('../archive/workerClient');
          taskManager.registerCancelCallback(task.id, () => cancelWorkerTask(task.id));
          const workerRes = await workerExtract(task.id, rawBuf, archiveNode.name, Array.from(wanted), {
            signal,
            onProgress: (p) => { void progress(p); },
          });
          fileMap = new Map(workerRes.files.map(f => [f.path, new Uint8Array(f.data)]));
        } catch (workerErr) {
          if (signal.aborted || (workerErr instanceof Error && workerErr.message === 'CANCELLED')) {
            throw new Error('CANCELLED');
          }
          await taskManager.setRunner(task.id, 'main');
          fileMap = extractArchiveEntries(bytes, format, archiveNode.name, wanted, options?.limits);
        }
      } else {
        fileMap = extractArchiveEntries(bytes, format, archiveNode.name, wanted, options?.limits);
      }

      const createdIds: string[] = [];
      const extracted: Node[] = [];
      const skipped: { name: string; reason: string }[] = [];

      let topCreatedFolderId: string | null = null;
      let targetParentId: string | null = currentFolderId;

      try {
        if (destMode === 'new-folder') {
          const baseName = archiveNode.name.replace(/\.(zip|tar\.gz|tgz|tar|gz)$/i, '') || 'extracted';
          const folderResult = await createWithConflictResolution(currentFolderId, baseName, 'folder');
          targetParentId = folderResult.node.id;
          topCreatedFolderId = folderResult.node.id;
          createdIds.push(folderResult.node.id);
        }

        const folderCache = new Map<string, string | null>();
        folderCache.set('', targetParentId);

        const ensureFolder = async (filePath: string): Promise<string | null> => {
          const parts = filePath.split('/').slice(0, -1);
          let currentId = targetParentId;
          let key = '';
          for (const part of parts) {
            key = key ? `${key}/${part}` : part;
            if (folderCache.has(key)) {
              currentId = folderCache.get(key)!;
              continue;
            }
            const siblings = await adapter.listChildren(currentId);
            let folder = siblings.find(n => n.kind === 'folder' && n.name === part);
            if (!folder) {
              const result = await createWithConflictResolution(currentId, part, 'folder');
              folder = result.node;
              createdIds.push(folder.id);
            }
            currentId = folder.id;
            folderCache.set(key, currentId);
          }
          return currentId;
        };

        const safeFiles = entries.filter(e => !e.isDirectory);
        let done = 0;
        for (const entry of entries) {
          if (signal.aborted) throw new Error('CANCELLED');
          if (!entry.safe) {
            skipped.push({ name: entry.rawPath, reason: entry.unsafeReason || 'Unsafe path' });
            continue;
          }
          if (entry.isDirectory) continue;

          const data = fileMap.get(entry.path) ?? fileMap.get(entry.rawPath);
          if (!data) {
            skipped.push({ name: entry.rawPath, reason: 'Content not found' });
            continue;
          }

          const parentId = await ensureFolder(entry.path);
          const fileName = entry.path.split('/').pop()!;
          const result = await createWithConflictResolution(parentId, fileName, 'file');
          createdIds.push(result.node.id);
          const contentId = await adapter.saveContent(result.node.id, new Blob([new Uint8Array(data)]));
          result.node.contentId = contentId;
          result.node.size = data.length;
          extracted.push(result.node);

          done++;
          await progress(done / Math.max(safeFiles.length, 1));
        }
      } catch (err) {
        const failedSteps = await rollbackCreated(createdIds);
        throwWithRollback('Extract archive', err, failedSteps, createdIds);
      }

      const undoIds = topCreatedFolderId ? [topCreatedFolderId] : extracted.map(n => n.id);
      const destLabel = destMode === 'new-folder'
        ? `folder "${archiveNode.name.replace(/\.(zip|tar\.gz|tgz|tar|gz)$/i, '')}"`
        : 'current folder';
      const activity = await logActivity(
        'extract',
        undoIds,
        `Extracted ${extracted.length} file(s) to ${destLabel}`,
        { type: 'create', ids: undoIds },
      );
      showUndoToast(activity);
      notifyRefresh();

      return {
        summary: `${extracted.length} file(s) extracted${skipped.length > 0 ? `, ${skipped.length} skipped` : ''}`,
        result: { extracted, skipped },
      };
    },
  );
  return outcome.result ?? { extracted: [], skipped: [] };
}

// ── Compress to ZIP (worker-offloaded when available) ────

export async function opCompress(
  nodes: Node[],
  archiveName: string,
  level: 0 | 6 | 9,
  targetParentId: string | null,
): Promise<{ node: Node; skipped: { name: string; reason: string }[] }> {
  const outcome = await runTask(
    { kind: 'compress', label: `Compressing to ${archiveName}` },
    async (task, { progress, setCancellable, signal }) => {
      const files: { path: string; data: Uint8Array }[] = [];
      const skipped: { name: string; reason: string }[] = [];

      for (const node of nodes) {
        if (signal.aborted) throw new Error('CANCELLED');
        if (node.kind === 'folder') {
          const folderFiles = await collectFolderFiles(node.id);
          for (const f of folderFiles) {
            if (signal.aborted) throw new Error('CANCELLED');
            try {
              const buf = await loadNodeBytes(f.node);
              files.push({ path: `${node.name}/${f.path}`, data: new Uint8Array(buf) });
            } catch (err) {
              const reason = !f.node.contentId
                ? 'Demo file, no real content'
                : formatErrorMessage(err);
              skipped.push({ name: `${node.name}/${f.path}`, reason });
            }
          }
        } else {
          try {
            const buf = await loadNodeBytes(node);
            files.push({ path: node.name, data: new Uint8Array(buf) });
          } catch (err) {
            const reason = !node.contentId
              ? 'Demo file, no real content'
              : formatErrorMessage(err);
            skipped.push({ name: node.name, reason });
          }
        }
      }

      if (files.length === 0) {
        throw new ArchiveError('NO_CONTENT', 'No files with real content to compress');
      }

      await progress(-1);
      let zipBytes: Uint8Array;
      if (typeof Worker !== 'undefined') {
        try {
          await taskManager.setRunner(task.id, 'worker');
          const { workerCompress, cancelWorkerTask } = await import('../archive/workerClient');
          taskManager.registerCancelCallback(task.id, () => cancelWorkerTask(task.id));
          const workerRes = await workerCompress(task.id, files, level, {
            signal,
            onProgress: (p) => { void progress(p); },
          });
          zipBytes = new Uint8Array(workerRes.data);
        } catch (workerErr) {
          if (signal.aborted || (workerErr instanceof Error && workerErr.message === 'CANCELLED')) {
            throw new Error('CANCELLED');
          }
          await taskManager.setRunner(task.id, 'main');
          await setCancellable(false);
          zipBytes = createZip(files, level);
        }
      } else {
        await setCancellable(false);
        zipBytes = createZip(files, level);
      }

      const result = await createWithConflictResolution(targetParentId, archiveName, 'file');
      try {
        const contentId = await adapter.saveContent(result.node.id, new Blob([new Uint8Array(zipBytes)]));
        result.node.contentId = contentId;
        result.node.size = zipBytes.length;
      } catch (err) {
        const failedSteps = await rollbackCreated([result.node.id]);
        throwWithRollback('Compress to ZIP', err, failedSteps, [result.node.id]);
      }

      const entry = await logActivity(
        'compress', [result.node.id], `Compressed to ${result.node.name}`,
        { type: 'create', ids: [result.node.id] },
      );
      showUndoToast(entry);
      notifyRefresh();

      return {
        summary: `${files.length} file(s) compressed${skipped.length > 0 ? `, ${skipped.length} skipped` : ''}`,
        result: { node: result.node, skipped },
      };
    },
  );
  return outcome.result ?? { node: null as unknown as Node, skipped: [] };
}

// ── Duplicate Hash Scan (task-routed) ────────────────────

export async function opScanDuplicates(): Promise<void> {
  await runTask(
    { kind: 'hash', label: 'Scanning for duplicates' },
    async (_task, { progress, signal }) => {
      const all = await adapter.listAll(false);
      const files = all.filter(n => n.kind === 'file');
      const total = Math.max(files.length, 1);
      let done = 0;

      const groups = await findDuplicates(files, async (node) => {
        if (signal.aborted) throw new Error('CANCELLED');
        try {
          const buf = await loadNodeBytes(node);
          done++;
          await progress(done / total);
          return buf;
        } catch {
          return null;
        }
      });

      return { summary: `${groups.length} duplicate group(s) found` };
    },
  );
}

// ── Batch Rename (atomic two-phase with strict rollback reporting) ──

export async function opBatchRename(previews: import('./batchRename').RenamePreview[]): Promise<void> {
  const changes = previews.filter(p => !p.unchanged);
  if (changes.some(p => p.conflict || p.invalid)) {
    throw new Error('Resolve conflicts before applying');
  }
  if (changes.length === 0) return;

  const staged: typeof changes = [];
  try {
    for (const p of changes) {
      await adapter.rename(p.id, `__rfiles_tmp_${p.id}`);
      staged.push(p);
    }

    for (const p of changes) {
      await adapter.rename(p.id, p.to);
    }
  } catch (err) {
    const failedSteps: RollbackFailure[] = [];
    for (let i = staged.length - 1; i >= 0; i--) {
      const p = staged[i];
      try {
        await adapter.rename(p.id, p.from);
      } catch (rollbackError) {
        failedSteps.push({
          id: p.id,
          label: p.from,
          step: 'restore-name',
          error: formatErrorMessage(rollbackError),
        });
      }
    }
    throwWithRollback('Batch rename', err, failedSteps, staged.map(s => s.id));
  }

  const entry = await logActivity(
    'rename', changes.map(p => p.id),
    `Batch renamed ${changes.length} items`,
    { type: 'batch-rename', changes: changes.map(p => ({ id: p.id, from: p.from, to: p.to })) },
  );
  showUndoToast(entry);
  notifyRefresh();
}

// ── Hash Computation ─────────────────────────────────────

export async function opComputeHash(node: Node): Promise<string> {
  if (!node.contentId) throw new ArchiveError('NO_CONTENT', 'Demo file, no content to hash');
  const blob = await adapter.getContent(node.contentId);
  if (!blob) throw new ArchiveError('NO_CONTENT', 'Content not found');
  const bytes = await blob.arrayBuffer();

  let hash: string;
  if (bytes.byteLength >= WORKER_THRESHOLD && typeof Worker !== 'undefined') {
    const outcome = await runTask(
      { kind: 'hash', label: `Computing fingerprint for ${node.name}`, runner: 'worker' },
      async (task, { signal, progress }) => {
        try {
          const { workerHash, cancelWorkerTask } = await import('../archive/workerClient');
          taskManager.registerCancelCallback(task.id, () => cancelWorkerTask(task.id));
          const computed = await workerHash(task.id, bytes, {
            signal,
            onProgress: (p) => { void progress(p); },
          });
          return { summary: 'Fingerprint computed', result: computed };
        } catch (e) {
          if (signal.aborted || (e instanceof Error && e.message === 'CANCELLED')) {
            throw new Error('CANCELLED');
          }
          await taskManager.setRunner(task.id, 'main');
          const computed = await sha256Hex(bytes);
          return { summary: 'Fingerprint computed (main thread)', result: computed };
        }
      },
    );
    hash = outcome.result ?? '';
  } else {
    hash = await sha256Hex(bytes);
  }

  await adapter.updateNode(node.id, { hash });
  notifyRefresh();
  return hash;
}

// ── Saved Views ──────────────────────────────────────────

export function saveView(input: Omit<SavedView, 'id' | 'createdAt'>): Promise<SavedView> {
  return adapter.saveView(input);
}

export function listViews(): Promise<SavedView[]> {
  return adapter.listViews();
}

export function deleteView(id: string): Promise<void> {
  return adapter.deleteView(id);
}

export {
  createWithConflictResolution,
  renameWithConflictResolution,
  copyWithConflictResolution,
  moveWithConflictResolution,
  importFiles,
};
