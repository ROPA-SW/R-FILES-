// Stage 3 interfaces — stubs only, no implementation yet.

export type ArchiveFormat = 'zip' | 'tar' | 'tar.gz' | 'tgz' | 'gzip' | 'bzip2' | '7z' | 'rar' | 'unknown';

export type ArchiveCapability =
  | 'full'      // create + inspect + extract
  | 'inspect'   // list contents only
  | 'identify'  // detect format only
  | 'none';

export interface ArchiveEntry {
  name: string;
  size: number;
  compressedSize: number;
  isDirectory: boolean;
  crc32?: number;
  encrypted: boolean;
}

export interface ArchiveInfo {
  format: ArchiveFormat;
  capability: ArchiveCapability;
  entryCount: number;
  totalSize: number;
  compressedSize: number;
  entries: ArchiveEntry[];
  encrypted: boolean;
  error?: string;
}

export interface ArchiveEngine {
  identify(buffer: ArrayBuffer): Promise<ArchiveFormat>;
  inspect(buffer: ArrayBuffer): Promise<ArchiveInfo>;
  extract(buffer: ArrayBuffer, entryName: string, password?: string): Promise<Blob>;
  create(files: { name: string; blob: Blob }[], level?: number): Promise<Blob>;
}
