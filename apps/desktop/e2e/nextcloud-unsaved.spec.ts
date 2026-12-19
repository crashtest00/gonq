/** Checks the Nextcloud unsaved-changes dialog and Chromium's beforeunload warning. */
import { expect, test } from '@playwright/test';

test('cancel keeps edits, browser reload warns, and a confirmed save returns to Files', async ({ page }) => {
  await page.addInitScript(() => {
    new MutationObserver(() => {
      const root = document.getElementById('gonq-root');
      if (root) root.dataset.userId = 'ann';
    }).observe(document, { childList: true, subtree: true });
  });
  let saved: unknown;
  await page.route(/\/apps\/gonq\/api\/v1\/files\/42(?:\?|$)/, async (route) => {
    if (route.request().method() === 'PUT') {
      saved = route.request().postDataJSON();
      await route.fulfill({ json: { fileId: 42, version: 'v2' } });
    } else {
      await route.fulfill({ json: {
        fileId: 42, userId: 'ann', name: 'notes.md', path: '/notes.md', content: 'Server\n', version: 'v1',
        permissions: { read: true, update: true },
      } });
    }
  });
  await page.route('**/index.php/apps/files/', (route) => route.fulfill({ body: 'Files page' }));
  await page.goto('/?fileId=42');
  const editor = page.locator('.cm-content');
  await editor.click();
  await page.keyboard.press('Control+Home');
  await page.keyboard.insertText('Mine ');
  await page.getByRole('link', { name: 'Back to Files' }).click();
  const prompt = page.getByRole('dialog', { name: 'Unsaved changes' });
  await expect(prompt).toBeVisible();
  await prompt.getByRole('button', { name: 'Cancel' }).click();
  await expect(editor).toHaveText('Mine Server');

  const warningOpened = page.waitForEvent('dialog');
  const reload = page.reload({ timeout: 2000 }).catch(() => null);
  const warning = await warningOpened;
  expect(warning.type()).toBe('beforeunload');
  await warning.dismiss();
  await reload;
  await expect(editor).toHaveText('Mine Server');

  await page.getByRole('link', { name: 'Back to Files' }).click();
  await prompt.getByRole('button', { name: 'Save and leave' }).click();
  await expect(page.getByText('Files page')).toBeVisible();
  expect(saved).toMatchObject({ content: 'Mine Server\n', expectedVersion: 'v1', expectedUser: 'ann' });
});
