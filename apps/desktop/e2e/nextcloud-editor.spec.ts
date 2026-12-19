/** Nextcloud host (apps/nextcloud, project `nextcloud`): the shared editor renders and edits a document like the desktop web build (headings, lists, tables, comment markers), Save sends the expected version, and a reload offers the unsaved draft back. The backend is mocked with page.route. */
import { expect, test, type Page } from '@playwright/test';

const DESKTOP = 'http://localhost:4173/';
const ID = 'c20260910143000a3f9c1';
const THREAD = `<!--\n@thread ${ID}\n@status open\n\n[User | 2026-09-10T14:30:22+02:00]\nA note\n-->`;
const DOC = `# Title\n\n## Sub\n\n- one\n- two\n\n1. first\n2. second\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\nText with [💬](#md-thread-${ID}) a comment.\n\n${THREAD}\n`;

const SELECTORS = ['.cm-heading-1', '.cm-heading-2', '.cm-bullet', '.cm-list-number', '.cm-list-box', '.cm-table', '.cm-table th', '.cm-thread-marker'];

async function mockBackend(page: Page, opts: { update?: boolean; saves?: unknown[] } = {}) {
  await page.addInitScript(() => {
    const setUser = () => document.getElementById('gonq-root')?.setAttribute('data-user-id', 'ann');
    document.addEventListener('DOMContentLoaded', setUser, { once: true });
    new MutationObserver(setUser).observe(document, { childList: true, subtree: true });
  });
  await page.route(/\/apps\/gonq\/api\/v1\/files\/42(?:\?|$)/, async (route) => {
    const req = route.request();
    if (req.method() === 'PUT') {
      opts.saves?.push(req.postDataJSON());
      return route.fulfill({ json: { fileId: 42, version: 'v2' } });
    }
    expect(new URL(req.url()).searchParams.get('expectedUser')).toBe('ann');
    return route.fulfill({
      json: { fileId: 42, userId: 'ann', name: 'notes.md', path: '/Notes/notes.md', content: DOC, version: 'v1', permissions: { read: true, update: opts.update ?? true } },
    });
  });
}

async function signature(page: Page) {
  return page.evaluate((sels) => sels.map((s) => [s, [...document.querySelectorAll(s)].map((e) => e.textContent)]), SELECTORS);
}

test('renders the document the same as the desktop web build', async ({ page, browser }) => {
  const desktop = await browser.newPage();
  await desktop.goto(DESKTOP);
  await desktop.getByRole('menuitem', { name: 'File' }).click();
  await desktop.getByRole('menuitem', { name: /^New/ }).click();
  await desktop.getByRole('switch', { name: /Raw Markdown/ }).click();
  await desktop.locator('.cm-content').click();
  await desktop.keyboard.insertText(DOC);
  await desktop.getByRole('switch', { name: /Raw Markdown/ }).click();
  await expect(desktop.locator('.cm-thread-marker')).toHaveCount(1);

  await mockBackend(page);
  await page.goto('/?fileId=42');
  await expect(page.locator('.cm-thread-marker')).toHaveCount(1);
  await page.keyboard.press('Control+End'); // the caret leaves the heading, as it is in the desktop page, so both show the rendered line
  await expect(page.locator('.cm-heading-1')).toHaveText('Title');
  // lists: two bullets and two numbers (the signature below also compares them with the desktop page)
  await expect(page.locator('.cm-bullet')).toHaveCount(2);
  await expect(page.locator('.cm-list-number')).toHaveCount(2);
  expect(await signature(page)).toEqual(await signature(desktop));
  await desktop.close();
});

test('Save is explicit and sends the expected version', async ({ page }) => {
  const saves: unknown[] = [];
  await mockBackend(page, { saves });
  await page.goto('/?fileId=42');
  await page.locator('.cm-content').click();
  await page.keyboard.press('Control+Home');
  await page.keyboard.type('Hello ');
  await expect(page.getByText('Unsaved changes')).toBeVisible();
  expect(saves).toHaveLength(0);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  expect(saves).toHaveLength(1);
  expect(saves[0]).toMatchObject({ expectedVersion: 'v1', expectedUser: 'ann' });
  expect((saves[0] as { content: string }).content.startsWith('Hello ')).toBe(true);
});

test('a reload offers the unsaved draft back', async ({ page }) => {
  await mockBackend(page);
  await page.goto('/?fileId=42');
  await page.locator('.cm-content').click();
  await page.keyboard.press('Control+Home');
  await page.keyboard.type('Draft ');
  await expect(page.getByRole('status').filter({ hasText: 'Unsaved changes' })).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept());
  await page.reload();
  await expect(page.getByRole('button', { name: 'Restore draft' })).toBeVisible();
  await page.getByRole('button', { name: 'Restore draft' }).click();
  await expect(page.locator('.cm-content')).toContainText('Draft');
});

test('read-only access keeps Save visible but disabled', async ({ page }) => {
  await mockBackend(page, { update: false });
  await page.goto('/?fileId=42');
  await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled();
  await expect(page.getByText(/Read-only/)).toBeVisible();
});

test('a second tab on the same file cannot save', async ({ page, context }) => {
  await mockBackend(page);
  await page.goto('/?fileId=42');
  await expect(page.locator('.cm-content')).toBeVisible();
  const second = await context.newPage();
  await mockBackend(second);
  await second.goto('/?fileId=42');
  await expect(second.getByText(/open for editing in another browser tab/)).toBeVisible();
  await expect(second.getByRole('button', { name: 'Save' })).toBeDisabled();
});
