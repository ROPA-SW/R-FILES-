export interface RenameRule {
  find: string;
  replace: string;
  useRegex: boolean;
  caseSensitive: boolean;
  prefix: string;
  suffix: string;
  numbering?: { start: number; padding: number; position: 'prefix' | 'suffix' };
  caseTransform?: 'lower' | 'upper' | 'title' | 'none';
}

export interface RenamePreview {
  id: string;
  from: string;
  to: string;
  conflict: boolean;
  unchanged: boolean;
  invalid?: string;
}

const ILLEGAL = /[/\\:*?"<>|\x00]/;

function splitName(name: string, kind: string): { base: string; ext: string } {
  if (kind === 'folder') return { base: name, ext: '' };
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return { base: name, ext: '' };
  return { base: name.slice(0, dot), ext: name.slice(dot) };
}

function applyCase(text: string, mode: RenameRule['caseTransform']): string {
  if (mode === 'lower') return text.toLowerCase();
  if (mode === 'upper') return text.toUpperCase();
  if (mode === 'title') {
    return text.replace(/\w\S*/g, w => w[0].toUpperCase() + w.slice(1).toLowerCase());
  }
  return text;
}

export function previewBatchRename(
  nodes: { id: string; name: string; kind: string }[],
  rule: RenameRule,
  siblingNames: Set<string>,
): { previews: RenamePreview[]; regexError?: string } {
  let regex: RegExp | null = null;
  if (rule.find && rule.useRegex) {
    try {
      regex = new RegExp(rule.find, rule.caseSensitive ? 'g' : 'gi');
    } catch (e) {
      return { previews: [], regexError: 'Invalid pattern: ' + (e as Error).message };
    }
  }

  const selectedNames = new Set(nodes.map(n => n.name.toLowerCase()));
  const takenBySiblings = new Set(
    [...siblingNames].map(s => s.toLowerCase()).filter(s => !selectedNames.has(s)),
  );

  const previews = nodes.map((node, index) => {
    const { base, ext } = splitName(node.name, node.kind);
    let next = base;

    if (rule.find) {
      if (regex) {
        next = next.replace(regex, rule.replace);
      } else if (rule.caseSensitive) {
        next = next.split(rule.find).join(rule.replace);
      } else {
        const escaped = rule.find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        next = next.replace(new RegExp(escaped, 'gi'), rule.replace);
      }
    }

    next = applyCase(next, rule.caseTransform);
    next = rule.prefix + next + rule.suffix;

    if (rule.numbering) {
      const num = String(rule.numbering.start + index).padStart(rule.numbering.padding, '0');
      next = rule.numbering.position === 'prefix'
        ? num + ' ' + next
        : next + ' ' + num;
    }

    const to = next + ext;
    let invalid: string | undefined;
    if (!next.trim()) invalid = 'Name would be empty';
    else if (ILLEGAL.test(to)) invalid = 'Contains illegal characters';
    else if (to === '.' || to === '..') invalid = 'Reserved path name';
    else if (to.endsWith(' ') || to.endsWith('.')) invalid = 'Cannot end with space or dot';

    return {
      id: node.id,
      from: node.name,
      to,
      conflict: takenBySiblings.has(to.toLowerCase()),
      unchanged: to === node.name,
      invalid,
    };
  });

  // Check preview-vs-preview conflicts
  const seen = new Map<string, number>();
  for (const p of previews) {
    const key = p.to.toLowerCase();
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  for (const p of previews) {
    if ((seen.get(p.to.toLowerCase()) ?? 0) > 1 && !p.unchanged) p.conflict = true;
  }

  return { previews };
}

export const DEFAULT_RULE: RenameRule = {
  find: '',
  replace: '',
  useRegex: false,
  caseSensitive: false,
  prefix: '',
  suffix: '',
  caseTransform: 'none',
};

export interface RenamePreset {
  id: string;
  name: string;
  rule: RenameRule;
  createdAt: number;
}

const PRESETS_KEY = 'rfiles-rename-presets';

export function loadRenamePresets(): RenamePreset[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as RenamePreset[]) : [];
  } catch {
    return [];
  }
}

export function saveRenamePreset(name: string, rule: RenameRule): RenamePreset[] {
  const trimmed = name.trim();
  if (!trimmed) return loadRenamePresets();
  const existing = loadRenamePresets().filter(p => p.name.toLowerCase() !== trimmed.toLowerCase());
  const next: RenamePreset[] = [
    { id: `preset-${Date.now()}`, name: trimmed, rule: { ...rule }, createdAt: Date.now() },
    ...existing,
  ].slice(0, 20);
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(PRESETS_KEY, JSON.stringify(next));
  }
  return next;
}

export function deleteRenamePreset(id: string): RenamePreset[] {
  const next = loadRenamePresets().filter(p => p.id !== id);
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(PRESETS_KEY, JSON.stringify(next));
  }
  return next;
}
