// Bench utilities — dev builds only, never in production bundle
import type { Node } from '../src/types';

function seededRng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

export function generateNodes(count: number): Node[] {
  const rng = seededRng(42);
  const exts = ['txt', 'pdf', 'jpg', 'mp4', 'zip', 'md', 'png', 'mp3'];
  const nodes: Node[] = [];
  const folderCount = Math.floor(count / 20);
  const folders: string[] = [];
  const now = Date.now();

  for (let i = 0; i < folderCount; i++) {
    const id = 'bench-folder-' + i;
    folders.push(id);
    nodes.push({
      id, parentId: i === 0 ? null : folders[Math.floor(rng() * i)],
      name: 'folder-' + i, kind: 'folder', size: 0, mime: '', ext: '',
      createdAt: now - Math.floor(rng() * 365) * 86400000,
      modifiedAt: now - Math.floor(rng() * 365) * 86400000,
      accessedAt: now, favorite: rng() > 0.95,
      trashedAt: null, origin: 'demo',
    });
  }
  for (let i = folderCount; i < count; i++) {
    const ext = exts[Math.floor(rng() * exts.length)];
    nodes.push({
      id: 'bench-file-' + i,
      parentId: folders[Math.floor(rng() * folders.length)],
      name: 'file-' + i + '.' + ext, kind: 'file',
      size: Math.floor(rng() * 50 * 1024 * 1024),
      mime: '', ext,
      createdAt: now - Math.floor(rng() * 730) * 86400000,
      modifiedAt: now - Math.floor(rng() * 730) * 86400000,
      accessedAt: now, favorite: rng() > 0.98,
      trashedAt: null, origin: 'demo',
    });
  }
  return nodes;
}

export async function timeIt(label: string, fn: () => Promise<unknown> | unknown) {
  const start = performance.now();
  const result = await fn();
  const ms = Math.round(performance.now() - start);
  return { label, ms, result };
}
