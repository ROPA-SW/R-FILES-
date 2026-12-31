import { test, expect } from '@playwright/test';

test('large file hash runs in worker', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Projects', { exact: true }).first()).toBeVisible({ timeout: 15000 });

  // Import a 2MB file (above WORKER_THRESHOLD of 1MB)
  const buffer = Buffer.alloc(2 * 1024 * 1024, 65);
  await page.locator('input[type="file"]').first().setInputFiles({
    name: 'large-hash-test.bin',
    mimeType: 'application/octet-stream',
    buffer,
  });
  await expect(page.getByText('large-hash-test.bin')).toBeVisible({ timeout: 10000 });

  // Open inspector and compute hash
  await page.getByText('large-hash-test.bin').click();
  await page.getByTestId('inspector-hash-compute').click();

  // Wait for hash to appear (64 hex chars)
  await expect(page.locator('.hash-display')).toContainText(/^[a-f0-9]{64}$/, { timeout: 15000 });

  // Verify task record has runner: 'worker'
  const hashTasks = await page.evaluate(async () => {
    return new Promise<any[]>((resolve, reject) => {
      const req = indexedDB.open('rfiles');
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('tasks', 'readonly');
        const getAll = tx.objectStore('tasks').getAll();
        getAll.onsuccess = () => resolve(
          getAll.result
            .filter((t: any) => t.kind === 'hash')
            .map((t: any) => ({ kind: t.kind, state: t.state, runner: t.runner }))
        );
        getAll.onerror = () => reject(getAll.error);
      };
      req.onerror = () => reject(req.error);
    });
  });

  expect(hashTasks).toContainEqual(
    expect.objectContaining({ kind: 'hash', state: 'done', runner: 'worker' })
  );
});

test('saved-view deleted folder shows missing state', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Projects', { exact: true }).first()).toBeVisible({ timeout: 15000 });

  // Create a disposable folder via the New Folder button
  await page.getByRole('button', { name: /new folder/i }).click();
  await page.locator('.modal input.form-input').fill('Temp View Folder');
  await page.getByRole('button', { name: /create/i }).click();
  await expect(page.getByText('Temp View Folder')).toBeVisible({ timeout: 5000 });

  // Open the folder
  await page.getByText('Temp View Folder', { exact: true }).first().dblclick();
  await page.waitForTimeout(500);

  // Save current view
  await page.getByTestId('saved-view-save').click();
  await page.getByPlaceholder(/view name/i).fill('Temp View');
  await page.getByRole('button', { name: /^save$/i }).click();
  await expect(page.getByTestId('saved-view-item')).toContainText('Temp View');

  // Go Home
  await page.getByText('Home', { exact: true }).first().click();
  await page.waitForTimeout(500);

  // Trash the folder: right-click → Delete, or select + Delete button
  await page.getByText('Temp View Folder', { exact: true }).first().click();
  await page.getByRole('button', { name: /^delete$/i }).first().click();
  await page.getByRole('button', { name: /move to trash/i }).click();
  await page.waitForTimeout(500);

  // Go to Trash and permanently delete
  await page.getByText('Trash', { exact: true }).first().click();
  await page.waitForTimeout(500);
  await page.getByText('Temp View Folder', { exact: true }).first().click();
  // Right-click for context menu → Delete Forever → confirm
  await page.getByText('Temp View Folder', { exact: true }).first().click({ button: 'right' });
  await page.getByRole('button', { name: /delete forever/i }).click();
  await page.getByRole('button', { name: /delete permanently/i }).click();
  await page.waitForTimeout(500);

  // Go back Home and apply the saved view
  await page.getByText('Home', { exact: true }).first().click();
  await page.waitForTimeout(500);
  await page.getByText('Temp View', { exact: true }).click();

  // Assert missing state appears
  await expect(page.getByTestId('saved-view-missing')).toBeVisible({ timeout: 5000 });
  await expect(page.getByTestId('saved-view-missing')).toContainText('Folder no longer exists');

  // Delete the view from missing state
  await page.getByTestId('saved-view-missing-delete').click();
  await page.waitForTimeout(500);

  // Assert view is gone and app still works
  await expect(page.getByText('Temp View', { exact: true })).not.toBeVisible();
  await expect(page.getByText('No saved views')).toBeVisible();
  await expect(page.getByText('Projects', { exact: true }).first()).toBeVisible();
});

test('delete key opens trash confirmation with guards', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Projects', { exact: true }).first()).toBeVisible({ timeout: 15000 });

  // Select a file
  await page.getByText('Projects', { exact: true }).first().dblclick();
  await page.waitForTimeout(500);
  await page.getByText('plan.txt', { exact: true }).first().click();
  await page.waitForTimeout(300);

  // Press Delete — should open confirmation
  await page.keyboard.press('Delete');
  await expect(page.getByRole('button', { name: /move to trash/i })).toBeVisible({ timeout: 5000 });

  // Cancel — file should still be present
  await page.getByRole('button', { name: /cancel/i }).click();
  await expect(page.getByText('plan.txt', { exact: true }).first()).toBeVisible();

  // Focus search input, type, press Backspace — should NOT open confirmation
  const search = page.getByPlaceholder(/search/i).first();
  await search.click();
  await search.fill('test');
  await page.keyboard.press('Backspace');
  await expect(page.getByRole('button', { name: /move to trash/i })).not.toBeVisible();
  await expect(search).toHaveValue('tes');

  // Clear search, select file again, Delete + confirm
  await search.fill('');
  await page.waitForTimeout(300);
  const cardsBefore = await page.locator('[data-testid="file-card"]').count();
  await page.getByText('plan.txt', { exact: true }).first().click();
  await page.keyboard.press('Delete');
  await page.getByRole('button', { name: /move to trash/i }).click();
  await page.waitForTimeout(500);

  // File should be gone from file grid (inspector may still show it)
  const cardsAfter = await page.locator('[data-testid="file-card"]').count();
  expect(cardsAfter).toBe(cardsBefore - 1);

  // Verify it's in Trash
  await page.getByText('Trash', { exact: true }).first().click();
  await page.waitForTimeout(500);
  await expect(page.locator('[data-testid="file-card"]').filter({ hasText: 'plan.txt' })).toBeVisible();
});
