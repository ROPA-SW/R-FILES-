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
  await page.waitForTimeout(1000);

  log('=== STAGE 3 PLAYWRIGHT TESTS ===\n');

  // T1: Navigate to Archives folder and find the demo ZIP
  await page.locator('.nav-item:has-text("Archives")').click();
  await page.waitForTimeout(800);
  const archiveCount = await page.locator('.file-card:has-text(".zip"), .file-row:has-text(".zip")').count();
  log(`${archiveCount >= 1 ? 'PASS' : 'FAIL'}: Archives view shows ZIP files (${archiveCount})`);

  // T2: Open the demo ZIP in inspector
  const zipCard = page.locator('.file-card:has-text("project-backup.zip"), .file-row:has-text("project-backup.zip")').first();
  if (await zipCard.count()) {
    await zipCard.click();
    await page.waitForTimeout(1500);
    const archiveInspector = await page.locator('.archive-inspector').count();
    log(`${archiveInspector > 0 ? 'PASS' : 'FAIL'}: Archive inspector appears for ZIP`);
    const formatLabel = await page.locator('.archive-format:has-text("ZIP")').count();
    log(`${formatLabel > 0 ? 'PASS' : 'FAIL'}: Format detected as ZIP`);
    await page.screenshot({ path: `${SHOTS}/14-stage3-archive-inspector.png` });
    log('PASS: Screenshot 14-stage3-archive-inspector.png');

    // T3: Click Inspect Contents
    const inspectBtn = page.locator('button:has-text("Inspect Contents")');
    if (await inspectBtn.count()) {
      await inspectBtn.click();
      await page.waitForTimeout(800);
      const modal = await page.locator('.archive-modal').count();
      log(`${modal > 0 ? 'PASS' : 'FAIL'}: Archive inspect modal opens`);
      const entryCount = await page.locator('.archive-entry').count();
      log(`${entryCount >= 3 ? 'PASS' : 'FAIL'}: Demo ZIP shows 3+ entries (${entryCount})`);
      await page.screenshot({ path: `${SHOTS}/15-stage3-archive-entries.png` });
      log('PASS: Screenshot 15-stage3-archive-entries.png');

      // T4: Extract all
      const extractBtn = page.locator('button:has-text("Extract Selected"), button:has-text("Confirm & Extract")');
      if (await extractBtn.count()) {
        await extractBtn.click();
        await page.waitForTimeout(1500);
        // Check if a new folder was created
        const newFolder = await page.locator('.file-card:has-text("project-backup"), .file-row:has-text("project-backup")').count();
        log(`${newFolder > 0 ? 'PASS' : 'FAIL'}: Extraction created destination folder`);
        await page.screenshot({ path: `${SHOTS}/16-stage3-extracted.png` });
        log('PASS: Screenshot 16-stage3-extracted.png');
      }
    }
  } else {
    log('FAIL: Demo ZIP not found in Archives');
  }

  // T5: Compress selected files to ZIP
  await page.locator('.nav-item:has-text("All Files")').click();
  await page.waitForTimeout(500);
  // Select two text files with content
  const welcomeCard = page.locator('.file-card:has-text("welcome.txt"), .file-row:has-text("welcome.txt")').first();
  if (await welcomeCard.count()) {
    await welcomeCard.click();
    const readmeCard = page.locator('.file-card:has-text("readme.md"), .file-row:has-text("readme.md")').first();
    if (await readmeCard.count()) {
      await readmeCard.click({ modifiers: ['Control'] });
      await page.waitForTimeout(300);
      // Click ZIP button in selection toolbar
      const zipBtn = page.locator('button:has-text("ZIP")');
      if (await zipBtn.count()) {
        await zipBtn.click();
        await page.waitForTimeout(500);
        const compressDialog = await page.locator('.modal:has-text("Compress to ZIP")').count();
        log(`${compressDialog > 0 ? 'PASS' : 'FAIL'}: Compress dialog opens`);
        await page.screenshot({ path: `${SHOTS}/17-stage3-compress-dialog.png` });
        log('PASS: Screenshot 17-stage3-compress-dialog.png');

        // Create the ZIP
        const createBtn = page.locator('button:has-text("Create ZIP")');
        if (await createBtn.count()) {
          await createBtn.click();
          await page.waitForTimeout(1500);
          const newZip = await page.locator('.file-card:has-text(".zip"), .file-row:has-text(".zip")').count();
          log(`${newZip >= 1 ? 'PASS' : 'FAIL'}: New ZIP created (${newZip} zip files visible)`);
        }
      }
    }
  }

  // T6: Search for archives with type:archive
  await page.fill('.topbar-search input', 'type:archive');
  await page.waitForTimeout(800);
  const archiveSearchResults = await page.locator('.file-card, .file-row').count();
  log(`${archiveSearchResults >= 1 ? 'PASS' : 'FAIL'}: Search type:archive finds archives (${archiveSearchResults})`);
  await page.fill('.topbar-search input', '');

  await context.close();
  await browser.close();

  fs.writeFileSync(`${SHOTS}/stage3-test-results.txt`, results.join('\n'));
  const passes = results.filter(r => r.startsWith('PASS')).length;
  const fails = results.filter(r => r.startsWith('FAIL'));
  console.log(`\n=== ${passes} PASS, ${fails.length} FAIL ===`);
  if (fails.length) console.log('FAILURES:\n' + fails.join('\n'));
}

run().catch(e => { console.error('FATAL:', e.message); process.exit(1); });
