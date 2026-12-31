const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif']);
const VIDEO_EXTS = new Set(['mp4', 'webm', 'mov', 'avi', 'mkv']);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'ogg', 'flac', 'm4a']);
const DOC_EXTS = new Set(['pdf', 'doc', 'docx', 'txt', 'md', 'rtf', 'odt']);
const SHEET_EXTS = new Set(['xls', 'xlsx', 'csv', 'ods']);
const SLIDE_EXTS = new Set(['ppt', 'pptx', 'odp']);
const CODE_EXTS = new Set(['js', 'ts', 'jsx', 'tsx', 'py', 'rs', 'go', 'java', 'c', 'cpp', 'h', 'css', 'html', 'json', 'yaml', 'yml', 'sh']);
const ARCHIVE_EXTS = new Set(['zip', 'tar', 'gz', 'tgz', 'bz2', '7z', 'rar']);

export type FileCategory = 'image' | 'video' | 'audio' | 'document' | 'spreadsheet' | 'presentation' | 'code' | 'archive' | 'other';

export function getExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  if (idx <= 0) return '';
  return name.slice(idx + 1).toLowerCase();
}

export function getCategory(ext: string): FileCategory {
  if (IMAGE_EXTS.has(ext)) return 'image';
  if (VIDEO_EXTS.has(ext)) return 'video';
  if (AUDIO_EXTS.has(ext)) return 'audio';
  if (DOC_EXTS.has(ext)) return 'document';
  if (SHEET_EXTS.has(ext)) return 'spreadsheet';
  if (SLIDE_EXTS.has(ext)) return 'presentation';
  if (CODE_EXTS.has(ext)) return 'code';
  if (ARCHIVE_EXTS.has(ext)) return 'archive';
  return 'other';
}

export function getMime(ext: string, kind: 'file' | 'folder'): string {
  if (kind === 'folder') return 'inode/directory';
  const map: Record<string, string> = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
    mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
    mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', flac: 'audio/flac',
    pdf: 'application/pdf', txt: 'text/plain', md: 'text/markdown',
    doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    csv: 'text/csv', ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    zip: 'application/zip', tar: 'application/x-tar', gz: 'application/gzip', '7z': 'application/x-7z-compressed', rar: 'application/vnd.rar',
    json: 'application/json', html: 'text/html', css: 'text/css',
    js: 'text/javascript', ts: 'text/typescript', py: 'text/x-python',
  };
  return map[ext] || 'application/octet-stream';
}

export function formatSize(bytes: number): string {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(i > 0 ? 1 : 0)} ${units[i]}`;
}

export function formatDate(ts: number): string {
  const d = new Date(ts);
  const now = Date.now();
  const diff = now - ts;
  const day = 86400000;
  if (diff < day) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (diff < 7 * day) return d.toLocaleDateString([], { weekday: 'short' });
  if (diff < 365 * day) return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  return d.toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatDateTime(ts: number): string {
  return new Date(ts).toLocaleString([], {
    year: 'numeric', month: 'short', day: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

export function isHiddenFile(name: string): boolean {
  return name.startsWith('.');
}

export function splitName(name: string): { base: string; ext: string } {
  const idx = name.lastIndexOf('.');
  if (idx <= 0) return { base: name, ext: '' };
  return { base: name.slice(0, idx), ext: name.slice(idx) };
}

export function joinName(base: string, ext: string): string {
  return ext ? `${base}${ext}` : base;
}

export function formatRelativeTime(ts: number): string {
  const diff = Math.max(0, Date.now() - ts);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (diff < minute) return 'Just now';
  if (diff < hour) {
    const m = Math.floor(diff / minute);
    return `${m} ${m === 1 ? 'minute' : 'minutes'} ago`;
  }
  if (diff < day) {
    const h = Math.floor(diff / hour);
    return `${h} ${h === 1 ? 'hour' : 'hours'} ago`;
  }
  if (diff < 2 * day) return 'Yesterday';
  if (diff < 7 * day) {
    const d = Math.floor(diff / day);
    return `${d} days ago`;
  }
  return new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric' });
}
