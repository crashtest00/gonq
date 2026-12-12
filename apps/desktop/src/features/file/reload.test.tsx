/** Covers File > Reload and the toolbar Reload button through renderApp: clean reload, dirty reload (confirm / cancel), undo, caret kept, metadata refresh before the next save, identical text, errors and no-source. */
import { cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { caretAt, docText, editorView, select, settleEditors, shownText, type } from '@gonq/editor/testing/editor';
import type { OpenedDocument } from '@gonq/editor/platform/files';
import { menu, renderApp, testDoc } from '../../testing/renderApp';

vi.mock('@gonq/editor/platform/lifecycle', () => ({ guardClose: () => () => {} }));
vi.mock('@gonq/editor/platform/openPaths', () => ({ takePendingOpenPaths: async () => [], listenOpenPaths: () => () => {} }));
beforeEach(() => vi.stubGlobal('confirm', vi.fn()));
afterEach(cleanup);

const withStat = (text: string, mtime: number): OpenedDocument => ({ ...testDoc(text, 'local:///a.md'), local: { size: text.length, modified: mtime } as never });

async function setup(first: OpenedDocument, next: OpenedDocument | Error) {
  const openPath = vi.fn(async () => {
    if (next instanceof Error) throw next;
    return next;
  });
  const app = renderApp({ docs: first, files: { openPath } });
  await menu(app.user, 'File', /^Open…/);
  await screen.findByTestId('editor');
  await waitFor(() => expect(shownText()).toContain(first.text.split('\n')[0].replace(/^# /, '')));
  return { ...app, openPath };
}

it('shows the on-disk text and leaves the tab clean', async () => {
  const { user, openPath } = await setup(testDoc('# One\n'), testDoc('# Two\n'));
  await menu(user, 'File', 'Reload');
  await waitFor(() => expect(docText()).toBe('# Two\n'));
  expect(openPath).toHaveBeenCalledWith('/d/a.md');
  expect(screen.getByRole('tab', { name: /a\.md/ }).textContent).not.toMatch(/•|unsaved/i);
  await settleEditors(document.body);
});

it('the toolbar Reload button runs the same command', async () => {
  const { user } = await setup(testDoc('# One\n'), testDoc('# Two\n'));
  await user.click(screen.getByRole('button', { name: 'Reload' }));
  await waitFor(() => expect(docText()).toBe('# Two\n'));
});

it('asks first when dirty: Cancel keeps the edits, confirming shows the disk text and Undo restores the edits', async () => {
  const { user, openPath } = await setup(testDoc('# One\n'), testDoc('# Two\n'));
  select(editorView().state.doc.length);
  type('more');
  await menu(user, 'File', 'Reload');
  const dialog = await screen.findByRole('dialog');
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(dialog).not.toBeInTheDocument();
  expect(openPath).not.toHaveBeenCalled();
  expect(docText()).toBe('# One\nmore');

  await menu(user, 'File', 'Reload');
  await user.click(await screen.findByRole('button', { name: 'Discard and reload' }));
  await waitFor(() => expect(docText()).toBe('# Two\n'));
  await user.click(screen.getByRole('button', { name: 'Undo' }));
  expect(docText()).toBe('# One\nmore');
});

it('keeps the caret where the surrounding text is unchanged', async () => {
  const { user } = await setup(testDoc('first\n\nsecond\n\nthird\n'), testDoc('first\n\nsecond\n\nthird changed\n'));
  caretAt('second', 3);
  const before = editorView().state.selection.main.head;
  await menu(user, 'File', 'Reload');
  await waitFor(() => expect(docText()).toContain('third changed'));
  expect(editorView().state.selection.main.head).toBe(before);
});

it('identical text changes nothing and adds no undo entry', async () => {
  const { user } = await setup(testDoc('# Same\n'), testDoc('# Same\n'));
  await menu(user, 'File', 'Reload');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled());
  expect(docText()).toBe('# Same\n');
});

it('a failed read shows the error and keeps the text', async () => {
  const { user } = await setup(testDoc('# One\n'), new Error('file is gone'));
  select(editorView().state.doc.length);
  type('x');
  await menu(user, 'File', 'Reload');
  await user.click(await screen.findByRole('button', { name: 'Discard and reload' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('file is gone');
  expect(docText()).toBe('# One\nx');
});

it('an untitled tab reports that it has no source, and the command stays available', async () => {
  const { user } = renderApp();
  await menu(user, 'File', /^New/);
  await menu(user, 'File', 'Reload');
  expect(await screen.findByRole('alert')).toHaveTextContent(/no file to reload/);
});

it('the next save sends the stat that was just read, not the stale one', async () => {
  const { user, saveDocument } = await setup(withStat('# One\n', 1), withStat('# Two\n', 2));
  await menu(user, 'File', 'Reload');
  await waitFor(() => expect(docText()).toBe('# Two\n'));
  select(editorView().state.doc.length);
  type('x');
  await menu(user, 'File', /^Save(?! As)/);
  await waitFor(() => expect(saveDocument).toHaveBeenCalled());
  expect((saveDocument.mock.calls[0][0] as { local?: { modified: number } }).local?.modified).toBe(2);
});
