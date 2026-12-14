/** Save on a plain desktop file whose disk copy changed or vanished: warns on disk with Cancel/Overwrite, Cancel keeps the tab dirty, Overwrite writes and a second Save is silent, a clean source saves without asking. */
import { cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { select, type, editorView } from '@gonq/editor/testing/editor';
import { RemoteConflictError } from '@gonq/editor/platform/remote';
import { menu, renderApp, testDoc } from '../../testing/renderApp';

vi.mock('@gonq/editor/platform/lifecycle', () => ({ guardClose: () => () => {} }));
vi.mock('@gonq/editor/platform/openPaths', () => ({ takePendingOpenPaths: async () => [], listenOpenPaths: () => () => {} }));
beforeEach(() => vi.stubGlobal('confirm', vi.fn()));
afterEach(cleanup);
vi.setConfig({ testTimeout: 30000 });

/** A saveDocument that, like platform/files.ts, throws a conflict until forced; `changed` false means the source is untouched. */
async function setup(changed: boolean, deleted = false) {
  const writes: string[] = [];
  const saveDocument = vi.fn(async (d: { name: string; path: string | null; text: string }, _t?: unknown, o?: { force?: boolean }) => {
    if (changed && !o?.force) throw new RemoteConflictError(d.name, deleted);
    writes.push(d.text);
    changed = false;
    return { name: d.name, path: d.path };
  });
  const app = renderApp({ docs: testDoc('# One\n'), files: { saveDocument } });
  await menu(app.user, 'File', /^Open…/);
  await screen.findByTestId('editor');
  select(editorView().state.doc.length);
  type('more');
  return { ...app, saveDocument, writes };
}

it('warns that the file changed on disk; Cancel writes nothing and keeps the tab dirty', async () => {
  const { user, writes } = await setup(true);
  await menu(user, 'File', /^Save(?!\s*As)/);
  expect(await screen.findByText('a.md changed on disk since you opened it.', undefined, { timeout: 5000 })).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(writes).toEqual([]);
  expect(screen.getByLabelText('unsaved changes')).toBeInTheDocument();
});

it('Overwrite writes, cleans the tab, and a second Save does not warn', async () => {
  const { user, writes, saveDocument } = await setup(true);
  await menu(user, 'File', /^Save(?!\s*As)/);
  await user.click(await screen.findByRole('button', { name: 'Overwrite' }));
  await waitFor(() => expect(screen.queryByLabelText('unsaved changes')).not.toBeInTheDocument());
  expect(writes).toEqual(['# One\nmore']);
  select(editorView().state.doc.length);
  type('!');
  await menu(user, 'File', /^Save(?!\s*As)/);
  await waitFor(() => expect(writes).toHaveLength(2));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(saveDocument.mock.calls[2][2]).toBeUndefined();
});

it('a deleted file warns that it was deleted; Overwrite recreates it', async () => {
  const { user, writes } = await setup(true, true);
  await menu(user, 'File', /^Save(?!\s*As)/);
  expect(await screen.findByText('a.md was deleted on disk since you opened it.', undefined, { timeout: 5000 })).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Overwrite' }));
  await waitFor(() => expect(writes).toEqual(['# One\nmore']));
});

it('an untouched file saves without a prompt', async () => {
  const { user, writes } = await setup(false);
  await menu(user, 'File', /^Save(?!\s*As)/);
  await waitFor(() => expect(writes).toEqual(['# One\nmore']));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
