import { test, expect } from '@playwright/test';

test('dexie v3 to v4 migration preserves data', async ({ page }) => {
  // Step 1: Intercept root route, serve blank HTML at app origin
  await page.route('**/', route => route.fulfill({
    contentType: 'text/html',
    body: '<html><body>blank</body></html>',
  }));
  await page.goto('/');

  // Step 2: Create v3 database with raw IndexedDB (version 30 = Dexie v3)
  const createResult = await page.evaluate(async () => {
    return new Promise<string>((resolve, reject) => {
      const req = indexedDB.open('rfiles', 30);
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
  expect(createResult).toBe('created');

  // Step 3: Remove route interception, load real app (triggers Dexie v4 upgrade)
  await page.unroute('**/');
  await page.goto('/');
  await page.waitForTimeout(3000);

  // Step 4: Assert migration succeeded
  const result = await page.evaluate(async () => {
    const dbs = await indexedDB.databases();
    const dbInfo = dbs.map((d: any) => ({ name: d.name, version: d.version }));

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

  // Assertions
  expect(result.survivorNode).toBe('survivor.txt');
  expect(result.survivorSearch).toBe('Old search');
  expect(result.objectStores).toContain('savedViews');

  const rfilesDb = result.databases.find((d: any) => d.name === 'rfiles');
  expect(rfilesDb?.version).toBe(40); // Dexie v4 = IDB version 40
});
