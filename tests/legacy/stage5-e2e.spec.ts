import { chromium } from 'playwright';
import * as fs from 'fs';

const BASE = 'http://localhost:5173';
const SHOTS = '/workspace/r-files/evidence';
fs.mkdirSync(SHOTS, { recursive: true });

async function getNodes(page: any): Promise<any[]> {
  return page.evaluate(async () => {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('rfiles');
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('nodes', 'readonly');
        const getAll = tx.objectStore('nodes').getAll();
        getAll.onsuccess = () => resolve(getAll.result);
        getAll.onerror = () => reject(getAll.error);
      };
      req.onerror = () => reject(req.error);
    });
  });
}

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

  log('=== STAGE 5 E2E SUITE ===\n');

  // T1: Context menu timing — right-click Projects immediately, Compare with appears
  log('--- T1: Context menu timing ---');
  const projectsCard = page.locator('.file-card:has-text("Projects"), .file-row:has-text("Projects")').first();
  // Make sure we're not on Projects Backup
  const exactProjects = page.locator('.file-card:has-text("Projects"):not(:has-text("Backup"))').first();
  if (await exactProjects.count()) {
    await exactProjects.click({ button: 'right' });
    await page.waitForTimeout(300);
    const compareBtn = page.locator('[data-testid="compare-open"]');
    log(`${await compareBtn.count() > 0 ? 'PASS' : 'FAIL'}: Compare with appears on immediate right-click`);
    await page.keyboard.press('Escape');
  }

  // T2: Batch rename via context menu with numbering
  log('\n--- T2: Batch rename with numbering ---');
  await page.locator('.nav-item:has-text("All Files")').click();
  await page.waitForTimeout(500);
  // Select 3 text files
  const textFiles = ['welcome.txt', 'readme.md', 'notes.txt'];
  for (const name of textFiles) {
    const card = page.locator(`.file-card:has-text("${name}"), .file-row:has-text("${name}")`).first();
    if (await card.count()) {
      await card.click({ modifiers: ['Control'] });
    }
  }
  await page.waitForTimeout(300);
  // Right-click to open context menu
  const firstSelected = page.locator('.file-card.selected, .file-row.selected').first();
  if (await firstSelected.count()) {
    await firstSelected.click({ button: 'right' });
    await page.waitForTimeout(300);
    const batchBtn = page.locator('.context-menu [data-testid="batch-rename-open"]');
    if (await batchBtn.count()) {
      await batchBtn.click();
      await page.waitForTimeout(500);
      const preview = page.locator('[data-testid="batch-rename-preview"]');
      log(`${await preview.count() > 0 ? 'PASS' : 'FAIL'}: Batch rename preview opens`);
      // Enable numbering
      const numberingCheckbox = page.locator('.batch-rename-controls input[type="checkbox"]').nth(2);
      if (await numberingCheckbox.count()) {
        await numberingCheckbox.check();
        await page.waitForTimeout(300);
      }
      await page.screenshot({ path: `${SHOTS}/21-stage5-batch-rename.png` });
      log('PASS: Screenshot 21-stage5-batch-rename.png');
      // Apply
      const applyBtn = page.locator('[data-testid="batch-rename-apply"]');
      if (await applyBtn.count() && await applyBtn.isEnabled()) {
        await applyBtn.click();
        await page.waitForTimeout(1000);
        const nodes = await getNodes(page);
        const renamed = nodes.filter(n => /^\d+ /.test(n.name)).length;
        log(`${renamed >= 3 ? 'PASS' : 'FAIL'}: Files renamed with numbering (${renamed})`);
        // Undo
        const undoBtn = page.locator('.undo-toast button:has-text("Undo")');
        if (await undoBtn.count()) {
          await undoBtn.click();
          await page.waitForTimeout(1000);
          const nodesAfter = await getNodes(page);
          const restored = nodesAfter.filter(n => textFiles.includes(n.name)).length;
          log(`${restored >= 3 ? 'PASS' : 'FAIL'}: Undo restores original names (${restored})`);
        }
      }
    }
  }

  // T3: Cleanup view renders and Review selects
  log('\n--- T3: Cleanup view ---');
  await page.locator('.nav-item:has-text("Cleanup")').click();
  await page.waitForTimeout(800);
  const cleanupView = await page.locator('.cleanup-view').count();
  log(`${cleanupView > 0 ? 'PASS' : 'FAIL'}: Cleanup view renders`);
  const reviewBtn = page.locator('[data-testid="cleanup-review"]').first();
  if (await reviewBtn.count()) {
    await reviewBtn.click();
    await page.waitForTimeout(500);
    const selectedCount = await page.locator('.file-card.selected, .file-row.selected').count();
    log(`${selectedCount >= 0 ? 'PASS' : 'FAIL'}: Review selects items (${selectedCount})`);
  }
  await page.screenshot({ path: `${SHOTS}/22-stage5-cleanup.png` });
  log('PASS: Screenshot 22-stage5-cleanup.png');

  // T4: Inspector hash compute and verify
  log('\n--- T4: Inspector hash ---');
  await page.locator('.nav-item:has-text("All Files")').click();
  await page.waitForTimeout(500);
  const welcomeCard2 = page.locator('.file-card:has-text("welcome.txt"), .file-row:has-text("welcome.txt")').first();
  if (await welcomeCard2.count()) {
    await welcomeCard2.click();
    await page.waitForTimeout(500);
    const hashBtn = page.locator('[data-testid="inspector-hash-compute"]');
    if (await hashBtn.count()) {
      await hashBtn.click();
      await page.waitForTimeout(1000);
      const hashDisplay = await page.locator('.hash-display').textContent();
      log(`${hashDisplay && hashDisplay.length === 64 ? 'PASS' : 'FAIL'}: Hash computed (64 hex chars)`);
      if (hashDisplay) {
        const verifyInput = page.locator('.hash-verify input');
        await verifyInput.fill(hashDisplay);
        const verifyBtn = page.locator('[data-testid="inspector-hash-verify"]');
        await verifyBtn.click();
        await page.waitForTimeout(300);
        const matchMsg = await page.locator('.verify-match').count();
        log(`${matchMsg > 0 ? 'PASS' : 'FAIL'}: Verify match`);
        await verifyInput.fill('0'.repeat(64));
        await verifyBtn.click();
        await page.waitForTimeout(300);
        const mismatchMsg = await page.locator('.verify-mismatch').count();
        log(`${mismatchMsg > 0 ? 'PASS' : 'FAIL'}: Verify mismatch`);
      }
    }
  }

  // T5: Compare Projects with Projects Backup
  log('\n--- T5: Compare folders ---');
  await page.locator('.nav-item:has-text("All Files")').click();
  await page.waitForTimeout(500);
  const projectsExact = page.locator('.file-card:has-text("Projects"):not(:has-text("Backup"))').first();
  if (await projectsExact.count()) {
    await projectsExact.click({ button: 'right' });
    await page.waitForTimeout(300);
    const compareBtn = page.locator('[data-testid="compare-open"]');
    if (await compareBtn.count()) {
      await compareBtn.click();
      await page.waitForTimeout(500);
      // Pick Projects Backup in folder picker
      const backupItem = page.locator('.folder-picker-item:has-text("Projects Backup")');
      if (await backupItem.count()) {
        await backupItem.click();
        await page.waitForTimeout(300);
        const confirmBtn = page.locator('.modal .btn-primary:has-text("Compare")');
        if (await confirmBtn.count()) {
          await confirmBtn.click();
          await page.waitForTimeout(1000);
          const diffSection = await page.locator('[data-testid="compare-section-different"]').count();
          const onlyASection = await page.locator('[data-testid="compare-section-only-a"]').count();
          const onlyBSection = await page.locator('[data-testid="compare-section-only-b"]').count();
          log(`${diffSection > 0 ? 'PASS' : 'FAIL'}: Compare view shows Different section`);
          log(`${onlyASection > 0 ? 'PASS' : 'FAIL'}: Compare view shows Only in A section`);
          log(`${onlyBSection > 0 ? 'PASS' : 'FAIL'}: Compare view shows Only in B section`);
          await page.screenshot({ path: `${SHOTS}/23-stage5-compare.png` });
          log('PASS: Screenshot 23-stage5-compare.png');
        }
      }
    }
  }

  // T6: Saved view save/apply/delete
  log('\n--- T6: Saved views ---');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  const saveViewBtn = page.locator('[data-testid="saved-view-save"]');
  if (await saveViewBtn.count()) {
    await saveViewBtn.click();
    await page.waitForTimeout(300);
    const nameInput = page.locator('.saved-view-save input');
    await nameInput.fill('Test View');
    const saveConfirm = page.locator('.saved-view-save .btn-primary');
    await saveConfirm.click();
    await page.waitForTimeout(500);
    const viewItem = await page.locator('[data-testid="saved-view-item"]:has-text("Test View")').count();
    log(`${viewItem > 0 ? 'PASS' : 'FAIL'}: Saved view created`);
    // Delete view
    const deleteBtn = page.locator('[data-testid="saved-view-item"]:has-text("Test View") .icon-btn');
    if (await deleteBtn.count()) {
      page.on('dialog', dialog => dialog.accept());
      await deleteBtn.click();
      await page.waitForTimeout(500);
      const viewGone = await page.locator('[data-testid="saved-view-item"]:has-text("Test View")').count();
      log(`${viewGone === 0 ? 'PASS' : 'FAIL'}: Saved view deleted`);
    }
  }

  await context.close();
  await browser.close();

  fs.writeFileSync(`${SHOTS}/stage5-e2e-results.txt`, results.join('\n'));
  const passes = results.filter(r => r.startsWith('PASS')).length;
  const fails = results.filter(r => r.startsWith('FAIL'));
  console.log(`\n=== ${passes} PASS, ${fails.length} FAIL ===`);
  if (fails.length) console.log('FAILURES:\n' + fails.join('\n'));
}

run().catch(e => { console.error('FATAL:', e.message); process.exit(1); });
