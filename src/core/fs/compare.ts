import type { Node } from '../../types';

export interface CompareEntry {
  node: Node;
  relPath: string;
}

export interface FolderDiff {
  onlyInA: CompareEntry[];
  onlyInB: CompareEntry[];
  different: { a: CompareEntry; b: CompareEntry; reason: 'size' | 'modified' | 'hash' }[];
  /** Hash-verified identical files only. */
  identical: { a: CompareEntry; b: CompareEntry; basis: 'hash' }[];
  /** Unverified metadata-only matches (same size and modified timestamp, missing hash). */
  probable: { a: CompareEntry; b: CompareEntry; basis: 'size-and-time' }[];
}

export function buildEntries(all: Node[], rootId: string): CompareEntry[] {
  const childrenOf = new Map<string | null, Node[]>();
  for (const n of all) {
    if (n.trashedAt !== null) continue;
    const list = childrenOf.get(n.parentId) ?? [];
    list.push(n);
    childrenOf.set(n.parentId, list);
  }
  const out: CompareEntry[] = [];
  const visited = new Set<string>([rootId]);
  const walk = (parentId: string, prefix: string) => {
    for (const child of childrenOf.get(parentId) ?? []) {
      if (visited.has(child.id)) continue;
      visited.add(child.id);
      const relPath = prefix ? prefix + '/' + child.name : child.name;
      out.push({ node: child, relPath });
      if (child.kind === 'folder') walk(child.id, relPath);
    }
  };
  walk(rootId, '');
  return out;
}

// Returns a Set of all descendant IDs including the root itself
export function descendantIds(all: Node[], rootId: string): Set<string> {
  const childrenOf = new Map<string | null, Node[]>();
  for (const n of all) {
    if (n.trashedAt !== null) continue;
    const list = childrenOf.get(n.parentId) ?? [];
    list.push(n);
    childrenOf.set(n.parentId, list);
  }
  const result = new Set<string>([rootId]);
  const walk = (parentId: string) => {
    for (const child of childrenOf.get(parentId) ?? []) {
      if (result.has(child.id)) continue;
      result.add(child.id);
      if (child.kind === 'folder') walk(child.id);
    }
  };
  walk(rootId);
  return result;
}

export function compareFolders(a: CompareEntry[], b: CompareEntry[]): FolderDiff {
  const mapB = new Map(b.map(e => [e.relPath.toLowerCase(), e]));
  const seenB = new Set<string>();
  const diff: FolderDiff = {
    onlyInA: [],
    onlyInB: [],
    different: [],
    identical: [],
    probable: [],
  };

  for (const entryA of a) {
    const key = entryA.relPath.toLowerCase();
    const entryB = mapB.get(key);
    if (!entryB) {
      diff.onlyInA.push(entryA);
      continue;
    }
    seenB.add(key);
    // Skip folders in identical/different — they're containers, not content
    if (entryA.node.kind === 'folder' && entryB.node.kind === 'folder') continue;

    if (entryA.node.hash && entryB.node.hash) {
      if (entryA.node.hash === entryB.node.hash) {
        diff.identical.push({ a: entryA, b: entryB, basis: 'hash' });
      } else {
        diff.different.push({ a: entryA, b: entryB, reason: 'hash' });
      }
    } else if (entryA.node.size !== entryB.node.size) {
      diff.different.push({ a: entryA, b: entryB, reason: 'size' });
    } else if (entryA.node.modifiedAt !== entryB.node.modifiedAt) {
      diff.different.push({ a: entryA, b: entryB, reason: 'modified' });
    } else {
      // Never claim confirmed identity from metadata alone
      diff.probable.push({ a: entryA, b: entryB, basis: 'size-and-time' });
    }
  }

  for (const entryB of b) {
    if (!seenB.has(entryB.relPath.toLowerCase())) diff.onlyInB.push(entryB);
  }
  return diff;
}
