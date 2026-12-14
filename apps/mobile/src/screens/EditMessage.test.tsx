/** Covers per-message editing in the mobile Comments sheet through renderMobileApp: every message has its own Edit button (44px hit area), the current author's opens the editor at once, another author's asks in an alertdialog sheet (Cancel does nothing, confirm opens it), Save changes only that message in the file with no "edited" marker, and "Edit thread" is gone. */
import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

vi.hoisted(() => ((window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}));
const invoke = vi.fn();
vi.mock('@gonq/editor/platform/bindings', async () =>
  (await import('@gonq/editor/testing/mockBindings')).bindingsMock((c, a) => invoke(c, a)),
);
const disk = vi.hoisted(() => ({ text: '', saved: [] as string[] }));
vi.mock('@tauri-apps/plugin-fs', async (orig) => ({
  ...(await orig<object>()),
  readFile: vi.fn(async () => new TextEncoder().encode(disk.text)),
  writeTextFile: vi.fn(async (_p: string, t: string) => void disk.saved.push(t)),
}));

import { settleEditors } from '@gonq/editor/testing/editor';
import { openMenu } from '../testing/menu';
import { renderMobileApp, type User } from '../testing/renderMobileApp';

const A = 'c20260910143022a3f9c1';
const DOC = `Para one [💬](#md-thread-${A}) here.\n\n<!--\n@thread ${A}\n@status open\n\n[Tester | 2026-09-10T14:30:22+02:00]\nFirst?\n\n[bot | 2026-09-10T14:31:00+02:00]\nAnswer.\n\n[Tester | 2026-09-10T14:32:00+02:00]\nThanks.\n-->\n`;

beforeEach(() => {
  disk.saved = [];
  invoke.mockReset().mockImplementation((cmd: string) => {
    if (cmd === 'recent_documents_list') return Promise.resolve([{ path: '/d/a.md', opened_at: Date.now() }]);
    if (cmd === 'github_status') return Promise.resolve({ signed_in: false, login: null, storage: 'keychain' });
    if (cmd === 'path_exists') return Promise.resolve(true);
    if (cmd === 'get_author_name') return Promise.resolve('Tester');
    return Promise.resolve(undefined);
  });
});

async function setup() {
  disk.text = DOC;
  const app = await renderMobileApp();
  await app.user.click(await screen.findByRole('button', { name: /^a\.md/ }));
  await screen.findByRole('toolbar', { name: 'Editing' });
  await settleEditors(document.body);
  await app.user.click(screen.getByRole('button', { name: 'Comments' }));
  const sheet = await screen.findByRole('dialog', { name: 'Comments' });
  await app.user.click(await within(sheet).findByRole('button', { name: /First\?/ }));
  return app;
}
const inSheet = () => within(screen.getByRole('dialog', { name: 'Comments' }));
async function save(user: User) {
  await openMenu(user, 'File');
  await user.click(await screen.findByRole('menuitem', { name: /^Save(?! As)/ }));
  await waitFor(() => expect(disk.saved.length).toBeGreaterThan(0));
  return disk.saved[disk.saved.length - 1];
}

it('every message has an edit button; Edit thread is gone', async () => {
  await setup();
  for (const n of [1, 2, 3]) expect(inSheet().getByRole('button', { name: `Edit message ${n}` })).toBeInTheDocument();
  expect(inSheet().queryByRole('button', { name: 'Edit thread' })).toBeNull();
});

it("editing the current author's reply opens the editor without asking and changes only that reply", async () => {
  const { user } = await setup();
  await user.click(inSheet().getByRole('button', { name: 'Edit message 3' }));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  const box = screen.getByRole('textbox', { name: 'Edit comment' }) as HTMLTextAreaElement;
  expect(box.value).toBe('Thanks.');
  await user.clear(box);
  await user.type(box, 'Thanks a lot.');
  await user.click(inSheet().getByRole('button', { name: 'Save' }));
  const text = await save(user);
  expect(text).toBe(DOC.replace('Thanks.', 'Thanks a lot.'));
  expect(text).not.toMatch(/edited/i);
});

it("another author's message asks in an alertdialog: Cancel changes nothing, confirm opens the editor", async () => {
  const { user } = await setup();
  await user.click(inSheet().getByRole('button', { name: 'Edit message 2' }));
  const ask = screen.getByRole('alertdialog');
  expect(ask).toHaveTextContent('bot');
  await user.click(within(ask).getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(screen.queryByRole('textbox', { name: 'Edit comment' })).toBeNull();

  await user.click(inSheet().getByRole('button', { name: 'Edit message 2' }));
  await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Edit message' }));
  const box = screen.getByRole('textbox', { name: 'Edit comment' });
  await user.clear(box);
  await user.type(box, 'Fixed.');
  await user.click(inSheet().getByRole('button', { name: 'Save' }));
  expect(await save(user)).toBe(DOC.replace('Answer.', 'Fixed.'));
});
