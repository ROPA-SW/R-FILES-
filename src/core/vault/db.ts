import Dexie, { type Table } from 'dexie';
import type { VaultBlobRecord, VaultItemRecord, VaultMetaRecord } from './types';

/**
 * Completely isolated IndexedDB database for the Experimental Safe Folder.
 * Never queried by the main file browser, search, recent, trash, storage, or demo reset.
 */
export class VaultDB extends Dexie {
  meta!: Table<VaultMetaRecord, string>;
  items!: Table<VaultItemRecord, string>;
  blobs!: Table<VaultBlobRecord, string>;

  constructor() {
    super('rfiles-vault');
    this.version(1).stores({
      meta: 'id',
      items: 'id, createdAt',
      blobs: 'id',
    });
  }
}

export const vaultDb = new VaultDB();
