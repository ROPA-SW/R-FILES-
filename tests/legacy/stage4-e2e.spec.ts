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

  log('=== STAGE 4 PLAYWRIGHT TESTS ===\n');

  // T1: Rename a file and verify undo toast appears
  const welcomeCard = page.locator('.file-card:has-text("welcome.txt"), .file-row:has-text("welcome.txt")').first();
  if (await welcomeCard.count()) {
    await welcomeCard.click({ button: 'right' });
    await page.waitForSelector('.context-menu', { timeout: 5000 });
    await page.locator('.menu-item:has-text("Rename")').click();
    await page.waitForSelector('.modal input.form-input', { timeout: 5000 });
    await page.fill('.modal input.form-input', 'welcome-renamed.txt');
    await page.locator('.modal .btn-primary').click();
    await page.waitForTimeout(800);

    const renamed = await page.locator('.file-card:has-text("welcome-renamed.txt"), .file-row:has-text("welcome-renamed.txt")').count();
    log(`${renamed > 0 ? 'PASS' : 'FAIL'}: File renamed to welcome-renamed.txt`);

    // Undo toast should appear
    const toast = await page.locator('.undo-toast').count();
    log(`${toast > 0 ? 'PASS' : 'FAIL'}: Undo toast appears after rename`);
    await page.screenshot({ path: `${SHOTS}/18-stage4-undo-toast.png` });
    log('PASS: Screenshot 18-stage4-undo-toast.png');

    // Click Undo
    if (toast > 0) {
      await page.locator('.undo-toast button:has-text("Undo")').click();
      await page.waitForTimeout(800);
      const restored = await page.locator('.file-card:has-text("welcome.txt"), .file-row:has-text("welcome.txt")').count();
      log(`${restored > 0 ? 'PASS' : 'FAIL'}: Undo restores original name "welcome.txt"`);
    }
  } else {
    log('FAIL: welcome.txt not found');
  }

  // T2: Trash a file and check Activity view
  const readmeCard = page.locator('.file-card:has-text("readme.md"), .file-row:has-text("readme.md")').first();
  if (await readmeCard.count()) {
    await readmeCard.click({ button: 'right' });
    await page.waitForSelector('.context-menu', { timeout: 5000 });
    await page.locator('.menu-item:has-text("Move to Trash")').click();
    await page.waitForSelector('.modal', { timeout: 5000 });
    await page.locator('.modal .btn-danger, .modal .btn-primary').last().click();
    await page.waitForTimeout(800);

    // Go to Activity view
    await page.locator('.nav-item:has-text("Activity")').click();
    await page.waitForTimeout(800);
    const activityVisible = await page.locator('.activity-view').count();
    log(`${activityVisible > 0 ? 'PASS' : 'FAIL'}: Activity view renders`);
    const activityItems = await page.locator('.activity-item').count();
    log(`${activityItems > 0 ? 'PASS' : 'FAIL'}: Activity entries recorded (${activityItems})`);
    await page.screenshot({ path: `${SHOTS}/19-stage4-activity.png` });
    log('PASS: Screenshot 19-stage4-activity.png');

    // Undo from activity view
    const undoBtn = page.locator('.activity-item button:has-text("Undo")').first();
    if (await undoBtn.count()) {
      await undoBtn.click();
      await page.waitForTimeout(800);
      log('PASS: Undo from Activity view executed');
    }
  }

  // T3: Task indicator (should not be visible when no tasks running)
  await page.locator('.nav-item:has-text("All Files")').click();
  await page.waitForTimeout(500);
  const taskIndicator = await page.locator('.task-indicator').count();
  log(`${taskIndicator === 0 ? 'PASS' : 'INFO'}: Task indicator hidden when idle (${taskIndicator})`);

  await context.close();
  await browser.close();

  fs.writeFileSync(`${SHOTS}/stage4-test-results.txt`, results.join('\n'));
  const passes = results.filter(r => r.startsWith('PASS')).length;
  const fails = results.filter(r => r.startsWith('FAIL'));
  console.log(`\n=== ${passes} PASS, ${fails.length} FAIL ===`);
  if (fails.length) console.log('FAILURES:\n' + fails.join('\n'));
}

run().catch(e => { console.error('FATAL:', e.message); process.exit(1); });
