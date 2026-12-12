/** Covers File > Reload on ssh://, local:// and content:// tabs: each re-reads through files.openPath with its own path, shows the new text on a clean tab, and the next save sends the refreshed remote version / local stat. */
import { cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { docText, editorView, select, settleEditors, type } from '@gonq/editor/testing/editor';
import type { OpenedDocument } from '@gonq/editor/platform/files';
import { menu, renderApp } from '../../testing/renderApp';

vi.mock('@gonq/editor/platform/lifecycle', () => ({ guardClose: () => () => {} }));
vi.mock('@gonq/editor/platform/openPaths', () => ({ takePendingOpenPaths: async () => [], listenOpenPaths: () => () => {} }));
beforeEach(() => vi.stubGlobal('confirm', vi.fn()));
afterEach(cleanup);

async function reloadAndSave(first: OpenedDocument, next: OpenedDocument) {
  const openPath = vi.fn(async () => next);
  const app = renderApp({ docs: first, files: { openPath } });
  await menu(app.user, 'File', /^Open…/);
  await screen.findByTestId('editor');
  await settleEditors(document.body);
  await waitFor(() => expect(docText()).toBe(first.text));
  await menu(app.user, 'File', 'Reload');
  await waitFor(() => expect(docText()).toBe(next.text));
  expect(openPath).toHaveBeenCalledWith(first.path);
  expect(screen.getByRole('tab', { name: new RegExp(first.name.replace('.', '\\.')) }).textContent).not.toMatch(/•|unsaved/i);
  select(editorView().state.doc.length);
  type('x');
  await menu(app.user, 'File', /^Save(?! As)/);
  await waitFor(() => expect(app.saveDocument).toHaveBeenCalled());
  return app.saveDocument.mock.calls[0][0] as unknown as { path: string; text: string; remote?: unknown; local?: unknown };
}

it('ssh:// tab: new text, clean, and the save carries the refreshed remote version', async () => {
  const path = 'ssh://host/home/me/a.md';
  const saved = await reloadAndSave(
    { name: 'a.md', path, text: '# One\n', remote: { mtime: 1, size: 6 } },
    { name: 'a.md', path, text: '# Two!\n', remote: { mtime: 2, size: 7 } },
  );
  expect(saved.path).toBe(path);
  expect(saved.remote).toEqual({ mtime: 2, size: 7 });
});

it('local:// tab: new text, clean, and the save carries the refreshed stat', async () => {
  const path = 'local:///storage/emulated/0/Notes/a.md';
  const saved = await reloadAndSave(
    { name: 'a.md', path, text: '# One\n', local: { size: 6, modified: 1 } },
    { name: 'a.md', path, text: '# Two!\n', local: { size: 7, modified: 2 } },
  );
  expect(saved.path).toBe(path);
  expect(saved.local).toEqual({ size: 7, modified: 2 });
});

it('content:// tab: new text, clean, and the save carries the refreshed stat', async () => {
  const path = 'content://com.android.providers/document/a.md';
  const saved = await reloadAndSave(
    { name: 'a.md', path, text: '# One\n', local: { size: 6, modified: null } },
    { name: 'a.md', path, text: '# Two!\n', local: { size: 7, modified: 5 } },
  );
  expect(saved.path).toBe(path);
  expect(saved.local).toEqual({ size: 7, modified: 5 });
});
