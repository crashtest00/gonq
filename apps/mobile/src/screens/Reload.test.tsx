/** Covers Reload on the mobile app through renderMobileApp: the accessory-bar button (44px) and File > Reload re-read the active file, a dirty tab asks first (Cancel keeps the edits, discarding shows the disk text), an untitled tab reports that it has no source. */
import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

vi.hoisted(() => ((window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}));
const invoke = vi.fn();
vi.mock('@gonq/editor/platform/bindings', async () => (await import('@gonq/editor/testing/mockBindings')).bindingsMock((c, a) => invoke(c, a)));
let disk = '# First';
vi.mock('@tauri-apps/plugin-fs', async (orig) => ({ ...(await orig<object>()), readFile: vi.fn(async () => new TextEncoder().encode(disk)) }));

import { settleEditors, docText, editorView, select, type } from '@gonq/editor/testing/editor';
import { openMenu } from '../testing/menu';
import { renderMobileApp } from '../testing/renderMobileApp';

beforeEach(() => {
  disk = '# First';
  localStorage.clear();
  invoke.mockReset().mockImplementation((cmd: string, args?: { path?: string }) => {
    if (cmd === 'github_status') return Promise.resolve({ signed_in: false, login: 'a', storage: 'keychain' });
    if (cmd === 'recent_documents_list') return Promise.resolve([{ path: '/d/a.md', opened_at: 1 }]);
    if (cmd === 'recent_documents_add') return Promise.resolve([{ path: args?.path, opened_at: 1 }]);
    if (cmd === 'path_exists') return Promise.resolve(true);
    return Promise.resolve(undefined);
  });
});

async function openFile() {
  const app = await renderMobileApp();
  await screen.findAllByRole('listitem');
  await openMenu(app.user, 'File', 'Open Recent');
  await app.user.click(within(screen.getByRole('menu', { name: 'Open Recent' })).getByRole('menuitem', { name: 'a.md' }));
  await screen.findByRole('toolbar', { name: 'Editing' });
  await settleEditors(document.body);
  await waitFor(() => expect(docText()).toBe('# First'));
  return app;
}

it('the Reload bar button is a 44px tap target and re-reads the file', async () => {
  const { user } = await openFile();
  const button = screen.getByRole('button', { name: 'Reload' });
  expect(button).toHaveClass('m-tap');
  disk = '# Second';
  await user.click(button);
  await waitFor(() => expect(docText()).toBe('# Second'));
});

it('a dirty tab asks first: Cancel keeps the edits, discarding shows the disk text', async () => {
  const { user } = await openFile();
  select(editorView().state.doc.length);
  type('!');
  disk = '# Second';
  await user.click(screen.getByRole('button', { name: 'Reload' }));
  await user.click(await screen.findByRole('button', { name: 'Cancel' }));
  expect(docText()).toBe('# First!');
  await user.click(screen.getByRole('button', { name: 'Reload' }));
  await user.click(await screen.findByRole('button', { name: 'Discard and reload' }));
  await waitFor(() => expect(docText()).toBe('# Second'));
});

it('File > Reload on an untitled tab reports that there is no file', async () => {
  const { user } = await renderMobileApp();
  await user.click(screen.getByRole('button', { name: 'New' }));
  await screen.findByRole('toolbar', { name: 'Editing' });
  await openMenu(user, 'File', 'Reload');
  expect(await screen.findByRole('alert')).toHaveTextContent(/no file to reload/);
});
