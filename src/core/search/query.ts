import type { Node } from '../../types';
import { categoryOf } from '../fs/classify';

export interface SearchQuery {
  text: string[];
  exactPhrases: string[];
  fuzzy: string[];
  type?: string;
  ext?: string;
  sizeMin?: number;
  sizeMax?: number;
  modifiedWithinDays?: number;
  modifiedOlderThanDays?: number;
  createdWithinDays?: number;
  createdOlderThanDays?: number;
  favorite?: boolean;
  origin?: 'demo' | 'imported';
  kind?: 'file' | 'folder';
  trashed?: boolean;
  caseSensitive: boolean;
}

const SIZE_UNITS: Record<string, number> = {
  b: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3, tb: 1024 ** 4,
};

export function parseSize(raw: string): number | null {
  const m = raw.trim().toLowerCase().match(/^([\d.]+)\s*(b|kb|mb|gb|tb)?$/);
  if (!m) return null;
  return Math.round(parseFloat(m[1]) * (SIZE_UNITS[m[2] ?? 'b']));
}

function parseDayValue(value: string): { within?: number; older?: number } {
  // Supports: 30d, >30d, <7d
  const m = value.match(/^([><]?)(\d+)d?$/i);
  if (!m) return {};
  const days = parseInt(m[2], 10);
  if (Number.isNaN(days)) return {};
  if (m[1] === '>') return { older: days };
  return { within: days };
}

export function parseQuery(input: string): SearchQuery {
  const q: SearchQuery = { text: [], exactPhrases: [], fuzzy: [], caseSensitive: false };
  const tokens = input.match(/"([^"]+)"|\S+/g) ?? [];

  for (const rawToken of tokens) {
    const isPhrase = rawToken.startsWith('"');
    const token = rawToken.replace(/^"|"$/g, '');

    if (isPhrase) {
      q.exactPhrases.push(token);
      continue;
    }

    // Fuzzy: ~term
    if (token.startsWith('~') && token.length > 1) {
      q.fuzzy.push(token.slice(1));
      continue;
    }

    const colonIdx = token.indexOf(':');
    if (colonIdx === -1) {
      q.text.push(token);
      continue;
    }

    const key = token.slice(0, colonIdx).toLowerCase();
    const value = token.slice(colonIdx + 1);
    if (!value) {
      q.text.push(token);
      continue;
    }

    switch (key) {
      case 'type':
        q.type = value.toLowerCase();
        break;
      case 'ext':
        q.ext = value.toLowerCase().replace(/^\./, '');
        break;
      case 'size': {
        // Supports: >10mb, <100mb, 10mb, 10mb..100mb
        const rangeMatch = value.match(/^(.+?)\.\.(.+)$/);
        if (rangeMatch) {
          const min = parseSize(rangeMatch[1]);
          const max = parseSize(rangeMatch[2]);
          if (min !== null) q.sizeMin = min;
          if (max !== null) q.sizeMax = max;
          break;
        }
        const size = parseSize(value.replace(/^[><]=?/, ''));
        if (size === null) break;
        if (value.startsWith('>')) q.sizeMin = size;
        else if (value.startsWith('<')) q.sizeMax = size;
        else { q.sizeMin = size; q.sizeMax = size; }
        break;
      }
      case 'modified': {
        const { within, older } = parseDayValue(value);
        if (within !== undefined) q.modifiedWithinDays = within;
        if (older !== undefined) q.modifiedOlderThanDays = older;
        break;
      }
      case 'created': {
        const { within, older } = parseDayValue(value);
        if (within !== undefined) q.createdWithinDays = within;
        if (older !== undefined) q.createdOlderThanDays = older;
        break;
      }
      case 'is':
        if (value === 'fav' || value === 'favorite') q.favorite = true;
        else if (value === 'folder') q.kind = 'folder';
        else if (value === 'file') q.kind = 'file';
        else if (value === 'trashed') q.trashed = true;
        break;
      case 'origin':
        if (value === 'demo' || value === 'imported') q.origin = value;
        break;
      case 'case':
        q.caseSensitive = value === 'sensitive';
        break;
      default:
        // Unknown filter → fall back to text search
        q.text.push(token);
    }
  }
  return q;
}

export function fuzzyMatch(text: string, pattern: string): boolean {
  let i = 0;
  const lower = text.toLowerCase();
  const pat = pattern.toLowerCase();
  for (const ch of lower) {
    if (ch === pat[i]) i++;
    if (i === pat.length) return true;
  }
  return pattern.length === 0;
}

function norm(s: string, caseSensitive: boolean): string {
  return caseSensitive ? s : s.toLowerCase();
}

export function matchesQuery(node: Node, q: SearchQuery): boolean {
  const name = norm(node.name, q.caseSensitive);

  // Trashed filter
  const isTrashed = node.trashedAt !== null;
  if (q.trashed) {
    if (!isTrashed) return false;
  } else if (isTrashed) {
    return false;
  }

  // Text terms (all must match)
  for (const t of q.text) {
    if (!name.includes(norm(t, q.caseSensitive))) return false;
  }

  // Exact phrases
  for (const p of q.exactPhrases) {
    if (!name.includes(norm(p, q.caseSensitive))) return false;
  }

  // Fuzzy terms
  for (const f of q.fuzzy) {
    if (!fuzzyMatch(node.name, f)) return false;
  }

  if (q.kind && node.kind !== q.kind) return false;
  if (q.ext && node.ext.toLowerCase() !== q.ext) return false;
  if (q.type && categoryOf(node) !== q.type && node.ext.toLowerCase() !== q.type) return false;
  if (q.sizeMin !== undefined && node.size < q.sizeMin) return false;
  if (q.sizeMax !== undefined && node.size > q.sizeMax) return false;
  if (q.favorite && !node.favorite) return false;
  if (q.origin && node.origin !== q.origin) return false;

  const now = Date.now();
  const DAY = 86400000;
  if (q.modifiedWithinDays !== undefined) {
    if (node.modifiedAt < now - q.modifiedWithinDays * DAY) return false;
  }
  if (q.modifiedOlderThanDays !== undefined) {
    if (node.modifiedAt > now - q.modifiedOlderThanDays * DAY) return false;
  }
  if (q.createdWithinDays !== undefined) {
    if (node.createdAt < now - q.createdWithinDays * DAY) return false;
  }
  if (q.createdOlderThanDays !== undefined) {
    if (node.createdAt > now - q.createdOlderThanDays * DAY) return false;
  }

  return true;
}

export function rankResults(nodes: Node[], q: SearchQuery): Node[] {
  const name = (n: Node) => norm(n.name, q.caseSensitive);
  const terms = [...q.text, ...q.exactPhrases].map(t => norm(t, q.caseSensitive));

  return [...nodes].sort((a, b) => {
    // 1. Exact name match
    const aExact = terms.some(t => name(a) === t) ? 0 : 1;
    const bExact = terms.some(t => name(b) === t) ? 0 : 1;
    if (aExact !== bExact) return aExact - bExact;

    // 2. Starts-with match
    const aStarts = terms.some(t => name(a).startsWith(t)) ? 0 : 1;
    const bStarts = terms.some(t => name(b).startsWith(t)) ? 0 : 1;
    if (aStarts !== bStarts) return aStarts - bStarts;

    // 3. Most recently modified
    return b.modifiedAt - a.modifiedAt;
  });
}

// Extract active filter chips for UI display
export interface SearchChip {
  key: string;
  label: string;
  value: string;
}

export function extractChips(q: SearchQuery): SearchChip[] {
  const chips: SearchChip[] = [];
  if (q.type) chips.push({ key: 'type', label: 'type', value: q.type });
  if (q.ext) chips.push({ key: 'ext', label: 'ext', value: q.ext });
  if (q.sizeMin !== undefined && q.sizeMax !== undefined && q.sizeMin === q.sizeMax)
    chips.push({ key: 'size', label: 'size', value: `${q.sizeMin}b` });
  else if (q.sizeMin !== undefined)
    chips.push({ key: 'size', label: 'size', value: `>${q.sizeMin}b` });
  else if (q.sizeMax !== undefined)
    chips.push({ key: 'size', label: 'size', value: `<${q.sizeMax}b` });
  if (q.modifiedWithinDays !== undefined)
    chips.push({ key: 'modified', label: 'modified', value: `<${q.modifiedWithinDays}d` });
  if (q.modifiedOlderThanDays !== undefined)
    chips.push({ key: 'modified', label: 'modified', value: `>${q.modifiedOlderThanDays}d` });
  if (q.favorite) chips.push({ key: 'is', label: 'is', value: 'fav' });
  if (q.kind) chips.push({ key: 'is', label: 'is', value: q.kind });
  if (q.trashed) chips.push({ key: 'is', label: 'is', value: 'trashed' });
  if (q.origin) chips.push({ key: 'origin', label: 'origin', value: q.origin });
  for (const t of q.text) chips.push({ key: 'text', label: 'text', value: t });
  for (const p of q.exactPhrases) chips.push({ key: 'phrase', label: 'phrase', value: `"${p}"` });
  for (const f of q.fuzzy) chips.push({ key: 'fuzzy', label: 'fuzzy', value: `~${f}` });
  return chips;
}
