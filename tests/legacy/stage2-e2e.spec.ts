import { chromium } from 'playwright';
import * as fs from 'fs';

const BASE = 'http://localhost:5173';
const SHOTS = '/workspace/r-files/evidence';
fs.mkdirSync(SHOTS, { recursive: true });

async function run() {
  const browser = await chromium.launch();
  const results: string[] = [];
  const log = (msg: string) => { results.push(msg); console.log(msg); };

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.on('pageerror', err => log('PAGEERROR: ' + err.message));

  await page.goto(BASE);
  await page.waitForSelector('.file-card, .file-row', { timeout: 15000 });
  await page.waitForTimeout(800);

  log('=== STAGE 2 PLAYWRIGHT TESTS ===\n');

  // T1: Advanced search - type:archive
  await page.fill('.topbar-search input', 'type:archive');
  await page.waitForTimeout(800);
  const archiveResults = await page.locator('.file-card, .file-row').count();
  const chipsVisible = await page.locator('.search-chip').count();
  log(`${archiveResults >= 3 ? 'PASS' : 'FAIL'}: Search "type:archive" returns archives (${archiveResults})`);
  log(`${chipsVisible > 0 ? 'PASS' : 'FAIL'}: Search chips visible (${chipsVisible})`);
  await page.screenshot({ path: `${SHOTS}/09-stage2-search-chips.png` });
  log('PASS: Screenshot 09-stage2-search-chips.png');

  // T2: Search with size filter
  await page.fill('.topbar-search input', 'size:>100mb');
  await page.waitForTimeout(800);
  const largeResults = await page.locator('.file-card, .file-row').count();
  log(`${largeResults >= 2 ? 'PASS' : 'FAIL'}: Search "size:>100mb" returns large files (${largeResults})`);

  // T3: Clear search, go to Duplicates
  await page.fill('.topbar-search input', '');
  await page.waitForTimeout(300);
  await page.locator('.nav-item:has-text("Duplicates")').click();
  await page.waitForTimeout(800);
  const dupCount = await page.locator('.file-card, .file-row').count();
  log(`${dupCount >= 2 ? 'PASS' : 'FAIL'}: Duplicates view shows items (${dupCount})`);
  await page.screenshot({ path: `${SHOTS}/10-stage2-duplicates.png` });
  log('PASS: Screenshot 10-stage2-duplicates.png');

  // T4: Storage view
  await page.locator('.nav-item:has-text("Storage")').click();
  await page.waitForTimeout(800);
  const storageVisible = await page.locator('.storage-view').count();
  const statCards = await page.locator('.stat-card').count();
  log(`${storageVisible > 0 ? 'PASS' : 'FAIL'}: Storage view renders`);
  log(`${statCards >= 4 ? 'PASS' : 'FAIL'}: Storage stat cards visible (${statCards})`);
  await page.screenshot({ path: `${SHOTS}/11-stage2-storage.png` });
  log('PASS: Screenshot 11-stage2-storage.png');

  // T5: Categories view
  await page.locator('.nav-item:has-text("Categories")').click();
  await page.waitForTimeout(800);
  const catCards = await page.locator('.category-card').count();
  log(`${catCards >= 3 ? 'PASS' : 'FAIL'}: Categories view shows groups (${catCards})`);
  await page.screenshot({ path: `${SHOTS}/12-stage2-categories.png` });
  log('PASS: Screenshot 12-stage2-categories.png');

  // T6: Inspector with category badge
  await page.locator('.nav-item:has-text("All Files")').click();
  await page.waitForTimeout(500);
  await page.locator('.file-card').first().click();
  await page.waitForTimeout(500);
  const categoryBadge = await page.locator('.badge-category').count();
  log(`${categoryBadge > 0 ? 'PASS' : 'FAIL'}: Inspector shows category badge`);
  await page.screenshot({ path: `${SHOTS}/13-stage2-inspector.png` });
  log('PASS: Screenshot 13-stage2-inspector.png');

  // T7: Fuzzy search
  await page.fill('.topbar-search input', '~w elc');
  await page.waitForTimeout(800);
  const fuzzyResults = await page.locator('.file-card:has-text("welcome"), .file-row:has-text("welcome")').count();
  log(`${fuzzyResults > 0 ? 'PASS' : 'FAIL'}: Fuzzy search ~w elc finds welcome (${fuzzyResults})`);
  await page.fill('.topbar-search input', '');

  // T8: modified filter
  await page.fill('.topbar-search input', 'modified:>30d');
  await page.waitForTimeout(800);
  const oldResults = await page.locator('.file-card, .file-row').count();
  log(`${oldResults > 0 ? 'PASS' : 'FAIL'}: Search "modified:>30d" returns old files (${oldResults})`);
  await page.fill('.topbar-search input', '');

  await context.close();
  await browser.close();

  fs.writeFileSync(`${SHOTS}/stage2-test-results.txt`, results.join('\n'));
  const passes = results.filter(r => r.startsWith('PASS')).length;
  const fails = results.filter(r => r.startsWith('FAIL'));
  console.log(`\n=== ${passes} PASS, ${fails.length} FAIL ===`);
  if (fails.length) console.log('FAILURES:\n' + fails.join('\n'));
}

run().catch(e => { console.error('FATAL:', e.message); process.exit(1); });
