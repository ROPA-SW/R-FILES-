import { adapter } from './adapter';
import type { FileSystemAdapter } from './types';
import type { Node } from '../../types';
import { splitName, joinName } from '../utils/format';

export class NameConflictError extends Error {
  constructor(public existing: Node) {
    super(`"${existing.name}" already exists in this folder`);
  }
}

/**
 * Canonical sibling-name comparison key: Unicode NFC normalization + lowercasing.
 * Prevents visually identical composed/decomposed Unicode names from colliding.
 */
export function normalizeNameKey(name: string): string {
  return name.normalize('NFC').toLowerCase();
}

export async function resolveConflictName(
  parentId: string | null,
  desiredName: string,
  excludeId?: string,
  fsAdapter: FileSystemAdapter = adapter,
): Promise<string> {
  const siblings = (await fsAdapter.listChildren(parentId)).filter(n => n.id !== excludeId);
  const names = new Set(siblings.map(n => normalizeNameKey(n.name)));
  if (!names.has(normalizeNameKey(desiredName))) return desiredName;

  const { base, ext } = splitName(desiredName);
  let counter = 1;
  while (counter < 100_000) {
    const candidate = joinName(`${base} (${counter})`, ext);
    if (!names.has(normalizeNameKey(candidate))) return candidate;
    counter++;
  }
  throw new Error(`Could not resolve unique name for "${desiredName}"`);
}

export async function createWithConflictResolution(
  parentId: string | null,
  name: string,
  kind: 'file' | 'folder',
  fsAdapter: FileSystemAdapter = adapter,
): Promise<{ node: Node; resolvedName: string; wasConflict: boolean }> {
  const resolvedName = await resolveConflictName(parentId, name, undefined, fsAdapter);
  const node = await fsAdapter.create({ parentId, name: resolvedName, kind, origin: 'imported' });
  return { node, resolvedName, wasConflict: resolvedName !== name };
}

export async function renameWithConflictResolution(
  id: string,
  newName: string,
  fsAdapter: FileSystemAdapter = adapter,
): Promise<{ node: Node; resolvedName: string; wasConflict: boolean }> {
  const node = await fsAdapter.getNode(id);
  if (!node) throw new Error('Node not found');
  const resolvedName = await resolveConflictName(node.parentId, newName, id, fsAdapter);
  const updated = await fsAdapter.rename(id, resolvedName);
  return { node: updated, resolvedName, wasConflict: resolvedName !== newName };
}

export async function copyWithConflictResolution(
  id: string,
  targetParentId: string | null,
  fsAdapter: FileSystemAdapter = adapter,
): Promise<{ node: Node; resolvedName: string; wasConflict: boolean }> {
  const src = await fsAdapter.getNode(id);
  if (!src) throw new Error('Source not found');
  const resolvedName = await resolveConflictName(targetParentId, src.name, undefined, fsAdapter);
  const copy = await fsAdapter.copy(id, targetParentId, resolvedName);
  return { node: copy, resolvedName, wasConflict: resolvedName !== src.name };
}

export async function moveWithConflictResolution(
  id: string,
  targetParentId: string | null,
  fsAdapter: FileSystemAdapter = adapter,
): Promise<{ node: Node; resolvedName: string; wasConflict: boolean }> {
  const src = await fsAdapter.getNode(id);
  if (!src) throw new Error('Source not found');
  if (src.parentId === targetParentId) {
    return { node: src, resolvedName: src.name, wasConflict: false };
  }
  const resolvedName = await resolveConflictName(targetParentId, src.name, id, fsAdapter);
  const moved = await fsAdapter.move(id, targetParentId, resolvedName);
  return { node: moved, resolvedName, wasConflict: resolvedName !== src.name };
}

export async function importFiles(
  parentId: string | null,
  files: FileList,
  fsAdapter: FileSystemAdapter = adapter,
): Promise<Node[]> {
  const imported: Node[] = [];
  for (const file of Array.from(files)) {
    const resolvedName = await resolveConflictName(parentId, file.name, undefined, fsAdapter);
    const node = await fsAdapter.create({
      parentId,
      name: resolvedName,
      kind: 'file',
      mime: file.type || undefined,
      size: file.size,
      blob: file,
      origin: 'imported',
    });
    imported.push(node);
  }
  return imported;
}
