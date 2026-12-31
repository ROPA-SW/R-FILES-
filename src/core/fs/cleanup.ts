import type { Node } from '../../types';

export interface CleanupReport {
  emptyFolders: Node[];
  tempFiles: Node[];
  oldFiles: Node[];
  largeFiles: Node[];
  trashBytes: number;
  duplicateWastedBytes: number;
  totalReclaimable: number;
}

const YEAR = 365 * 24 * 60 * 60 * 1000;
const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;
const LARGE_THRESHOLD = 100 * 1024 * 1024; // 100 MB

const TEMP_EXTENSIONS = new Set(['tmp', 'temp', 'cache', 'log', 'bak', 'old']);
const TEMP_NAMES = new Set(['thumbs.db', '.ds_store', 'desktop.ini']);

function isTempFile(node: Node): boolean {
  const name = node.name.toLowerCase();
  if (TEMP_NAMES.has(name)) return true;
  if (name.startsWith('~$') || name.endsWith('~')) return true;
  if (node.ext && TEMP_EXTENSIONS.has(node.ext)) {
    if (node.ext === 'log') return node.modifiedAt < Date.now() - THIRTY_DAYS;
    return true;
  }
  return false;
}

/**
 * Computes cleanup report without double-counting overlapping node IDs.
 * `tempFiles` and `trash` are deduplicated by node ID. `duplicateWastedBytes`
 * is additive only if derived from active non-temp duplicate groups.
 */
export function analyzeCleanup(nodes: Node[], duplicateWastedBytes = 0): CleanupReport {
  const active = nodes.filter(n => n.trashedAt === null);
  const trashed = nodes.filter(n => n.trashedAt !== null);

  const files = active.filter(n => n.kind === 'file');
  const folders = active.filter(n => n.kind === 'folder');

  const hasChildren = new Set<string>();
  for (const n of active) {
    if (n.parentId) hasChildren.add(n.parentId);
  }
  const emptyFolders = folders.filter(f => !hasChildren.has(f.id));

  const tempFiles = files.filter(isTempFile);

  const now = Date.now();
  const oldFiles = files
    .filter(f => f.modifiedAt < now - YEAR)
    .sort((a, b) => b.size - a.size);

  const largeFiles = files
    .filter(f => f.size >= LARGE_THRESHOLD)
    .sort((a, b) => b.size - a.size);

  const trashedFiles = trashed.filter(n => n.kind === 'file');
  const trashBytes = trashedFiles.reduce((sum, f) => sum + f.size, 0);

  // Deduplicate reclaimable bytes across temp + trash by node ID
  const reclaimableById = new Map<string, number>();
  for (const f of tempFiles) reclaimableById.set(f.id, f.size);
  for (const f of trashedFiles) reclaimableById.set(f.id, f.size);

  let uniqueNodeBytes = 0;
  for (const size of reclaimableById.values()) uniqueNodeBytes += size;

  const totalReclaimable = uniqueNodeBytes + Math.max(0, duplicateWastedBytes);

  return {
    emptyFolders,
    tempFiles,
    oldFiles,
    largeFiles,
    trashBytes,
    duplicateWastedBytes,
    totalReclaimable,
  };
}
