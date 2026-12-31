// Benchmark — run with: npx tsx tests/bench.ts
// Measures real logic functions at 10k and 50k nodes.
// Budgets: search <300ms @10k, <1s @50k; storage/cleanup <500ms @10k.

import { generateNodes } from './bench-generator';
import { parseQuery, matchesQuery } from '../src/core/search/query';
import { analyzeStorage } from '../src/core/fs/storage';
import { analyzeCleanup } from '../src/core/fs/cleanup';
import type { Node } from '../src/types';

function time(label: string, fn: () => unknown): number {
  const start = performance.now();
  fn();
  const ms = Math.round(performance.now() - start);
  console.log(`  ${label}: ${ms}ms`);
  return ms;
}

interface Budget {
  label: string;
  maxMs: number;
}

const budgets: Record<string, Budget[]> = {
  10000: [
    { label: 'filter_pdf_10000', maxMs: 300 },
    { label: 'fuzzy_10000', maxMs: 300 },
    { label: 'storage_10000', maxMs: 500 },
    { label: 'cleanup_10000', maxMs: 500 },
  ],
  50000: [
    { label: 'filter_pdf_50000', maxMs: 1000 },
    { label: 'fuzzy_50000', maxMs: 1000 },
  ],
};

const results: Record<string, number> = {};
let failures = 0;

for (const count of [10000, 50000]) {
  console.log(`\n=== ${count} nodes ===`);
  const nodes = generateNodes(count);

  results[`filter_pdf_${count}`] = time(`filter_pdf_${count}`, () => {
    const q = parseQuery('type:pdf size:>10mb');
    return nodes.filter(n => matchesQuery(n, q));
  });

  results[`fuzzy_${count}`] = time(`fuzzy_${count}`, () => {
    const q = parseQuery('~file');
    return nodes.filter(n => matchesQuery(n, q));
  });

  results[`sort_size_${count}`] = time(`sort_size_${count}`, () =>
    [...nodes].sort((a, b) => b.size - a.size));

  results[`storage_${count}`] = time(`storage_${count}`, () => analyzeStorage(nodes));
  results[`cleanup_${count}`] = time(`cleanup_${count}`, () => analyzeCleanup(nodes));

  // Duplicates grouping (O(n) by size) — findDuplicates is async, measure grouping only
  results[`duplicates_grouping_${count}`] = time(`duplicates_grouping_${count}`, () => {
    const files = nodes.filter(n => n.kind === 'file');
    const bySize = new Map<number, Node[]>();
    for (const f of files) {
      if (!bySize.has(f.size)) bySize.set(f.size, []);
      bySize.get(f.size)!.push(f);
    }
    return [...bySize.values()].filter(g => g.length > 1).length;
  });
}

// Check budgets
console.log('\n=== Budget check ===');
for (const [countStr, countBudgets] of Object.entries(budgets)) {
  for (const b of countBudgets) {
    const actual = results[b.label];
    const pass = actual <= b.maxMs;
    if (!pass) failures++;
    console.log(`  ${pass ? 'PASS' : 'FAIL'} ${b.label}: ${actual}ms (budget: ${b.maxMs}ms)`);
  }
}

console.log(`\n${failures === 0 ? 'ALL BUDGETS PASS' : `${failures} BUDGETS EXCEEDED`}`);
process.exit(failures > 0 ? 1 : 0);
