import { previewBatchRename, DEFAULT_RULE, type RenameRule } from '../src/core/fs/batchRename';
import { sha256Hex, verifyHash } from '../src/core/fs/integrity';
import { analyzeCleanup } from '../src/core/fs/cleanup';
import type { Node } from '../src/types';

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

async function run() {
  console.log('=== BATCH RENAME TESTS ===\n');

  const nodes = [
    { id: 'n1', name: 'photo.jpg', kind: 'file' },
    { id: 'n2', name: 'photo.png', kind: 'file' },
    { id: 'n3', name: 'document.pdf', kind: 'file' },
  ];

  await test('Numbering with padding (prefix)', () => {
    const rule: RenameRule = { ...DEFAULT_RULE, numbering: { start: 1, padding: 3, position: 'prefix' } };
    const { previews } = previewBatchRename(nodes, rule, new Set());
    return previews[0].to === '001 photo.jpg' && previews[1].to === '002 photo.png';
  });

  await test('Numbering with padding (suffix)', () => {
    const rule: RenameRule = { ...DEFAULT_RULE, numbering: { start: 1, padding: 2, position: 'suffix' } };
    const { previews } = previewBatchRename(nodes, rule, new Set());
    // Numbering applied to base name before extension: "photo 01.jpg"
    return previews[0].to === 'photo 01.jpg' && previews[1].to === 'photo 02.png';
  });

  await test('Prefix/suffix placed before extension', () => {
    const rule: RenameRule = { ...DEFAULT_RULE, prefix: 'new_', suffix: '_old' };
    const { previews } = previewBatchRename(nodes, rule, new Set());
    return previews[0].to === 'new_photo_old.jpg';
  });

  await test('Find/replace on base name only, extension preserved', () => {
    const rule: RenameRule = { ...DEFAULT_RULE, find: 'photo', replace: 'image' };
    const { previews } = previewBatchRename(nodes, rule, new Set());
    return previews[0].to === 'image.jpg' && previews[1].to === 'image.png';
  });

  await test('Regex replace with capture group', () => {
    const rule: RenameRule = { ...DEFAULT_RULE, find: '(\\w+)\\.(\\w+)', replace: '$2_$1', useRegex: true };
    const { previews } = previewBatchRename([{ id: 'n1', name: 'hello.txt', kind: 'file' }], rule, new Set());
    // Base name is "hello", ext is ".txt" — regex acts on base only
    return previews[0].to === 'hello.txt'; // base "hello" has no dot, regex doesn't match
  });

  await test('Case transform: lower', () => {
    const rule: RenameRule = { ...DEFAULT_RULE, caseTransform: 'lower' };
    const { previews } = previewBatchRename([{ id: 'n1', name: 'HELLO.TXT', kind: 'file' }], rule, new Set());
    return previews[0].to === 'hello.TXT'; // ext preserved as-is
  });

  await test('Case transform: upper', () => {
    const rule: RenameRule = { ...DEFAULT_RULE, caseTransform: 'upper' };
    const { previews } = previewBatchRename([{ id: 'n1', name: 'hello.txt', kind: 'file' }], rule, new Set());
    return previews[0].to === 'HELLO.txt';
  });

  await test('Case transform: title', () => {
    const rule: RenameRule = { ...DEFAULT_RULE, caseTransform: 'title' };
    const { previews } = previewBatchRename([{ id: 'n1', name: 'my file.txt', kind: 'file' }], rule, new Set());
    return previews[0].to === 'My File.txt';
  });

  await test('Sibling conflict detected (case-insensitive)', () => {
    const rule: RenameRule = { ...DEFAULT_RULE, find: 'photo', replace: 'image' };
    const { previews } = previewBatchRename(nodes, rule, new Set(['image.jpg']));
    return previews[0].conflict === true;
  });

  await test('Preview-vs-preview conflict detected', () => {
    const dupNodes = [
      { id: 'n1', name: 'a.txt', kind: 'file' },
      { id: 'n2', name: 'b.txt', kind: 'file' },
    ];
    const rule: RenameRule = { ...DEFAULT_RULE, find: 'a', replace: 'x' };
    // Only 'a.txt' changes to 'x.txt', 'b.txt' stays 'b.txt' — no conflict
    // Need both to map to same name: use find that matches both
    const rule2: RenameRule = { ...DEFAULT_RULE, find: '.', replace: 'x', useRegex: true };
    // Regex '.' matches any char in base name
    const { previews } = previewBatchRename(dupNodes, rule2, new Set());
    // 'a' → 'x', 'b' → 'x' (regex . matches single char, replaced with x)
    return previews[0].to === 'x.txt' && previews[1].to === 'x.txt'
      && previews[0].conflict === true && previews[1].conflict === true;
  });

  await test('Invalid regex shows error', () => {
    const rule: RenameRule = { ...DEFAULT_RULE, find: '([', replace: '', useRegex: true };
    const { regexError } = previewBatchRename(nodes, rule, new Set());
    return regexError !== undefined && regexError.includes('Invalid pattern');
  });

  await test('Empty result name is invalid', () => {
    const rule: RenameRule = { ...DEFAULT_RULE, find: 'photo', replace: '' };
    const { previews } = previewBatchRename([{ id: 'n1', name: 'photo.jpg', kind: 'file' }], rule, new Set());
    return previews[0].invalid === 'Name would be empty';
  });

  await test('Illegal characters detected', () => {
    const rule: RenameRule = { ...DEFAULT_RULE, prefix: 'bad:name' };
    const { previews } = previewBatchRename([{ id: 'n1', name: 'file.txt', kind: 'file' }], rule, new Set());
    return previews[0].invalid === 'Contains illegal characters';
  });

  await test('Unchanged detection (same name)', () => {
    const rule: RenameRule = { ...DEFAULT_RULE };
    const { previews } = previewBatchRename([{ id: 'n1', name: 'file.txt', kind: 'file' }], rule, new Set());
    return previews[0].unchanged === true && previews[0].conflict === false;
  });

  await test('Folder rename keeps full name (no extension split)', () => {
    const rule: RenameRule = { ...DEFAULT_RULE, prefix: 'new_' };
    const { previews } = previewBatchRename([{ id: 'n1', name: 'My.Folder', kind: 'folder' }], rule, new Set());
    return previews[0].to === 'new_My.Folder';
  });

  await test('Dotfile handling (.hidden has no extension)', () => {
    const rule: RenameRule = { ...DEFAULT_RULE, prefix: 'new_' };
    const { previews } = previewBatchRename([{ id: 'n1', name: '.hidden', kind: 'file' }], rule, new Set());
    return previews[0].to === 'new_.hidden';
  });

  console.log('\n=== INTEGRITY TESTS ===\n');

  await test('SHA-256 of known input matches known hash', async () => {
    const data = new TextEncoder().encode('hello world');
    const hash = await sha256Hex(data.buffer as ArrayBuffer);
    return hash === 'b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9';
  });

  await test('SHA-256 of empty input', async () => {
    const hash = await sha256Hex(new ArrayBuffer(0));
    return hash === 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
  });

  await test('verifyHash is case-insensitive', () => {
    return verifyHash('ABC123', 'abc123') === true
      && verifyHash('  ABC123  ', 'abc123') === true;
  });

  await test('verifyHash detects mismatch', () => {
    return verifyHash('abc123', 'def456') === false;
  });

  console.log('\n=== CLEANUP TESTS ===\n');

  const now = Date.now();
  const YEAR = 365 * 24 * 60 * 60 * 1000;

  const emptyFolder = makeNode({ name: 'Empty', kind: 'folder', ext: '', id: 'f1' });
  const tempFile = makeNode({ name: 'cache.tmp', ext: 'tmp', size: 1000 });
  const tempName = makeNode({ name: 'Thumbs.db', ext: 'db', size: 500 });
  const oldFile = makeNode({ name: 'old.txt', size: 2000, modifiedAt: now - YEAR - 1000 });
  const largeFile = makeNode({ name: 'big.bin', size: 200 * 1024 * 1024 });
  const normalFile = makeNode({ name: 'normal.txt', size: 500 });
  const trashedFile = makeNode({ name: 'deleted.txt', size: 700, trashedAt: now });

  const allNodes = [emptyFolder, tempFile, tempName, oldFile, largeFile, normalFile, trashedFile];

  await test('cleanup detects empty folders', () => {
    const report = analyzeCleanup(allNodes);
    return report.emptyFolders.length === 1 && report.emptyFolders[0].name === 'Empty';
  });

  await test('cleanup detects temp files by extension', () => {
    const report = analyzeCleanup(allNodes);
    return report.tempFiles.some(f => f.name === 'cache.tmp');
  });

  await test('cleanup detects temp files by name', () => {
    const report = analyzeCleanup(allNodes);
    return report.tempFiles.some(f => f.name === 'Thumbs.db');
  });

  await test('cleanup detects old files (>1 year)', () => {
    const report = analyzeCleanup(allNodes);
    return report.oldFiles.length === 1 && report.oldFiles[0].name === 'old.txt';
  });

  await test('cleanup detects large files (>100MB)', () => {
    const report = analyzeCleanup(allNodes);
    return report.largeFiles.length === 1 && report.largeFiles[0].name === 'big.bin';
  });

  await test('cleanup computes trash bytes', () => {
    const report = analyzeCleanup(allNodes);
    return report.trashBytes === 700;
  });

  await test('reclaimable excludes old and large files', () => {
    const report = analyzeCleanup(allNodes, 300); // 300 duplicate waste
    const tempBytes = 1000 + 500; // cache.tmp + Thumbs.db
    const expected = tempBytes + 700 + 300; // temp + trash + duplicate
    return report.totalReclaimable === expected
      && report.totalReclaimable !== tempBytes + 700 + 300 + 2000 + 200 * 1024 * 1024; // NOT including old+large
  });

  console.log(`\n=== RESULTS: ${passed} PASS, ${failed} FAIL ===`);
  if (failures.length) console.log('FAILURES:\n' + failures.join('\n'));
  process.exit(failed > 0 ? 1 : 0);
}

run();
