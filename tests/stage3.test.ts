import { sanitizeEntryPath, assessArchive, isExecutable, ArchiveError, ARCHIVE_LIMITS, type ArchiveEntry } from '../src/core/archive/safety';
import { detectFormat, inspectZip, extractZipEntries, extractArchiveEntries, createZip, parseTar, extractGzip, getCapability } from '../src/core/archive/engine';
import { zipSync, strToU8 } from 'fflate';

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
  console.log('=== PATH SANITIZATION TESTS ===\n');

  await test('Blocks ../evil (path traversal)', () => {
    const r = sanitizeEntryPath('../evil');
    return !r.safe && r.reason === 'Path traversal';
  });

  await test('Blocks /etc/passwd (absolute path)', () => {
    const r = sanitizeEntryPath('/etc/passwd');
    return !r.safe && r.reason === 'Absolute path';
  });

  await test('Blocks C:/evil (Windows absolute)', () => {
    const r = sanitizeEntryPath('C:/evil');
    return !r.safe && r.reason === 'Absolute path';
  });

  await test('Blocks a/../../b (nested traversal)', () => {
    const r = sanitizeEntryPath('a/../../b');
    return !r.safe && r.reason === 'Path traversal';
  });

  await test('Blocks backslash traversal ..\\evil', () => {
    const r = sanitizeEntryPath('..\\evil');
    return !r.safe && r.reason === 'Path traversal';
  });

  await test('Blocks null byte in path', () => {
    const r = sanitizeEntryPath('file\0.txt');
    return !r.safe && r.reason === 'Null byte in path';
  });

  await test('Allows folder/file.txt', () => {
    const r = sanitizeEntryPath('folder/file.txt');
    return r.safe && r.path === 'folder/file.txt';
  });

  await test('Allows simple file.txt', () => {
    const r = sanitizeEntryPath('file.txt');
    return r.safe && r.path === 'file.txt';
  });

  await test('Normalizes ./file.txt to file.txt', () => {
    const r = sanitizeEntryPath('./file.txt');
    return r.safe && r.path === 'file.txt';
  });

  await test('Normalizes backslashes folder\\file.txt', () => {
    const r = sanitizeEntryPath('folder\\file.txt');
    return r.safe && r.path === 'folder/file.txt';
  });

  await test('Blocks empty path after normalization', () => {
    const r = sanitizeEntryPath('./');
    return !r.safe && r.reason === 'Empty path';
  });

  console.log('\n=== EXECUTABLE DETECTION TESTS ===\n');

  await test('isExecutable("malware.exe") = true', () => {
    return isExecutable('malware.exe') === true;
  });

  await test('isExecutable("script.sh") = true', () => {
    return isExecutable('script.sh') === true;
  });

  await test('isExecutable("document.pdf") = false', () => {
    return isExecutable('document.pdf') === false;
  });

  await test('isExecutable is case-insensitive (.EXE)', () => {
    return isExecutable('malware.EXE') === true;
  });

  console.log('\n=== ARCHIVE ASSESSMENT TESTS ===\n');

  const safeEntry: ArchiveEntry = { path: 'file.txt', rawPath: 'file.txt', size: 1000, isDirectory: false, safe: true };
  const unsafeEntry: ArchiveEntry = { path: '', rawPath: '../evil', size: 500, isDirectory: false, safe: false, unsafeReason: 'Path traversal' };
  const execEntry: ArchiveEntry = { path: 'run.exe', rawPath: 'run.exe', size: 2000, isDirectory: false, safe: true };

  await test('assessArchive counts unsafe entries', () => {
    const result = assessArchive([safeEntry, unsafeEntry], 100);
    return result.unsafeCount === 1;
  });

  await test('assessArchive counts executables', () => {
    const result = assessArchive([safeEntry, execEntry], 100);
    return result.executableCount === 1;
  });

  await test('assessArchive detects suspicious ratio', () => {
    // 10000 bytes uncompressed from 50 bytes archive = 200x ratio
    const bigEntry: ArchiveEntry = { path: 'big.txt', rawPath: 'big.txt', size: 10000, isDirectory: false, safe: true };
    const result = assessArchive([bigEntry], 50);
    return result.suspiciousRatio === true && result.ratio === 200;
  });

  await test('assessArchive detects tooLarge', () => {
    const hugeEntry: ArchiveEntry = { path: 'huge.bin', rawPath: 'huge.bin', size: ARCHIVE_LIMITS.maxTotalUncompressed + 1, isDirectory: false, safe: true };
    const result = assessArchive([hugeEntry], 1000);
    return result.tooLarge === true;
  });

  await test('assessArchive detects tooManyEntries', () => {
    const entries = Array.from({ length: ARCHIVE_LIMITS.maxEntries + 1 }, (_, i) => ({
      path: `f${i}.txt`, rawPath: `f${i}.txt`, size: 1, isDirectory: false, safe: true,
    }));
    const result = assessArchive(entries, 1000);
    return result.tooManyEntries === true;
  });

  console.log('\n=== FORMAT DETECTION TESTS ===\n');

  await test('detectFormat: ZIP magic bytes (50 4B 03 04)', () => {
    const zipBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00]);
    return detectFormat(zipBytes, 'file.txt') === 'zip'; // wrong extension, magic wins
  });

  await test('detectFormat: GZIP magic bytes (1F 8B)', () => {
    const gzBytes = new Uint8Array([0x1f, 0x8b, 0x08, 0x00]);
    return detectFormat(gzBytes, 'file.zip') === 'gzip';
  });

  await test('detectFormat: RAR magic bytes', () => {
    const rarBytes = new Uint8Array([0x52, 0x61, 0x72, 0x21]);
    return detectFormat(rarBytes, 'file.zip') === 'rar';
  });

  await test('detectFormat: 7Z magic bytes', () => {
    const zBytes = new Uint8Array([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]);
    return detectFormat(zBytes, 'file.zip') === '7z';
  });

  await test('detectFormat: BZIP2 magic bytes', () => {
    const bzBytes = new Uint8Array([0x42, 0x5a, 0x68]);
    return detectFormat(bzBytes, 'file.zip') === 'bzip2';
  });

  await test('detectFormat: TAR ustar magic at offset 257', () => {
    const tarBytes = new Uint8Array(512);
    tarBytes[257] = 0x75; // u
    tarBytes[258] = 0x73; // s
    tarBytes[259] = 0x74; // t
    tarBytes[260] = 0x61; // a
    tarBytes[261] = 0x72; // r
    return detectFormat(tarBytes, 'file.txt') === 'tar';
  });

  await test('detectFormat: unknown for random bytes', () => {
    const random = new Uint8Array([0x00, 0x11, 0x22, 0x33]);
    return detectFormat(random, 'file.xyz') === 'unknown';
  });

  console.log('\n=== CAPABILITY MATRIX TESTS ===\n');

  await test('ZIP capability = full', () => {
    return getCapability('zip') === 'full';
  });

  await test('TAR capability = full', () => {
    return getCapability('tar') === 'full';
  });

  await test('GZIP capability = inspect', () => {
    return getCapability('gzip') === 'inspect';
  });

  await test('7Z capability = identify', () => {
    return getCapability('7z') === 'identify';
  });

  await test('RAR capability = identify', () => {
    return getCapability('rar') === 'identify';
  });

  await test('unknown capability = none', () => {
    return getCapability('unknown') === 'none';
  });

  console.log('\n=== ZIP ENGINE TESTS ===\n');

  // Create a real ZIP for testing
  const testFiles = {
    'hello.txt': strToU8('Hello World'),
    'folder/nested.txt': strToU8('Nested content'),
  };
  const zipBytes = zipSync(testFiles);

  await test('inspectZip returns correct entries', () => {
    const entries = inspectZip(zipBytes);
    const names = entries.map(e => e.rawPath).sort();
    return names.length === 2
      && names.includes('hello.txt')
      && names.includes('folder/nested.txt');
  });

  await test('inspectZip marks entries safe', () => {
    const entries = inspectZip(zipBytes);
    return entries.every(e => e.safe);
  });

  await test('extractZipEntries extracts selected files', () => {
    const result = extractZipEntries(zipBytes, new Set(['hello.txt']));
    return result.size === 1 && result.has('hello.txt');
  });

  await test('extractZipEntries skips real traversal, absolute, and backslash paths', () => {
    const evilZip = zipSync({
      '../evil.txt': strToU8('malicious'),
      'a/../../escape.txt': strToU8('malicious'),
      '/etc/passwd': strToU8('malicious'),
      'C:\\windows\\evil.exe': strToU8('malicious'),
      'safe/good.txt': strToU8('hello safe'),
    });
    const inspected = inspectZip(evilZip);
    const unsafeCount = inspected.filter(e => !e.safe).length;
    const extracted = extractZipEntries(evilZip, new Set());
    return unsafeCount === 4 && extracted.size === 1 && extracted.has('safe/good.txt');
  });

  await test('inspectZip enforces maxEntries limit before extraction', () => {
    const smallZip = zipSync({ 'a.txt': strToU8('1'), 'b.txt': strToU8('2'), 'c.txt': strToU8('3') });
    try {
      inspectZip(smallZip, { maxEntries: 2 });
      return false;
    } catch (e) {
      return e instanceof ArchiveError && e.code === 'TOO_LARGE';
    }
  });

  await test('inspectZip enforces maxSingleFile limit', () => {
    const zip = zipSync({ 'big.txt': strToU8('x'.repeat(200)) });
    try {
      inspectZip(zip, { maxSingleFile: 50 });
      return false;
    } catch (e) {
      return e instanceof ArchiveError && e.code === 'TOO_LARGE';
    }
  });

  await test('extractGzip enforces streaming maxTotalUncompressed limit', async () => {
    const { gzipSync } = await import('fflate');
    const bomb = gzipSync(new Uint8Array(10000)); // highly compressible zeroes
    try {
      extractGzip(bomb, { maxTotalUncompressed: 512 });
      return false;
    } catch (e) {
      return e instanceof ArchiveError && e.code === 'TOO_LARGE';
    }
  });

  await test('detectFormat distinguishes .tar.gz, .tgz, and plain .gz', async () => {
    const { gzipSync } = await import('fflate');
    const gz = gzipSync(strToU8('data'));
    return detectFormat(gz, 'backup.tar.gz') === 'tar.gz'
      && detectFormat(gz, 'backup.tgz') === 'tgz'
      && detectFormat(gz, 'file.txt.gz') === 'gzip';
  });

  await test('createZip produces valid ZIP', () => {
    const created = createZip(
      [{ path: 'test.txt', data: strToU8('test content') }],
      6,
    );
    const entries = inspectZip(created);
    return entries.length === 1 && entries[0].rawPath === 'test.txt';
  });

  await test('createZip with level 0 (store)', () => {
    const created = createZip(
      [{ path: 'stored.txt', data: strToU8('stored') }],
      0,
    );
    const entries = inspectZip(created);
    return entries.length === 1;
  });

  await test('inspectZip throws CORRUPT on random bytes', () => {
    try {
      inspectZip(new Uint8Array([0x00, 0x01, 0x02, 0x03]));
      return false;
    } catch (e) {
      return e instanceof ArchiveError && e.code === 'CORRUPT';
    }
  });

  console.log('\n=== TAR PARSER TESTS ===\n');

  // Build a minimal TAR fixture in the test
  function buildTarFixture(): Uint8Array {
    const blocks: Uint8Array[] = [];
    const fileName = 'test.txt';
    const fileContent = strToU8('TAR test content');

    // Header block (512 bytes)
    const header = new Uint8Array(512);
    // name at offset 0, length 100
    for (let i = 0; i < fileName.length; i++) header[i] = fileName.charCodeAt(i);
    // size at offset 124, length 12, octal
    const sizeOctal = fileContent.length.toString(8).padStart(11, '0') + '\0';
    for (let i = 0; i < sizeOctal.length; i++) header[124 + i] = sizeOctal.charCodeAt(i);
    // typeflag at offset 156: '0' for file
    header[156] = 0x30;
    // magic at offset 257: "ustar"
    const magic = 'ustar';
    for (let i = 0; i < magic.length; i++) header[257 + i] = magic.charCodeAt(i);
    // version at 263: "00"
    header[263] = 0x30;
    header[264] = 0x30;
    blocks.push(header);

    // Data block(s), padded to 512
    const dataBlock = new Uint8Array(512);
    dataBlock.set(fileContent);
    blocks.push(dataBlock);

    // Two zero blocks to end
    blocks.push(new Uint8Array(512));
    blocks.push(new Uint8Array(512));

    const total = blocks.reduce((sum, b) => sum + b.length, 0);
    const result = new Uint8Array(total);
    let offset = 0;
    for (const b of blocks) {
      result.set(b, offset);
      offset += b.length;
    }
    return result;
  }

  await test('parseTar parses valid TAR fixture', () => {
    const tarBytes = buildTarFixture();
    const result = parseTar(tarBytes);
    return result.entries.length === 1
      && result.entries[0].rawPath === 'test.txt'
      && result.entries[0].size === 16
      && result.data.has('test.txt');
  });

  await test('parseTar throws CORRUPT on bad magic', () => {
    const badTar = new Uint8Array(512);
    badTar[0] = 0x41; // 'A' — non-zero so not treated as end-of-archive
    // No ustar magic at offset 257
    try {
      parseTar(badTar);
      return false;
    } catch (e) {
      return e instanceof ArchiveError && e.code === 'CORRUPT';
    }
  });

  console.log('\n=== GZIP TESTS ===\n');

  await test('extractGzip roundtrip', async () => {
    const { gzipSync } = await import('fflate');
    const original = strToU8('Hello gzip');
    const compressed = gzipSync(original);
    const decompressed = extractGzip(compressed);
    return new TextDecoder().decode(decompressed) === 'Hello gzip';
  });

  await test('extractArchiveEntries dispatches tar, tar.gz, tgz, and gzip correctly', async () => {
    const { gzipSync } = await import('fflate');
    const tarBytes = buildTarFixture();
    const tarGzBytes = gzipSync(tarBytes);
    const singleGz = gzipSync(strToU8('single file payload'));

    const fromTar = extractArchiveEntries(tarBytes, 'tar', 'bundle.tar', new Set());
    const fromTarGz = extractArchiveEntries(tarGzBytes, 'tar.gz', 'bundle.tar.gz', new Set());
    const fromTgz = extractArchiveEntries(tarGzBytes, 'tgz', 'bundle.tgz', new Set());
    const fromGz = extractArchiveEntries(singleGz, 'gzip', 'notes.txt.gz', new Set());

    return fromTar.size === 1 && fromTar.has('test.txt')
      && fromTarGz.size === 1 && fromTarGz.has('test.txt')
      && fromTgz.size === 1 && fromTgz.has('test.txt')
      && fromGz.size === 1 && fromGz.has('notes.txt')
      && new TextDecoder().decode(fromGz.get('notes.txt')!) === 'single file payload';
  });

  console.log(`\n=== RESULTS: ${passed} PASS, ${failed} FAIL ===`);
  if (failures.length) console.log('FAILURES:\n' + failures.join('\n'));
  process.exit(failed > 0 ? 1 : 0);
}

run();
