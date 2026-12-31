import { test, expect } from '@playwright/test';

test('production smoke', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Projects', { exact: true }).first()).toBeVisible({ timeout: 15000 });

  // Open Projects folder (double-click in grid view)
  await page.getByText('Projects', { exact: true }).first().dblclick();
  await expect(page.getByText('plan.txt')).toBeVisible({ timeout: 5000 });

  // Search
  const search = page.getByPlaceholder(/search/i).first();
  await search.fill('type:pdf');
  await page.waitForTimeout(500);
  await expect(page.locator('[data-testid="file-card"]').first()).toBeVisible({ timeout: 5000 });
  await search.fill('');
  await page.waitForTimeout(300);

  // Go home and import a file
  await page.getByText('Home', { exact: true }).first().click();
  await page.waitForTimeout(500);
  const fileInput = page.locator('input[type="file"]').first();
  await fileInput.setInputFiles({
    name: 'smoke-import.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('R-Files production smoke test'),
  });
  await expect(page.getByText('smoke-import.txt')).toBeVisible({ timeout: 5000 });

  // Reload — persistence check
  await page.reload();
  await expect(page.getByText('smoke-import.txt')).toBeVisible({ timeout: 10000 });

  // Settings shows version
  await page.getByText('Settings', { exact: true }).first().click();
  await expect(page.getByText(/0\.1\.0-beta\.1/)).toBeVisible({ timeout: 5000 });
});

test('manifest and icons are valid', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const manifestResponse = await fetch('/manifest.webmanifest');
    const manifest = await manifestResponse.json();
    const icons = [];
    for (const icon of manifest.icons) {
      const response = await fetch(icon.src);
      const blob = await response.blob();
      const bitmap = await createImageBitmap(blob);
      icons.push({
        src: icon.src,
        status: response.status,
        type: blob.type,
        width: bitmap.width,
        height: bitmap.height,
      });
      bitmap.close();
    }
    return { manifestStatus: manifestResponse.status, name: manifest.name, icons };
  });

  expect(result.manifestStatus).toBe(200);
  expect(result.name).toContain('R-Files');
  expect(result.icons).toEqual(expect.arrayContaining([
    expect.objectContaining({ status: 200, width: 192, height: 192 }),
    expect.objectContaining({ status: 200, width: 512, height: 512 }),
  ]));
});

test('first visit offline reload', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.getByText('Projects', { exact: true }).first()).toBeVisible({ timeout: 15000 });

  const swState = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    return {
      hasActive: Boolean(registration.active),
      controlled: Boolean(navigator.serviceWorker.controller),
    };
  });
  console.log('service worker state:', swState);
  expect(swState.hasActive).toBe(true);

  if (!swState.controlled) {
    await page.reload();
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), { timeout: 10000 });
    console.log('online reload was required for service worker control');
  }

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText('Projects', { exact: true }).first()).toBeVisible({ timeout: 10000 });
  await page.getByText('Projects', { exact: true }).first().dblclick();
  await expect(page.getByText('plan.txt')).toBeVisible({ timeout: 5000 });
  await context.setOffline(false);
});

test('pagination caps rendered cards at 200', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Projects', { exact: true }).first()).toBeVisible({ timeout: 15000 });

  const inserted = await page.evaluate(async () => {
    const dbName = 'rfiles';
    return new Promise<number>((resolve, reject) => {
      const req = indexedDB.open(dbName);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('nodes', 'readwrite');
        const store = tx.objectStore('nodes');
        store.put({
          id: 'pagination-folder', parentId: null, name: 'Pagination Test',
          kind: 'folder', size: 0, mime: '', ext: '',
          createdAt: 1, modifiedAt: 1, accessedAt: 1,
          favorite: false, trashedAt: null, origin: 'demo',
        });
        for (let i = 0; i < 1000; i++) {
          store.put({
            id: 'pagination-file-' + i,
            parentId: 'pagination-folder',
            name: 'file-' + String(i).padStart(4, '0') + '.txt',
            kind: 'file', size: i, mime: 'text/plain', ext: 'txt',
            createdAt: 1, modifiedAt: 1, accessedAt: 1,
            favorite: false, trashedAt: null, origin: 'demo',
          });
        }
        tx.oncomplete = () => { db.close(); resolve(1001); };
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });
  });
  expect(inserted).toBe(1001);

  await page.reload();
  await page.waitForTimeout(1000);
  await page.getByText('Pagination Test', { exact: true }).first().dblclick();
  await page.waitForTimeout(500);
  await expect(page.locator('[data-testid="file-card"]')).toHaveCount(200, { timeout: 5000 });
  await expect(page.getByText(/Showing 200 of 1000/)).toBeVisible({ timeout: 5000 });
  await page.getByRole('button', { name: /show more/i }).click();
  await expect(page.locator('[data-testid="file-card"]')).toHaveCount(400, { timeout: 5000 });
});
