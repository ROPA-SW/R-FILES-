import { copyWithConflictResolution, moveWithConflictResolution } from '../src/core/fs/operations-base';
import type { FileSystemAdapter } from '../src/core/fs/types';
import { TaskManager, type TaskStore } from '../src/core/tasks/manager';
import type { Task } from '../src/core/tasks/types';
import { folderSizes, analyzeStorage } from '../src/core/fs/storage';
import { findDuplicates } from '../src/core/fs/duplicates';
import { previewBatchRename, DEFAULT_RULE } from '../src/core/fs/batchRename';
import type { Node } from '../src/types';

let passed = 0;
let failed = 0;
const failures: string[] = [];

async function test(name: string, fn: () => boolean | Promise<boolean>) {
  try {
    const ok = await fn();
    if (ok) { console.log(`PASS: ${name}`); passed++; }
    else { console.log(`FAIL: ${name}`); failed++; failures.push(name); }
  } catch (e) {
    console.log(`ERROR: ${name} — ${e instanceof Error ? e.message : String(e)}`);
    failed++;
    failures.push(name);
  }
}

function makeNode(overrides: Partial<Node> = {}): Node {
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    parentId: null,
    name: 'file.txt',
    kind: 'file',
    size: 100,
    mime: 'text/plain',
    ext: 'txt',
    createdAt: now,
    modifiedAt: now,
    accessedAt: now,
    favorite: false,
    trashedAt: null,
    origin: 'imported',
    ...overrides,
  };
}

function createMemoryAdapter(initialNodes: Node[], options?: { failCopy?: boolean }): {
  fs: FileSystemAdapter;
  nodes: Map<string, Node>;
  renamedIds: string[];
} {
  const nodes = new Map<string, Node>(initialNodes.map(n => [n.id, { ...n }]));
  const renamedIds: string[] = [];

  const isDescendant = (nodeId: string, candidateId: string | null): boolean => {
    const visited = new Set<string>([nodeId]);
    let cur = candidateId ? nodes.get(candidateId) : undefined;
    while (cur) {
      if (visited.has(cur.id)) return true;
      visited.add(cur.id);
      cur = cur.parentId ? nodes.get(cur.parentId) : undefined;
    }
    return false;
  };

  const fs = {
    listChildren: async (parentId: string | null) =>
      [...nodes.values()].filter(n => n.parentId === parentId && n.trashedAt === null),
    listAll: async (includeTrashed = false) =>
      [...nodes.values()].filter(n => includeTrashed || n.trashedAt === null),
    getNode: async (id: string) => nodes.get(id) ?? null,
    rename: async (id: string, newName: string) => {
      const n = nodes.get(id);
      if (!n) throw new Error('Node not found');
      renamedIds.push(id);
      const updated = { ...n, name: newName };
      nodes.set(id, updated);
      return updated;
    },
    copy: async (id: string, targetParentId: string | null, newName?: string) => {
      if (options?.failCopy) throw new Error('Simulated copy failure');
      const src = nodes.get(id);
      if (!src) throw new Error('Source not found');
      const copied = {
        ...src,
        id: crypto.randomUUID(),
        parentId: targetParentId,
        name: newName ?? src.name,
      };
      nodes.set(copied.id, copied);
      return copied;
    },
    move: async (id: string, targetParentId: string | null, newName?: string) => {
      const src = nodes.get(id);
      if (!src) throw new Error('Source not found');
      if (targetParentId !== null && (id === targetParentId || isDescendant(id, targetParentId))) {
        throw new Error('Cannot move a folder into one of its subfolders');
      }
      const moved = { ...src, parentId: targetParentId, name: newName ?? src.name };
      nodes.set(id, moved);
      return moved;
    },
  } as unknown as FileSystemAdapter;

  return { fs, nodes, renamedIds };
}

function createMemoryTaskStore(): TaskStore {
  const map = new Map<string, Task>();
  return {
    getAll: async () => [...map.values()],
    get: async (id) => map.get(id),
    add: async (task) => { map.set(task.id, { ...task }); },
    put: async (task) => { map.set(task.id, { ...task }); },
    update: async (id, changes) => {
      const existing = map.get(id);
      if (existing) map.set(id, { ...existing, ...changes });
    },
  };
}

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

async function run() {
  console.log('=== COPY / MOVE RELIABILITY TESTS ===\n');

  await test('copyWithConflictResolution does not rename original on copy success', async () => {
    const src = makeNode({ id: 'src', parentId: null, name: 'doc.txt' });
    const existing = makeNode({ id: 'existing', parentId: 'dest', name: 'doc.txt' });
    const dest = makeNode({ id: 'dest', parentId: null, kind: 'folder', name: 'Dest', ext: '' });
    const { fs, nodes, renamedIds } = createMemoryAdapter([src, existing, dest]);

    const res = await copyWithConflictResolution('src', 'dest', fs);
    return res.wasConflict
      && res.resolvedName === 'doc (1).txt'
      && res.node.name === 'doc (1).txt'
      && nodes.get('src')?.name === 'doc.txt'
      && renamedIds.length === 0;
  });

  await test('copyWithConflictResolution leaves original untouched on copy failure', async () => {
    const src = makeNode({ id: 'src', parentId: null, name: 'doc.txt' });
    const existing = makeNode({ id: 'existing', parentId: 'dest', name: 'doc.txt' });
    const dest = makeNode({ id: 'dest', parentId: null, kind: 'folder', name: 'Dest', ext: '' });
    const { fs, nodes, renamedIds } = createMemoryAdapter([src, existing, dest], { failCopy: true });

    let threw = false;
    try {
      await copyWithConflictResolution('src', 'dest', fs);
    } catch {
      threw = true;
    }
    return threw && nodes.get('src')?.name === 'doc.txt' && renamedIds.length === 0;
  });

  await test('moveWithConflictResolution rejects indirect folder cycle without renaming source', async () => {
    const docs = makeNode({ id: 'docs', parentId: null, kind: 'folder', name: 'Documents', ext: '' });
    const projects = makeNode({ id: 'projects', parentId: 'docs', kind: 'folder', name: 'Projects', ext: '' });
    const website = makeNode({ id: 'website', parentId: 'projects', kind: 'folder', name: 'Website', ext: '' });
    const conflict = makeNode({ id: 'conflict', parentId: 'website', kind: 'folder', name: 'Documents', ext: '' });
    const { fs, nodes, renamedIds } = createMemoryAdapter([docs, projects, website, conflict]);

    let threw = false;
    try {
      await moveWithConflictResolution('docs', 'website', fs);
    } catch {
      threw = true;
    }
    return threw && nodes.get('docs')?.parentId === null && nodes.get('docs')?.name === 'Documents' && renamedIds.length === 0;
  });

  await test('moveWithConflictResolution resolves filename conflict cleanly', async () => {
    const a = makeNode({ id: 'a', parentId: 'src', name: 'report.txt' });
    const b = makeNode({ id: 'b', parentId: 'dst', name: 'report.txt' });
    const src = makeNode({ id: 'src', parentId: null, kind: 'folder', name: 'Src', ext: '' });
    const dst = makeNode({ id: 'dst', parentId: null, kind: 'folder', name: 'Dst', ext: '' });
    const { fs, nodes } = createMemoryAdapter([src, dst, a, b]);

    const res = await moveWithConflictResolution('a', 'dst', fs);
    return res.wasConflict && res.resolvedName === 'report (1).txt' && nodes.get('a')?.parentId === 'dst';
  });

  console.log('\n=== TASK QUEUE RELIABILITY TESTS ===\n');

  await test('TaskManager executes tasks sequentially when maxConcurrency = 1', async () => {
    const tm = new TaskManager({ store: createMemoryTaskStore(), maxConcurrency: 1 });
    const events: string[] = [];
    const p1 = tm.runTask({ kind: 'bulk', label: 'T1' }, async (_t, { progress }) => {
      events.push('T1:start');
      await progress(0.5);
      await sleep(30);
      events.push('T1:end');
      return { summary: 'done1' };
    });
    const p2 = tm.runTask({ kind: 'bulk', label: 'T2' }, async () => {
      events.push('T2:start');
      await sleep(10);
      events.push('T2:end');
      return { summary: 'done2' };
    });
    await Promise.all([p1, p2]);
    return events.join(',') === 'T1:start,T1:end,T2:start,T2:end';
  });

  await test('TaskManager respects maxConcurrency = 2 and handles out-of-order completion', async () => {
    const tm = new TaskManager({ store: createMemoryTaskStore(), maxConcurrency: 2 });
    let active = 0;
    let maxSeen = 0;
    const finished: string[] = [];

    const p1 = tm.runTask({ kind: 'bulk', label: 'Slow' }, async () => {
      active++; maxSeen = Math.max(maxSeen, active);
      await sleep(60);
      active--; finished.push('Slow');
      return {};
    });
    const p2 = tm.runTask({ kind: 'bulk', label: 'Fast' }, async () => {
      active++; maxSeen = Math.max(maxSeen, active);
      await sleep(15);
      active--; finished.push('Fast');
      return {};
    });
    const p3 = tm.runTask({ kind: 'bulk', label: 'Third' }, async () => {
      active++; maxSeen = Math.max(maxSeen, active);
      await sleep(10);
      active--; finished.push('Third');
      return {};
    });

    await Promise.all([p1, p2, p3]);
    return maxSeen === 2 && finished[0] === 'Fast' && finished.length === 3;
  });

  await test('TaskManager cancels queued task before execution', async () => {
    const tm = new TaskManager({ store: createMemoryTaskStore(), maxConcurrency: 1 });
    let ranSecond = false;
    let releaseFirst!: () => void;
    const p1 = tm.runTask({ kind: 'bulk', label: 'First' }, async () => {
      await new Promise<void>(r => { releaseFirst = r; });
      return {};
    });
    await sleep(10);
    const p2 = tm.runTask({ kind: 'bulk', label: 'Second' }, async () => {
      ranSecond = true;
      return {};
    });
    await sleep(10);
    const all = await tm.getAll();
    const second = all.find(t => t.label === 'Second')!;
    await tm.cancelTask(second.id);
    releaseFirst();

    let secondCancelled = false;
    try { await p2; } catch (e) { secondCancelled = (e as Error).message === 'CANCELLED'; }
    await p1;
    return secondCancelled && !ranSecond;
  });

  await test('TaskManager aborts running task via AbortSignal', async () => {
    const tm = new TaskManager({ store: createMemoryTaskStore(), maxConcurrency: 1 });
    let sawAbort = false;
    const p = tm.runTask({ kind: 'bulk', label: 'Abortable' }, async (task, { signal }) => {
      await sleep(10);
      void tm.cancelTask(task.id);
      await sleep(30);
      sawAbort = signal.aborted;
      if (signal.aborted) throw new Error('CANCELLED');
      return {};
    });
    let rejected = false;
    try { await p; } catch (e) { rejected = (e as Error).message === 'CANCELLED'; }
    return rejected && sawAbort;
  });

  await test('TaskManager recovers queue after task failure', async () => {
    const tm = new TaskManager({ store: createMemoryTaskStore(), maxConcurrency: 1 });
    const p1 = tm.runTask({ kind: 'bulk', label: 'Fails' }, async () => {
      throw new Error('boom');
    });
    const p2 = tm.runTask({ kind: 'bulk', label: 'Recovers' }, async () => {
      return { summary: 'ok' };
    });
    let failedFirst = false;
    try { await p1; } catch { failedFirst = true; }
    const res2 = await p2;
    return failedFirst && res2.task.state === 'done';
  });

  console.log('\n=== STORAGE CYCLE & DUPLICATE TESTS ===\n');

  await test('folderSizes and analyzeStorage handle circular parent chains safely', () => {
    const a = makeNode({ id: 'a', parentId: 'b', kind: 'folder', name: 'A', ext: '', size: 0 });
    const b = makeNode({ id: 'b', parentId: 'a', kind: 'folder', name: 'B', ext: '', size: 0 });
    const f = makeNode({ id: 'f', parentId: 'b', kind: 'file', name: 'x.txt', size: 42 });
    const sizes = folderSizes([a, b, f]);
    const analysis = analyzeStorage([a, b, f]);
    return sizes.size === 2 && analysis.totalBytes === 42;
  });

  await test('findDuplicates reuses existing hash and separates confirmed vs probable', async () => {
    const n1 = makeNode({ id: 'n1', size: 100, hash: 'abc123', name: 'a.txt' });
    const n2 = makeNode({ id: 'n2', size: 100, hash: 'abc123', name: 'b.txt' });
    const n3 = makeNode({ id: 'n3', size: 200, name: 'photo.jpg' });
    const n4 = makeNode({ id: 'n4', size: 200, name: 'photo (1).jpg' });
    const groups = await findDuplicates([n1, n2, n3, n4], async () => null);
    const confirmed = groups.find(g => g.confidence === 'confirmed');
    const probable = groups.find(g => g.confidence === 'probable');
    return Boolean(confirmed && confirmed.nodes.length === 2 && probable && probable.nodes.length === 2);
  });

  await test('previewBatchRename rejects backslash in target filename', () => {
    const { previews } = previewBatchRename(
      [{ id: '1', name: 'doc.txt', kind: 'file' }],
      { ...DEFAULT_RULE, prefix: 'bad\\name-' },
      new Set(['doc.txt']),
    );
    return previews.length === 1 && Boolean(previews[0].invalid);
  });

  console.log(`\n=== RESULTS: ${passed} PASS, ${failed} FAIL ===`);
  if (failures.length) console.log('FAILURES:\n' + failures.join('\n'));
  process.exit(failed > 0 ? 1 : 0);
}

run();
