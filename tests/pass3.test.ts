/**
 * Pass 3 Engineering Audit Regression Test Suite
 * Run locally with: npx tsx tests/pass3.test.ts
 *
 * Covers:
 * - IntegrityError structured codes & nodeId preservation
 * - normalizeNameKey() Unicode NFC normalization & case-insensitive collision handling
 * - Iterative folderSizes() handling deep folder chains (5,000 levels) without stack overflow & cycle safety
 * - analyzeCleanup() deduplicating overlapping temporary and trashed node IDs
 * - analyzeDatabaseIntegrity() detecting missing parent, non-folder parent, cycles,
 *   missing blobs, orphaned blobs, and duplicate normalized sibling names
 * - createZip() rejecting duplicate/colliding entry paths with ArchiveError('UNSAFE_ENTRY')
 * - inspectZip() metadata-only pass skipping decompression
 * - buildVaultAad() determinism & AES-GCM AAD mismatch rejection (when Web Crypto is available)
 */
import assert from 'node:assert/strict';
import { IntegrityError } from '../src/core/fs/errors';
import { normalizeNameKey } from '../src/core/fs/operations-base';
import { folderSizes } from '../src/core/fs/storage';
import { analyzeCleanup } from '../src/core/fs/cleanup';
import { analyzeDatabaseIntegrity } from '../src/core/fs/diagnostics';
import { createZip, inspectZip } from '../src/core/archive/engine';
import { ArchiveError } from '../src/core/archive/safety';
import {
  buildVaultAad,
  decryptBytes,
  encryptBytes,
  generateDek,
  isWebCryptoSupported,
} from '../src/core/vault/crypto';
import type { BlobContent, Node } from '../src/types';

let passed = 0;

async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed++;
  console.log(`  PASS  ${name}`);
}

function makeNode(overrides: Partial<Node> & Pick<Node, 'id' | 'name' | 'kind'>): Node {
  const now = 1_700_000_000_000;
  return {
    parentId: null,
    size: 0,
    mime: overrides.kind === 'folder' ? 'inode/directory' : 'application/octet-stream',
    ext: overrides.kind === 'folder' ? '' : (overrides.name.split('.').pop() ?? '').toLowerCase(),
    createdAt: now,
    modifiedAt: now,
    accessedAt: now,
    favorite: false,
    trashedAt: null,
    origin: 'imported',
    ...overrides,
  };
}

function makeBlob(id: string, nodeId: string, content = 'data'): BlobContent {
  return {
    id,
    nodeId,
    blob: new Blob([content], { type: 'text/plain' }),
  };
}

async function run() {
  console.log('Running Pass 3 regression tests...\n');

  await test('IntegrityError preserves code, message, and nodeId', () => {
    const err = new IntegrityError('MISSING_BLOB', 'Blob missing for file.txt', 'node-123');
    assert.equal(err.name, 'IntegrityError');
    assert.equal(err.code, 'MISSING_BLOB');
    assert.equal(err.nodeId, 'node-123');
    assert.match(err.message, /Blob missing/);
  });

  await test('normalizeNameKey handles Unicode NFC and case folding', () => {
    const composed = 'caf\u00e9.txt';      // NFC: é
    const decomposed = 'cafe\u0301.txt';  // NFD: e + combining acute
    assert.equal(normalizeNameKey(composed), normalizeNameKey(decomposed));
    assert.equal(normalizeNameKey('Report.PDF'), normalizeNameKey('report.pdf'));
    assert.notEqual(normalizeNameKey('a.txt'), normalizeNameKey('b.txt'));
  });

  await test('folderSizes handles 5,000-level deep hierarchy iteratively without stack overflow', () => {
    const nodes: Node[] = [];
    const depth = 5000;
    for (let i = 0; i < depth; i++) {
      nodes.push(makeNode({
        id: `f-${i}`,
        parentId: i === 0 ? null : `f-${i - 1}`,
        name: `dir-${i}`,
        kind: 'folder',
      }));
    }
    nodes.push(makeNode({
      id: 'leaf-file',
      parentId: `f-${depth - 1}`,
      name: 'leaf.bin',
      kind: 'file',
      size: 4096,
    }));

    const sizes = folderSizes(nodes);
    assert.equal(sizes.get('f-0'), 4096);
    assert.equal(sizes.get(`f-${depth - 1}`), 4096);
  });

  await test('folderSizes terminates cleanly on cyclic folder references', () => {
    const nodes: Node[] = [
      makeNode({ id: 'a', parentId: 'b', name: 'A', kind: 'folder' }),
      makeNode({ id: 'b', parentId: 'a', name: 'B', kind: 'folder' }),
      makeNode({ id: 'file-in-a', parentId: 'a', name: 'x.txt', kind: 'file', size: 100 }),
    ];
    const sizes = folderSizes(nodes);
    assert.ok(typeof sizes.get('a') === 'number');
    assert.ok(typeof sizes.get('b') === 'number');
  });

  await test('analyzeCleanup deduplicates overlapping temporary and trashed files', () => {
    const now = Date.now();
    const nodes: Node[] = [
      makeNode({ id: 'temp-trashed', name: 'draft.tmp', kind: 'file', size: 1024, trashedAt: now }),
      makeNode({ id: 'temp-active', name: 'cache.tmp', kind: 'file', size: 512, trashedAt: null }),
      makeNode({ id: 'trash-only', name: 'old.pdf', kind: 'file', size: 2048, trashedAt: now }),
    ];
    const report = analyzeCleanup(nodes, 256);
    // Unique bytes = 1024 + 512 + 2048 + 256 (duplicates) = 3840 (must NOT double-count temp-trashed)
    assert.equal(report.totalReclaimable, 3840);
  });

  await test('analyzeDatabaseIntegrity reports healthy database cleanly', () => {
    const nodes: Node[] = [
      makeNode({ id: 'root-dir', name: 'Docs', kind: 'folder' }),
      makeNode({ id: 'file-1', parentId: 'root-dir', name: 'note.txt', kind: 'file', size: 10, contentId: 'blob-1' }),
    ];
    const blobs: BlobContent[] = [makeBlob('blob-1', 'file-1', 'hello')];
    const report = analyzeDatabaseIntegrity(nodes, blobs);
    assert.equal(report.healthy, true);
    assert.equal(report.issues.length, 0);
    assert.equal(report.nodeCount, 2);
    assert.equal(report.blobCount, 1);
  });

  await test('analyzeDatabaseIntegrity detects missing parent, non-folder parent, cycle, missing blob, orphan, and duplicate sibling', () => {
    const nodes: Node[] = [
      makeNode({ id: 'orphan-parent', parentId: 'does-not-exist', name: 'a.txt', kind: 'file' }),
      makeNode({ id: 'plain-file', parentId: null, name: 'holder.txt', kind: 'file' }),
      makeNode({ id: 'child-of-file', parentId: 'plain-file', name: 'bad.txt', kind: 'file' }),
      makeNode({ id: 'cyc-a', parentId: 'cyc-b', name: 'CycA', kind: 'folder' }),
      makeNode({ id: 'cyc-b', parentId: 'cyc-a', name: 'CycB', kind: 'folder' }),
      makeNode({ id: 'missing-blob-file', parentId: null, name: 'lost.bin', kind: 'file', contentId: 'nope' }),
      makeNode({ id: 'dup-1', parentId: null, name: 'caf\u00e9.txt', kind: 'file' }),
      makeNode({ id: 'dup-2', parentId: null, name: 'cafe\u0301.txt', kind: 'file' }),
    ];
    const blobs: BlobContent[] = [makeBlob('orphan-blob', 'deleted-node', 'unused')];
    const report = analyzeDatabaseIntegrity(nodes, blobs);

    assert.equal(report.healthy, false);
    const kinds = new Set(report.issues.map(i => i.kind));
    assert.ok(kinds.has('missing-parent'), 'expected missing-parent');
    assert.ok(kinds.has('non-folder-parent'), 'expected non-folder-parent');
    assert.ok(kinds.has('circular-reference'), 'expected circular-reference');
    assert.ok(kinds.has('missing-blob'), 'expected missing-blob');
    assert.ok(kinds.has('orphaned-blob'), 'expected orphaned-blob');
    assert.ok(kinds.has('duplicate-sibling-name'), 'expected duplicate-sibling-name');
  });

  await test('createZip rejects duplicate/colliding entry paths with ArchiveError', () => {
    const payload = new TextEncoder().encode('hello');
    assert.throws(
      () => createZip([
        { path: 'docs/report.txt', data: payload },
        { path: 'docs/report.txt', data: payload },
      ], 6),
      (err: unknown) => err instanceof ArchiveError && err.code === 'UNSAFE_ENTRY',
    );
  });

  await test('inspectZip returns metadata without decompressing payload', () => {
    const content = new TextEncoder().encode('metadata-only check payload '.repeat(20));
    const zipBytes = createZip([{ path: 'sub/hello.txt', data: content }], 6);
    const entries = inspectZip(zipBytes);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].path, 'sub/hello.txt');
    assert.equal(entries[0].size, content.byteLength);
  });

  if (isWebCryptoSupported()) {
    await test('buildVaultAad binds AES-GCM ciphertext to version, recordType, and id', async () => {
      const dek = await generateDek();
      const plain = new TextEncoder().encode('secret-vault-payload');
      const aad1 = buildVaultAad(1, 'blob', 'item-a');
      const aad2 = buildVaultAad(1, 'blob', 'item-b');

      const encrypted = await encryptBytes(dek, plain, aad1);
      const decrypted = await decryptBytes(dek, encrypted, aad1);
      assert.deepEqual(Array.from(decrypted), Array.from(plain));

      await assert.rejects(() => decryptBytes(dek, encrypted, aad2));
    });
  } else {
    console.log('  SKIP  buildVaultAad AES-GCM test (Web Crypto unavailable in this runtime)');
  }

  console.log(`\nAll ${passed} Pass 3 tests passed.`);
}

run().catch(err => {
  console.error('\nPass 3 tests FAILED:', err);
  process.exit(1);
});
