import { buildEntries, compareFolders, descendantIds } from '../src/core/fs/compare';
import type { Node } from '../src/types';

let passed = 0;
let failed = 0;
const failures: string[] = [];

function test(name: string, fn: () => boolean) {
  try {
    if (fn()) { console.log(`PASS: ${name}`); passed++; }
    else { console.log(`FAIL: ${name}`); failed++; failures.push(name); }
  } catch (e) {
    console.log(`ERROR: ${name} — ${(e as Error).message}`); failed++; failures.push(name);
  }
}

function makeNode(overrides: Partial<Node> = {}): Node {
  return {
    id: crypto.randomUUID(),
    parentId: null,
    name: 'test.txt',
    kind: 'file',
    size: 1024,
    mime: 'text/plain',
    ext: 'txt',
    createdAt: Date.now(),
    modifiedAt: Date.now(),
    accessedAt: Date.now(),
    favorite: false,
    trashedAt: null,
    origin: 'demo',
    ...overrides,
  };
}

console.log('=== FOLDER COMPARISON TESTS ===\n');

// Build a simple folder structure
const rootA = makeNode({ id: 'rootA', kind: 'folder', name: 'FolderA', ext: '' });
const fileA1 = makeNode({ id: 'a1', parentId: 'rootA', name: 'report.pdf', size: 1000, hash: 'hash1' });
const fileA2 = makeNode({ id: 'a2', parentId: 'rootA', name: 'notes.txt', size: 500 });
const subFolderA = makeNode({ id: 'subA', parentId: 'rootA', kind: 'folder', name: 'docs', ext: '' });
const fileA3 = makeNode({ id: 'a3', parentId: 'subA', name: 'deep.txt', size: 200, modifiedAt: 1000000 });

const rootB = makeNode({ id: 'rootB', kind: 'folder', name: 'FolderB', ext: '' });
const fileB1 = makeNode({ id: 'b1', parentId: 'rootB', name: 'report.pdf', size: 1000, hash: 'hash1' }); // identical by hash
const fileB2 = makeNode({ id: 'b2', parentId: 'rootB', name: 'notes.txt', size: 600 }); // different size
const fileB3 = makeNode({ id: 'b3', parentId: 'rootB', name: 'extra.txt', size: 300 }); // only in B
const subFolderB = makeNode({ id: 'subB', parentId: 'rootB', kind: 'folder', name: 'docs', ext: '' });
const fileB4 = makeNode({ id: 'b4', parentId: 'subB', name: 'deep.txt', size: 200, modifiedAt: 1000000 }); // identical by size+time

// Only-in-A file: exists in A but not B at same path
const fileA4 = makeNode({ id: 'a4', parentId: 'rootA', name: 'only-a.txt', size: 100 });

const allNodes = [rootA, fileA1, fileA2, fileA4, subFolderA, fileA3, rootB, fileB1, fileB2, fileB3, subFolderB, fileB4];

test('buildEntries walks nested structure with relative paths', () => {
  const entries = buildEntries(allNodes, 'rootA');
  const paths = entries.map(e => e.relPath);
  return paths.includes('report.pdf')
    && paths.includes('notes.txt')
    && paths.includes('docs')
    && paths.includes('docs/deep.txt');
});

test('compareFolders: identical by hash', () => {
  const entriesA = buildEntries(allNodes, 'rootA');
  const entriesB = buildEntries(allNodes, 'rootB');
  const diff = compareFolders(entriesA, entriesB);
  const reportIdentical = diff.identical.find(i => i.a.relPath === 'report.pdf');
  return reportIdentical !== undefined && reportIdentical.basis === 'hash';
});

test('compareFolders: different by size', () => {
  const entriesA = buildEntries(allNodes, 'rootA');
  const entriesB = buildEntries(allNodes, 'rootB');
  const diff = compareFolders(entriesA, entriesB);
  const notesDiff = diff.different.find(d => d.a.relPath === 'notes.txt');
  return notesDiff !== undefined && notesDiff.reason === 'size';
});

test('compareFolders: only in A', () => {
  const entriesA = buildEntries(allNodes, 'rootA');
  const entriesB = buildEntries(allNodes, 'rootB');
  const diff = compareFolders(entriesA, entriesB);
  return diff.onlyInA.some(e => e.relPath === 'only-a.txt');
});

test('compareFolders: only in B', () => {
  const entriesA = buildEntries(allNodes, 'rootA');
  const entriesB = buildEntries(allNodes, 'rootB');
  const diff = compareFolders(entriesA, entriesB);
  return diff.onlyInB.some(e => e.relPath === 'extra.txt');
});

test('compareFolders: case-insensitive path matching', () => {
  const nodeA = makeNode({ id: 'ca', parentId: 'rootA', name: 'Report.PDF', size: 1000 });
  const nodeB = makeNode({ id: 'cb', parentId: 'rootB', name: 'report.pdf', size: 1000, modifiedAt: nodeA.modifiedAt });
  const entriesA = [{ node: nodeA, relPath: 'Report.PDF' }];
  const entriesB = [{ node: nodeB, relPath: 'report.pdf' }];
  const diff = compareFolders(entriesA, entriesB);
  return diff.probable.length === 1 && diff.identical.length === 0 && diff.onlyInA.length === 0 && diff.onlyInB.length === 0;
});

test('compareFolders: folders excluded from identical list', () => {
  const entriesA = buildEntries(allNodes, 'rootA');
  const entriesB = buildEntries(allNodes, 'rootB');
  const diff = compareFolders(entriesA, entriesB);
  const folderInIdentical = diff.identical.some(i => i.a.node.kind === 'folder');
  const folderInDifferent = diff.different.some(d => d.a.node.kind === 'folder');
  return !folderInIdentical && !folderInDifferent;
});

test('compareFolders: size-and-time match classified as probable (unverified), not identical', () => {
  const entriesA = buildEntries(allNodes, 'rootA');
  const entriesB = buildEntries(allNodes, 'rootB');
  const diff = compareFolders(entriesA, entriesB);
  const inIdentical = diff.identical.some(i => i.a.relPath.includes('deep.txt'));
  const inProbable = diff.probable.find(i => i.a.relPath.includes('deep.txt'));
  return !inIdentical && inProbable !== undefined && inProbable.basis === 'size-and-time';
});

test('buildEntries and descendantIds terminate safely on circular folder graph', () => {
  const cycA = makeNode({ id: 'cycA', parentId: 'cycB', kind: 'folder', name: 'A', ext: '' });
  const cycB = makeNode({ id: 'cycB', parentId: 'cycA', kind: 'folder', name: 'B', ext: '' });
  const cycFile = makeNode({ id: 'cycFile', parentId: 'cycB', kind: 'file', name: 'leaf.txt' });
  const entries = buildEntries([cycA, cycB, cycFile], 'cycA');
  const ids = descendantIds([cycA, cycB, cycFile], 'cycA');
  return entries.some(e => e.relPath === 'B/leaf.txt') && ids.has('cycA') && ids.has('cycB') && ids.has('cycFile');
});

console.log(`\n=== RESULTS: ${passed} PASS, ${failed} FAIL ===`);
if (failures.length) console.log('FAILURES:\n' + failures.join('\n'));
process.exit(failed > 0 ? 1 : 0);
