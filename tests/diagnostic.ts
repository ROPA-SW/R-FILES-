import { chromium } from 'playwright';

async function main() {
  const browser = await chromium.launch();
  const context = await browser.newContext();
  const page = await context.newPage();
  page.on('console', msg => console.log('CONSOLE:', msg.type(), msg.text()));
  page.on('pageerror', err => console.log('PAGEERROR:', err.message));
  
  await page.goto('http://localhost:5173/');
  await page.waitForTimeout(5000);
  
  // Check IndexedDB state
  const dbInfo = await page.evaluate(async () => {
    const dbs = await indexedDB.databases();
    const info: any = { databases: dbs.map((d: any) => d.name) };
    if (dbs.find((d: any) => d.name === 'rfiles')) {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('rfiles');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      info.version = db.version;
      info.objectStores = Array.from(db.objectStoreNames);
      const tx = db.transaction('nodes', 'readonly');
      const count = await new Promise<number>((resolve) => {
        const req = tx.objectStore('nodes').count();
        req.onsuccess = () => resolve(req.result);
      });
      info.nodeCount = count;
      // Get root nodes
      const all = await new Promise<any[]>((resolve) => {
        const req = tx.objectStore('nodes').getAll();
        req.onsuccess = () => resolve(req.result);
      });
      info.rootNodes = all.filter((n: any) => n.parentId === null).map((n: any) => n.name);
      info.trashedNodes = all.filter((n: any) => n.trashedAt !== null).length;
      db.close();
    }
    return info;
  });
  console.log('DB INFO:', JSON.stringify(dbInfo, null, 2));
  
  const bodyText = await page.textContent('body');
  console.log('BODY:', bodyText?.slice(0, 500));
  
  await browser.close();
}

main().catch(console.error);
