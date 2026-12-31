import type { Node } from '../../types';
import { sha256Hex } from './integrity';

export interface DuplicateGroup {
  key: string;
  confidence: 'confirmed' | 'probable';
  size: number;
  wastedBytes: number;
  nodes: Node[];
}

export type GetContentFn = (node: Node) => Promise<ArrayBuffer | null>;

const MAX_AUTO_HASH_BYTES = 50 * 1024 * 1024; // Avoid loading huge files blindly on main thread

function normalizeName(name: string): string {
  return name.toLowerCase().replace(/\s*\(\d+\)\s*/g, '').trim();
}

/**
 * Pure function: takes nodes in, returns duplicate groups out.
 * Step 1: Group by exact size. Unique sizes discarded.
 * Step 2: Within same-size groups, use existing hash or compute SHA-256 (confirmed)
 *         when content is available and within size limits.
 *         Files without content/hash or above auto-hash limit: same size + normalized name = probable.
 */
export async function findDuplicates(
  nodes: Node[],
  getContent: GetContentFn,
  options?: { maxAutoHashBytes?: number },
): Promise<DuplicateGroup[]> {
  const maxHashBytes = options?.maxAutoHashBytes ?? MAX_AUTO_HASH_BYTES;
  const files = nodes.filter(n => n.kind === 'file' && n.trashedAt === null);

  // Step 1: Group by size
  const bySize = new Map<number, Node[]>();
  for (const f of files) {
    if (!bySize.has(f.size)) bySize.set(f.size, []);
    bySize.get(f.size)!.push(f);
  }

  const groups: DuplicateGroup[] = [];

  for (const [size, group] of bySize) {
    if (group.length < 2) continue;

    // Step 2a: Reuse existing hash or hash content when available
    const hashMap = new Map<string, Node[]>();
    const unverified: Node[] = [];

    for (const node of group) {
      if (node.hash) {
        const list = hashMap.get(node.hash) ?? [];
        list.push(node);
        hashMap.set(node.hash, list);
        continue;
      }

      if (node.contentId && node.size <= maxHashBytes) {
        try {
          const content = await getContent(node);
          if (content) {
            const hash = await sha256Hex(content);
            const list = hashMap.get(hash) ?? [];
            list.push(node);
            hashMap.set(hash, list);
            continue;
          }
        } catch {
          // Missing crypto.subtle or read failure — fall back to unverified probable check
        }
      }
      unverified.push(node);
    }

    // Confirmed duplicates (same SHA-256 hash)
    for (const [hash, hashedGroup] of hashMap) {
      if (hashedGroup.length >= 2) {
        groups.push({
          key: `hash:${size}:${hash.slice(0, 12)}`,
          confidence: 'confirmed',
          size,
          wastedBytes: size * (hashedGroup.length - 1),
          nodes: hashedGroup,
        });
      }
    }

    // Step 2b: Probable duplicates (unverified metadata only)
    const byNormName = new Map<string, Node[]>();
    for (const node of unverified) {
      const norm = normalizeName(node.name);
      const list = byNormName.get(norm) ?? [];
      list.push(node);
      byNormName.set(norm, list);
    }

    for (const [, namedGroup] of byNormName) {
      if (namedGroup.length >= 2) {
        groups.push({
          key: `name:${size}:${normalizeName(namedGroup[0].name)}`,
          confidence: 'probable',
          size,
          wastedBytes: size * (namedGroup.length - 1),
          nodes: namedGroup,
        });
      }
    }
  }

  return groups.sort((a, b) => b.wastedBytes - a.wastedBytes);
}
