import type { Node } from '../../types';
import { categoryOf } from './classify';

export interface StorageAnalysis {
  totalBytes: number;
  fileCount: number;
  folderCount: number;
  byCategory: { category: string; bytes: number; count: number }[];
  byTopFolder: { folder: string; bytes: number; count: number }[];
  largest: Node[];
  emptyFolders: Node[];
  olderThanYear: Node[];
  trashBytes: number;
}

const DAY = 86400000;
const YEAR = 365 * DAY;

/**
 * Iterative O(n) folder size computation with cycle safeguard.
 * Uses BFS ordering over an adjacency map — no recursion, so deeply nested trees
 * cannot cause a stack overflow.
 * Trashed items are EXCLUDED when callers pass active nodes only.
 */
export function folderSizes(nodes: Node[]): Map<string, number> {
  const byId = new Map<string, Node>();
  const childrenOf = new Map<string, Node[]>();
  const sizes = new Map<string, number>();

  for (const n of nodes) {
    byId.set(n.id, n);
    if (n.kind === 'folder') {
      sizes.set(n.id, 0);
    }
    if (n.parentId && n.parentId !== n.id) {
      const list = childrenOf.get(n.parentId);
      if (list) list.push(n);
      else childrenOf.set(n.parentId, [n]);
    }
  }

  // BFS from roots (or orphans whose parent isn't in `nodes`) to produce parent-before-child order
  const order: Node[] = [];
  const visited = new Set<string>();
  const queue: Node[] = [];

  for (const n of nodes) {
    if (!n.parentId || !byId.has(n.parentId) || n.parentId === n.id) {
      if (!visited.has(n.id)) {
        visited.add(n.id);
        queue.push(n);
      }
    }
  }

  for (let i = 0; i < queue.length; i++) {
    const current = queue[i];
    order.push(current);
    const children = childrenOf.get(current.id);
    if (!children) continue;
    for (const child of children) {
      if (!visited.has(child.id)) {
        visited.add(child.id);
        queue.push(child);
      }
    }
  }

  // Reverse pass (child-before-parent) accumulates each node's total once
  for (let i = order.length - 1; i >= 0; i--) {
    const n = order[i];
    const own = n.kind === 'file' ? n.size : (sizes.get(n.id) ?? 0);
    if (n.parentId && n.parentId !== n.id && sizes.has(n.parentId)) {
      sizes.set(n.parentId, (sizes.get(n.parentId) ?? 0) + own);
    }
  }

  return sizes;
}

/**
 * Pure function: takes nodes in, returns storage analysis out.
 * Folder sizes computed via iterative O(n) accumulation.
 * Trashed items excluded from all active metrics.
 */
export function analyzeStorage(nodes: Node[]): StorageAnalysis {
  const active = nodes.filter(n => n.trashedAt === null);
  const trashed = nodes.filter(n => n.trashedAt !== null);

  const files = active.filter(n => n.kind === 'file');
  const folders = active.filter(n => n.kind === 'folder');

  const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
  const trashBytes = trashed.filter(n => n.kind === 'file').reduce((sum, f) => sum + f.size, 0);

  // By category
  const catMap = new Map<string, { bytes: number; count: number }>();
  for (const f of files) {
    const cat = categoryOf(f);
    const entry = catMap.get(cat) ?? { bytes: 0, count: 0 };
    entry.bytes += f.size;
    entry.count += 1;
    catMap.set(cat, entry);
  }
  const byCategory = [...catMap.entries()]
    .map(([category, v]) => ({ category, ...v }))
    .sort((a, b) => b.bytes - a.bytes);

  const folderSizeMap = folderSizes(active);

  const childrenOf = new Map<string, Node[]>();
  for (const n of active) {
    if (n.parentId) {
      const list = childrenOf.get(n.parentId) ?? [];
      list.push(n);
      childrenOf.set(n.parentId, list);
    }
  }

  const topFolderMap = new Map<string, { bytes: number; count: number; name: string }>();
  for (const folder of folders) {
    if (folder.parentId === null) {
      topFolderMap.set(folder.id, {
        name: folder.name,
        bytes: folderSizeMap.get(folder.id) ?? 0,
        count: countDescendantsIterative(folder.id, childrenOf),
      });
    }
  }

  let rootFileBytes = 0;
  let rootFileCount = 0;
  for (const f of files) {
    if (f.parentId === null) {
      rootFileBytes += f.size;
      rootFileCount += 1;
    }
  }
  const byTopFolder = [...topFolderMap.values()]
    .map(v => ({ folder: v.name, bytes: v.bytes, count: v.count }))
    .sort((a, b) => b.bytes - a.bytes);
  if (rootFileCount > 0) {
    byTopFolder.unshift({ folder: '(root files)', bytes: rootFileBytes, count: rootFileCount });
  }

  const largest = [...files].sort((a, b) => b.size - a.size).slice(0, 10);

  const hasChildren = new Set<string>();
  for (const n of active) {
    if (n.parentId) hasChildren.add(n.parentId);
  }
  const emptyFolders = folders.filter(f => !hasChildren.has(f.id));

  const now = Date.now();
  const olderThanYear = files.filter(f => f.modifiedAt < now - YEAR);

  return {
    totalBytes,
    fileCount: files.length,
    folderCount: folders.length,
    byCategory,
    byTopFolder,
    largest,
    emptyFolders,
    olderThanYear,
    trashBytes,
  };
}

function countDescendantsIterative(folderId: string, childrenOf: Map<string, Node[]>): number {
  let count = 0;
  const visited = new Set<string>([folderId]);
  const stack: string[] = [folderId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    const children = childrenOf.get(id);
    if (!children) continue;
    for (const child of children) {
      if (visited.has(child.id)) continue;
      visited.add(child.id);
      if (child.kind === 'file') count++;
      else stack.push(child.id);
    }
  }
  return count;
}
