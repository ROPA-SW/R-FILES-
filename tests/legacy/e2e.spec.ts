import { chromium } from 'playwright';
import * as fs from 'fs';

const BASE = 'http://localhost:5173';
const SHOTS = '/workspace/r-files/evidence';
fs.mkdirSync(SHOTS, { recursive: true });

async function getNodeCount(page: any): Promise<number> {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('rfiles');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const tx = db.transaction('nodes', 'readonly');
    const count = await new Promise<number>((resolve) => {
      const req = tx.objectStore('nodes').count();
      req.onsuccess = () => resolve(req.result);
    });
    db.close();
    return count;
  });
}

async function run() {
  const browser = await chromium.launch();
  const results: string[] = [];
  const log = (msg: string) => { results.push(msg); console.log(msg); };

  // Fresh context — no prior DB
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await desktop.newPage();
  page.on('pageerror', err => log('PAGEERROR: ' + err.message));
  await page.goto(BASE);
  await page.waitForSelector('.file-card, .file-row', { timeout: 15000 });
  await page.waitForTimeout(1000);

  const count1 = await getNodeCount(page);
  log(`INFO: Node count after seed = ${count1}`);
  log(`${count1 === 51 ? 'PASS' : 'FAIL'}: Seed produces 51 nodes (got ${count1})`);

  await page.screenshot({ path: `${SHOTS}/01-desktop-light-grid.png` });
  log('PASS: Screenshot 01-desktop-light-grid.png');

  // Inspector
  await page.locator('.file-card').first().click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/02-desktop-light-inspector.png` });
  log('PASS: Screenshot 02-desktop-light-inspector.png');

  // Dark
  await page.evaluate(() => {
    localStorage.setItem('rfiles-theme', 'dark');
    document.documentElement.setAttribute('data-theme', 'dark');
  });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/03-desktop-dark-grid.png` });
  log('PASS: Screenshot 03-desktop-dark-grid.png');
  await page.evaluate(() => {
    localStorage.setItem('rfiles-theme', 'light');
    document.documentElement.setAttribute('data-theme', 'light');
  });

  // List view
  await page.locator('button[title="Toggle view"]').click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/04-desktop-light-list.png` });
  log('PASS: Screenshot 04-desktop-light-list.png');
  await page.locator('button[title="Toggle view"]').click();
  await page.waitForTimeout(300);

  log('\n=== ACCEPTANCE TESTS ===');

  // T1: Refresh doesn't duplicate
  await page.reload();
  await page.waitForSelector('.file-card, .file-row', { timeout: 10000 });
  await page.waitForTimeout(500);
  const count2 = await getNodeCount(page);
  log(`${count2 === 51 ? 'PASS' : 'FAIL'}: Refresh does not duplicate seed (${count2})`);

  // T2: Create folder
  await page.locator('button:has-text("New Folder")').first().click();
  await page.waitForSelector('.modal input.form-input', { timeout: 5000 });
  await page.fill('.modal input.form-input', 'Test Folder');
  await page.locator('.modal .btn-primary').click();
  await page.waitForTimeout(600);
  const created = await page.locator('.file-card:has-text("Test Folder")').count();
  log(`${created > 0 ? 'PASS' : 'FAIL'}: Create folder (${created})`);

  // T3: Rename
  await page.locator('.file-card:has-text("Test Folder")').first().click({ button: 'right' });
  await page.waitForSelector('.context-menu', { timeout: 5000 });
  await page.locator('.menu-item:has-text("Rename")').click();
  await page.waitForSelector('.modal input.form-input', { timeout: 5000 });
  await page.fill('.modal input.form-input', 'Renamed Folder');
  await page.locator('.modal .btn-primary').click();
  await page.waitForTimeout(600);
  const renamed = await page.locator('.file-card:has-text("Renamed Folder")').count();
  log(`${renamed > 0 ? 'PASS' : 'FAIL'}: Rename (${renamed})`);

  // T4: Trash
  await page.locator('.file-card:has-text("Renamed Folder")').first().click({ button: 'right' });
  await page.waitForSelector('.context-menu', { timeout: 5000 });
  await page.locator('.menu-item:has-text("Move to Trash")').click();
  await page.waitForSelector('.modal', { timeout: 5000 });
  await page.locator('.modal .btn-danger, .modal .btn-primary').last().click();
  await page.waitForTimeout(600);
  const trashed = await page.locator('.file-card:has-text("Renamed Folder")').count();
  log(`${trashed === 0 ? 'PASS' : 'FAIL'}: Trash removes from view`);

  // T5: Restore
  await page.locator('.nav-item:has-text("Trash")').click();
  await page.waitForTimeout(600);
  const inTrash = await page.locator('.file-card:has-text("Renamed Folder")').count();
  log(`${inTrash > 0 ? 'PASS' : 'FAIL'}: Item in Trash (${inTrash})`);
  if (inTrash > 0) {
    await page.locator('.file-card:has-text("Renamed Folder")').first().click({ button: 'right' });
    await page.waitForSelector('.context-menu', { timeout: 5000 });
    await page.locator('.menu-item:has-text("Restore")').click();
    await page.waitForTimeout(600);
  }
  await page.locator('.nav-item:has-text("All Files")').click();
  await page.waitForTimeout(600);
  const restored = await page.locator('.file-card:has-text("Renamed Folder")').count();
  log(`${restored > 0 ? 'PASS' : 'FAIL'}: Restore works (${restored})`);

  // T6: Persistence
  await page.reload();
  await page.waitForSelector('.file-card, .file-row', { timeout: 10000 });
  await page.waitForTimeout(500);
  const afterReload = await page.locator('.file-card:has-text("Renamed Folder")').count();
  log(`${afterReload > 0 ? 'PASS' : 'FAIL'}: Persists after reload`);

  // T7: Search
  await page.fill('.topbar-search input', 'welcome');
  await page.waitForTimeout(600);
  const searchResult = await page.locator('.file-card:has-text("welcome"), .file-row:has-text("welcome")').count();
  log(`${searchResult > 0 ? 'PASS' : 'FAIL'}: Search "welcome" (${searchResult})`);
  await page.fill('.topbar-search input', '');
  await page.waitForTimeout(300);

  // T8: Favorites
  await page.locator('.nav-item:has-text("Favorites")').click();
  await page.waitForTimeout(600);
  const favCount = await page.locator('.file-card, .file-row').count();
  log(`${favCount > 0 ? 'PASS' : 'FAIL'}: Favorites (${favCount})`);

  // T9: Duplicates
  await page.locator('.nav-item:has-text("Duplicates")').click();
  await page.waitForTimeout(600);
  const dupCount = await page.locator('.file-card, .file-row').count();
  log(`${dupCount >= 2 ? 'PASS' : 'FAIL'}: Duplicates (${dupCount})`);

  await desktop.close();

  // Mobile
  log('\n=== MOBILE (390px) ===');
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const mpage = await mobile.newPage();
  await mpage.goto(BASE);
  await mpage.waitForSelector('.file-card, .file-row', { timeout: 10000 });
  await mpage.waitForTimeout(800);
  await mpage.screenshot({ path: `${SHOTS}/05-mobile-light-grid.png` });
  log('PASS: Screenshot 05-mobile-light-grid.png');

  const menuBtn = mpage.locator('button.mobile-only').first();
  if (await menuBtn.count()) {
    await menuBtn.tap();
    await mpage.waitForTimeout(400);
    await mpage.screenshot({ path: `${SHOTS}/06-mobile-sidebar.png` });
    log('PASS: Screenshot 06-mobile-sidebar.png');
    // Tap on the right side of the overlay (away from sidebar) to close
    await mpage.touchscreen.tap(350, 400);
    await mpage.waitForTimeout(400);
  }

  await mpage.locator('.file-card').first().tap();
  await mpage.waitForTimeout(600);
  await mpage.screenshot({ path: `${SHOTS}/07-mobile-inspector.png` });
  log('PASS: Screenshot 07-mobile-inspector.png');

  await mpage.evaluate(() => {
    localStorage.setItem('rfiles-theme', 'dark');
    document.documentElement.setAttribute('data-theme', 'dark');
  });
  await mpage.waitForTimeout(300);
  await mpage.screenshot({ path: `${SHOTS}/08-mobile-dark.png` });
  log('PASS: Screenshot 08-mobile-dark.png');

  const hasHScroll = await mpage.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
  log(`${!hasHScroll ? 'PASS' : 'FAIL'}: No horizontal scroll on mobile`);

  await mobile.close();
  await browser.close();

  fs.writeFileSync(`${SHOTS}/test-results.txt`, results.join('\n'));
  const passes = results.filter(r => r.startsWith('PASS')).length;
  const fails = results.filter(r => r.startsWith('FAIL'));
  console.log(`\n=== ${passes} PASS, ${fails.length} FAIL ===`);
  if (fails.length) console.log('FAILURES:\n' + fails.join('\n'));
}

run().catch(e => { console.error('FATAL:', e.message); process.exit(1); });
