/** Exercises embedded comment edits against the real shared editor, document Save and Nextcloud permissions. */
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { parseCommentMarkers, parseCommentThreads } from '@gonq/editor/comment-threads';
import { docText, editorView, selectText, settleEditors } from '@gonq/editor/testing/editor';
import App from './App';
import { createHost } from './host/boundary';
import { commentAuthor } from './host/identity';
import { commentBody } from './ThreadDialog';

const malformed = '<!--\n@thread broken\n@status nonsense\nkeep this\n-->\n';
const id = 'c20260910143000a3f9c1';
const label = '<img src=x onerror=alert(1)>';
const original = `Anchor [💬](#md-thread-${id})\n\n<!--\n@thread ${id}\n@status open\n\n[${label} | stamp]\nOriginal\n-->\n\n${malformed}`;

async function open(update = true) {
  const save = vi.fn(async () => ({ version: 'v2' }));
  const host = createHost({
    openedUser: 'ann',
    read: async () => ({
      fileId: '42', name: 'notes.md', path: '/notes.md', content: original, version: 'v1',
      permissions: { read: true, update },
    }),
    save,
  });
  const user = userEvent.setup();
  render(<App host={host} fileId="42" author="Ann Example" />);
  const root = await screen.findByTestId('editor');
  const marker = () => fireEvent.click(settleEditors(root).querySelector('.cm-thread-marker')!);
  const button = (name: string) => screen.getByRole('button', { name });
  return { user, save, marker, button };
}

it('preserves labels and malformed bytes through reply, edit, status, delete, undo and Save', async () => {
  const { user, save, marker, button } = await open();
  marker();
  expect(screen.getByText(label).tagName).toBe('STRONG');
  expect(screen.queryByRole('img')).toBeNull();
  fireEvent.change(screen.getByRole('textbox', { name: 'Reply' }), { target: { value: '<script>bad</script> -->' } });
  await user.click(button('Post reply'));
  expect(parseCommentThreads(docText())[0].messages[1]).toMatchObject({ author: 'Ann Example', body: '<script>bad</script> -->' });
  expect(editorView().state.selection.main.head).toBe(parseCommentMarkers(docText()).get(id)![0].to);
  marker();
  await user.click(button('Edit message 1'));
  await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Edit message' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Edit comment' }), { target: { value: 'Edited' } });
  await user.click(button('Save message'));
  expect(parseCommentThreads(docText())[0].messages[0]).toEqual({ author: label, timestamp: 'stamp', body: 'Edited' });
  marker();
  await user.click(button('Resolve'));
  marker();
  expect(screen.getByText('Status: Resolved')).toBeVisible();
  await user.click(button('Reopen'));
  const beforeDelete = docText();
  marker();
  await user.click(button('Delete thread'));
  const confirm = screen.getByRole('alertdialog');
  expect(within(confirm).getByRole('button', { name: 'Cancel' })).toHaveFocus();
  await user.click(within(confirm).getByRole('button', { name: 'Delete thread' }));
  expect(parseCommentThreads(docText())).toHaveLength(0);
  expect(editorView().state.selection.main.head).toBe(original.indexOf('[💬]'));
  await user.click(button('Undo'));
  expect(docText()).toBe(beforeDelete);
  expect(docText()).toContain(malformed);
  await user.click(button('Save'));
  expect(save.mock.calls[0]).toContain(beforeDelete);
});

it('anchors a new thread to selected text and undoes creation in one step', async () => {
  const { user, button } = await open();
  selectText('Anchor');
  await user.click(button('Add comment'));
  fireEvent.change(screen.getByRole('textbox', { name: 'Comment' }), { target: { value: 'New note' } });
  await user.click(within(screen.getByRole('dialog', { name: 'Add comment' })).getByRole('button', { name: 'Add comment' }));
  expect(parseCommentThreads(docText()).find((thread) => thread.anchor === 'Anchor')?.messages[0]).toMatchObject({ author: 'Ann Example', body: 'New note' });
  await user.click(button('Undo'));
  expect(docText()).toBe(original);
});

it('lets a reader inspect and navigate without exposing mutation controls', async () => {
  const { user, marker, button } = await open(false);
  expect(button('Add comment')).toBeDisabled();
  marker();
  expect(screen.getByText('Original')).toBeVisible();
  expect(screen.queryByRole('textbox', { name: 'Reply' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Delete thread' })).toBeNull();
  await user.click(button('Go to marker'));
  expect(editorView().state.selection.main.head).toBe(parseCommentMarkers(original).get(id)![0].to);
  expect(docText()).toBe(original);
});

it('falls back from unrepresentable labels and rejects a literal message header in a body', () => {
  expect(commentAuthor(' Ann Example ', 'ann')).toBe('Ann Example');
  expect(commentAuthor(label, 'ann')).toBe(label);
  for (const display of ['', 'A\nB', 'A | B', 'A]', 'A -->']) expect(commentAuthor(display, 'ann')).toBe('ann');
  expect(commentAuthor(undefined, 'bad|id')).toBe('Nextcloud user');
  expect(() => commentBody('Hello\n[Injected | now]\nMessage')).toThrow('reserved');
});
