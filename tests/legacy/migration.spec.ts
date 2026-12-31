import { chromium } from 'playwright';

async function run() {
  const browser = await chromium.launch();
  const context = await browser.newContext();
  const page = await context.newPage();

  console.log('=== DEXIE V3 → V4 MIGRATION TEST ===\n');

  // Step 1: Intercept root route, serve blank HTML
  await page.route('**/', route => route.fulfill({
    contentType: 'text/html',
    body: '<html><body>blank</body></html>',
  }));
  await page.goto('http://localhost:5173/');

  // Step 2: Create v3 database with raw IndexedDB
  const createResult = await page.evaluate(async () => {
    return new Promise<string>((resolve, reject) => {
      const req = indexedDB.open('rfiles', 30); // Dexie v3 = IDB version 30
      req.onupgradeneeded = () => {
        const db = req.result;
        db.createObjectStore('nodes', { keyPath: 'id' });
        db.createObjectStore('blobs', { keyPath: 'id' });
        db.createObjectStore('savedSearches', { keyPath: 'id' });
        db.createObjectStore('tasks', { keyPath: 'id' });
        db.createObjectStore('activity', { keyPath: 'id' });
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(['nodes', 'savedSearches'], 'readwrite');
        tx.objectStore('nodes').put({
          id: 'migration-node', parentId: null, name: 'survivor.txt',
          kind: 'file', size: 10, mime: 'text/plain', ext: 'txt',
          createdAt: 1, modifiedAt: 1, accessedAt: 1,
          favorite: false, trashedAt: null, origin: 'imported',
        });
        tx.objectStore('savedSearches').put({
          id: 'migration-search', name: 'Old search',
          query: 'type:pdf', createdAt: 1,
        });
        tx.oncomplete = () => { db.close(); resolve('created'); };
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });
  });
  console.log('V3 DB created:', createResult);

  // Step 3: Remove route interception, load real app
  await page.unroute('**/');
  await page.goto('http://localhost:5173/');
  await page.waitForTimeout(3000);

  // Step 4: Assert migration succeeded
  const result = await page.evaluate(async () => {
    const dbs = await indexedDB.databases();
    const dbInfo = dbs.map((d: any) => ({ name: d.name, version: d.version }));

    // Check survivor node exists
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('rfiles');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const tx = db.transaction('nodes', 'readonly');
    const node = await new Promise<any>((resolve) => {
      const req = tx.objectStore('nodes').get('migration-node');
      req.onsuccess = () => resolve(req.result);
    });
    const tx2 = db.transaction('savedSearches', 'readonly');
    const search = await new Promise<any>((resolve) => {
      const req = tx2.objectStore('savedSearches').get('migration-search');
      req.onsuccess = () => resolve(req.result);
    });
    const stores = Array.from(db.objectStoreNames);
    db.close();

    return {
      databases: dbInfo,
      survivorNode: node?.name ?? null,
      survivorSearch: search?.name ?? null,
      objectStores: stores,
    };
  });

  console.log('Result:', JSON.stringify(result, null, 2));
  console.log(`\nSurvivor node: ${result.survivorNode === 'survivor.txt' ? 'PASS' : 'FAIL'}`);
  console.log(`Survivor search: ${result.survivorSearch === 'Old search' ? 'PASS' : 'FAIL'}`);
  console.log(`savedViews store exists: ${result.objectStores.includes('savedViews') ? 'PASS' : 'FAIL'}`);
  console.log(`DB version: ${result.databases.find((d: any) => d.name === 'rfiles')?.version} (expected 40 for Dexie v4)`);

  await browser.close();
}

run().catch(e => { console.error('FATAL:', e.message); process.exit(1); });
