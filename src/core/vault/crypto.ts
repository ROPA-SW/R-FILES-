import { IV_BYTES, PBKDF2_ITERATIONS, SALT_BYTES, type EncryptedPayload } from './types';

function getSubtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto API is unavailable. Safe Folder requires HTTPS or localhost.');
  }
  return subtle;
}

export function isWebCryptoSupported(): boolean {
  return Boolean(globalThis.crypto?.subtle && globalThis.crypto?.getRandomValues);
}

export function randomBytes(length: number): Uint8Array {
  const buf = new Uint8Array(length);
  globalThis.crypto.getRandomValues(buf);
  return buf;
}

export function zeroBytes(bytes: Uint8Array): void {
  bytes.fill(0);
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function generateSalt(): Uint8Array {
  return randomBytes(SALT_BYTES);
}

export function generateRecoveryKey(): string {
  const raw = randomBytes(16);
  const hex = Array.from(raw)
    .map(b => b.toString(16).padStart(2, '0').toUpperCase())
    .join('');
  zeroBytes(raw);
  // Group into 4-character blocks for readability
  return hex.match(/.{1,4}/g)?.join('-') ?? hex;
}

export function normalizeRecoveryKey(input: string): string {
  return input.replace(/[\s-]/g, '').toUpperCase();
}

export async function deriveWrappingKey(
  secret: string,
  salt: Uint8Array,
  iterations: number = PBKDF2_ITERATIONS,
): Promise<CryptoKey> {
  const subtle = getSubtle();
  const secretBytes = new TextEncoder().encode(secret);
  const keyMaterial = await subtle.importKey(
    'raw',
    toArrayBuffer(secretBytes),
    { name: 'PBKDF2' },
    false,
    ['deriveKey'],
  );
  zeroBytes(secretBytes);
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function generateDek(): Promise<CryptoKey> {
  return getSubtle().generateKey(
    { name: 'AES-GCM', length: 256 },
    true, // extractable only when wrapping for PIN/recovery setup or PIN change
    ['encrypt', 'decrypt'],
  );
}

export async function wrapDek(dek: CryptoKey, wrappingKey: CryptoKey): Promise<EncryptedPayload> {
  const subtle = getSubtle();
  const rawDek = new Uint8Array(await subtle.exportKey('raw', dek));
  const iv = randomBytes(IV_BYTES);
  try {
    const ciphertext = await subtle.encrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      wrappingKey,
      toArrayBuffer(rawDek),
    );
    return {
      iv: bytesToBase64(iv),
      ciphertext: bytesToBase64(new Uint8Array(ciphertext)),
    };
  } finally {
    zeroBytes(rawDek);
  }
}

export async function unwrapDek(
  wrapped: EncryptedPayload,
  wrappingKey: CryptoKey,
  extractable = false,
): Promise<CryptoKey> {
  const subtle = getSubtle();
  const iv = base64ToBytes(wrapped.iv);
  const cipher = base64ToBytes(wrapped.ciphertext);
  const rawBuf = await subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    wrappingKey,
    toArrayBuffer(cipher),
  );
  const rawBytes = new Uint8Array(rawBuf);
  try {
    return await subtle.importKey(
      'raw',
      toArrayBuffer(rawBytes),
      { name: 'AES-GCM', length: 256 },
      extractable,
      ['encrypt', 'decrypt'],
    );
  } finally {
    zeroBytes(rawBytes);
  }
}

export function buildVaultAad(version: number, recordType: 'meta' | 'blob', id: string): Uint8Array {
  return new TextEncoder().encode(`rfiles-vault:v${version}:${recordType}:${id}`);
}

export async function encryptBytes(
  dek: CryptoKey,
  plaintext: Uint8Array,
  aad?: Uint8Array,
): Promise<{ iv: string; ciphertext: ArrayBuffer }> {
  const iv = randomBytes(IV_BYTES);
  const params: AesGcmParams = { name: 'AES-GCM', iv: toArrayBuffer(iv) };
  if (aad) params.additionalData = toArrayBuffer(aad);
  const ciphertext = await getSubtle().encrypt(params, dek, toArrayBuffer(plaintext));
  return { iv: bytesToBase64(iv), ciphertext };
}

export async function decryptBytes(
  dek: CryptoKey,
  ivBase64: string,
  ciphertext: ArrayBuffer,
  aad?: Uint8Array,
): Promise<Uint8Array> {
  const iv = base64ToBytes(ivBase64);
  const params: AesGcmParams = { name: 'AES-GCM', iv: toArrayBuffer(iv) };
  if (aad) params.additionalData = toArrayBuffer(aad);
  const plainBuf = await getSubtle().decrypt(params, dek, ciphertext);
  return new Uint8Array(plainBuf);
}

export async function encryptJson<T>(dek: CryptoKey, value: T, aad?: Uint8Array): Promise<EncryptedPayload> {
  const encoded = new TextEncoder().encode(JSON.stringify(value));
  try {
    const { iv, ciphertext } = await encryptBytes(dek, encoded, aad);
    return { iv, ciphertext: bytesToBase64(new Uint8Array(ciphertext)) };
  } finally {
    zeroBytes(encoded);
  }
}

export async function decryptJson<T>(dek: CryptoKey, payload: EncryptedPayload, aad?: Uint8Array): Promise<T> {
  const cipherBytes = base64ToBytes(payload.ciphertext);
  const plain = await decryptBytes(dek, payload.iv, toArrayBuffer(cipherBytes), aad);
  try {
    return JSON.parse(new TextDecoder().decode(plain)) as T;
  } finally {
    zeroBytes(plain);
  }
}
