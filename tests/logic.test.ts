import { splitName, joinName, getExtension, getMime, formatSize, getCategory } from '../src/core/utils/format';

// Test conflict name resolution logic
function resolveConflictName(existingNames: Set<string>, desiredName: string): string {
  const lower = new Set([...existingNames].map(n => n.toLowerCase()));
  if (!lower.has(desiredName.toLowerCase())) return desiredName;
  const { base, ext } = splitName(desiredName);
  let counter = 1;
  while (true) {
    const candidate = joinName(`${base} (${counter})`, ext);
    if (!lower.has(candidate.toLowerCase())) return candidate;
    counter++;
  }
}

const tests: [string, () => boolean][] = [
  ['getExtension("file.pdf") → "pdf"', () => getExtension('file.pdf') === 'pdf'],
  ['getExtension("archive.tar.gz") → "gz"', () => getExtension('archive.tar.gz') === 'gz'],
  ['getExtension("noext") → ""', () => getExtension('noext') === ''],
  ['getExtension(".hidden") → ""', () => getExtension('.hidden') === ''],
  ['splitName("file.pdf") → {base:"file", ext:".pdf"}', () => {
    const r = splitName('file.pdf');
    return r.base === 'file' && r.ext === '.pdf';
  }],
  ['splitName("archive.tar.gz") → {base:"archive.tar", ext:".gz"}', () => {
    const r = splitName('archive.tar.gz');
    return r.base === 'archive.tar' && r.ext === '.gz';
  }],
  ['joinName("file", ".pdf") → "file.pdf"', () => joinName('file', '.pdf') === 'file.pdf'],
  ['joinName("file", "") → "file"', () => joinName('file', '') === 'file'],
  ['formatSize(0) → "0 B"', () => formatSize(0) === '0 B'],
  ['formatSize(1024) → "1.0 KB"', () => formatSize(1024) === '1.0 KB'],
  ['formatSize(1048576) → "1.0 MB"', () => formatSize(1048576) === '1.0 MB'],
  ['getMime("pdf", "file") → "application/pdf"', () => getMime('pdf', 'file') === 'application/pdf'],
  ['getMime("", "folder") → "inode/directory"', () => getMime('', 'folder') === 'inode/directory'],
  ['getCategory("png") → "image"', () => getCategory('png') === 'image'],
  ['getCategory("zip") → "archive"', () => getCategory('zip') === 'archive'],
  ['getCategory("tsx") → "code"', () => getCategory('tsx') === 'code'],
  ['Conflict: "file.pdf" when exists → "file (1).pdf"', () =>
    resolveConflictName(new Set(['file.pdf']), 'file.pdf') === 'file (1).pdf'],
  ['Conflict: "file.pdf" + "file (1).pdf" exist → "file (2).pdf"', () =>
    resolveConflictName(new Set(['file.pdf', 'file (1).pdf']), 'file.pdf') === 'file (2).pdf'],
  ['Conflict: "file" (no ext) when exists → "file (1)"', () =>
    resolveConflictName(new Set(['file']), 'file') === 'file (1)'],
  ['Conflict: case-insensitive "File.PDF" vs "file.pdf" → "File (1).PDF"', () =>
    resolveConflictName(new Set(['file.pdf']), 'File.PDF') === 'File (1).PDF'],
  ['No conflict: "new.pdf" → "new.pdf"', () =>
    resolveConflictName(new Set(['file.pdf']), 'new.pdf') === 'new.pdf'],
];

let passed = 0;
let failed = 0;
for (const [name, fn] of tests) {
  try {
    if (fn()) {
      console.log(`PASS: ${name}`);
      passed++;
    } else {
      console.log(`FAIL: ${name}`);
      failed++;
    }
  } catch (e) {
    console.log(`ERROR: ${name} — ${e}`);
    failed++;
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
