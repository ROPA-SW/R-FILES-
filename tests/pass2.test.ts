/**
 * Pass 2 Comprehensive Regression Test Suite
 * Run locally with: npx tsx tests/pass2.test.ts
 *
 * Covers:
 * - RecoveryError structured rollback failure reporting
 * - Archive streaming bounded ZIP decompression & default enforceRatio=true
 * - Interaction mode resolution (auto / touch / desktop)
 * - Safe Folder Web Crypto primitives (PBKDF2-SHA-256 310k, AES-256-GCM DEK/KEK wrap, unique IVs, wrong PIN rejection)
 */
import assert from 'node:assert/strict';
import { RecoveryError, formatErrorMessage } from '../src/core/fs/errors';
import { createZip, inspectZip, extractZipEntries, extractGzip } from '../src/core/archive/engine';
import { ArchiveError } from '../src/core/archive/safety';
import { gzipSync } from 'fflate';
import { resolveInteractionMode } from '../src/ui/hooks/useInteractionMode';
import {
  deriveWrappingKey,
  encryptBytes,
  decryptBytes,
  encryptJson,
  decryptJson,
  generateDek,
  generateRecoveryKey,
  generateSalt,
  isWebCryptoSupported,
  normalizeRecoveryKey,
  unwrapDek,
  wrapDek,
} from '../src/core/vault/crypto';
import { PBKDF2_ITERATIONS } from '../src/core/vault/types';

let passed = 0;

async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed++;
  console.log(`  PASS  ${name}`);
}

async function run() {
  console.log('Running Pass 2 regression tests...\n');

  await test('RecoveryError preserves originalError, failedSteps, and completedIds', () => {
    const cause = new Error('Quota exceeded');
    const err = new RecoveryError(
      'Bulk trash',
      cause,
      [{ id: 'n2', label: 'report.pdf', step: 'restore-trashed', error: 'DB locked' }],
      ['n1', 'n2'],
    );
    assert.equal(err.code, 'INCOMPLETE_RECOVERY');
    assert.equal(err.operation, 'Bulk trash');
    assert.equal(err.originalError, cause);
    assert.equal(err.failedSteps.length, 1);
    assert.equal(err.failedSteps[0].id, 'n2');
    assert.deepEqual(err.completedIds, ['n1', 'n2']);
    assert.match(err.message, /Quota exceeded/);
    assert.match(err.message, /report\.pdf/);
    assert.equal(formatErrorMessage(err), err.message);
    assert.equal(formatErrorMessage('plain string'), 'plain string');
  });

  await test('Archive engine defaults enforceRatio to true and rejects high-ratio ZIP bomb', () => {
    const repetitive = new Uint8Array(200_000);
    repetitive.fill(0x41);
    const bombZip = createZip([{ path: 'bomb.txt', data: repetitive }], 9);
    assert.throws(
      () => inspectZip(bombZip),
      (err: unknown) => err instanceof ArchiveError && err.code === 'TOO_LARGE',
    );
    assert.throws(
      () => extractZipEntries(bombZip, new Set()),
      (err: unknown) => err instanceof ArchiveError && err.code === 'TOO_LARGE',
    );
  });

  await test('Archive engine streaming ZIP allows normal files within ratio/size limits', () => {
    const content = new TextEncoder().encode('Hello R-FILES Pass 2 streaming ZIP!');
    const zip = createZip([{ path: 'docs/hello.txt', data: content }], 6);
    const entries = inspectZip(zip);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].path, 'docs/hello.txt');
    assert.equal(entries[0].safe, true);
    assert.equal(entries[0].size, content.byteLength);

    const extracted = extractZipEntries(zip, new Set(['docs/hello.txt']));
    const out = extracted.get('docs/hello.txt');
    assert.ok(out);
    assert.deepEqual(out, content);
  });

  await test('Archive engine enforces maxSingleFile during streaming ZIP extraction', () => {
    const data = new Uint8Array(4096);
    for (let i = 0; i < data.length; i++) data[i] = (i * 31) & 0xff;
    const zip = createZip([{ path: 'big.bin', data }], 0);
    assert.throws(
      () => extractZipEntries(zip, new Set(), { maxSingleFile: 1024, enforceRatio: false }),
      (err: unknown) => err instanceof ArchiveError && err.code === 'TOO_LARGE',
    );
  });

  await test('GZIP engine defaults enforceRatio to true', () => {
    const zeros = new Uint8Array(200_000);
    const gz = gzipSync(zeros, { level: 9 });
    assert.throws(
      () => extractGzip(gz),
      (err: unknown) => err instanceof ArchiveError && err.code === 'TOO_LARGE',
    );
  });

  await test('resolveInteractionMode separates auto/touch/desktop properly', () => {
    assert.equal(resolveInteractionMode('touch', { hasCoarsePointer: false, viewportWidth: 1440 }), 'touch');
    assert.equal(resolveInteractionMode('desktop', { hasCoarsePointer: true, viewportWidth: 390 }), 'desktop');
    assert.equal(resolveInteractionMode('auto', { hasCoarsePointer: true, viewportWidth: 1280 }), 'touch');
    assert.equal(resolveInteractionMode('auto', { hasCoarsePointer: false, viewportWidth: 500 }), 'touch');
    assert.equal(resolveInteractionMode('auto', { hasCoarsePointer: false, viewportWidth: 1280 }), 'desktop');
  });

  if (isWebCryptoSupported()) {
    await test('Safe Folder crypto uses PBKDF2-SHA-256 310k + AES-256-GCM DEK/KEK wrapping', async () => {
      assert.equal(PBKDF2_ITERATIONS, 310_000);
      const dek = await generateDek();
      const pinSalt = generateSalt();
      const recSalt = generateSalt();
      const recoveryKey = generateRecoveryKey();

      const pinKek = await deriveWrappingKey('123456', pinSalt, 10_000); // faster for unit test
      const recKek = await deriveWrappingKey(normalizeRecoveryKey(recoveryKey), recSalt, 10_000);

      const wrappedByPin = await wrapDek(dek, pinKek);
      const wrappedByRec = await wrapDek(dek, recKek);

      const unwrapped = await unwrapDek(wrappedByPin, pinKek, false);
      const wrongKek = await deriveWrappingKey('999999', pinSalt, 10_000);
      await assert.rejects(() => unwrapDek(wrappedByPin, wrongKek, false));

      const unwrappedRec = await unwrapDek(wrappedByRec, recKek, false);

      // Verify unique IVs on identical plaintexts
      const sample = new TextEncoder().encode('top secret bytes');
      const e1 = await encryptBytes(unwrapped, sample);
      const e2 = await encryptBytes(unwrapped, sample);
      assert.notEqual(e1.iv, e2.iv);

      const dec = await decryptBytes(unwrappedRec, e1.iv, e1.ciphertext);
      assert.deepEqual(dec, sample);

      // Verify metadata JSON encryption roundtrip
      const meta = { name: 'secret.pdf', mime: 'application/pdf', size: 16, createdAt: 1, updatedAt: 2 };
      const encMeta = await encryptJson(unwrapped, meta);
      const decMeta = await decryptJson<typeof meta>(unwrappedRec, encMeta);
      assert.deepEqual(decMeta, meta);
    });
  } else {
    console.log('  SKIP  Web Crypto API not available in this Node runtime');
  }

  console.log(`\nCompleted ${passed} Pass 2 checks.`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
