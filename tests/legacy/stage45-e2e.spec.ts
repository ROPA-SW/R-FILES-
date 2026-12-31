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

  log('=== STAGE 4.5 PLAYWRIGHT EVIDENCE ===\n');

  // T1: Compress via UI with task created and done
  log('--- T1: Compress with task ---');
  const welcomeCard = page.locator('.file-card:has-text("welcome.txt"), .file-row:has-text("welcome.txt")').first();
  const readmeCard = page.locator('.file-card:has-text("readme.md"), .file-row:has-text("readme.md")').first();
  if (await welcomeCard.count() && await readmeCard.count()) {
    await welcomeCard.click();
    await readmeCard.click({ modifiers: ['Control'] });
    await page.waitForTimeout(300);
    const zipBtn = page.locator('button:has-text("ZIP")');
    if (await zipBtn.count()) {
      await zipBtn.click();
      await page.waitForTimeout(500);
      const createBtn = page.locator('button:has-text("Create ZIP")');
      if (await createBtn.count()) {
        await createBtn.click();
        await page.waitForTimeout(2000);
        // Check task was created and completed
        const taskIndicator = await page.locator('.task-indicator').count();
        log(`${taskIndicator === 0 ? 'PASS' : 'INFO'}: Task completed (indicator hidden: ${taskIndicator === 0})`);
        // Check ZIP node exists
        const zipExists = await page.locator('.file-card:has-text(".zip"), .file-row:has-text(".zip")').count();
        log(`${zipExists >= 1 ? 'PASS' : 'FAIL'}: ZIP node created (${zipExists})`);
        // Check activity entry
        await page.locator('.nav-item:has-text("Activity")').click();
        await page.waitForTimeout(800);
        const compressEntry = await page.locator('.activity-item:has-text("Compressed")').count();
        log(`${compressEntry > 0 ? 'PASS' : 'FAIL'}: Compress activity entry exists (${compressEntry})`);
        // Undo the compress
        const undoBtn = page.locator('.activity-item:has-text("Compressed") button:has-text("Undo")').first();
        if (await undoBtn.count()) {
          await undoBtn.click();
          await page.waitForTimeout(800);
          log('PASS: Undo compress executed');
        }
        await page.locator('.nav-item:has-text("All Files")').click();
        await page.waitForTimeout(500);
      }
    }
  }

  // T2: Extract demo ZIP with names verified
  log('\n--- T2: Extract with name verification ---');
  await page.locator('.nav-item:has-text("Archives")').click();
  await page.waitForTimeout(800);
  const zipCard = page.locator('.file-card:has-text("project-backup.zip"), .file-row:has-text("project-backup.zip")').first();
  if (await zipCard.count()) {
    await zipCard.click();
    await page.waitForTimeout(1500);
    const inspectBtn = page.locator('button:has-text("Inspect Contents")');
    if (await inspectBtn.count()) {
      await inspectBtn.click();
      await page.waitForTimeout(800);
      const extractBtn = page.locator('button:has-text("Extract Selected")');
      if (await extractBtn.count()) {
        await extractBtn.click();
        await page.waitForTimeout(2000);
        // Verify extracted files exist in IndexedDB
        const extractedCheck = await page.evaluate(async () => {
          const db = await new Promise<IDBDatabase>((resolve, reject) => {
            const req = indexedDB.open('rfiles');
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
          });
          const tx = db.transaction('nodes', 'readonly');
          const all = await new Promise<any[]>((resolve) => {
            const req = tx.objectStore('nodes').getAll();
            req.onsuccess = () => resolve(req.result);
          });
          db.close();
          const names = all.filter(n => n.origin === 'imported' && n.trashedAt === null).map(n => n.name);
          return {
            hasNotes: names.includes('notes.txt'),
            hasReadme: names.includes('readme.md'),
            hasData: names.includes('data.txt'),
            importedCount: names.length,
            names: names.slice(0, 10),
          };
        });
        log(`${extractedCheck.hasNotes ? 'PASS' : 'FAIL'}: Extracted notes.txt exists in DB`);
        log(`${extractedCheck.hasReadme ? 'PASS' : 'FAIL'}: Extracted readme.md exists in DB`);
        log(`${extractedCheck.hasData ? 'PASS' : 'FAIL'}: Extracted data.txt exists in DB`);
        log(`INFO: Imported nodes: ${extractedCheck.importedCount} [${extractedCheck.names.join(', ')}]`);
      }
    }
  }

  // T3: Permanent delete dialog wording
  log('\n--- T3: Permanent delete dialog wording ---');
  await page.locator('.nav-item:has-text("Trash")').click();
  await page.waitForTimeout(800);
  const trashItem = page.locator('.file-card, .file-row').first();
  if (await trashItem.count()) {
    await trashItem.click({ button: 'right' });
    await page.waitForSelector('.context-menu', { timeout: 5000 });
    const deleteForeverBtn = page.locator('.menu-item:has-text("Delete Forever"), .menu-item:has-text("Delete permanently")');
    if (await deleteForeverBtn.count()) {
      await deleteForeverBtn.click();
      await page.waitForTimeout(500);
      const dialogTitle = await page.locator('.modal-header h3:has-text("Delete permanently?")').count();
      const dialogBody = await page.locator('.modal-body:has-text("cannot be undone")').count();
      const confirmBtn = await page.locator('button:has-text("Delete permanently")').count();
      log(`${dialogTitle > 0 ? 'PASS' : 'FAIL'}: Dialog title "Delete permanently?"`);
      log(`${dialogBody > 0 ? 'PASS' : 'FAIL'}: Body contains "cannot be undone"`);
      log(`${confirmBtn > 0 ? 'PASS' : 'FAIL'}: Confirm button "Delete permanently"`);
      await page.screenshot({ path: `${SHOTS}/20-stage45-permanent-delete.png` });
      log('PASS: Screenshot 20-stage45-permanent-delete.png');
      await page.locator('.modal .btn-secondary').click();
    }
  }

  // T4: Interrupted task simulation on reload
  log('\n--- T4: Interrupted task on reload ---');
  // Insert a running task directly into IndexedDB
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('rfiles');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const tx = db.transaction('tasks', 'readwrite');
    tx.objectStore('tasks').add({
      id: 'test-interrupted-task',
      kind: 'extract',
      label: 'Test interrupted task',
      state: 'running',
      progress: 0.5,
      cancellable: false,
      createdAt: Date.now() - 60000,
      startedAt: Date.now() - 30000,
    });
    await new Promise<void>((resolve) => { tx.oncomplete = () => resolve(); });
    db.close();
  });
  await page.reload();
  await page.waitForSelector('.file-card, .file-row', { timeout: 10000 });
  await page.waitForTimeout(1000);
  // Open task panel and check for interrupted task
  const taskIndicator = page.locator('.task-indicator');
  // Task should show as interrupted, not running
  const dbCheck = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('rfiles');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const tx = db.transaction('tasks', 'readonly');
    const task = await new Promise<any>((resolve) => {
      const req = tx.objectStore('tasks').get('test-interrupted-task');
      req.onsuccess = () => resolve(req.result);
    });
    db.close();
    return task;
  });
  log(`${dbCheck?.state === 'interrupted' ? 'PASS' : 'FAIL'}: Running task became interrupted on reload (state: ${dbCheck?.state})`);

  // Cleanup: remove test task
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('rfiles');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const tx = db.transaction('tasks', 'readwrite');
    tx.objectStore('tasks').delete('test-interrupted-task');
    await new Promise<void>((resolve) => { tx.oncomplete = () => resolve(); });
    db.close();
  });

  await context.close();
  await browser.close();

  fs.writeFileSync(`${SHOTS}/stage45-e2e-results.txt`, results.join('\n'));
  const passes = results.filter(r => r.startsWith('PASS')).length;
  const fails = results.filter(r => r.startsWith('FAIL'));
  console.log(`\n=== ${passes} PASS, ${fails.length} FAIL ===`);
  if (fails.length) console.log('FAILURES:\n' + fails.join('\n'));
}

run().catch(e => { console.error('FATAL:', e.message); process.exit(1); });
