import { parseQuery, parseSize, matchesQuery, fuzzyMatch, rankResults, type SearchQuery } from '../src/core/search/query';
import { categoryOf, detectMismatch } from '../src/core/fs/classify';
import { findDuplicates, type DuplicateGroup } from '../src/core/fs/duplicates';
import { analyzeStorage } from '../src/core/fs/storage';
import type { Node } from '../src/types';

// ── Test helpers ────────────────────────────────────────

function makeNode(overrides: Partial<Node> = {}): Node {
  return {
    id: crypto.randomUUID(),
    parentId: null,
    name: 'test.txt',
    kind: 'file',
    size: 1024,
    mime: 'text/plain',
    ext: 'txt',
    createdAt: Date.now() - 10 * 86400000,
    modifiedAt: Date.now() - 5 * 86400000,
    accessedAt: Date.now(),
    favorite: false,
    trashedAt: null,
    origin: 'demo',
    ...overrides,
  };
}

let passed = 0;
let failed = 0;
const failures: string[] = [];

function test(name: string, fn: () => boolean | Promise<boolean>) {
  return Promise.resolve()
    .then(fn)
    .then(result => {
      if (result) { console.log(`PASS: ${name}`); passed++; }
      else { console.log(`FAIL: ${name}`); failed++; failures.push(name); }
    })
    .catch(e => { console.log(`ERROR: ${name} — ${e.message}`); failed++; failures.push(name); });
}

async function run() {
  console.log('=== SEARCH PARSER TESTS ===\n');

  await test('type:pdf size:>10mb modified:30d parses correctly', () => {
    const q = parseQuery('type:pdf size:>10mb modified:30d');
    return q.type === 'pdf'
      && q.sizeMin === 10 * 1024 * 1024
      && q.modifiedWithinDays === 30;
  });

  await test('size:1mb..5mb parses both bounds', () => {
    const q = parseQuery('size:1mb..5mb');
    return q.sizeMin === 1024 * 1024 && q.sizeMax === 5 * 1024 * 1024;
  });

  await test('modified:>90d sets older-than, not within', () => {
    const q = parseQuery('modified:>90d');
    return q.modifiedOlderThanDays === 90 && q.modifiedWithinDays === undefined;
  });

  await test('modified:<7d sets within 7 days', () => {
    const q = parseQuery('modified:<7d');
    return q.modifiedWithinDays === 7;
  });

  await test('"annual report" is one exact phrase', () => {
    const q = parseQuery('"annual report"');
    return q.exactPhrases.length === 1 && q.exactPhrases[0] === 'annual report' && q.text.length === 0;
  });

  await test('unknown:thing falls back to text, does not crash', () => {
    const q = parseQuery('unknown:thing');
    return q.text.includes('unknown:thing');
  });

  await test('is:fav sets favorite', () => {
    const q = parseQuery('is:fav');
    return q.favorite === true;
  });

  await test('is:banana sets nothing', () => {
    const q = parseQuery('is:banana');
    return q.favorite === undefined && q.kind === undefined && q.trashed === undefined;
  });

  await test('is:trashed sets trashed filter', () => {
    const q = parseQuery('is:trashed');
    return q.trashed === true;
  });

  await test('~notes sets fuzzy term', () => {
    const q = parseQuery('~notes');
    return q.fuzzy.length === 1 && q.fuzzy[0] === 'notes';
  });

  await test('created:>30d sets createdOlderThanDays', () => {
    const q = parseQuery('created:>30d');
    return q.createdOlderThanDays === 30;
  });

  await test('origin:imported sets origin filter', () => {
    const q = parseQuery('origin:imported');
    return q.origin === 'imported';
  });

  await test('case:sensitive sets caseSensitive', () => {
    const q = parseQuery('case:sensitive');
    return q.caseSensitive === true;
  });

  await test('ext:pdf sets ext filter', () => {
    const q = parseQuery('ext:pdf');
    return q.ext === 'pdf';
  });

  await test('parseSize("10mb") = 10485760', () => {
    return parseSize('10mb') === 10 * 1024 * 1024;
  });

  await test('parseSize("500kb") = 512000', () => {
    return parseSize('500kb') === 500 * 1024;
  });

  await test('parseSize("invalid") = null', () => {
    return parseSize('invalid') === null;
  });

  console.log('\n=== FUZZY MATCH TESTS ===\n');

  await test('fuzzyMatch("notes.txt", "notes") = true', () => {
    return fuzzyMatch('notes.txt', 'notes') === true;
  });

  await test('fuzzyMatch("notes.txt", "nt") = true (subsequence)', () => {
    return fuzzyMatch('notes.txt', 'nt') === true;
  });

  await test('fuzzyMatch("notes.txt", "xyz") = false', () => {
    return fuzzyMatch('notes.txt', 'xyz') === false;
  });

  await test('fuzzyMatch is case-insensitive', () => {
    return fuzzyMatch('Notes.txt', 'notes') === true;
  });

  console.log('\n=== MATCHES QUERY TESTS ===\n');

  const pdfNode = makeNode({ name: 'report.pdf', ext: 'pdf', size: 20 * 1024 * 1024, mime: 'application/pdf' });
  const recentNode = makeNode({ name: 'recent.txt', modifiedAt: Date.now() - 5 * 86400000 });
  const oldNode = makeNode({ name: 'old.txt', modifiedAt: Date.now() - 100 * 86400000 });
  const favNode = makeNode({ name: 'fav.txt', favorite: true });
  const trashedNode = makeNode({ name: 'deleted.txt', trashedAt: Date.now() });
  const importedNode = makeNode({ name: 'imported.pdf', ext: 'pdf', origin: 'imported' });
  const folderNode = makeNode({ name: 'MyFolder', kind: 'folder', ext: '', size: 0 });

  await test('type:pdf matches PDF node', () => {
    const q = parseQuery('type:pdf');
    return matchesQuery(pdfNode, q) === true;
  });

  await test('type:pdf does NOT match txt node', () => {
    const q = parseQuery('type:pdf');
    return matchesQuery(recentNode, q) === false;
  });

  await test('size:>10mb matches large file', () => {
    const q = parseQuery('size:>10mb');
    return matchesQuery(pdfNode, q) === true;
  });

  await test('size:>10mb does NOT match small file', () => {
    const q = parseQuery('size:>10mb');
    return matchesQuery(recentNode, q) === false;
  });

  await test('modified:30d matches recent file', () => {
    const q = parseQuery('modified:30d');
    return matchesQuery(recentNode, q) === true;
  });

  await test('modified:30d does NOT match old file', () => {
    const q = parseQuery('modified:30d');
    return matchesQuery(oldNode, q) === false;
  });

  await test('modified:>90d matches old file', () => {
    const q = parseQuery('modified:>90d');
    return matchesQuery(oldNode, q) === true;
  });

  await test('is:fav matches favorite node', () => {
    const q = parseQuery('is:fav');
    return matchesQuery(favNode, q) === true;
  });

  await test('Trashed excluded by default', () => {
    const q = parseQuery('');
    return matchesQuery(trashedNode, q) === false;
  });

  await test('is:trashed includes trashed nodes', () => {
    const q = parseQuery('is:trashed');
    return matchesQuery(trashedNode, q) === true;
  });

  await test('origin:imported matches imported node', () => {
    const q = parseQuery('origin:imported');
    return matchesQuery(importedNode, q) === true;
  });

  await test('is:folder matches folder node', () => {
    const q = parseQuery('is:folder');
    return matchesQuery(folderNode, q) === true;
  });

  await test('Empty query matches all non-trashed', () => {
    const q = parseQuery('');
    return matchesQuery(recentNode, q) === true && matchesQuery(pdfNode, q) === true;
  });

  await test('Text search matches filename', () => {
    const q = parseQuery('report');
    return matchesQuery(pdfNode, q) === true;
  });

  await test('Exact phrase matches', () => {
    const node = makeNode({ name: 'annual report 2024.pdf' });
    const q = parseQuery('"annual report"');
    return matchesQuery(node, q) === true;
  });

  console.log('\n=== CLASSIFY TESTS ===\n');

  await test('categoryOf(pdf) = document', () => {
    return categoryOf({ kind: 'file', ext: 'pdf' }) === 'document';
  });

  await test('categoryOf(folder) = folder', () => {
    return categoryOf({ kind: 'folder', ext: '' }) === 'folder';
  });

  await test('categoryOf(png) = image', () => {
    return categoryOf({ kind: 'file', ext: 'png' }) === 'image';
  });

  await test('categoryOf(zip) = archive', () => {
    return categoryOf({ kind: 'file', ext: 'zip' }) === 'archive';
  });

  await test('categoryOf(unknown) = other', () => {
    return categoryOf({ kind: 'file', ext: 'xyz123' }) === 'other';
  });

  await test('detectMismatch: .pdf with wrong mime', () => {
    return detectMismatch('file.pdf', 'text/plain') !== null;
  });

  await test('detectMismatch: .pdf with correct mime = null', () => {
    return detectMismatch('file.pdf', 'application/pdf') === null;
  });

  await test('detectMismatch: .png with text mime', () => {
    return detectMismatch('image.png', 'text/plain') !== null;
  });

  console.log('\n=== DUPLICATES TESTS ===\n');

  const dup1 = makeNode({ name: 'notes.txt', size: 1800 });
  const dup2 = makeNode({ name: 'notes.txt', size: 1800, parentId: 'other-folder' });
  const unique = makeNode({ name: 'unique.txt', size: 9999 });
  const sameSizeDiffName1 = makeNode({ name: 'a.txt', size: 5000 });
  const sameSizeDiffName2 = makeNode({ name: 'b.txt', size: 5000 });

  const getContentNone = async () => null;

  await test('Same name+size = probable duplicate', async () => {
    const groups = await findDuplicates([dup1, dup2, unique], getContentNone);
    return groups.length === 1
      && groups[0].confidence === 'probable'
      && groups[0].nodes.length === 2
      && groups[0].wastedBytes === 1800;
  });

  await test('Unique size is not a duplicate', async () => {
    const groups = await findDuplicates([unique], getContentNone);
    return groups.length === 0;
  });

  await test('Same size different name = NOT duplicate (no content)', async () => {
    const groups = await findDuplicates([sameSizeDiffName1, sameSizeDiffName2], getContentNone);
    return groups.length === 0;
  });

  await test('Same size + same hash = CONFIRMED duplicate (name does not gate)', async () => {
    // Two files with different names but identical content (same hash)
    const contentA = new TextEncoder().encode('identical content here');
    const contentB = new TextEncoder().encode('identical content here');
    const nodeA = makeNode({ name: 'report.pdf', size: contentA.length, contentId: 'c1' });
    const nodeB = makeNode({ name: 'document.pdf', size: contentB.length, contentId: 'c2' });
    const getContent = async (n: Node) => {
      if (n.id === nodeA.id) return contentA.buffer as ArrayBuffer;
      if (n.id === nodeB.id) return contentB.buffer as ArrayBuffer;
      return null;
    };
    const groups = await findDuplicates([nodeA, nodeB], getContent);
    const confirmed = groups.find(g => g.confidence === 'confirmed');
    return confirmed !== undefined
      && confirmed.nodes.length === 2
      && confirmed.nodes.some(n => n.name === 'report.pdf')
      && confirmed.nodes.some(n => n.name === 'document.pdf');
  });

  console.log('\n=== STORAGE ANALYSIS TESTS ===\n');

  const rootFolder = makeNode({ name: 'Documents', kind: 'folder', ext: '', size: 0, id: 'folder-1' });
  const docFile1 = makeNode({ name: 'a.pdf', ext: 'pdf', size: 1000, parentId: 'folder-1' });
  const docFile2 = makeNode({ name: 'b.pdf', ext: 'pdf', size: 2000, parentId: 'folder-1' });
  const rootFile = makeNode({ name: 'root.txt', size: 500, parentId: null });
  const imgFile = makeNode({ name: 'pic.png', ext: 'png', size: 3000, parentId: null });
  const oldFile = makeNode({ name: 'old.txt', size: 100, modifiedAt: Date.now() - 400 * 86400000 });
  const emptyFolder = makeNode({ name: 'Empty', kind: 'folder', ext: '', size: 0, id: 'folder-empty' });
  const trashedFile = makeNode({ name: 'deleted.txt', size: 700, trashedAt: Date.now() });

  const allNodes = [rootFolder, docFile1, docFile2, rootFile, imgFile, oldFile, emptyFolder, trashedFile];

  await test('analyzeStorage computes correct totals', () => {
    const result = analyzeStorage(allNodes);
    const expectedTotal = 1000 + 2000 + 500 + 3000 + 100; // non-trashed files
    return result.totalBytes === expectedTotal
      && result.fileCount === 5
      && result.folderCount === 2
      && result.trashBytes === 700;
  });

  await test('byCategory groups correctly', () => {
    const result = analyzeStorage(allNodes);
    const docCat = result.byCategory.find(c => c.category === 'document');
    const imgCat = result.byCategory.find(c => c.category === 'image');
    // document: a.pdf(1000) + b.pdf(2000) + root.txt(500) + old.txt(100) = 3600
    return docCat?.bytes === 3600 && imgCat?.bytes === 3000;
  });

  await test('emptyFolders detected', () => {
    const result = analyzeStorage(allNodes);
    return result.emptyFolders.length === 1 && result.emptyFolders[0].name === 'Empty';
  });

  await test('olderThanYear detected', () => {
    const result = analyzeStorage(allNodes);
    return result.olderThanYear.length === 1 && result.olderThanYear[0].name === 'old.txt';
  });

  await test('largest files sorted by size', () => {
    const result = analyzeStorage(allNodes);
    return result.largest[0].size === 3000 && result.largest[0].name === 'pic.png';
  });

  console.log('\n=== RANKING TESTS ===\n');

  const exactMatch = makeNode({ name: 'report' });
  const startsWith = makeNode({ name: 'report.pdf' });
  const contains = makeNode({ name: 'my-report-file.txt' });

  await test('Exact match ranks first', () => {
    const q = parseQuery('report');
    const ranked = rankResults([contains, startsWith, exactMatch], q);
    return ranked[0].name === 'report';
  });

  await test('Starts-with ranks second', () => {
    const q = parseQuery('report');
    const ranked = rankResults([contains, startsWith, exactMatch], q);
    return ranked[1].name === 'report.pdf';
  });

  console.log(`\n=== RESULTS: ${passed} PASS, ${failed} FAIL ===`);
  if (failures.length) console.log('FAILURES:\n' + failures.join('\n'));
  process.exit(failed > 0 ? 1 : 0);
}

run();
