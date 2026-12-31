import { vaultDb } from './db';
import {
  base64ToBytes,
  bytesToBase64,
  decryptBytes,
  decryptJson,
  deriveWrappingKey,
  encryptBytes,
  encryptJson,
  generateDek,
  generateRecoveryKey,
  generateSalt,
  isWebCryptoSupported,
  normalizeRecoveryKey,
  unwrapDek,
  wrapDek,
  zeroBytes,
} from './crypto';
import {
  PBKDF2_ITERATIONS,
  VAULT_VERSION,
  type VaultBackupEnvelope,
  type VaultItemMeta,
  type VaultItemSummary,
  type VaultMetaRecord,
  type VaultStatus,
} from './types';

const DEFAULT_AUTO_LOCK_MINUTES = 5;
const MIN_PIN_LENGTH = 6;
const MAX_FREE_ATTEMPTS = 5;
const MIN_BACKUP_ITERATIONS = 100_000;
const MAX_BACKUP_ITERATIONS = 2_000_000;
const MAX_BACKUP_BYTES = 50 * 1024 * 1024;
const MAX_BACKUP_RECORDS = 5_000;

function throttleDurationMs(failedAttempts: number): number {
  if (failedAttempts < MAX_FREE_ATTEMPTS) return 0;
  const step = failedAttempts - MAX_FREE_ATTEMPTS;
  return Math.min(30_000 * Math.pow(2, step), 15 * 60_000);
}

function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `vault-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

class SafeFolderManager {
  private activeDek: CryptoKey | null = null;
  private inactivityTimer: ReturnType<typeof setTimeout> | null = null;
  private lockScheduleGen = 0;
  private listeners = new Set<() => void>();
  private visibilityBound = false;

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private emit() {
    for (const l of this.listeners) {
      try { l(); } catch { /* ignore listener errors */ }
    }
  }

  private bindVisibilityLock() {
    if (this.visibilityBound || typeof document === 'undefined') return;
    this.visibilityBound = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden' && this.activeDek) {
        this.lock();
      }
    });
  }

  private clearInactivityTimer() {
    if (this.inactivityTimer !== null) {
      clearTimeout(this.inactivityTimer);
      this.inactivityTimer = null;
    }
  }

  private async scheduleInactivityLock() {
    const gen = ++this.lockScheduleGen;
    this.clearInactivityTimer();
    if (!this.activeDek) return;
    const meta = await vaultDb.meta.get('primary');
    // Stale async completion: a newer lock/schedule happened while awaiting IndexedDB
    if (gen !== this.lockScheduleGen || !this.activeDek) return;
    const minutes = meta?.autoLockMinutes ?? DEFAULT_AUTO_LOCK_MINUTES;
    if (minutes <= 0) return;
    this.inactivityTimer = setTimeout(() => {
      if (gen === this.lockScheduleGen) {
        this.lock();
      }
    }, minutes * 60_000);
  }

  touchActivity(): void {
    if (!this.activeDek) return;
    void this.scheduleInactivityLock();
  }

  isUnlocked(): boolean {
    return this.activeDek !== null;
  }

  async getStatus(): Promise<VaultStatus> {
    if (!isWebCryptoSupported()) {
      return {
        supported: false,
        initialized: false,
        unlocked: false,
        failedAttempts: 0,
        lockoutUntil: null,
        autoLockMinutes: DEFAULT_AUTO_LOCK_MINUTES,
        itemCount: 0,
      };
    }
    const [meta, itemCount] = await Promise.all([
      vaultDb.meta.get('primary'),
      vaultDb.items.count(),
    ]);
    return {
      supported: true,
      initialized: Boolean(meta),
      unlocked: this.activeDek !== null,
      failedAttempts: meta?.failedAttempts ?? 0,
      lockoutUntil: meta?.lockoutUntil ?? null,
      autoLockMinutes: meta?.autoLockMinutes ?? DEFAULT_AUTO_LOCK_MINUTES,
      itemCount,
    };
  }

  async setup(pin: string): Promise<{ recoveryKey: string }> {
    if (!isWebCryptoSupported()) {
      throw new Error('Safe Folder requires Web Crypto API (HTTPS or localhost).');
    }
    if (pin.length < MIN_PIN_LENGTH) {
      throw new Error(`PIN must be at least ${MIN_PIN_LENGTH} characters.`);
    }
    const existing = await vaultDb.meta.get('primary');
    if (existing) {
      throw new Error('Safe Folder is already set up.');
    }

    const dek = await generateDek();
    const pinSalt = generateSalt();
    const recoverySalt = generateSalt();
    const recoveryKey = generateRecoveryKey();
    const normalizedRecovery = normalizeRecoveryKey(recoveryKey);

    const pinKek = await deriveWrappingKey(pin, pinSalt, PBKDF2_ITERATIONS);
    const recoveryKek = await deriveWrappingKey(normalizedRecovery, recoverySalt, PBKDF2_ITERATIONS);

    const pinWrappedDek = await wrapDek(dek, pinKek);
    const recoveryWrappedDek = await wrapDek(dek, recoveryKek);

    const now = Date.now();
    const record: VaultMetaRecord = {
      id: 'primary',
      version: VAULT_VERSION,
      iterations: PBKDF2_ITERATIONS,
      pinSalt: bytesToBase64(pinSalt),
      pinWrappedDek,
      recoverySalt: bytesToBase64(recoverySalt),
      recoveryWrappedDek,
      failedAttempts: 0,
      lockoutUntil: null,
      autoLockMinutes: DEFAULT_AUTO_LOCK_MINUTES,
      createdAt: now,
      updatedAt: now,
    };

    await vaultDb.meta.put(record);
    // Keep a non-extractable runtime handle while unlocked
    this.activeDek = await unwrapDek(pinWrappedDek, pinKek, false);
    this.bindVisibilityLock();
    await this.scheduleInactivityLock();
    this.emit();
    return { recoveryKey };
  }

  async unlock(pin: string): Promise<void> {
    if (!isWebCryptoSupported()) {
      throw new Error('Safe Folder requires Web Crypto API (HTTPS or localhost).');
    }
    const meta = await vaultDb.meta.get('primary');
    if (!meta) throw new Error('Safe Folder has not been set up yet.');

    const now = Date.now();
    if (meta.lockoutUntil && now < meta.lockoutUntil) {
      const waitSec = Math.ceil((meta.lockoutUntil - now) / 1000);
      throw new Error(`Too many failed attempts. Try again in ${waitSec}s.`);
    }

    try {
      const pinSalt = base64ToBytes(meta.pinSalt);
      const pinKek = await deriveWrappingKey(pin, pinSalt, meta.iterations);
      const dek = await unwrapDek(meta.pinWrappedDek, pinKek, false);

      await vaultDb.meta.update('primary', {
        failedAttempts: 0,
        lockoutUntil: null,
        updatedAt: Date.now(),
      });

      this.activeDek = dek;
      this.bindVisibilityLock();
      await this.scheduleInactivityLock();
      this.emit();
    } catch {
      const nextAttempts = (meta.failedAttempts ?? 0) + 1;
      const delay = throttleDurationMs(nextAttempts);
      await vaultDb.meta.update('primary', {
        failedAttempts: nextAttempts,
        lockoutUntil: delay > 0 ? Date.now() + delay : null,
        updatedAt: Date.now(),
      });
      this.emit();
      if (delay > 0) {
        throw new Error(`Incorrect PIN. Locked for ${Math.ceil(delay / 1000)}s.`);
      }
      throw new Error('Incorrect PIN.');
    }
  }

  async recover(recoveryKey: string, newPin: string): Promise<void> {
    if (newPin.length < MIN_PIN_LENGTH) {
      throw new Error(`New PIN must be at least ${MIN_PIN_LENGTH} characters.`);
    }
    const meta = await vaultDb.meta.get('primary');
    if (!meta) throw new Error('Safe Folder has not been set up yet.');

    const normalized = normalizeRecoveryKey(recoveryKey);
    const recoverySalt = base64ToBytes(meta.recoverySalt);
    let dekExtractable: CryptoKey;
    try {
      const recoveryKek = await deriveWrappingKey(normalized, recoverySalt, meta.iterations);
      dekExtractable = await unwrapDek(meta.recoveryWrappedDek, recoveryKek, true);
    } catch {
      throw new Error('Invalid recovery key.');
    }

    const newPinSalt = generateSalt();
    const newPinKek = await deriveWrappingKey(newPin, newPinSalt, meta.iterations);
    const newPinWrappedDek = await wrapDek(dekExtractable, newPinKek);

    await vaultDb.meta.update('primary', {
      pinSalt: bytesToBase64(newPinSalt),
      pinWrappedDek: newPinWrappedDek,
      failedAttempts: 0,
      lockoutUntil: null,
      updatedAt: Date.now(),
    });

    this.activeDek = await unwrapDek(newPinWrappedDek, newPinKek, false);
    this.bindVisibilityLock();
    await this.scheduleInactivityLock();
    this.emit();
  }

  lock(): void {
    this.lockScheduleGen++;
    this.clearInactivityTimer();
    this.activeDek = null;
    this.emit();
  }

  async setAutoLockMinutes(minutes: number): Promise<void> {
    const safeMinutes = Math.max(0, Math.min(60, Math.round(minutes)));
    const meta = await vaultDb.meta.get('primary');
    if (!meta) return;
    await vaultDb.meta.update('primary', {
      autoLockMinutes: safeMinutes,
      updatedAt: Date.now(),
    });
    if (this.activeDek) {
      await this.scheduleInactivityLock();
    }
    this.emit();
  }

  private requireDek(): CryptoKey {
    if (!this.activeDek) {
      throw new Error('Safe Folder is locked.');
    }
    this.touchActivity();
    return this.activeDek;
  }

  async listItems(): Promise<VaultItemSummary[]> {
    const dek = this.requireDek();
    const records = await vaultDb.items.orderBy('createdAt').reverse().toArray();
    const items: VaultItemSummary[] = [];
    for (const rec of records) {
      const meta = await decryptJson<VaultItemMeta>(dek, rec.meta);
      items.push({ id: rec.id, ...meta });
    }
    return items;
  }

  async addFile(file: File): Promise<VaultItemSummary> {
    const bytes = new Uint8Array(await file.arrayBuffer());
    try {
      return await this.addBytes(file.name, file.type || 'application/octet-stream', bytes);
    } finally {
      zeroBytes(bytes);
    }
  }

  async addBytes(name: string, mime: string, bytes: Uint8Array): Promise<VaultItemSummary> {
    const dek = this.requireDek();
    const id = makeId();
    const now = Date.now();
    const itemMeta: VaultItemMeta = {
      name,
      mime: mime || 'application/octet-stream',
      size: bytes.byteLength,
      createdAt: now,
      updatedAt: now,
    };

    const encryptedMeta = await encryptJson(dek, itemMeta);
    const encryptedBlob = await encryptBytes(dek, bytes);

    await vaultDb.transaction('rw', [vaultDb.items, vaultDb.blobs], async () => {
      await vaultDb.items.put({
        id,
        version: VAULT_VERSION,
        meta: encryptedMeta,
        createdAt: now,
      });
      await vaultDb.blobs.put({
        id,
        version: VAULT_VERSION,
        iv: encryptedBlob.iv,
        ciphertext: encryptedBlob.ciphertext,
      });
    });

    this.emit();
    return { id, ...itemMeta };
  }

  async readItemBytes(id: string): Promise<{ meta: VaultItemMeta; bytes: Uint8Array }> {
    const dek = this.requireDek();
    const [item, blob] = await Promise.all([
      vaultDb.items.get(id),
      vaultDb.blobs.get(id),
    ]);
    if (!item || !blob) throw new Error('Vault item not found.');
    const meta = await decryptJson<VaultItemMeta>(dek, item.meta);
    const bytes = await decryptBytes(dek, blob.iv, blob.ciphertext);
    return { meta, bytes };
  }

  async deleteItem(id: string): Promise<void> {
    this.requireDek();
    await vaultDb.transaction('rw', [vaultDb.items, vaultDb.blobs], async () => {
      await vaultDb.items.delete(id);
      await vaultDb.blobs.delete(id);
    });
    this.emit();
  }

  private async verifyPin(pin: string): Promise<VaultMetaRecord> {
    const meta = await vaultDb.meta.get('primary');
    if (!meta) throw new Error('Safe Folder has not been set up yet.');
    const pinSalt = base64ToBytes(meta.pinSalt);
    const pinKek = await deriveWrappingKey(pin, pinSalt, meta.iterations);
    try {
      await unwrapDek(meta.pinWrappedDek, pinKek, false);
      return meta;
    } catch {
      throw new Error('Authentication failed: incorrect PIN.');
    }
  }

  async exportBackup(pin: string): Promise<VaultBackupEnvelope> {
    this.requireDek();
    const meta = await this.verifyPin(pin);
    const [items, blobs] = await Promise.all([
      vaultDb.items.toArray(),
      vaultDb.blobs.toArray(),
    ]);
    return {
      app: 'r-files-vault',
      version: VAULT_VERSION,
      exportedAt: Date.now(),
      meta,
      items,
      blobs: blobs.map(b => ({
        id: b.id,
        version: b.version,
        iv: b.iv,
        ciphertext: bytesToBase64(new Uint8Array(b.ciphertext)),
      })),
    };
  }

  async importBackup(rawJson: string, pin: string): Promise<number> {
    if (rawJson.length > MAX_BACKUP_BYTES) {
      throw new Error('Backup file exceeds maximum allowed size (50 MB).');
    }
    let envelope: VaultBackupEnvelope;
    try {
      envelope = JSON.parse(rawJson) as VaultBackupEnvelope;
    } catch {
      throw new Error('Invalid backup file format.');
    }
    if (
      envelope.app !== 'r-files-vault' ||
      envelope.version !== VAULT_VERSION ||
      !envelope.meta ||
      !Array.isArray(envelope.items) ||
      !Array.isArray(envelope.blobs)
    ) {
      throw new Error('Unrecognized or unsupported Safe Folder backup envelope.');
    }
    if (envelope.items.length > MAX_BACKUP_RECORDS || envelope.blobs.length > MAX_BACKUP_RECORDS) {
      throw new Error(`Backup exceeds maximum record count (${MAX_BACKUP_RECORDS}).`);
    }
    const iters = envelope.meta.iterations;
    if (!Number.isInteger(iters) || iters < MIN_BACKUP_ITERATIONS || iters > MAX_BACKUP_ITERATIONS) {
      throw new Error('Backup contains invalid PBKDF2 iteration count.');
    }

    // Validate unique IDs and 1-to-1 item/blob relationships
    const itemIds = new Set<string>();
    for (const item of envelope.items) {
      if (!item?.id || typeof item.id !== 'string' || !item.meta?.iv || !item.meta?.ciphertext) {
        throw new Error('Backup contains malformed item record.');
      }
      if (itemIds.has(item.id)) {
        throw new Error(`Backup contains duplicate item ID: ${item.id}`);
      }
      itemIds.add(item.id);
    }
    const blobIds = new Set<string>();
    for (const blob of envelope.blobs) {
      if (!blob?.id || typeof blob.id !== 'string' || !blob.iv || !blob.ciphertext) {
        throw new Error('Backup contains malformed blob record.');
      }
      if (blobIds.has(blob.id)) {
        throw new Error(`Backup contains duplicate blob ID: ${blob.id}`);
      }
      if (!itemIds.has(blob.id)) {
        throw new Error(`Backup contains orphaned blob ID: ${blob.id}`);
      }
      blobIds.add(blob.id);
    }
    for (const id of itemIds) {
      if (!blobIds.has(id)) {
        throw new Error(`Backup item "${id}" is missing its encrypted blob.`);
      }
    }

    // Verify PIN against the backup itself before overwriting local vault data
    const pinSalt = base64ToBytes(envelope.meta.pinSalt);
    const pinKek = await deriveWrappingKey(pin, pinSalt, iters);
    let dek: CryptoKey;
    try {
      dek = await unwrapDek(envelope.meta.pinWrappedDek, pinKek, false);
    } catch {
      throw new Error('Incorrect PIN for this backup.');
    }

    const decodedBlobs = envelope.blobs.map(b => ({
      id: b.id,
      version: b.version,
      iv: b.iv,
      ciphertext: toArrayBuffer(base64ToBytes(b.ciphertext)),
    }));

    // A26: Authenticate EVERY metadata and blob record BEFORE replacing the active vault
    for (const item of envelope.items) {
      try {
        await decryptJson<VaultItemMeta>(dek, item.meta);
      } catch {
        throw new Error(`Backup authentication failed for item metadata "${item.id}". Active vault was NOT modified.`);
      }
    }
    for (const blob of decodedBlobs) {
      try {
        const plain = await decryptBytes(dek, blob.iv, blob.ciphertext);
        zeroBytes(plain);
      } catch {
        throw new Error(`Backup authentication failed for encrypted blob "${blob.id}". Active vault was NOT modified.`);
      }
    }

    await vaultDb.transaction('rw', [vaultDb.meta, vaultDb.items, vaultDb.blobs], async () => {
      await vaultDb.meta.clear();
      await vaultDb.items.clear();
      await vaultDb.blobs.clear();
      await vaultDb.meta.put(envelope.meta);
      await vaultDb.items.bulkPut(envelope.items);
      await vaultDb.blobs.bulkPut(decodedBlobs);
    });

    this.activeDek = dek;
    this.bindVisibilityLock();
    await this.scheduleInactivityLock();
    this.emit();
    return envelope.items.length;
  }

  async destroyVault(): Promise<void> {
    this.lock();
    await vaultDb.transaction('rw', [vaultDb.meta, vaultDb.items, vaultDb.blobs], async () => {
      await vaultDb.meta.clear();
      await vaultDb.items.clear();
      await vaultDb.blobs.clear();
    });
    this.emit();
  }
}

export const safeFolder = new SafeFolderManager();
