export class SecureContextRequiredError extends Error {
  code = 'SECURE_CONTEXT_REQUIRED';

  constructor() {
    super('Fingerprinting needs HTTPS or localhost. Open R-Files through a secure address and try again.');
    this.name = 'SecureContextRequiredError';
  }
}

export interface CryptoLike {
  subtle?: unknown;
}

export function assertCryptoAvailable(
  cryptoLike: CryptoLike | undefined = globalThis.crypto
): void {
  if (!cryptoLike?.subtle) {
    throw new SecureContextRequiredError();
  }
}

export async function sha256Hex(data: ArrayBuffer): Promise<string> {
  assertCryptoAvailable();
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)]
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

export function verifyHash(actual: string, expected: string): boolean {
  return actual.trim().toLowerCase() === expected.trim().toLowerCase();
}

export const HASH_ALGORITHM_LABEL = 'Fingerprint (SHA-256)';

export const HASH_DISCLAIMER = 'Proves the file has not changed since this hash was taken. Does not prove who created it.';
