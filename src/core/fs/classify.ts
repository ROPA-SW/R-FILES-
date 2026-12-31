import type { Node } from '../../types';

const CATEGORY_BY_EXT: Record<string, string> = {
  pdf: 'document', doc: 'document', docx: 'document', txt: 'document', md: 'document', rtf: 'document', odt: 'document',
  jpg: 'image', jpeg: 'image', png: 'image', gif: 'image', webp: 'image', svg: 'image', bmp: 'image', avif: 'image',
  mp4: 'video', mkv: 'video', mov: 'video', webm: 'video', avi: 'video',
  mp3: 'audio', wav: 'audio', flac: 'audio', ogg: 'audio', m4a: 'audio',
  zip: 'archive', tar: 'archive', gz: 'archive', tgz: 'archive', '7z': 'archive', rar: 'archive', bz2: 'archive',
  js: 'code', ts: 'code', tsx: 'code', jsx: 'code', py: 'code', rs: 'code', go: 'code', java: 'code',
  json: 'code', html: 'code', css: 'code', yaml: 'code', yml: 'code', sh: 'code',
  xls: 'spreadsheet', xlsx: 'spreadsheet', csv: 'spreadsheet', ods: 'spreadsheet',
  ppt: 'presentation', pptx: 'presentation', odp: 'presentation',
};

export function categoryOf(node: Pick<Node, 'kind' | 'ext'>): string {
  if (node.kind === 'folder') return 'folder';
  return CATEGORY_BY_EXT[node.ext.toLowerCase()] ?? 'other';
}

export function detectMismatch(name: string, mime?: string): string | null {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (!mime) return null;
  if (ext === 'pdf' && mime !== 'application/pdf') {
    return `Named .pdf but content type is ${mime}`;
  }
  if (['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext) && !mime.startsWith('image/')) {
    return `Named as image but content type is ${mime}`;
  }
  if (ext === 'zip' && !mime.includes('zip')) {
    return `Named .zip but content type is ${mime}`;
  }
  return null;
}

export const CATEGORY_LABELS: Record<string, string> = {
  document: 'Documents',
  image: 'Images',
  video: 'Videos',
  audio: 'Audio',
  archive: 'Archives',
  code: 'Code',
  spreadsheet: 'Spreadsheets',
  presentation: 'Presentations',
  folder: 'Folders',
  other: 'Other',
};
