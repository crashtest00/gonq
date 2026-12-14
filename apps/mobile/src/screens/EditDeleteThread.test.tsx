/** Covers editing a thread's first message and deleting a thread (block and marker) in the mobile Comments sheet through renderMobileApp, porting EditDeleteThread: Edit message replaces only the edited message (here the first) (blank does nothing, Cancel discards, undo, the unsaved dot, an agent-authored first message, --> in the body), Delete thread asks first (Cancel and a scrim tap keep it, the dialog names the thread, confirm removes block and marker, deleting one of two threads leaves the other, a thread with no marker is deleted by block, undo restores it), library errors go to the banner, and the buttons have 44px hit areas. */
import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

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
const refuse = vi.hoisted(() => ({ on: false }));
vi.mock('@gonq/editor/comment-threads', async (importActual) => {
  const actual = await importActual<typeof import('@gonq/editor/comment-threads')>();
  const ambiguous = (id: string) => new Error(`Ambiguous thread reference ${JSON.stringify(id)}: 2 blocks carry that id.`);
  return {
    ...actual,
    editThreadMessage: (...args: Parameters<typeof actual.editThreadMessage>) => {
      if (refuse.on) throw ambiguous(args[1].id);
      return actual.editThreadMessage(...args);
    },
    deleteThread: (...args: Parameters<typeof actual.deleteThread>) => {
      if (refuse.on) throw ambiguous(args[1].id);
      return actual.deleteThread(...args);
    },
  };
});

import { parseCommentThreads } from '@gonq/editor/comment-threads';
import { settleEditors } from '@gonq/editor/testing/editor';
import { openMenu } from '../testing/menu';
import { renderMobileApp, type User } from '../testing/renderMobileApp';

afterEach(() => {
  refuse.on = false;
});

const A = 'c20260910143022a3f9c1';
const DOC = `Para one [💬](#md-thread-${A}) here.\n\n<!--\n@thread ${A}\n@status open\n\n[User | 2026-09-10T14:30:22+02:00]\nFirst?\n\n[bot | 2026-09-10T14:31:00+02:00]\nAnswer.\n-->\n`;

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

async function openDoc(text: string) {
  disk.text = text;
  const app = await renderMobileApp();
  await app.user.click(await screen.findByRole('button', { name: /^a\.md/ }));
  await screen.findByRole('toolbar', { name: 'Editing' });
  await settleEditors(document.body);
  return app;
}
const sheet = () => screen.getByRole('dialog', { name: 'Comments' });
const inSheet = () => within(sheet());
async function save(user: User) {
  await openMenu(user, 'File');
  await user.click(await screen.findByRole('menuitem', { name: /^Save(?! As)/ }));
  await waitFor(() => expect(disk.saved.length).toBeGreaterThan(0));
  return disk.saved[disk.saved.length - 1];
}
async function openList(user: User) {
  await user.click(screen.getByRole('button', { name: 'Comments' }));
  await screen.findByRole('dialog', { name: 'Comments' });
}

async function setup() {
  const env = await openDoc(DOC);
  await openList(env.user);
  await env.user.click(await inSheet().findByRole('button', { name: /First\?/ }));
  return env;
}
const editBox = () => screen.queryByRole('textbox', { name: 'Edit comment' }) as HTMLTextAreaElement | null;
async function editFirst(user: User, text: string) {
  await user.click(inSheet().getByRole('button', { name: 'Edit message 1' }));
  // The current author here is 'Tester', so editing a message by anyone else asks first.
  const ask = screen.queryByRole('alertdialog');
  if (ask) await user.click(within(ask).getByRole('button', { name: 'Edit message' }));
  const box = editBox()!;
  await user.clear(box);
  if (text !== '') await user.type(box, text);
}

it('Edit message: Save replaces only the first message, keeping author, timestamp, other messages and marker', async () => {
  const { user } = await setup();
  await editFirst(user, 'Reworded');
  expect(inSheet().getByRole('button', { name: 'Edit message 1' })).toBeDisabled();
  await user.click(inSheet().getByRole('button', { name: 'Save' }));
  expect(editBox()).toBeNull();
  expect(inSheet().getByText('Reworded')).toBeInTheDocument();
  const text = await save(user);
  expect(text).toBe(DOC.replace('First?', 'Reworded'));
  const [first, second] = parseCommentThreads(text)[0].messages;
  expect(first).toMatchObject({ author: 'User', body: 'Reworded' });
  expect(second.body).toBe('Answer.');
});

it('Save on blank input does nothing; Cancel discards', async () => {
  const { user } = await setup();
  await editFirst(user, '');
  await user.type(editBox()!, '   ');
  await user.click(inSheet().getByRole('button', { name: 'Save' }));
  expect(editBox()).not.toBeNull();
  await user.click(inSheet().getByRole('button', { name: 'Cancel' }));
  expect(editBox()).toBeNull();
  expect(await save(user)).toBe(DOC);
});

it('an edit is undone in one step', async () => {
  const { user } = await setup();
  await editFirst(user, 'Reworded');
  await user.click(inSheet().getByRole('button', { name: 'Save' }));
  await openMenu(user, 'Edit');
  await user.click(await screen.findByRole('menuitem', { name: 'Undo' }));
  expect(await save(user)).toBe(DOC);
});

it('Delete thread asks first, with the desktop wording; Cancel keeps the thread', async () => {
  const { user } = await setup();
  await user.click(inSheet().getByRole('button', { name: 'Delete thread' }));
  const ask = screen.getByRole('alertdialog');
  expect(within(ask).getByText('The whole thread, including its replies, is removed from the document.')).toBeInTheDocument();
  expect(within(ask).getByRole('button', { name: 'Cancel' })).toHaveFocus();
  await user.click(within(ask).getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(inSheet().getByText('Answer.')).toBeInTheDocument();
  expect(await save(user)).toBe(DOC);
});

it('confirmed Delete removes block and marker and returns to the list', async () => {
  const { user } = await setup();
  await user.click(inSheet().getByRole('button', { name: 'Delete thread' }));
  await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }));
  expect(await inSheet().findByText('No comments yet.')).toBeInTheDocument();
  expect(document.querySelector('.cm-content')!.textContent).not.toContain('💬');
  const text = await save(user);
  expect(parseCommentThreads(text)).toHaveLength(0);
  expect(text).not.toContain('md-thread');
  expect(text).not.toContain('<!--');
  expect(text).toContain('Para one');
});

it('a library refusal goes to the banner and leaves the thread and the document alone', async () => {
  const { user } = await setup();
  refuse.on = true;
  await user.click(inSheet().getByRole('button', { name: 'Delete thread' }));
  await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }));
  expect(await screen.findByText(/Ambiguous thread reference/)).toBeInTheDocument();
  expect(inSheet().getByText('Answer.')).toBeInTheDocument();
  await editFirst(user, 'x');
  await user.click(inSheet().getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(screen.getAllByText(/Ambiguous thread reference/).length).toBeGreaterThan(0));
  refuse.on = false;
  expect(await save(user)).toBe(DOC);
});

it('Edit, Delete and the edit box buttons have 44px hit areas', async () => {
  const { user } = await setup();
  for (const b of inSheet().getAllByRole('button')) expect(b).toHaveClass('m-tap');
  await user.click(inSheet().getByRole('button', { name: 'Edit message 1' }));
  for (const b of inSheet().getAllByRole('button')) expect(b).toHaveClass('m-tap');
});

const B = 'c20260910143022a3f9c2';
const blk = (id: string, body: string, author = 'User', stamp = '2026-09-10T14:30:22+02:00') =>
  `<!--\n@thread ${id}\n@status open\n\n[${author} | ${stamp}]\n${body}\n-->`;
const TWO = `One [💬](#md-thread-${A}) two [💬](#md-thread-${B}).\n\n${blk(A, 'First?')}\n\n${blk(B, 'Second?')}\n`;
async function undo(user: User) {
  await openMenu(user, 'Edit');
  await user.click(await screen.findByRole('menuitem', { name: 'Undo' }));
}
async function openThread(doc: string, name: RegExp) {
  const env = await openDoc(doc);
  await openList(env.user);
  await env.user.click(await inSheet().findByRole('button', { name }));
  return env;
}
const unsaved = () => screen.queryByTitle('Unsaved changes');

it('the unsaved dot appears after an edit; a blank save and viewing a thread leave it off', async () => {
  const { user } = await setup();
  expect(unsaved()).toBeNull();
  await editFirst(user, '');
  await user.type(editBox()!, '  ');
  await user.click(inSheet().getByRole('button', { name: 'Save' }));
  expect(unsaved()).toBeNull();
  await user.click(inSheet().getByRole('button', { name: 'Cancel' }));
  expect(unsaved()).toBeNull();
  expect(disk.saved).toHaveLength(0);
  await editFirst(user, 'Reworded');
  await user.click(inSheet().getByRole('button', { name: 'Save' }));
  expect(unsaved()).not.toBeNull();
});

it('an edit containing --> round-trips and leaves the reply alone', async () => {
  const { user } = await setup();
  await editFirst(user, 'a --> b');
  await user.click(inSheet().getByRole('button', { name: 'Save' }));
  const text = await save(user);
  const threads = parseCommentThreads(text);
  expect(threads).toHaveLength(1);
  expect(threads[0].messages[0].body).toBe('a --> b');
  expect(threads[0].messages[1].body).toBe('Answer.');
});

it('an agent-authored first message can be edited and keeps its author', async () => {
  const doc = `Para [💬](#md-thread-${A}) here.\n\n${blk(A, 'Agent says', 'architect-agent:75a079f6')}\n`;
  const { user } = await openThread(doc, /Agent says/);
  await editFirst(user, 'Agent revised');
  await user.click(inSheet().getByRole('button', { name: 'Save' }));
  const text = await save(user);
  expect(text).toBe(doc.replace('Agent says', 'Agent revised'));
  expect(parseCommentThreads(text)[0].messages[0].author).toBe('architect-agent:75a079f6');
});

it('the delete dialog names the thread; tapping the scrim (the mobile Escape, as there are no keydown handlers) cancels and changes nothing', async () => {
  const { user } = await openThread(TWO, /First\?/);
  await user.click(inSheet().getByRole('button', { name: 'Delete thread' }));
  const ask = await screen.findByRole('alertdialog');
  expect(ask.textContent).toContain('First?');
  await user.click(screen.getByTestId('choice-scrim'));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(unsaved()).toBeNull();
  expect(await save(user)).toBe(TWO);
});

it('deleting one of two threads leaves the other, the list shows only it, the tab is unsaved', async () => {
  const { user } = await openThread(TWO, /First\?/);
  await user.click(inSheet().getByRole('button', { name: 'Delete thread' }));
  await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(inSheet().queryByRole('button', { name: /First\?/ })).toBeNull());
  expect(inSheet().getByRole('button', { name: /Second\?/ })).toBeInTheDocument();
  expect(unsaved()).not.toBeNull();
  const text = await save(user);
  expect(parseCommentThreads(text).map((t) => t.id)).toEqual([B]);
  expect(text).not.toContain(`md-thread-${A}`);
  expect(text).toContain(blk(B, 'Second?'));
});

it('one Undo restores a deleted thread, block and marker, byte-exact', async () => {
  const { user } = await openThread(TWO, /First\?/);
  await user.click(inSheet().getByRole('button', { name: 'Delete thread' }));
  await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }));
  await undo(user);
  expect(await save(user)).toBe(TWO);
  expect(document.querySelector('.cm-content')!.textContent?.match(/💬/g)).toHaveLength(2);
});

it('a thread with no marker is deleted by block', async () => {
  const { user } = await openThread(`Para here.\n\n${blk(A, 'First?')}\n`, /First\?/);
  await user.click(inSheet().getByRole('button', { name: 'Delete thread' }));
  await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }));
  expect(await save(user)).toBe('Para here.\n');
});
