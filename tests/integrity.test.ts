import { assertCryptoAvailable, SecureContextRequiredError } from '../src/core/fs/integrity';

const tests: [string, () => boolean | void][] = [
  ['assertCryptoAvailable({ subtle: {} }) does not throw', () => {
    assertCryptoAvailable({ subtle: {} });
  }],
  ['assertCryptoAvailable({}) throws SecureContextRequiredError', () => {
    try {
      assertCryptoAvailable({});
      return false;
    } catch (e) {
      return e instanceof SecureContextRequiredError && (e as SecureContextRequiredError).code === 'SECURE_CONTEXT_REQUIRED';
    }
  }],
  ['assertCryptoAvailable({ subtle: undefined }) throws SecureContextRequiredError', () => {
    try {
      assertCryptoAvailable({ subtle: undefined });
      return false;
    } catch (e) {
      return e instanceof SecureContextRequiredError && (e as SecureContextRequiredError).code === 'SECURE_CONTEXT_REQUIRED';
    }
  }],
  ['Error message mentions HTTPS or localhost', () => {
    try {
      assertCryptoAvailable({});
      return false;
    } catch (e) {
      const msg = (e as Error).message;
      return msg.includes('HTTPS') && msg.includes('localhost');
    }
  }],
  ['assertCryptoAvailable() with real crypto does not throw', () => {
    // In Node 18+, globalThis.crypto exists with subtle
    if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
      assertCryptoAvailable();
    }
    // If crypto is not available in this environment, that's fine — we tested the injected cases above
  }],
];

let passed = 0;
let failed = 0;
for (const [name, fn] of tests) {
  try {
    const result = fn();
    if (result === false) {
      console.log(`FAIL: ${name}`);
      failed++;
    } else {
      console.log(`PASS: ${name}`);
      passed++;
    }
  } catch (e) {
    console.log(`ERROR: ${name} — ${e}`);
    failed++;
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
