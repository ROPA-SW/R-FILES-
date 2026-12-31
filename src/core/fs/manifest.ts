/**
 * Read-Only Folder Sync Manifest Export & Diff Verifier (Feature #4).
 * Produces deterministic JSON manifests containing relative paths, sizes,
 * timestamps, and cached SHA-256 hashes (metadata only — never file contents).
 */
import type { Node } from '../../types';

export interface ManifestEntry {
  path: string;
  kind: 'file' | 'folder';
  size: number;
  modifiedAt: number;
  hash?: string;
}

export interface FolderManifest {
  version: 1;
  rootName: string;
  generatedAt: number;
  entryCount: number;
  totalBytes: number;
  entries: ManifestEntry[];
}

export interface ManifestDiff {
  added: ManifestEntry[];
  missing: ManifestEntry[];
  changed: { path: string; reason: 'size' | 'hash' | 'modifiedAt' }[];
  unchangedCount: number;
}

/**
 * Generates a deterministic manifest for a folder subtree (or entire root when rootFolderId is null).
 */
export function buildFolderManifest(
  allNodes: Node[],
  rootFolderId: string | null,
  rootName = 'Internal Storage',
): FolderManifest {
  const active = allNodes.filter(n => n.trashedAt === null);
  const childrenByParent = new Map<string | null, Node[]>();
  for (const n of active) {
    const list = childrenByParent.get(n.parentId) ?? [];
    list.push(n);
    childrenByParent.set(n.parentId, list);
  }

  const entries: ManifestEntry[] = [];
  const visited = new Set<string>();
  const stack: { id: string | null; prefix: string }[] = [{ id: rootFolderId, prefix: '' }];

  while (stack.length > 0) {
    const current = stack.pop()!;
    const kids = childrenByParent.get(current.id) ?? [];
    for (const kid of kids) {
      if (visited.has(kid.id)) continue;
      visited.add(kid.id);
      const relPath = current.prefix ? `${current.prefix}/${kid.name}` : kid.name;
      entries.push({
        path: relPath,
        kind: kid.kind,
        size: kid.kind === 'folder' ? 0 : kid.size,
        modifiedAt: kid.modifiedAt,
        ...(kid.hash ? { hash: kid.hash } : {}),
      });
      if (kid.kind === 'folder') {
        stack.push({ id: kid.id, prefix: relPath });
      }
    }
  }

  entries.sort((a, b) => a.path.localeCompare(b.path));
  const totalBytes = entries.reduce((sum, e) => sum + (e.kind === 'file' ? e.size : 0), 0);

  return {
    version: 1,
    rootName,
    generatedAt: Date.now(),
    entryCount: entries.length,
    totalBytes,
    entries,
  };
}

/**
 * Compares a baseline manifest against a current manifest.
 */
export function diffFolderManifests(baseline: FolderManifest, current: FolderManifest): ManifestDiff {
  const baseMap = new Map<string, ManifestEntry>();
  const curMap = new Map<string, ManifestEntry>();
  for (const e of baseline.entries) baseMap.set(e.path, e);
  for (const e of current.entries) curMap.set(e.path, e);

  const added: ManifestEntry[] = [];
  const missing: ManifestEntry[] = [];
  const changed: { path: string; reason: 'size' | 'hash' | 'modifiedAt' }[] = [];
  let unchangedCount = 0;

  for (const [path, cur] of curMap) {
    const prev = baseMap.get(path);
    if (!prev) {
      added.push(cur);
      continue;
    }
    if (prev.size !== cur.size) {
      changed.push({ path, reason: 'size' });
    } else if (prev.hash && cur.hash && prev.hash !== cur.hash) {
      changed.push({ path, reason: 'hash' });
    } else if (prev.modifiedAt !== cur.modifiedAt) {
      changed.push({ path, reason: 'modifiedAt' });
    } else {
      unchangedCount++;
    }
  }

  for (const [path, prev] of baseMap) {
    if (!curMap.has(path)) {
      missing.push(prev);
    }
  }

  return { added, missing, changed, unchangedCount };
}

/**
 * Triggers a client-side download of the manifest as a `.rfiles-manifest.json` file.
 */
export function downloadManifest(manifest: FolderManifest): void {
  const json = JSON.stringify(manifest, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = manifest.rootName.replace(/[^a-zA-Z0-9_-]+/g, '-').toLowerCase() || 'rfiles';
  a.href = url;
  a.download = `${safeName}.rfiles-manifest.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
