import { db } from '../store/db';
import { normalizeNameKey } from './operations-base';
import type { BlobContent, Node } from '../../types';

export type DiagnosticIssueKind =
  | 'missing-parent'
  | 'non-folder-parent'
  | 'circular-reference'
  | 'missing-blob'
  | 'orphaned-blob'
  | 'duplicate-sibling-name'
  | 'invalid-metadata';

export interface DiagnosticIssue {
  kind: DiagnosticIssueKind;
  severity: 'error' | 'warning';
  nodeId?: string;
  blobId?: string;
  message: string;
}

export interface IntegrityReport {
  checkedAt: number;
  nodeCount: number;
  blobCount: number;
  healthy: boolean;
  issues: DiagnosticIssue[];
}

/**
 * Pure integrity analyzer — never mutates the database.
 */
export function analyzeDatabaseIntegrity(nodes: Node[], blobs: BlobContent[]): IntegrityReport {
  const issues: DiagnosticIssue[] = [];
  const byId = new Map<string, Node>();
  const blobById = new Map<string, BlobContent>();
  const referencedBlobIds = new Set<string>();

  for (const b of blobs) {
    blobById.set(b.id, b);
  }

  for (const n of nodes) {
    byId.set(n.id, n);
    if (!n.id || !n.name || (n.kind !== 'file' && n.kind !== 'folder')) {
      issues.push({
        kind: 'invalid-metadata',
        severity: 'error',
        nodeId: n.id,
        message: `Node "${n.id}" has invalid core metadata.`,
      });
    }
    if (n.kind === 'file' && n.contentId) {
      referencedBlobIds.add(n.contentId);
      if (!blobById.has(n.contentId)) {
        issues.push({
          kind: 'missing-blob',
          severity: 'error',
          nodeId: n.id,
          blobId: n.contentId,
          message: `File "${n.name}" references missing blob "${n.contentId}".`,
        });
      }
    }
  }

  // Check parent relationships & cycles
  for (const n of nodes) {
    if (n.parentId === null) continue;
    const parent = byId.get(n.parentId);
    if (!parent) {
      issues.push({
        kind: 'missing-parent',
        severity: 'error',
        nodeId: n.id,
        message: `Item "${n.name}" references missing parent "${n.parentId}".`,
      });
      continue;
    }
    if (parent.kind !== 'folder') {
      issues.push({
        kind: 'non-folder-parent',
        severity: 'error',
        nodeId: n.id,
        message: `Item "${n.name}" has a non-folder parent "${parent.name}".`,
      });
    }

    // Cycle check
    const seen = new Set<string>([n.id]);
    let cur: Node | undefined = parent;
    while (cur) {
      if (seen.has(cur.id)) {
        issues.push({
          kind: 'circular-reference',
          severity: 'error',
          nodeId: n.id,
          message: `Circular parent relationship detected involving "${n.name}".`,
        });
        break;
      }
      seen.add(cur.id);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
  }

  // Check duplicate normalized sibling names among active items
  const siblingsByParent = new Map<string, Map<string, Node>>();
  for (const n of nodes) {
    if (n.trashedAt !== null) continue;
    const parentKey = n.parentId ?? '__ROOT__';
    let map = siblingsByParent.get(parentKey);
    if (!map) {
      map = new Map<string, Node>();
      siblingsByParent.set(parentKey, map);
    }
    const nameKey = normalizeNameKey(n.name);
    const existing = map.get(nameKey);
    if (existing) {
      issues.push({
        kind: 'duplicate-sibling-name',
        severity: 'warning',
        nodeId: n.id,
        message: `Duplicate active sibling name "${n.name}" conflicts with "${existing.name}".`,
      });
    } else {
      map.set(nameKey, n);
    }
  }

  // Check orphaned blobs
  for (const b of blobs) {
    if (!referencedBlobIds.has(b.id) && !byId.has(b.nodeId)) {
      issues.push({
        kind: 'orphaned-blob',
        severity: 'warning',
        blobId: b.id,
        nodeId: b.nodeId,
        message: `Orphaned blob "${b.id}" has no referencing node.`,
      });
    }
  }

  return {
    checkedAt: Date.now(),
    nodeCount: nodes.length,
    blobCount: blobs.length,
    healthy: !issues.some(i => i.severity === 'error'),
    issues,
  };
}

/**
 * Read-only database integrity diagnostic runner.
 * Never deletes or modifies any record.
 */
export async function runDatabaseDiagnostics(): Promise<IntegrityReport> {
  const [nodes, blobs] = await Promise.all([
    db.nodes.toArray(),
    db.blobs.toArray(),
  ]);
  return analyzeDatabaseIntegrity(nodes, blobs);
}
