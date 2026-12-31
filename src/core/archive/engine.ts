import { Unzip, UnzipInflate, UnzipPassThrough, zipSync, Gunzip } from 'fflate';
import type { ArchiveEntry } from './safety';
import { sanitizeEntryPath, ArchiveError, ARCHIVE_LIMITS } from './safety';

export type ArchiveFormat = 'zip' | 'gzip' | 'tar' | 'tar.gz' | 'tgz' | '7z' | 'rar' | 'bzip2' | 'unknown';

export interface ArchiveLimits {
  maxEntries?: number;
  maxTotalUncompressed?: number;
  maxSingleFile?: number;
  suspiciousRatio?: number;
  enforceRatio?: boolean;
}

const MAGIC = {
  zip: [0x50, 0x4b, 0x03, 0x04],
  gzip: [0x1f, 0x8b],
  rar: [0x52, 0x61, 0x72, 0x21],
  sevenZ: [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c],
  bzip2: [0x42, 0x5a, 0x68],
};

function startsWith(bytes: Uint8Array, magic: number[]): boolean {
  if (bytes.length < magic.length) return false;
  return magic.every((b, i) => bytes[i] === b);
}

function isTar(bytes: Uint8Array): boolean {
  if (bytes.length < 262) return false;
  const ustar = [0x75, 0x73, 0x74, 0x61, 0x72]; // "ustar" at offset 257
  return ustar.every((b, i) => bytes[257 + i] === b);
}

function isTarGzName(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.endsWith('.tar.gz') || lower.endsWith('.tgz');
}

function resolvedLimits(overrides?: ArchiveLimits) {
  return {
    maxEntries: overrides?.maxEntries ?? ARCHIVE_LIMITS.maxEntries,
    maxTotalUncompressed: overrides?.maxTotalUncompressed ?? ARCHIVE_LIMITS.maxTotalUncompressed,
    maxSingleFile: overrides?.maxSingleFile ?? ARCHIVE_LIMITS.maxSingleFile,
    suspiciousRatio: overrides?.suspiciousRatio ?? ARCHIVE_LIMITS.suspiciousRatio,
    enforceRatio: overrides?.enforceRatio ?? true,
  };
}

function checkArchiveError(e: unknown, fallbackPrefix: string): never {
  if (e instanceof ArchiveError) throw e;
  const msg = e instanceof Error ? e.message : String(e);
  if (msg.toLowerCase().includes('password') || msg.toLowerCase().includes('encrypt')) {
    throw new ArchiveError('ENCRYPTED', 'Encrypted archive — not supported in beta');
  }
  throw new ArchiveError('CORRUPT', `${fallbackPrefix}: ${msg}`);
}

export function detectFormat(bytes: Uint8Array, name: string): ArchiveFormat {
  const lower = name.toLowerCase();
  const ext = lower.split('.').pop() ?? '';

  // Magic bytes first — a renamed file must not fool us
  if (startsWith(bytes, MAGIC.zip)) return 'zip';
  if (startsWith(bytes, MAGIC.gzip)) {
    if (lower.endsWith('.tgz')) return 'tgz';
    if (lower.endsWith('.tar.gz')) return 'tar.gz';
    return 'gzip';
  }
  if (startsWith(bytes, MAGIC.rar)) return 'rar';
  if (startsWith(bytes, MAGIC.sevenZ)) return '7z';
  if (startsWith(bytes, MAGIC.bzip2)) return 'bzip2';
  if (isTar(bytes)) return 'tar';

  // Extension fallback
  if (ext === 'zip') return 'zip';
  if (lower.endsWith('.tgz')) return 'tgz';
  if (lower.endsWith('.tar.gz')) return 'tar.gz';
  if (ext === 'gz' || ext === 'gzip') return 'gzip';
  if (ext === 'tar') return 'tar';
  if (ext === '7z') return '7z';
  if (ext === 'rar') return 'rar';
  if (ext === 'bz2' || ext === 'bzip2') return 'bzip2';

  return 'unknown';
}

function validateDeclaredZipEntry(
  name: string,
  originalSize: number | undefined,
  compressedSize: number | undefined,
  entryCount: number,
  declaredTotal: number,
  archiveSize: number,
  limits: ReturnType<typeof resolvedLimits>,
): number {
  if (entryCount > limits.maxEntries) {
    throw new ArchiveError('TOO_LARGE', `Archive exceeds maximum entry limit (${limits.maxEntries})`);
  }
  const safeOriginal =
    typeof originalSize === 'number' && Number.isFinite(originalSize) && originalSize >= 0 ? originalSize : 0;
  const safeCompressed =
    typeof compressedSize === 'number' && Number.isFinite(compressedSize) && compressedSize >= 0 ? compressedSize : 0;
  const isDirectory = name.endsWith('/');
  if (!isDirectory && safeOriginal > limits.maxSingleFile) {
    throw new ArchiveError(
      'TOO_LARGE',
      `Entry "${name}" exceeds maximum single-file limit (${limits.maxSingleFile} bytes)`,
    );
  }
  const nextTotal = declaredTotal + (isDirectory ? 0 : safeOriginal);
  if (!Number.isSafeInteger(nextTotal) || nextTotal > limits.maxTotalUncompressed) {
    throw new ArchiveError(
      'TOO_LARGE',
      `Archive exceeds maximum total uncompressed limit (${limits.maxTotalUncompressed} bytes)`,
    );
  }
  if (limits.enforceRatio && !isDirectory) {
    if (safeCompressed > 0 && safeOriginal / safeCompressed > limits.suspiciousRatio) {
      throw new ArchiveError(
        'TOO_LARGE',
        `Entry "${name}" exceeds compression ratio limit (${limits.suspiciousRatio}x)`,
      );
    }
    if (archiveSize > 0 && nextTotal / archiveSize > limits.suspiciousRatio) {
      throw new ArchiveError(
        'TOO_LARGE',
        `Archive exceeds compression ratio limit (${limits.suspiciousRatio}x)`,
      );
    }
  }
  return nextTotal;
}

function checkDuplicateAndConflict(
  sanitizedPath: string,
  isDirectory: boolean,
  seenFiles: Set<string>,
  seenDirs: Set<string>,
): { safe: boolean; reason?: string } {
  const key = sanitizedPath.toLowerCase();
  if (isDirectory) {
    if (seenFiles.has(key)) {
      return { safe: false, reason: 'Path conflicts with existing file' };
    }
    seenDirs.add(key);
    return { safe: true };
  }
  if (seenDirs.has(key)) {
    return { safe: false, reason: 'Path conflicts with existing directory' };
  }
  if (seenFiles.has(key)) {
    return { safe: false, reason: 'Duplicate destination path' };
  }
  const parts = key.split('/');
  for (let i = 1; i < parts.length; i++) {
    const parent = parts.slice(0, i).join('/');
    if (seenFiles.has(parent)) {
      return { safe: false, reason: 'Parent path conflicts with existing file' };
    }
    seenDirs.add(parent);
  }
  seenFiles.add(key);
  return { safe: true };
}

function concatChunks(chunks: Uint8Array[], total: number): Uint8Array {
  const out = new Uint8Array(total);
  let pos = 0;
  for (const chunk of chunks) {
    out.set(chunk, pos);
    pos += chunk.length;
  }
  return out;
}

/**
 * Streaming bounded ZIP parser using fflate's Unzip + UnzipInflate + UnzipPassThrough.
 * Aborts immediately when actual decompressed bytes exceed limits instead of allocating
 * full buffers before checking.
 */
function streamZip(
  bytes: Uint8Array,
  limits: ReturnType<typeof resolvedLimits>,
  options: {
    collectData: boolean;
    wanted?: Set<string>;
  },
): { entries: ArchiveEntry[]; data: Map<string, Uint8Array> } {
  const metaEntries: ArchiveEntry[] = [];
  const data = new Map<string, Uint8Array>();
  const seenFiles = new Set<string>();
  const seenDirs = new Set<string>();

  let entryCount = 0;
  let declaredTotal = 0;
  let actualTotal = 0;
  let streamError: ArchiveError | Error | null = null;

  const unzip = new Unzip((file) => {
    if (streamError) return;
    try {
      entryCount++;
      declaredTotal = validateDeclaredZipEntry(
        file.name,
        file.originalSize,
        file.size,
        entryCount,
        declaredTotal,
        bytes.length,
        limits,
      );

      const sanitized = sanitizeEntryPath(file.name);
      const isDirectory = file.name.endsWith('/');
      let safe = sanitized.safe;
      let reason = sanitized.reason;
      if (safe) {
        const conflict = checkDuplicateAndConflict(sanitized.path, isDirectory, seenFiles, seenDirs);
        if (!conflict.safe) {
          safe = false;
          reason = conflict.reason;
        }
      }

      const entry: ArchiveEntry = {
        path: sanitized.path || file.name,
        rawPath: file.name,
        size: typeof file.originalSize === 'number' && Number.isFinite(file.originalSize) && file.originalSize >= 0
          ? file.originalSize
          : 0,
        compressedSize: typeof file.size === 'number' && Number.isFinite(file.size) && file.size >= 0
          ? file.size
          : undefined,
        isDirectory,
        safe,
        unsafeReason: reason,
      };
      metaEntries.push(entry);

      if (!safe || isDirectory) return;

      const wanted = options.wanted;
      // A19: Metadata-only inspection validates declared headers/ratios/conflicts without
      // unnecessarily decompressing every archive entry into memory.
      if (!options.collectData) {
        return;
      }

      const shouldDecompress =
        !wanted ||
        wanted.size === 0 ||
        wanted.has(file.name) ||
        wanted.has(sanitized.path);

      if (!shouldDecompress) return;

      const chunks: Uint8Array[] = [];
      let fileActual = 0;

      file.ondata = (err, chunk, final) => {
        if (streamError) return;
        if (err) {
          streamError = err;
          return;
        }
        if (chunk && chunk.length > 0) {
          fileActual += chunk.length;
          actualTotal += chunk.length;

          if (fileActual > limits.maxSingleFile) {
            streamError = new ArchiveError(
              'TOO_LARGE',
              `Entry "${file.name}" exceeded maximum single-file limit (${limits.maxSingleFile} bytes) during decompression`,
            );
            return;
          }
          if (actualTotal > limits.maxTotalUncompressed) {
            streamError = new ArchiveError(
              'TOO_LARGE',
              `Archive exceeded maximum total uncompressed limit (${limits.maxTotalUncompressed} bytes) during decompression`,
            );
            return;
          }
          if (limits.enforceRatio) {
            if (bytes.length > 0 && actualTotal / bytes.length > limits.suspiciousRatio) {
              streamError = new ArchiveError(
                'TOO_LARGE',
                `Archive exceeded compression ratio limit (${limits.suspiciousRatio}x) during decompression`,
              );
              return;
            }
            if (
              typeof file.size === 'number' &&
              file.size > 0 &&
              fileActual / file.size > limits.suspiciousRatio
            ) {
              streamError = new ArchiveError(
                'TOO_LARGE',
                `Entry "${file.name}" exceeded compression ratio limit (${limits.suspiciousRatio}x) during decompression`,
              );
              return;
            }
          }

          if (options.collectData) {
            chunks.push(new Uint8Array(chunk));
          }
        }

        if (final) {
          entry.size = fileActual;
          if (options.collectData) {
            data.set(sanitized.path, concatChunks(chunks, fileActual));
          }
        }
      };

      file.start();
    } catch (e) {
      streamError = e instanceof Error ? e : new Error(String(e));
    }
  });

  unzip.register(UnzipInflate);
  unzip.register(UnzipPassThrough);

  // Feed input in bounded slices so oversized bombs stop early without pushing everything at once.
  const SLICE_SIZE = 64 * 1024;
  for (let offset = 0; offset < bytes.length; offset += SLICE_SIZE) {
    const end = Math.min(offset + SLICE_SIZE, bytes.length);
    const isFinal = end === bytes.length;
    unzip.push(bytes.subarray(offset, end), isFinal);
    if (streamError) throw streamError;
  }
  if (bytes.length === 0) {
    unzip.push(bytes, true);
  }
  if (streamError) throw streamError;

  return { entries: metaEntries, data };
}

export function inspectZip(bytes: Uint8Array, limitOverrides?: ArchiveLimits): ArchiveEntry[] {
  const limits = resolvedLimits(limitOverrides);
  try {
    return streamZip(bytes, limits, { collectData: false }).entries;
  } catch (e) {
    checkArchiveError(e, 'ZIP inspection failed');
  }
}

export function extractZipEntries(
  bytes: Uint8Array,
  wanted: Set<string>,
  limitOverrides?: ArchiveLimits,
): Map<string, Uint8Array> {
  const limits = resolvedLimits(limitOverrides);
  try {
    return streamZip(bytes, limits, { collectData: true, wanted }).data;
  } catch (e) {
    checkArchiveError(e, 'ZIP extraction failed');
  }
}

export function createZip(
  files: { path: string; data: Uint8Array }[],
  level: 0 | 6 | 9,
): Uint8Array {
  const zipData: Record<string, Uint8Array> = {};
  const seenFiles = new Set<string>();
  const seenDirs = new Set<string>();
  for (const f of files) {
    const sanitized = sanitizeEntryPath(f.path);
    if (!sanitized.safe) {
      throw new ArchiveError('UNSAFE_ENTRY', `Invalid archive path "${f.path}": ${sanitized.reason ?? 'unsafe'}`);
    }
    const conflict = checkDuplicateAndConflict(sanitized.path, false, seenFiles, seenDirs);
    if (!conflict.safe) {
      throw new ArchiveError('UNSAFE_ENTRY', `Archive path collision for "${f.path}": ${conflict.reason ?? 'duplicate'}`);
    }
    zipData[sanitized.path] = f.data;
  }
  return zipSync(zipData, { level });
}

// ── TAR Parser ───────────────────────────────────────────

function readOctal(bytes: Uint8Array, offset: number, length: number): number {
  let str = '';
  for (let i = 0; i < length; i++) {
    const b = bytes[offset + i];
    if (b === 0 || b === 0x20) break;
    str += String.fromCharCode(b);
  }
  const trimmed = str.trim();
  if (trimmed === '') return 0;
  if (!/^[0-7]+$/.test(trimmed)) {
    throw new ArchiveError('CORRUPT', `Invalid octal size at offset ${offset}`);
  }
  const parsed = parseInt(trimmed, 8);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new ArchiveError('TOO_LARGE', `Invalid or overflowing TAR entry size at offset ${offset}`);
  }
  return parsed;
}

function readString(bytes: Uint8Array, offset: number, length: number): string {
  let str = '';
  for (let i = 0; i < length; i++) {
    const b = bytes[offset + i];
    if (b === 0) break;
    str += String.fromCharCode(b);
  }
  return str;
}

function isZeroBlock(bytes: Uint8Array, offset: number): boolean {
  for (let i = 0; i < 512; i++) {
    if (bytes[offset + i] !== 0) return false;
  }
  return true;
}

export interface TarResult {
  entries: ArchiveEntry[];
  data: Map<string, Uint8Array>;
}

export function parseTar(bytes: Uint8Array, limitOverrides?: ArchiveLimits): TarResult {
  const limits = resolvedLimits(limitOverrides);
  const entries: ArchiveEntry[] = [];
  const data = new Map<string, Uint8Array>();
  const seenFiles = new Set<string>();
  const seenDirs = new Set<string>();
  let offset = 0;
  let zeroBlocks = 0;
  let totalUncompressed = 0;

  while (offset + 512 <= bytes.length) {
    if (isZeroBlock(bytes, offset)) {
      zeroBlocks++;
      offset += 512;
      if (zeroBlocks >= 2) break;
      continue;
    }
    zeroBlocks = 0;

    if (entries.length + 1 > limits.maxEntries) {
      throw new ArchiveError('TOO_LARGE', `TAR archive exceeds maximum entry limit (${limits.maxEntries})`);
    }

    const name = readString(bytes, offset, 100);
    const size = readOctal(bytes, offset + 124, 12);
    const typeflag = bytes[offset + 156];
    const magic = readString(bytes, offset + 257, 6);
    const prefix = readString(bytes, offset + 345, 155);

    if (magic !== 'ustar' && magic !== 'ustar\0') {
      throw new ArchiveError('CORRUPT', `Invalid TAR magic at offset ${offset}`);
    }

    const isDirectory = typeflag === 0x35; // '5'
    const fullPath = prefix ? `${prefix}/${name}` : name;
    const sanitized = sanitizeEntryPath(fullPath);

    let safe = sanitized.safe;
    let reason = sanitized.reason;
    if (safe) {
      const conflict = checkDuplicateAndConflict(sanitized.path, isDirectory, seenFiles, seenDirs);
      if (!conflict.safe) {
        safe = false;
        reason = conflict.reason;
      }
    }

    if (!isDirectory && size > limits.maxSingleFile) {
      throw new ArchiveError(
        'TOO_LARGE',
        `TAR entry "${fullPath}" exceeds maximum single-file limit (${limits.maxSingleFile} bytes)`,
      );
    }

    totalUncompressed += isDirectory ? 0 : size;
    if (!Number.isSafeInteger(totalUncompressed) || totalUncompressed > limits.maxTotalUncompressed) {
      throw new ArchiveError(
        'TOO_LARGE',
        `TAR archive exceeds maximum total uncompressed limit (${limits.maxTotalUncompressed} bytes)`,
      );
    }

    entries.push({
      path: sanitized.path || fullPath,
      rawPath: fullPath,
      size: isDirectory ? 0 : size,
      isDirectory,
      safe,
      unsafeReason: reason,
    });

    offset += 512;

    if (!isDirectory && size > 0) {
      const paddedSize = Math.ceil(size / 512) * 512;
      if (offset + size > bytes.length) {
        throw new ArchiveError('CORRUPT', `Truncated data for ${name}: expected ${size} bytes`);
      }
      if (safe) {
        data.set(sanitized.path, bytes.slice(offset, offset + size));
      }
      offset += paddedSize;
    }
  }

  return { entries, data };
}

// ── GZIP streaming extract with limits ───────────────────

export function extractGzip(bytes: Uint8Array, limitOverrides?: ArchiveLimits): Uint8Array {
  const limits = resolvedLimits(limitOverrides);
  const maxBytes = limits.maxTotalUncompressed;
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    const gunzip = new Gunzip((chunk) => {
      if (chunk.length === 0) return;
      total += chunk.length;
      if (total > maxBytes) {
        throw new ArchiveError(
          'TOO_LARGE',
          `GZIP stream exceeds maximum uncompressed limit (${maxBytes} bytes)`,
        );
      }
      if (limits.enforceRatio && bytes.length > 0 && total / bytes.length > limits.suspiciousRatio) {
        throw new ArchiveError(
          'TOO_LARGE',
          `GZIP stream exceeds compression ratio limit (${limits.suspiciousRatio}x)`,
        );
      }
      chunks.push(new Uint8Array(chunk));
    });
    gunzip.push(bytes, true);
  } catch (e) {
    checkArchiveError(e, 'GZIP decompression failed');
  }

  return concatChunks(chunks, total);
}

// ── Unified format-specific extraction dispatch ──────────

export function gzipOutputName(archiveName: string): string {
  const stripped = archiveName.replace(/\.gz$/i, '');
  if (!stripped || stripped === archiveName) return `${archiveName}.out`;
  const sanitized = sanitizeEntryPath(stripped);
  return sanitized.safe ? sanitized.path : 'decompressed';
}

export function extractArchiveEntries(
  bytes: Uint8Array,
  format: ArchiveFormat,
  archiveName: string,
  wanted: Set<string>,
  limitOverrides?: ArchiveLimits,
): Map<string, Uint8Array> {
  const resolvedFormat: ArchiveFormat =
    format === 'gzip' && isTarGzName(archiveName) ? 'tar.gz' : format;

  switch (resolvedFormat) {
    case 'zip':
      return extractZipEntries(bytes, wanted, limitOverrides);
    case 'tar': {
      const tar = parseTar(bytes, limitOverrides);
      const result = new Map<string, Uint8Array>();
      for (const entry of tar.entries) {
        if (!entry.safe || entry.isDirectory) continue;
        if (wanted.size > 0 && !wanted.has(entry.rawPath) && !wanted.has(entry.path)) continue;
        const data = tar.data.get(entry.path);
        if (data) result.set(entry.path, data);
      }
      return result;
    }
    case 'tar.gz':
    case 'tgz': {
      const decompressed = extractGzip(bytes, limitOverrides);
      const tar = parseTar(decompressed, limitOverrides);
      const result = new Map<string, Uint8Array>();
      for (const entry of tar.entries) {
        if (!entry.safe || entry.isDirectory) continue;
        if (wanted.size > 0 && !wanted.has(entry.rawPath) && !wanted.has(entry.path)) continue;
        const data = tar.data.get(entry.path);
        if (data) result.set(entry.path, data);
      }
      return result;
    }
    case 'gzip': {
      const singleLimits: ArchiveLimits = {
        ...limitOverrides,
        maxTotalUncompressed: Math.min(
          limitOverrides?.maxTotalUncompressed ?? ARCHIVE_LIMITS.maxTotalUncompressed,
          limitOverrides?.maxSingleFile ?? ARCHIVE_LIMITS.maxSingleFile,
        ),
      };
      const decompressed = extractGzip(bytes, singleLimits);
      const outName = gzipOutputName(archiveName);
      if (wanted.size > 0 && !wanted.has(outName) && !wanted.has(archiveName)) {
        return new Map<string, Uint8Array>();
      }
      return new Map<string, Uint8Array>([[outName, decompressed]]);
    }
    case '7z':
    case 'rar':
    case 'bzip2':
      throw new ArchiveError(
        'UNSUPPORTED_FORMAT',
        `${formatLabel(resolvedFormat)} extraction is not supported in the browser beta`,
      );
    default:
      throw new ArchiveError('UNSUPPORTED_FORMAT', 'Unsupported or unknown archive format');
  }
}

// ── Format capability matrix ─────────────────────────────

export type ArchiveCapability = 'full' | 'inspect' | 'identify' | 'none';

export function getCapability(format: ArchiveFormat): ArchiveCapability {
  switch (format) {
    case 'zip': return 'full';
    case 'gzip': return 'inspect'; // single-file extract
    case 'tar': return 'full';
    case 'tar.gz':
    case 'tgz': return 'full';
    case '7z':
    case 'rar':
    case 'bzip2': return 'identify';
    default: return 'none';
  }
}

export function formatLabel(format: ArchiveFormat): string {
  const labels: Record<ArchiveFormat, string> = {
    zip: 'ZIP',
    gzip: 'GZIP',
    tar: 'TAR',
    'tar.gz': 'TAR.GZ',
    tgz: 'TGZ',
    '7z': '7-Zip',
    rar: 'RAR',
    bzip2: 'BZIP2',
    unknown: 'Unknown',
  };
  return labels[format];
}

export function capabilityNote(format: ArchiveFormat): string {
  switch (format) {
    case 'zip': return 'Full support: inspect, extract, create';
    case 'gzip': return 'Extract single file';
    case 'tar': return 'Inspect and extract';
    case 'tar.gz':
    case 'tgz': return 'Inspect and extract';
    case '7z': return 'Identify only — not supported in browser beta';
    case 'rar': return 'Identify only — not supported in browser beta';
    case 'bzip2': return 'Identify only — not supported in browser beta';
    default: return 'Unknown format';
  }
}
