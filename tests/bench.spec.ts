import { chromium } from 'playwright';
import { generateNodes } from '../src/core/dev/bench';

async function run() {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto('http://localhost:5173/');
  await page.waitForTimeout(2000);
  await page.waitForFunction(() => (window as any).__rfiles, { timeout: 10000 });

  // Generate nodes in Node.js, pass to browser
  const nodes10k = generateNodes(10000);
  const nodes50k = generateNodes(50000);

  const results = await page.evaluate(async ({ nodes10k, nodes50k }) => {
    const { db, adapter } = (window as any).__rfiles;
    const output: { label: string; ms: number }[] = [];
    const timeIt = async (label: string, fn: () => Promise<unknown> | unknown) => {
      const start = performance.now();
      await fn();
      return { label, ms: Math.round(performance.now() - start) };
    };

    await db.nodes.clear();
    await db.blobs.clear();

    // 10k
    let r = await timeIt('10k bulk insert', () => db.nodes.bulkAdd(nodes10k));
    output.push(r);
    r = await timeIt('10k listAll', () => adapter.listAll(false));
    output.push(r);

    const { parseQuery, matchesQuery, rankResults } = await import('/src/core/search/query.ts');
    const { analyzeStorage } = await import('/src/core/fs/storage.ts');
    const { analyzeCleanup } = await import('/src/core/fs/cleanup.ts');

    r = await timeIt('10k search type:pdf size:>10mb', async () => {
      const q = parseQuery('type:pdf size:>10mb');
      const all = await adapter.listAll(false);
      return rankResults(all.filter((n: any) => matchesQuery(n, q)), q);
    });
    output.push(r);

    r = await timeIt('10k fuzzy search ~file', async () => {
      const q = parseQuery('~file');
      const all = await adapter.listAll(false);
      return rankResults(all.filter((n: any) => matchesQuery(n, q)), q);
    });
    output.push(r);

    r = await timeIt('10k analyzeStorage', () => analyzeStorage(nodes10k));
    output.push(r);
    r = await timeIt('10k analyzeCleanup', () => analyzeCleanup(nodes10k));
    output.push(r);
    r = await timeIt('10k sort by size', () => [...nodes10k].sort((a: any, b: any) => b.size - a.size));
    output.push(r);

    // 50k
    await db.nodes.clear();
    r = await timeIt('50k bulk insert', () => db.nodes.bulkAdd(nodes50k));
    output.push(r);
    r = await timeIt('50k listAll', () => adapter.listAll(false));
    output.push(r);
    r = await timeIt('50k search type:pdf size:>10mb', async () => {
      const q = parseQuery('type:pdf size:>10mb');
      const all = await adapter.listAll(false);
      return rankResults(all.filter((n: any) => matchesQuery(n, q)), q);
    });
    output.push(r);
    r = await timeIt('50k analyzeStorage', () => analyzeStorage(nodes50k));
    output.push(r);
    r = await timeIt('50k analyzeCleanup', () => analyzeCleanup(nodes50k));
    output.push(r);
    r = await timeIt('50k sort by size', () => [...nodes50k].sort((a: any, b: any) => b.size - a.size));
    output.push(r);

    await db.nodes.clear();
    await adapter.seedIfEmpty();
    return output;
  }, { nodes10k, nodes50k });

  console.log('\n=== PERFORMANCE RESULTS ===');
  console.log('Machine: Sandbox Chromium (headless), Node ' + process.version);
  console.log('');
  for (const r of results) {
    console.log(`${r.label}: ${r.ms}ms`);
  }

  await browser.close();
}

run().catch(console.error);
