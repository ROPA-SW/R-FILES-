export interface ArchiveEntry {
  path: string;
  rawPath: string;
  size: number;
  compressedSize?: number;
  isDirectory: boolean;
  safe: boolean;
  unsafeReason?: string;
}

const CONTROL_CHARS = /[\x00-\x1f\x7f]/;

export function sanitizeEntryPath(raw: string): { path: string; safe: boolean; reason?: string } {
  if (raw.includes('\0')) return { path: '', safe: false, reason: 'Null byte in path' };
  if (CONTROL_CHARS.test(raw)) return { path: '', safe: false, reason: 'Control character in path' };
  const normalized = raw.replace(/\\/g, '/');
  if (normalized.startsWith('/') || /^[a-zA-Z]:(\/|$)/.test(normalized)) {
    return { path: '', safe: false, reason: 'Absolute path' };
  }
  const parts: string[] = [];
  for (const part of normalized.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') return { path: '', safe: false, reason: 'Path traversal' };
    if (/^[a-zA-Z]:$/.test(part)) return { path: '', safe: false, reason: 'Absolute path' };
    parts.push(part);
  }
  if (parts.length === 0) return { path: '', safe: false, reason: 'Empty path' };
  return { path: parts.join('/'), safe: true };
}

export const ARCHIVE_LIMITS = {
  maxEntries: 10000,
  maxTotalUncompressed: 500 * 1024 * 1024,
  maxSingleFile: 200 * 1024 * 1024,
  suspiciousRatio: 100,
};

export const EXECUTABLE_EXTENSIONS = new Set(['exe', 'bat', 'sh', 'ps1', 'msi', 'dll', 'com', 'scr', 'jar']);

export function isExecutable(name: string): boolean {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  return EXECUTABLE_EXTENSIONS.has(ext);
}

export interface ArchiveAssessment {
  totalUncompressed: number;
  ratio: number;
  unsafeCount: number;
  tooManyEntries: boolean;
  tooLarge: boolean;
  oversizedFile: boolean;
  suspiciousRatio: boolean;
  executableCount: number;
}

export function assessArchive(entries: ArchiveEntry[], archiveSize: number): ArchiveAssessment {
  let total = 0;
  let oversizedFile = false;
  for (const e of entries) {
    const safeSize = Number.isFinite(e.size) && e.size > 0 ? e.size : 0;
    total += safeSize;
    if (!e.isDirectory && safeSize > ARCHIVE_LIMITS.maxSingleFile) {
      oversizedFile = true;
    }
  }
  const ratio = archiveSize > 0 ? total / archiveSize : 0;
  return {
    totalUncompressed: total,
    ratio,
    unsafeCount: entries.filter(e => !e.safe).length,
    tooManyEntries: entries.length > ARCHIVE_LIMITS.maxEntries,
    tooLarge: total > ARCHIVE_LIMITS.maxTotalUncompressed || oversizedFile,
    oversizedFile,
    suspiciousRatio: ratio > ARCHIVE_LIMITS.suspiciousRatio,
    executableCount: entries.filter(e => !e.isDirectory && isExecutable(e.path)).length,
  };
}

export type ArchiveErrorCode =
  | 'CORRUPT'
  | 'UNSUPPORTED_FORMAT'
  | 'ENCRYPTED'
  | 'TOO_LARGE'
  | 'UNSAFE_ENTRY'
  | 'NO_CONTENT';

export class ArchiveError extends Error {
  constructor(
    public code: ArchiveErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'ArchiveError';
  }
}
