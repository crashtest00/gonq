/** Runs opt-in Chromium acceptance against a disposable installation and emits sanitized stage results. */
const { execFileSync } = require('node:child_process');
const { chromium, expect: playwrightExpect } = require('@playwright/test');
const { randomUUID } = require('node:crypto');
const { basename } = require('node:path');
const { readFileSync } = require('node:fs');
const { createHash } = require('node:crypto');

const expect = playwrightExpect.configure({ timeout: 45000 });
const name = `gonq-acceptance-${randomUUID()}.md`;
const image = name.replace('.md', '.png');
const baseURL = process.env.GONQ_URL;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
let stage = 'configuration';

function nextStage(name) {
  console.log(`PASS ${stage}`);
  stage = name;
}

async function login(browser, user, password) {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  await page.goto('index.php/login', { waitUntil: 'domcontentloaded' });
  await page.locator('input[name=user]').fill(user);
  await page.locator('input[name=password]').fill(password);
  await page.locator('input[name=password]').press('Enter');
  await page.waitForURL(url => !url.pathname.includes('/login'), { timeout: 30000 });
  return context;
}

async function files(context) {
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  await page.goto('index.php/apps/files/', { waitUntil: 'domcontentloaded' });
  return page;
}

async function rowMenu(page, file = name) {
  const row = page.locator(`[data-cy-files-list-row-name="${file}"]`);
  await expect(row).toBeVisible();
  const close = page.getByRole('dialog').getByRole('button', { name: /close|skip/i }).first();
  if (await close.isVisible()) await close.click();
  await row.locator('[data-cy-files-list-row-actions] button[aria-haspopup]').last().click();
}

async function openGonq(page) {
  await rowMenu(page);
  const [editor] = await Promise.all([
    page.context().waitForEvent('page', { timeout: 45000 }),
    page.locator('[data-cy-files-list-row-action=gonq-open]').click(),
  ]);
  await expect(editor.locator('.cm-content')).toBeVisible();
  return editor;
}

async function write(page, value) {
  await page.locator('.cm-content').focus();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText(value);
}

function save(page, status = 200) {
  return Promise.all([
    page.waitForResponse(response => response.request().method() === 'PUT' &&
      new URL(response.url()).pathname.includes('/apps/gonq/api/')),
    page.getByRole('button', { name: 'Save', exact: true }).click(),
  ]).then(([response]) => expect(response.status()).toBe(status));
}

async function run() {
  const { GONQ_OWNER: owner, GONQ_READER: reader, GONQ_OWNER_PASS: ownerPass,
    GONQ_READER_PASS: readerPass, GONQ_ARCHIVE: archive, GONQ_SOURCE_SHA: sha,
    GONQ_PHP_VERSION: php } = process.env;
  if (!baseURL?.endsWith('/') || !owner || !reader || owner === reader || !ownerPass || !readerPass ||
      !archive || !/^[a-f0-9]{40}$/.test(sha ?? '') || php !== '8.3.30') throw Error();
  const browser = await chromium.launch();
  const dav = user => `remote.php/dav/files/${encodeURIComponent(user)}/`;
  try {
    nextStage('matrix and login');
    const ownerContext = await login(browser, owner, ownerPass);
    const status = await (await ownerContext.request.get('status.php')).json();
    expect(status.versionstring).toBe('35.0.4');
    expect(status.installed).toBe(true);
    console.log(`SHA ${sha}; archive ${basename(archive)} SHA256 ${digest(readFileSync(archive))}`);
    console.log(`Nextcloud 35.0.4; PHP ${php}; Playwright ${require('@playwright/test/package.json').version}; Chromium ${browser.version()}`);

    nextStage('Markdown creation');
    const token = await ownerContext.pages()[0].locator('head').getAttribute('data-requesttoken');
    const headers = { requesttoken: token, 'OCS-APIRequest': 'true' };
    const create = await ownerContext.request.post('ocs/v2.php/apps/files/api/v1/templates/create?format=json', {
      headers, form: { filePath: '/' + name, templatePath: '', templateType: 'user' },
    });
    expect(create.status()).toBe(200);
    expect((await create.json()).ocs.data.mime).toBe('text/markdown');

    nextStage('Files launch, save and reopen');
    const ownerFiles = await files(ownerContext);
    const page = await openGonq(ownerFiles);
    for (const [selector, attribute, file] of [
      ['script[src*="/gonq-editor.js"]', 'src', 'gonq-editor.js'],
      ['link[href*="/gonq-editor.css"]', 'href', 'gonq-editor.css'],
    ]) {
      const assetURL = new URL(await page.locator(selector).getAttribute(attribute), page.url());
      expect(assetURL.origin).toBe(new URL(baseURL).origin);
      const installed = await ownerContext.request.get(assetURL.href);
      expect(installed.ok()).toBe(true);
      const packaged = execFileSync('tar', ['-xOzf', archive, 'gonq/dist/assets/' + file],
        { maxBuffer: 10 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
      expect(digest(await installed.body())).toBe(digest(packaged));
    }
    await write(page, 'Saved fixture');
    await save(page);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('.cm-content')).toContainText('Saved fixture');
    const editorURL = page.url();

    nextStage('Text opens Markdown alongside Gonq');
    const text = await ownerContext.newPage();
    const fileId = editorURL.split('/').at(-1);
    await text.goto(`index.php/f/${fileId}`, { waitUntil: 'domcontentloaded' });
    await expect(text.locator('.tiptap, .ProseMirror').filter({ hasText: 'Saved fixture' }).first()).toBeVisible();
    await text.close();

    nextStage('account share setup');
    const share = await ownerContext.request.post('ocs/v2.php/apps/files_sharing/api/v1/shares?format=json', {
      headers, form: { path: '/' + name, shareType: '0', shareWith: reader, permissions: '1' },
    });
    const shared = (await share.json()).ocs.data;
    expect(Boolean(shared.id)).toBe(true);
    const readerContext = await login(browser, reader, readerPass);

    nextStage('read-only and writable account shares');
    const readerFiles = await files(readerContext);
    const reference = await openGonq(readerFiles);
    await expect(reference.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
    await expect(reference.locator('.cm-content')).toHaveAttribute('contenteditable', 'false');
    const update = await ownerContext.request.put(`ocs/v2.php/apps/files_sharing/api/v1/shares/${shared.id}?format=json`, {
      headers, form: { permissions: '3' },
    });
    expect(update.status()).toBe(200);
    await reference.reload({ waitUntil: 'domcontentloaded' });
    await write(reference, 'Shared edit');
    await expect(reference.getByRole('button', { name: 'Save', exact: true })).toBeEnabled();

    nextStage('two independent sessions conflict without losing edits');
    await write(page, 'Owner edit');
    await save(reference);
    await save(page, 409);
    await expect(page.locator('.cm-content')).toContainText('Owner edit');
    await expect(reference.locator('.cm-content')).toContainText('Shared edit');
    const actual = await ownerContext.request.get(dav(owner) + name);
    expect((await actual.text()).includes('Shared edit')).toBe(true);

    nextStage('stale draft restore and discard');
    await expect.poll(() => page.evaluate(() =>
      Object.values(localStorage).some(value => value.includes('Owner edit')))).toBe(true);
    page.on('dialog', dialog => dialog.accept());
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Restore draft' }).click();
    await expect(page.locator('.cm-content')).toContainText('Owner edit');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Discard draft' }).click();
    await expect(page.locator('.cm-content')).toContainText('Shared edit');
    await page.close();

    nextStage('embedded comment creation');
    await reference.locator('.cm-content').focus();
    await reference.keyboard.press('Control+End');
    await reference.getByRole('button', { name: 'Add comment' }).click();
    const comment = reference.getByRole('dialog', { name: 'Add comment' });
    await comment.getByRole('textbox').fill('Fixture comment');
    await comment.getByRole('button', { name: 'Add comment', exact: true }).click();
    await save(reference);
    nextStage('relative media and safe rendering');
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l2QAAAAASUVORK5CYII=', 'base64');
    expect((await ownerContext.request.put(dav(owner) + image, {
      data: png, headers: { 'Content-Type': 'image/png', requesttoken: token },
    })).status()).toBe(201);
    const verified = await ownerContext.newPage();
    await verified.goto(editorURL, { waitUntil: 'domcontentloaded' });
    await write(verified, `\n![Fixture image](${image})\n\n<script>window.fixtureExecuted=true</script>\n`);
    await save(verified);
    await verified.reload({ waitUntil: 'domcontentloaded' });
    await verified.locator('.cm-thread-marker').click();
    const thread = verified.getByRole('dialog', { name: 'Comment thread' });
    await expect(thread.getByText('Fixture comment')).toBeVisible();
    await thread.getByRole('textbox', { name: 'Reply' }).fill('Fixture reply');
    await thread.getByRole('button', { name: 'Post reply' }).click();
    await expect(verified.locator('.cm-content')).toBeFocused();
    await save(verified);
    await verified.locator('.cm-thread-marker').click();
    await expect(thread.getByText('Fixture reply')).toBeVisible();
    await thread.getByRole('button', { name: 'Close' }).click();
    await expect(verified.locator('.cm-thread-marker')).toBeFocused();
    const picture = verified.getByRole('img', { name: 'Fixture image' });
    await expect.poll(() => picture.evaluate(img => img.naturalWidth)).toBe(1);
    await expect(verified.locator('.cm-content script')).toHaveCount(0);
    expect(await verified.evaluate(() => Boolean(window.fixtureExecuted))).toBe(false);

    nextStage('live theme changes');
    const backgrounds = [];
    const background = () => verified.locator('#gonq-root').evaluate(root =>
      getComputedStyle(root).backgroundColor);
    for (const theme of ['light', 'dark']) {
      const changed = await ownerContext.request.put(
        `ocs/v2.php/apps/theming/api/v1/theme/${theme}/enable?format=json`, { headers },
      );
      expect((await changed.json()).ocs.meta.status).toBe('ok');
      await verified.reload({ waitUntil: 'domcontentloaded' });
      await expect(verified.locator('body')).toHaveAttribute('data-theme-' + theme, '');
      backgrounds.push(await background());
    }
    expect(backgrounds[0]).not.toBe(backgrounds[1]);

    nextStage('keyboard, narrow viewport and unsaved return');
    await verified.setViewportSize({ width: 375, height: 667 });
    const back = verified.getByRole('link', { name: 'Back to Files' });
    await back.focus();
    await verified.keyboard.press('Tab');
    await expect(verified.locator('#gonq-root :focus')).toBeVisible();
    expect(await verified.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await write(verified, 'Unsaved fixture');
    await back.press('Enter');
    await expect(verified.getByRole('dialog', { name: 'Unsaved changes' })).toBeVisible();
    await verified.keyboard.press('Escape');
    await expect(verified.locator('.cm-content')).toContainText('Unsaved fixture');
    await back.press('Enter');
    await verified.getByRole('button', { name: 'Discard and leave' }).click();
    await verified.waitForURL(url => url.origin === new URL(baseURL).origin && url.pathname.includes('/apps/files'));
    const persisted = await ownerContext.request.get(dav(owner) + name);
    expect(persisted.ok()).toBe(true);
    expect((await persisted.text()).includes('Unsaved fixture')).toBe(false);
    console.log('PASS all installed browser stages');
  } finally {
    await browser.close();
  }
}

run().catch(() => {
  console.error(`FAIL installed browser acceptance at ${stage}`);
  process.exitCode = 1;
});
