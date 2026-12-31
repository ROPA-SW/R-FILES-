import { db } from '../store/db';
import type { Node, SavedSearch, SavedView, BlobContent } from '../../types';
import type { FileSystemAdapter, CreateInput, StorageStats } from './types';
import { IntegrityError, RecoveryError, formatErrorMessage, type RollbackFailure } from './errors';
import { generateSeed } from '../../data/seed';
import { getExtension, getMime } from '../utils/format';
import { parseQuery, matchesQuery, rankResults, type SearchQuery } from '../search/query';
import { findDuplicates } from './duplicates';

function makeId(): string {
  return crypto.randomUUID();
}

export class DexieAdapter implements FileSystemAdapter {
  // Serializes structural mutations (move/copy) to prevent concurrent cycle races
  private mutationQueue: Promise<unknown> = Promise.resolve();

  private withMutationLock<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.mutationQueue.then(fn, fn);
    this.mutationQueue = next.then(() => undefined, () => undefined);
    return next;
  }

  // ── Queries ──────────────────────────────────────────────

  async listChildren(parentId: string | null): Promise<Node[]> {
    if (parentId === null) {
      const all = await db.nodes.toArray();
      return all.filter(n => n.parentId === null && n.trashedAt === null);
    }
    return db.nodes
      .where('parentId')
      .equals(parentId)
      .and(n => n.trashedAt === null)
      .toArray();
  }

  async listAll(includeTrashed = false): Promise<Node[]> {
    const all = await db.nodes.toArray();
    return includeTrashed ? all : all.filter(n => n.trashedAt === null);
  }

  async getNode(id: string): Promise<Node | null> {
    return (await db.nodes.get(id)) ?? null;
  }

  async getBreadcrumbs(id: string): Promise<Node[]> {
    const crumbs: Node[] = [];
    const visited = new Set<string>();
    let current = await this.getNode(id);
    while (current && !visited.has(current.id)) {
      visited.add(current.id);
      crumbs.unshift(current);
      current = current.parentId ? await this.getNode(current.parentId) : null;
    }
    return crumbs;
  }

  async search(query: SearchQuery): Promise<Node[]> {
    const all = await this.listAll(Boolean(query.trashed));
    const matched = all.filter(n => matchesQuery(n, query));
    return rankResults(matched, query);
  }

  async searchText(text: string): Promise<Node[]> {
    return this.search(parseQuery(text));
  }

  async getRecent(limit = 20): Promise<Node[]> {
    const all = await this.listAll(false);
    return all
      .filter(n => n.kind === 'file')
      .sort((a, b) => b.accessedAt - a.accessedAt)
      .slice(0, limit);
  }

  async getFavorites(): Promise<Node[]> {
    const all = await this.listAll(false);
    return all.filter(n => n.favorite);
  }

  async getLargeFiles(threshold = 100 * 1024 * 1024): Promise<Node[]> {
    const all = await this.listAll(false);
    return all.filter(n => n.kind === 'file' && n.size >= threshold);
  }

  async getByExtension(ext: string): Promise<Node[]> {
    const target = ext.toLowerCase().replace(/^\./, '');
    return db.nodes
      .where('ext')
      .equals(target)
      .and(n => n.trashedAt === null)
      .toArray();
  }

  async getTrashed(): Promise<Node[]> {
    const all = await db.nodes.toArray();
    return all.filter(n => n.trashedAt !== null);
  }

  async getDuplicates(): Promise<Node[]> {
    const all = await this.listAll(false);
    const groups = await findDuplicates(all, async (node) => {
      if (!node.contentId) return null;
      const blob = await this.getContent(node.contentId);
      if (!blob) return null;
      return blob.arrayBuffer();
    });
    const seen = new Set<string>();
    const result: Node[] = [];
    for (const group of groups) {
      for (const node of group.nodes) {
        if (!seen.has(node.id)) {
          seen.add(node.id);
          result.push(node);
        }
      }
    }
    return result;
  }

  async getArchives(): Promise<Node[]> {
    const archiveExts = new Set(['zip', 'tar', 'gz', 'tgz', 'bz2', '7z', 'rar']);
    const all = await this.listAll(false);
    return all.filter(n => n.kind === 'file' && archiveExts.has(n.ext.toLowerCase()));
  }

  async getStorageStats(): Promise<StorageStats> {
    const all = (await this.listAll(false)).filter(n => n.kind === 'file');
    const byType: Record<string, number> = {};
    let used = 0;
    for (const n of all) {
      used += n.size;
      const cat = n.ext || 'other';
      byType[cat] = (byType[cat] ?? 0) + n.size;
    }

    let browserEstimate: StorageStats['browserEstimate'];
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      try {
        const est = await navigator.storage.estimate();
        const usage = typeof est.usage === 'number' && Number.isFinite(est.usage) ? est.usage : 0;
        const quota = typeof est.quota === 'number' && Number.isFinite(est.quota) && est.quota > 0
          ? est.quota
          : null;
        browserEstimate = { usage, quota };
      } catch {
        // Storage API estimate unavailable
      }
    }

    return {
      total: browserEstimate?.quota ?? null,
      used,
      byType,
      browserEstimate,
    };
  }

  // ── Saved searches ───────────────────────────────────────

  async saveSearch(name: string, query: string): Promise<SavedSearch> {
    const entry: SavedSearch = {
      id: makeId(),
      name,
      query,
      createdAt: Date.now(),
    };
    await db.savedSearches.add(entry);
    return entry;
  }

  async listSavedSearches(): Promise<SavedSearch[]> {
    const all = await db.savedSearches.toArray();
    return all.sort((a, b) => b.createdAt - a.createdAt);
  }

  async deleteSavedSearch(id: string): Promise<void> {
    await db.savedSearches.delete(id);
  }

  // ── Saved views ──────────────────────────────────────────

  async saveView(input: Omit<SavedView, 'id' | 'createdAt'>): Promise<SavedView> {
    const view: SavedView = {
      ...input,
      id: makeId(),
      createdAt: Date.now(),
    };
    await db.savedViews.add(view);
    return view;
  }

  async listViews(): Promise<SavedView[]> {
    const all = await db.savedViews.toArray();
    return all.sort((a, b) => b.createdAt - a.createdAt);
  }

  async deleteView(id: string): Promise<void> {
    await db.savedViews.delete(id);
  }

  // ── Validation helpers ───────────────────────────────────

  private async assertValidDestination(targetParentId: string | null): Promise<Node | null> {
    if (targetParentId === null) return null;
    const dest = await this.getNode(targetParentId);
    if (!dest) throw new Error('Destination folder not found');
    if (dest.kind !== 'folder') throw new Error('Destination must be a folder');
    if (dest.trashedAt !== null) throw new Error('Cannot place items into a trashed folder');
    return dest;
  }

  private async assertValidMove(nodeId: string, targetParentId: string | null): Promise<void> {
    if (targetParentId === null) return;
    if (nodeId === targetParentId) {
      throw new Error('Cannot move a folder into itself');
    }

    const dest = await this.assertValidDestination(targetParentId);
    const visited = new Set<string>([nodeId]);
    let current: Node | null = dest;
    while (current) {
      if (visited.has(current.id)) {
        throw new Error('Cannot move a folder into one of its subfolders');
      }
      visited.add(current.id);
      if (!current.parentId) break;
      current = await this.getNode(current.parentId);
    }
  }

  private collectSubtreeIdsFromNodes(rootIds: string[], allNodes: Node[]): string[] {
    const childrenOf = new Map<string, string[]>();
    for (const n of allNodes) {
      if (!n.parentId || n.parentId === n.id) continue;
      const list = childrenOf.get(n.parentId);
      if (list) list.push(n.id);
      else childrenOf.set(n.parentId, [n.id]);
    }
    const collected: string[] = [];
    const visited = new Set<string>();
    const stack: string[] = [...rootIds];
    while (stack.length > 0) {
      const currentId = stack.pop()!;
      if (visited.has(currentId)) continue;
      visited.add(currentId);
      collected.push(currentId);
      const children = childrenOf.get(currentId);
      if (children) {
        for (const cid of children) {
          if (!visited.has(cid)) stack.push(cid);
        }
      }
    }
    return collected;
  }

  private async collectSubtreeIds(rootId: string): Promise<string[]> {
    const allNodes = await db.nodes.toArray();
    return this.collectSubtreeIdsFromNodes([rootId], allNodes);
  }

  // ── Mutations ────────────────────────────────────────────

  async create(input: CreateInput): Promise<Node> {
    if (input.parentId !== null) {
      await this.assertValidDestination(input.parentId);
    }
    const ext = input.kind === 'file' ? getExtension(input.name) : '';
    const node: Node = {
      id: makeId(),
      parentId: input.parentId,
      name: input.name,
      kind: input.kind,
      size: input.blob ? input.blob.size : (input.size ?? 0),
      mime: input.mime ?? getMime(ext, input.kind),
      ext,
      createdAt: Date.now(),
      modifiedAt: Date.now(),
      accessedAt: Date.now(),
      favorite: false,
      trashedAt: null,
      origin: input.origin ?? 'imported',
    };
    await db.nodes.add(node);
    if (input.blob) {
      try {
        const contentId = await this.saveContent(node.id, input.blob);
        node.contentId = contentId;
        node.size = input.blob.size;
      } catch (err) {
        try {
          await db.nodes.delete(node.id);
        } catch (cleanupErr) {
          throw new RecoveryError('Create file', err, [
            { id: node.id, label: node.name, step: 'delete orphaned node', error: formatErrorMessage(cleanupErr) },
          ]);
        }
        throw err;
      }
    }
    return node;
  }

  async rename(id: string, newName: string): Promise<Node> {
    const node = await this.getNode(id);
    if (!node) throw new Error('Node not found');
    const updated: Node = {
      ...node,
      name: newName,
      ext: node.kind === 'file' ? getExtension(newName) : '',
      modifiedAt: Date.now(),
    };
    await db.nodes.put(updated);
    return updated;
  }

  private async rollbackCopy(
    createdNodeIds: string[],
    createdBlobIds: string[],
    originalError: unknown,
  ): Promise<never> {
    const failedSteps: RollbackFailure[] = [];
    for (let i = createdBlobIds.length - 1; i >= 0; i--) {
      const blobId = createdBlobIds[i];
      try {
        await db.blobs.delete(blobId);
      } catch (err) {
        failedSteps.push({ id: blobId, step: 'delete copied blob', error: formatErrorMessage(err) });
      }
    }
    for (let i = createdNodeIds.length - 1; i >= 0; i--) {
      const nodeId = createdNodeIds[i];
      try {
        await db.nodes.delete(nodeId);
      } catch (err) {
        failedSteps.push({ id: nodeId, step: 'delete copied node', error: formatErrorMessage(err) });
      }
    }
    if (failedSteps.length > 0) {
      throw new RecoveryError('Copy', originalError, failedSteps, createdNodeIds);
    }
    throw originalError;
  }

  private async copyInternal(
    id: string,
    targetParentId: string | null,
    visited: Set<string>,
    createdNodeIds: string[],
    createdBlobIds: string[],
    newName?: string,
  ): Promise<Node> {
    if (visited.has(id)) {
      throw new Error('Circular folder reference detected during copy');
    }
    visited.add(id);

    const src = await this.getNode(id);
    if (!src) throw new Error('Source not found');

    const name = newName ?? src.name;
    const ext = src.kind === 'file' ? getExtension(name) : '';
    const copyNode: Node = {
      ...src,
      id: makeId(),
      parentId: targetParentId,
      name,
      ext,
      createdAt: Date.now(),
      modifiedAt: Date.now(),
      accessedAt: Date.now(),
      favorite: false,
      origin: 'imported',
      contentId: undefined,
      hash: undefined,
    };

    if (src.kind === 'folder') {
      await db.nodes.add(copyNode);
      createdNodeIds.push(copyNode.id);
      const allChildren = await db.nodes.where('parentId').equals(src.id).toArray();
      const children = src.trashedAt !== null
        ? allChildren
        : allChildren.filter(c => c.trashedAt === null);
      for (const child of children) {
        await this.copyInternal(child.id, copyNode.id, visited, createdNodeIds, createdBlobIds);
      }
      return copyNode;
    }

    await db.nodes.add(copyNode);
    createdNodeIds.push(copyNode.id);
    if (src.contentId) {
      const blob = await this.getContent(src.contentId);
      if (!blob) {
        throw new IntegrityError(
          'MISSING_BLOB',
          `Cannot copy "${src.name}": source file content is missing from storage.`,
          src.id,
        );
      }
      const contentId = await this.saveContent(copyNode.id, blob);
      createdBlobIds.push(contentId);
      copyNode.contentId = contentId;
      copyNode.size = blob.size;
      if (src.hash) {
        await db.nodes.update(copyNode.id, { hash: src.hash });
        copyNode.hash = src.hash;
      }
    }
    return copyNode;
  }

  async copy(id: string, targetParentId: string | null, newName?: string): Promise<Node> {
    return this.withMutationLock(async () => {
      await this.assertValidDestination(targetParentId);
      const createdNodeIds: string[] = [];
      const createdBlobIds: string[] = [];
      try {
        return await this.copyInternal(id, targetParentId, new Set<string>(), createdNodeIds, createdBlobIds, newName);
      } catch (err) {
        return this.rollbackCopy(createdNodeIds, createdBlobIds, err);
      }
    });
  }

  async move(id: string, targetParentId: string | null, newName?: string): Promise<Node> {
    return this.withMutationLock(async () => {
      await db.transaction('rw', db.nodes, async () => {
        const node = await this.getNode(id);
        if (!node) throw new Error('Node not found');
        await this.assertValidMove(id, targetParentId);
        const name = newName ?? node.name;
        const updated: Node = {
          ...node,
          parentId: targetParentId,
          name,
          ext: node.kind === 'file' ? getExtension(name) : '',
          modifiedAt: Date.now(),
        };
        await db.nodes.put(updated);
      });
      const updated = await this.getNode(id);
      if (!updated) throw new Error('Node disappeared after move');
      return updated;
    });
  }

  async trash(id: string): Promise<Node> {
    return this.withMutationLock(() => db.transaction('rw', db.nodes, async () => {
      const root = await this.getNode(id);
      if (!root) throw new Error('Node not found');
      const now = Date.now();
      const ids = await this.collectSubtreeIds(id);
      for (const nodeId of ids) {
        await db.nodes.update(nodeId, { trashedAt: now });
      }
      return (await this.getNode(id)) ?? { ...root, trashedAt: now };
    }));
  }

  async restore(id: string): Promise<Node> {
    return this.withMutationLock(() => db.transaction('rw', db.nodes, async () => {
      const root = await this.getNode(id);
      if (!root) throw new Error('Node not found');
      const ids = await this.collectSubtreeIds(id);
      for (const nodeId of ids) {
        const n = await db.nodes.get(nodeId);
        if (n && n.trashedAt !== null) {
          await db.nodes.update(nodeId, { trashedAt: null });
        }
      }
      return (await this.getNode(id)) ?? { ...root, trashedAt: null };
    }));
  }

  async permanentlyDelete(id: string): Promise<void> {
    await this.permanentlyDeleteMany([id]);
  }

  async permanentlyDeleteMany(ids: string[]): Promise<string[]> {
    if (ids.length === 0) return [];
    return this.withMutationLock(async () => {
      return db.transaction('rw', db.nodes, db.blobs, async () => {
        const allNodes = await db.nodes.toArray();
        const existingRoots = ids.filter(id => allNodes.some(n => n.id === id));
        if (existingRoots.length === 0) return [];
        const deleteIds = new Set(this.collectSubtreeIdsFromNodes(existingRoots, allNodes));
        const survivingContentIds = new Set<string>();
        const targetContentIds = new Set<string>();
        for (const n of allNodes) {
          if (!n.contentId) continue;
          if (deleteIds.has(n.id)) targetContentIds.add(n.contentId);
          else survivingContentIds.add(n.contentId);
        }
        const allBlobs = await db.blobs.toArray();
        const blobIdsToDelete = allBlobs
          .filter(b =>
            !survivingContentIds.has(b.id) &&
            (targetContentIds.has(b.id) || deleteIds.has(b.nodeId)),
          )
          .map(b => b.id);

        if (blobIdsToDelete.length > 0) {
          await db.blobs.bulkDelete(blobIdsToDelete);
        }
        await db.nodes.bulkDelete([...deleteIds]);
        return existingRoots;
      });
    });
  }

  async toggleFavorite(id: string): Promise<Node> {
    const node = await this.getNode(id);
    if (!node) throw new Error('Node not found');
    const updated: Node = { ...node, favorite: !node.favorite };
    await db.nodes.put(updated);
    return updated;
  }

  async touchAccessed(id: string): Promise<void> {
    await db.nodes.update(id, { accessedAt: Date.now() });
  }

  // Narrow update method — whitelisted fields only, UI cannot overwrite id/parentId
  async updateNode(id: string, fields: Partial<Pick<Node, 'name' | 'hash' | 'favorite' | 'modifiedAt'>>): Promise<void> {
    const allowed: Partial<Node> = {};
    if (fields.name !== undefined) allowed.name = fields.name;
    if (fields.hash !== undefined) allowed.hash = fields.hash;
    if (fields.favorite !== undefined) allowed.favorite = fields.favorite;
    if (fields.modifiedAt !== undefined) allowed.modifiedAt = fields.modifiedAt;
    if (Object.keys(allowed).length > 0) {
      await db.nodes.update(id, allowed);
    }
  }

  // ── Blob content ─────────────────────────────────────────

  async saveContent(nodeId: string, blob: Blob): Promise<string> {
    const contentId = makeId();
    await db.transaction('rw', db.nodes, db.blobs, async () => {
      await db.blobs.add({ id: contentId, nodeId, blob });
      await db.nodes.update(nodeId, { contentId, size: blob.size });
    });
    return contentId;
  }

  async getContent(contentId: string): Promise<Blob | null> {
    const entry = await db.blobs.get(contentId);
    return entry?.blob ?? null;
  }

  async deleteContent(contentId: string): Promise<void> {
    await db.blobs.delete(contentId);
  }

  // ── Meta ─────────────────────────────────────────────────

  private seedPromise: Promise<void> | null = null;

  private buildSeedPayload(): { nodes: Node[]; blobsToAdd: BlobContent[] } {
    const { nodes, blobs } = generateSeed();
    const byId = new Map(nodes.map(n => [n.id, n]));
    const blobsToAdd: BlobContent[] = [];
    for (const blob of blobs) {
      const contentId = makeId();
      const node = byId.get(blob.nodeId);
      if (node) {
        node.contentId = contentId;
        node.size = blob.data.length;
      }
      blobsToAdd.push({
        id: contentId,
        nodeId: blob.nodeId,
        blob: new Blob([new Uint8Array(blob.data)]),
      });
    }
    return { nodes, blobsToAdd };
  }

  async isSeeded(): Promise<boolean> {
    const count = await db.nodes.count();
    return count > 0;
  }

  async seedIfEmpty(): Promise<void> {
    if (this.seedPromise) return this.seedPromise;
    this.seedPromise = (async () => {
      await db.transaction('rw', db.nodes, db.blobs, async () => {
        if ((await db.nodes.count()) > 0) return;
        const { nodes, blobsToAdd } = this.buildSeedPayload();
        await db.nodes.bulkAdd(nodes);
        if (blobsToAdd.length > 0) await db.blobs.bulkAdd(blobsToAdd);
      });
    })();
    try {
      await this.seedPromise;
    } catch (err) {
      this.seedPromise = null;
      throw err;
    }
  }

  async resetDemo(): Promise<void> {
    return this.withMutationLock(async () => {
      const { nodes, blobsToAdd } = this.buildSeedPayload();

      await db.transaction('rw', db.nodes, db.blobs, async () => {
        const allNodes = await db.nodes.toArray();
        const demoNodes = allNodes.filter(n => n.origin === 'demo');
        const survivingNodes = allNodes.filter(n => n.origin !== 'demo');

        const demoNodeIds = new Set(demoNodes.map(n => n.id));
        const survivingContentIds = new Set(
          survivingNodes.map(n => n.contentId).filter((id): id is string => Boolean(id)),
        );
        const demoContentIds = new Set(
          demoNodes
            .map(n => n.contentId)
            .filter((id): id is string => Boolean(id) && !survivingContentIds.has(id!)),
        );

        // Reparent surviving user/imported nodes whose parent demo folder is being removed
        const reparentUpdates: Promise<number>[] = [];
        for (const n of survivingNodes) {
          if (n.parentId && demoNodeIds.has(n.parentId)) {
            reparentUpdates.push(db.nodes.update(n.id, { parentId: null }));
          }
        }
        if (reparentUpdates.length > 0) {
          await Promise.all(reparentUpdates);
        }

        const allBlobs = await db.blobs.toArray();
        const blobIdsToDelete = allBlobs
          .filter(b =>
            !survivingContentIds.has(b.id) &&
            (demoContentIds.has(b.id) || demoNodeIds.has(b.nodeId)),
          )
          .map(b => b.id);

        if (blobIdsToDelete.length > 0) {
          await db.blobs.bulkDelete(blobIdsToDelete);
        }
        if (demoNodeIds.size > 0) {
          await db.nodes.bulkDelete([...demoNodeIds]);
        }

        await db.nodes.bulkAdd(nodes);
        if (blobsToAdd.length > 0) {
          await db.blobs.bulkAdd(blobsToAdd);
        }
      });

      this.seedPromise = Promise.resolve();
    });
  }
}

export const adapter = new DexieAdapter();
