export const VAULT_VERSION = 1;
export const PBKDF2_ITERATIONS = 310_000;
export const SALT_BYTES = 16;
export const IV_BYTES = 12;

export interface EncryptedPayload {
  iv: string; // base64
  ciphertext: string; // base64
}

export interface VaultMetaRecord {
  id: 'primary';
  version: number;
  iterations: number;
  pinSalt: string; // base64
  pinWrappedDek: EncryptedPayload;
  recoverySalt: string; // base64
  recoveryWrappedDek: EncryptedPayload;
  failedAttempts: number;
  lockoutUntil: number | null;
  autoLockMinutes: number;
  createdAt: number;
  updatedAt: number;
}

export interface VaultItemRecord {
  id: string;
  version: number;
  meta: EncryptedPayload; // encrypted JSON of VaultItemMeta
  createdAt: number;
}

export interface VaultBlobRecord {
  id: string; // matches VaultItemRecord.id
  version: number;
  iv: string; // base64
  ciphertext: ArrayBuffer;
}

export interface VaultItemMeta {
  name: string;
  mime: string;
  size: number;
  createdAt: number;
  updatedAt: number;
}

export interface VaultItemSummary extends VaultItemMeta {
  id: string;
}

export interface VaultStatus {
  supported: boolean;
  initialized: boolean;
  unlocked: boolean;
  failedAttempts: number;
  lockoutUntil: number | null;
  autoLockMinutes: number;
  itemCount: number;
}

export interface VaultBackupEnvelope {
  app: 'r-files-vault';
  version: number;
  exportedAt: number;
  meta: VaultMetaRecord;
  items: VaultItemRecord[];
  blobs: { id: string; version: number; iv: string; ciphertext: string }[];
}
