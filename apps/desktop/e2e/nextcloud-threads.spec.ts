/** Exercises native Nextcloud-host dialogs and save/reopen with a mocked document API. */
import { expect, test } from '@playwright/test';

const id = 'c20260910143000a3f9c1';
const malformed = '<!--\n@thread broken\n@status invalid\nkeep this exactly\n-->\n';
const initial = `Anchor [💬](#md-thread-${id})\n\n<!--\n@thread ${id}\n@status open\n\n[Original author | stamp]\nOriginal body\n-->\n\n${malformed}`;

for (const update of [true, false]) {
  test(`embedded thread with ${update ? 'write' : 'read-only'} access`, async ({ page }) => {
    let content = initial;
    let version = 1;
    await page.addInitScript(() => {
      const setUser = () => {
        const root = document.getElementById('gonq-root');
        if (root) {
          root.dataset.userId = 'ann';
          root.dataset.displayName = 'Invalid | label';
        }
      };
      new MutationObserver(setUser).observe(document, { childList: true, subtree: true });
    });
    await page.route(/\/apps\/gonq\/api\/v1\/files\/42(?:\?|$)/, async (route) => {
      if (route.request().method() === 'PUT') {
        expect(update).toBe(true);
        const body = route.request().postDataJSON();
        expect(body).toMatchObject({ expectedVersion: `v${version}`, expectedUser: 'ann' });
        content = body.content;
        await route.fulfill({ json: { fileId: 42, version: `v${++version}` } });
      } else {
        await route.fulfill({ json: {
          fileId: 42, userId: 'ann', name: 'notes.md', path: '/notes.md', content,
          version: `v${version}`, permissions: { read: true, update },
        } });
      }
    });
    await page.goto('/?fileId=42');
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    const marker = page.locator('.cm-thread-marker');
    const thread = page.getByRole('dialog', { name: 'Comment thread' });
    await marker.click();
    await expect(thread.getByText('Original body')).toBeVisible();
    if (!update) {
      await expect(thread.getByRole('button', { name: 'Delete thread' })).toHaveCount(0);
      await expect(thread.getByRole('textbox')).toHaveCount(0);
      await button('Go to marker').click();
      await expect(thread).toBeHidden();
      await expect.poll(() => page.locator('.cm-content').evaluate((element) => {
        const content = element as HTMLElement & { cmTile: { view: { state: { selection: { main: { head: number } } } } } };
        return content.cmTile.view.state.selection.main.head;
      })).toBe(initial.indexOf('\n'));
      await expect(button('Add comment')).toBeDisabled();
      await expect(button('Save')).toBeDisabled();
      return;
    }

    await thread.getByRole('textbox', { name: 'Reply' }).fill('<img src=x onerror=alert(1)> -->');
    await button('Post reply').click();
    await expect(page.locator('.cm-content')).toBeFocused();
    await marker.click();
    await expect(thread.getByText('ann', { exact: true })).toBeVisible();
    await expect(thread.getByText('<img src=x onerror=alert(1)> -->', { exact: true })).toBeVisible();
    await expect(thread.locator('img')).toHaveCount(0);
    await button('Edit message 1').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Edit message' }).click();
    await thread.getByRole('textbox', { name: 'Edit comment' }).fill('Edited body');
    await button('Save message').click();
    await marker.click();
    await button('Resolve').click();
    await marker.click();
    await expect(thread.getByText('Status: Resolved')).toBeVisible();
    await button('Reopen').click();
    await marker.click();
    await thread.getByRole('button', { name: 'Delete thread' }).click();
    const confirmation = page.getByRole('alertdialog', { name: 'Delete thread?' });
    await expect(confirmation.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(confirmation).toBeHidden();
    await expect(thread.getByRole('button', { name: 'Delete thread' })).toBeFocused();
    await thread.getByRole('button', { name: 'Delete thread' }).click();
    await confirmation.getByRole('button', { name: 'Delete thread' }).click();
    await expect(marker).toHaveCount(0);
    await button('Undo').click();
    await expect(marker).toHaveCount(1);
    await button('Add comment').click();
    const add = page.getByRole('dialog', { name: 'Add comment' });
    await add.getByRole('textbox', { name: 'Comment' }).fill('New thread');
    await add.getByRole('button', { name: 'Add comment' }).click();
    await expect(marker).toHaveCount(2);
    await button('Save').click();
    await expect(page.getByText('Saved', { exact: true })).toBeVisible();
    expect(content).toContain(malformed);
    await page.reload();
    await page.locator(`.cm-thread-marker[data-thread-id="${id}"]`).click();
    await expect(thread.getByText('Original author')).toBeVisible();
    await expect(thread.getByText('Edited body')).toBeVisible();
    await expect(thread.getByText('Status: Open')).toBeVisible();
  });
}
