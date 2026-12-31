import type { Node } from '../types';
import { getExtension, getMime } from '../core/utils/format';
import { zipSync, strToU8 } from 'fflate';

function makeId(): string {
  return crypto.randomUUID();
}

interface SeedSpec {
  name: string;
  kind: 'file' | 'folder';
  size?: number;
  daysAgo?: number;
  favorite?: boolean;
  content?: string;
  modifiedAt?: number; // explicit timestamp for comparison pair
  children?: SeedSpec[];
}

const DAY = 86400000;
const now = Date.now();

// Real content for text files so archives/previews genuinely work
function getTextContent(name: string): string | null {
  const ext = getExtension(name);
  if (!['txt', 'md'].includes(ext)) return null;
  const contents: Record<string, string> = {
    'welcome.txt': 'Welcome to R-Files!\n\nThis is a demo file manager built with React, TypeScript, and IndexedDB.\n\nTry:\n- Creating folders\n- Searching with filters like type:pdf size:>10mb\n- Inspecting the demo ZIP in Archives\n- Compressing files to ZIP\n',
    'readme.md': '# R-Files\n\nA modern web-based file manager prototype.\n\n## Features\n- Grid and list views\n- Advanced search (type:pdf, size:>10mb, modified:30d)\n- Archive inspection and creation\n- Duplicate detection\n- Storage analysis\n\nBuilt with React + TypeScript + Dexie (IndexedDB).\n',
    'Q1 Review.txt': 'Q1 Review Meeting Notes\n\nAttendees: Alice, Bob, Carol\n\nAgenda:\n1. Project milestones\n2. Budget review\n3. Next quarter planning\n\nAction items:\n- Alice: finalize proposal by Friday\n- Bob: update budget spreadsheet\n- Carol: schedule follow-up meeting\n',
    'Action Items.md': '# Action Items\n\n- [ ] Finalize Q1 report\n- [ ] Review budget\n- [ ] Update documentation\n- [ ] Team retro meeting\n',
    'package.json': '{\n  "name": "r-files",\n  "version": "0.1.0",\n  "description": "R-Files demo project",\n  "main": "index.js",\n  "scripts": {\n    "test": "echo \\"Error: no test specified\\" && exit 1"\n  }\n}\n',
    'README.md': '# R-Files Project\n\nThis is the source code for the R-Files file manager.\n\n## Getting Started\n\n```bash\nnpm install\nnpm run dev\n```\n',
    'App.tsx': 'import React from \'react\';\n\nexport default function App() {\n  return (\n    <div>\n      <h1>R-Files</h1>\n    </div>\n  );\n}\n',
    'main.tsx': 'import React from \'react\';\nimport ReactDOM from \'react-dom/client\';\nimport App from \'./App\';\n\nReactDOM.createRoot(document.getElementById(\'root\')!).render(\n  <React.StrictMode>\n    <App />\n  </React.StrictMode>,\n);\n',
    'index.html': '<!doctype html>\n<html>\n  <head><title>R-Files</title></head>\n  <body><div id="root"></div></body>\n</html>\n',
    'styles.css': 'body { margin: 0; font-family: sans-serif; }\n#root { padding: 20px; }\n',
    'notes.txt': 'Quick notes\n- Buy groceries\n- Call mom\n- Fix the leaky faucet\n',
  };
  return contents[name] ?? `${name} — demo content\nThis is placeholder text for demonstration purposes.\n`;
}

// Create a real ZIP with 3 text files for the demo
function createDemoZip(): Uint8Array {
  return zipSync({
    'notes.txt': strToU8('Meeting notes from the archive demo.\n- Item 1\n- Item 2\n- Item 3\n'),
    'readme.md': strToU8('# Archived README\n\nThis file was inside a ZIP archive.\n'),
    'data.txt': strToU8('Sample data file\nLine 1\nLine 2\nLine 3\n'),
  });
}

interface BuiltNode {
  node: Node;
  content?: Uint8Array;
}

function buildNodes(spec: SeedSpec, parentId: string | null, result: BuiltNode[]): string {
  const id = makeId();
  const ext = spec.kind === 'file' ? getExtension(spec.name) : '';
  const createdAt = now - (spec.daysAgo ?? 30) * DAY;

  let content: Uint8Array | undefined;
  let size = spec.size ?? 1024;

  if (spec.kind === 'file') {
    if (spec.name === 'project-backup.zip') {
      content = createDemoZip();
      size = content.length;
    } else if (spec.content !== undefined || ['txt', 'md', 'json', 'html', 'css', 'tsx', 'ts', 'js'].includes(ext)) {
      const text = spec.content ?? getTextContent(spec.name);
      if (text) {
        content = strToU8(text);
        size = content.length;
      }
    }
  }

  const node: Node = {
    id,
    parentId,
    name: spec.name,
    kind: spec.kind,
    size,
    mime: getMime(ext, spec.kind),
    ext,
    createdAt,
    modifiedAt: spec.modifiedAt ?? (createdAt + Math.floor(Math.random() * 5 * DAY)),
    accessedAt: now - Math.floor(Math.random() * 10 * DAY),
    favorite: spec.favorite ?? false,
    trashedAt: null,
    origin: 'demo',
  };

  result.push({ node, content });

  if (spec.children) {
    for (const child of spec.children) {
      buildNodes(child, id, result);
    }
  }
  return id;
}

export interface SeedResult {
  nodes: Node[];
  blobs: { nodeId: string; data: Uint8Array }[];
}

export function generateSeed(): SeedResult {
  const built: BuiltNode[] = [];

  buildNodes({
    name: 'Documents',
    kind: 'folder',
    daysAgo: 60,
    children: [
      { name: 'Project Proposal.pdf', kind: 'file', size: 2_500_000, daysAgo: 5, favorite: true },
      { name: 'Meeting Notes', kind: 'folder', daysAgo: 20, children: [
        { name: 'Q1 Review.txt', kind: 'file', daysAgo: 3 },
        { name: 'Action Items.md', kind: 'file', daysAgo: 3 },
      ]},
      { name: 'Resume.docx', kind: 'file', size: 180_000, daysAgo: 45 },
      { name: 'Budget 2024.xlsx', kind: 'file', size: 95_000, daysAgo: 10 },
      { name: '.hidden-config', kind: 'file', size: 512, daysAgo: 50 },
    ],
  }, null, built);

  buildNodes({
    name: 'Pictures',
    kind: 'folder',
    daysAgo: 90,
    children: [
      { name: 'Sunset.png', kind: 'file', size: 2_800_000, daysAgo: 15, favorite: true },
      { name: 'Portrait.jpg', kind: 'file', size: 1_200_000, daysAgo: 15 },
      { name: 'Vacation', kind: 'folder', daysAgo: 40, children: [
        { name: 'Beach.gif', kind: 'file', size: 5_600_000, daysAgo: 38 },
        { name: 'Mountain.webp', kind: 'file', size: 3_100_000, daysAgo: 38 },
      ]},
    ],
  }, null, built);

  buildNodes({
    name: 'Media',
    kind: 'folder',
    daysAgo: 120,
    children: [
      { name: 'Podcast Episode 12.mp3', kind: 'file', size: 45_000_000, daysAgo: 8 },
      { name: 'Demo Reel.mp4', kind: 'file', size: 180_000_000, daysAgo: 25, favorite: true },
      { name: 'Voice Memo.m4a', kind: 'file', size: 2_400_000, daysAgo: 2 },
    ],
  }, null, built);

  buildNodes({
    name: 'Archives',
    kind: 'folder',
    daysAgo: 200,
    children: [
      { name: 'project-backup.zip', kind: 'file', daysAgo: 30 },
      { name: 'old-files.tar.gz', kind: 'file', size: 8_500_000, daysAgo: 100 },
      { name: 'photos-2023.7z', kind: 'file', size: 120_000_000, daysAgo: 180 },
    ],
  }, null, built);

  buildNodes({
    name: 'Projects',
    kind: 'folder',
    daysAgo: 15,
    children: [
      { name: 'r-files', kind: 'folder', daysAgo: 10, children: [
        { name: 'package.json', kind: 'file', daysAgo: 5 },
        { name: 'README.md', kind: 'file', daysAgo: 5, favorite: true },
        { name: 'src', kind: 'folder', daysAgo: 5, children: [
          { name: 'App.tsx', kind: 'file', daysAgo: 2 },
          { name: 'main.tsx', kind: 'file', daysAgo: 2 },
        ]},
      ]},
      { name: 'website-redesign', kind: 'folder', daysAgo: 30, children: [
        { name: 'index.html', kind: 'file', daysAgo: 20 },
        { name: 'styles.css', kind: 'file', daysAgo: 20 },
      ]},
      // Comparison pair content — same modifiedAt for identical-by-size-and-time
      { name: 'readme.md', kind: 'file', daysAgo: 10, content: '# Projects README\n\nSame content in both folders.\n', modifiedAt: now - 10 * DAY },
      { name: 'plan.txt', kind: 'file', daysAgo: 10, content: 'A'.repeat(1200), modifiedAt: now - 10 * DAY },
      { name: 'new-feature.txt', kind: 'file', daysAgo: 5, content: 'New feature notes\n' },
      { name: 'src', kind: 'folder', daysAgo: 8, children: [
        { name: 'app.ts', kind: 'file', daysAgo: 8, content: 'export const app = true;\n', modifiedAt: now - 8 * DAY },
      ]},
    ],
  }, null, built);

  // Projects Backup — comparison pair
  buildNodes({
    name: 'Projects Backup',
    kind: 'folder',
    daysAgo: 15,
    children: [
      { name: 'readme.md', kind: 'file', daysAgo: 10, content: '# Projects README\n\nSame content in both folders.\n', modifiedAt: now - 10 * DAY },
      { name: 'plan.txt', kind: 'file', daysAgo: 10, content: 'B'.repeat(900), modifiedAt: now - 10 * DAY },
      { name: 'old-notes.txt', kind: 'file', daysAgo: 20, content: 'Old notes from backup\n' },
      { name: 'src', kind: 'folder', daysAgo: 8, children: [
        { name: 'app.ts', kind: 'file', daysAgo: 8, content: 'export const app = true;\n', modifiedAt: now - 8 * DAY },
      ]},
    ],
  }, null, built);

  // Duplicate files
  buildNodes({ name: 'notes.txt', kind: 'file', daysAgo: 12 }, null, built);
  buildNodes({
    name: 'Scratch',
    kind: 'folder',
    daysAgo: 25,
    children: [
      { name: 'notes.txt', kind: 'file', daysAgo: 12 },
    ],
  }, null, built);

  // Large files (contentless)
  buildNodes({ name: 'dataset-full.csv', kind: 'file', size: 850_000_000, daysAgo: 60 }, null, built);
  buildNodes({ name: 'backup-drive.img', kind: 'file', size: 2_100_000_000, daysAgo: 90 }, null, built);

  // Empty folder
  buildNodes({ name: 'Empty Folder', kind: 'folder', daysAgo: 70 }, null, built);

  // Root files with content
  buildNodes({ name: 'welcome.txt', kind: 'file', daysAgo: 1, favorite: true }, null, built);
  buildNodes({ name: 'readme.md', kind: 'file', daysAgo: 1 }, null, built);

  const nodes = built.map(b => b.node);
  const blobs = built
    .filter(b => b.content && b.node.contentId !== undefined || b.content)
    .map(b => ({ nodeId: b.node.id, data: b.content! }));

  return { nodes, blobs };
}

// Legacy export for backward compat
export function generateSeedNodes(): Node[] {
  return generateSeed().nodes;
}
