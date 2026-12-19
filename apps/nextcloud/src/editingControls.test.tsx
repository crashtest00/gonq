/** Verifies the Nextcloud editing surface against the shared editor without replacing its state or history. */
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { caretAt, docText, editorView, selectText, settleEditors } from '@gonq/editor/testing/editor';
import App from './App';
import { createHost } from './host/boundary';
import { loadDrafts, saveDraft } from './drafts';

const markdown = '# Notes\n\n~~old~~ and **strong**\n\n1. First\n\n- [ ] Task\n\n## Table\n\n| Head | Other |\n| --- | --- |\n| Cell | Value |\n';

async function open(update = true) {
  const save = vi.fn(async () => ({ version: 'v2' }));
  const host = createHost({
    openedUser: 'ann',
    read: async () => ({
      fileId: '42', name: 'notes.md', path: '/notes.md', content: markdown, version: 'v1',
      permissions: { read: true, update },
    }),
    save,
  });
  const user = userEvent.setup();
  render(<App host={host} fileId="42" filesUrl="/cloud/index.php/apps/files/" />);
  await screen.findByTestId('editor');
  return { user, save, editor: settleEditors(screen.getByTestId('editor')) };
}

it('applies shared formatting and preserves the text, outline and history across mode changes', async () => {
  const { user, editor, save } = await open();
  expect(screen.getByRole('link', { name: 'Back to Files' })).toHaveAttribute('href', '/cloud/index.php/apps/files/');
  expect(editor.querySelector('.cm-strike')).toHaveTextContent('old');
  expect(editor.querySelector('.cm-strong')).toHaveTextContent('strong');
  selectText('First');
  await user.click(screen.getByRole('button', { name: 'Italic' }));
  const edited = markdown.replace('First', '*First*');
  expect(docText()).toBe(edited);
  await user.click(screen.getByRole('switch', { name: 'Raw Markdown' }));
  expect(editor.querySelector('.cm-raw')).toBeInTheDocument();
  expect(editor.querySelector('.cm-strike')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Undo' }));
  expect(docText()).toBe(markdown);
  await user.click(screen.getByRole('button', { name: 'Redo' }));
  await user.click(screen.getByRole('switch', { name: 'Raw Markdown' }));
  expect(docText()).toBe(edited);
  await user.click(screen.getByRole('button', { name: 'Outline' }));
  await user.click(screen.getByRole('button', { name: 'Table' }));
  expect(editorView().state.selection.main.head).toBe(edited.indexOf('## Table'));
  expect(save).not.toHaveBeenCalled();
});

it('continues a list and opens CodeMirror search only from the editor', async () => {
  const { user } = await open();
  await user.click(screen.getByRole('button', { name: 'Outline' }));
  await user.keyboard('{Control>}f{/Control}');
  expect(screen.queryByRole('textbox', { name: 'Find' })).toBeNull();
  caretAt('First');
  editorView().focus();
  await user.keyboard('{Enter}');
  expect(docText()).toContain('1. First\n2. ');
  await user.keyboard('{Control>}f{/Control}');
  fireEvent.change(await screen.findByRole('textbox', { name: 'Find' }), { target: { value: 'Task' } });
  await user.click(screen.getByRole('button', { name: /^next$/ }));
  expect(editorView().state.sliceDoc(editorView().state.selection.main.from, editorView().state.selection.main.to)).toBe('Task');
});

it('commits a cell edit and preserves it through a table action, undo and a mode switch', async () => {
  const { user } = await open();
  const cell = screen.getByRole('cell', { name: 'Cell' });
  act(() => cell.focus());
  cell.textContent = 'Changed';
  await user.click(await screen.findByRole('button', { name: 'Insert row below' }));
  expect(docText()).toContain('| Changed | Value |\n|');
  const edited = docText();
  await user.click(screen.getByRole('switch', { name: 'Raw Markdown' }));
  expect(docText()).toBe(edited);
  await user.click(screen.getByRole('button', { name: 'Undo' }));
  expect(docText()).toBe(markdown);
  await user.click(screen.getByRole('button', { name: 'Redo' }));
  await user.click(screen.getByRole('switch', { name: 'Raw Markdown' }));
  expect(docText()).toBe(edited);
});

it('blocks formatting, table cells, task toggles and history on a read-only file', async () => {
  const draft = { fileId: '42', baseVersion: 'v1', text: 'Unpublished text', savedAt: Date.now() };
  saveDraft('ann', draft);
  const { user, editor, save } = await open(false);
  expect(screen.getByRole('button', { name: 'Restore draft' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Download my draft' })).toBeEnabled();
  expect(loadDrafts('ann', '42')).toEqual([draft]);
  expect(screen.getByRole('button', { name: 'Bold' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Insert table' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
  expect(screen.getByRole('cell', { name: 'Cell' })).not.toHaveAttribute('contenteditable', 'true');
  expect(screen.queryByRole('group', { name: 'Table actions' })).toBeNull();
  fireEvent.mouseDown(screen.getByRole('checkbox'));
  await user.click(screen.getByRole('switch', { name: 'Raw Markdown' }));
  fireEvent.keyDown(editor.querySelector('.cm-content')!, { key: 'b', ctrlKey: true });
  expect(docText()).toBe(markdown);
  expect(save).not.toHaveBeenCalled();
});
