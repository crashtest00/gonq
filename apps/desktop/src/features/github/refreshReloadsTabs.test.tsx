/** Navigator Refresh on a GitHub repository reloads the open tabs of the shown branch whose file changed on GitHub: clean reloads at once, dirty asks (decline keeps, accept reloads), unchanged tabs and other branches are left alone, a deleted file keeps its tab with a notice, an error changes nothing, and the next commit uses the fresh sha. */
import { cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { docText, settleEditors, type } from '@gonq/editor/testing/editor';
import { openGithub } from '@gonq/editor/platform/files';
import { githubPath } from '@gonq/editor/platform/github';
import { menu, renderApp, type User } from '../../testing/renderApp';

type Remote = { content: string; sha: string };
let remote: Record<string, Remote> = {};
let failReads: unknown = null;
const invoke = vi.fn(async (cmd: string, args?: Record<string, unknown>): Promise<unknown> => {
  if (cmd === 'recent_documents_list') return [{ path: githubPath({ owner: 'octo', repo: 'notes', branch: 'dev', path: 'a.md' }), opened_at: 1 }];
  if (cmd === 'recent_documents_add' || cmd === 'recent_documents_remove') return [];
  if (cmd === 'take_launch_paths') return [];
  if (cmd === 'github_status') return { signed_in: true, login: 'me', storage: 'keychain' };
  if (cmd === 'github_list_branches') return { default_branch: 'main', branches: ['main', 'dev'], next_page: null };
  if (cmd === 'github_list_folder') return { entries: Object.keys(remote).map((name) => ({ name, path: name, kind: 'file' })), truncated: false };
  if (cmd === 'github_read_file') {
    if (failReads !== null) throw failReads;
    const r = remote[args!.path as string];
    if (r === undefined) throw { kind: 'path_not_found', message: 'gone' };
    return { path: args!.path, name: args!.path, content: r.content, sha: r.sha, commit_sha: 'c' };
  }
  if (cmd === 'github_commit_file') return { status: 'committed', sha: 'new', commit_sha: 'c2' };
  return undefined;
});
vi.mock('@gonq/editor/platform/bindings', async () => (await import('@gonq/editor/testing/mockBindings')).bindingsMock((...a: [string, Record<string, unknown>?]) => invoke(...a)));
vi.mock('@gonq/editor/platform/lifecycle', () => ({ guardClose: () => () => {} }));
vi.mock('@gonq/editor/platform/openPaths', () => ({ takePendingOpenPaths: async () => [], listenOpenPaths: () => () => {} }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(), save: vi.fn() }));

beforeEach(() => {
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  remote = { 'a.md': { content: '# A\n', sha: 'a1' }, 'b.md': { content: '# B\n', sha: 'b1' } };
  failReads = null;
  invoke.mockClear();
});
afterEach(() => {
  cleanup();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

/** Opens a.md (from the recents row) and then b.md (from the tree); b.md is the shown tab. */
async function openBoth(): Promise<User> {
  const { user } = renderApp({ files: { openPath: openGithub } });
  await user.click(screen.getByTitle('Folder navigator'));
  await user.click(await screen.findByRole('button', { name: /^a\.md/ }));
  await waitFor(() => expect(docText()).toBe('# A\n'));
  await user.click(await screen.findByRole('button', { name: /^b\.md/ }));
  await waitFor(() => expect(docText()).toBe('# B\n'));
  await settleEditors(document.body);
  return user;
}

const refresh = async (user: User) => {
  await user.click(screen.getByRole('button', { name: 'Refresh' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled());
};
const tab = (name: RegExp) => screen.getByRole('tab', { name });
const commits = () => invoke.mock.calls.filter((c) => c[0] === 'github_commit_file');

it('a changed clean tab shows the new content after Refresh without a prompt; an unchanged tab is not touched', async () => {
  const user = await openBoth();
  remote['b.md'] = { content: '# B\n\nnew on GitHub\n', sha: 'b2' };
  await refresh(user);
  await waitFor(() => expect(docText()).toBe('# B\n\nnew on GitHub\n'));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(tab(/b\.md/).textContent).not.toMatch(/•|unsaved/i);
  await user.click(tab(/a\.md/));
  await waitFor(() => expect(docText()).toBe('# A\n'));
});

it('a changed clean tab that is not shown is reloaded too', async () => {
  const user = await openBoth();
  remote['a.md'] = { content: '# A\n\nelsewhere\n', sha: 'a2' };
  await refresh(user);
  await user.click(tab(/a\.md/));
  await waitFor(() => expect(docText()).toBe('# A\n\nelsewhere\n'));
});

it('a changed dirty tab asks: Cancel keeps the edits, Discard and reload shows the new content', async () => {
  const user = await openBoth();
  type('X');
  remote['b.md'] = { content: '# B\n\nnew\n', sha: 'b2' };
  await user.click(screen.getByRole('button', { name: 'Refresh' }));
  await user.click(await screen.findByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled());
  expect(docText()).toContain('X');
  expect(screen.getByLabelText('unsaved changes')).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Refresh' }));
  await user.click(await screen.findByRole('button', { name: 'Discard and reload' }));
  await waitFor(() => expect(docText()).toBe('# B\n\nnew\n'));
  expect(screen.queryByLabelText('unsaved changes')).toBeNull();
});

it('an unchanged dirty tab is left dirty and never asked about', async () => {
  const user = await openBoth();
  type('X');
  await refresh(user);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(docText()).toContain('X');
  expect(screen.getByLabelText('unsaved changes')).toBeInTheDocument();
});

it('a file deleted on the branch keeps its tab and text and says so', async () => {
  const user = await openBoth();
  delete remote['b.md'];
  await refresh(user);
  expect(await screen.findByText(/b\.md no longer exists on branch dev/)).toBeInTheDocument();
  expect(docText()).toBe('# B\n');
  expect(screen.getAllByRole('tab')).toHaveLength(2);
});

it('an error while checking shows it and leaves every tab as it was', async () => {
  const user = await openBoth();
  remote['b.md'] = { content: '# B\n\nnew\n', sha: 'b2' };
  remote['a.md'] = { content: '# A\n\nnew\n', sha: 'a2' };
  failReads = { kind: 'network', message: 'offline' };
  await refresh(user);
  expect(await screen.findByRole('alert')).toHaveTextContent(/offline/);
  expect(docText()).toBe('# B\n');
  failReads = null;
  await user.click(tab(/a\.md/));
  await waitFor(() => expect(docText()).toBe('# A\n'));
});

it('committing a reloaded tab sends the fresh sha, so no conflict is reported', async () => {
  const user = await openBoth();
  remote['b.md'] = { content: '# B\n\nnew\n', sha: 'b2' };
  await refresh(user);
  await waitFor(() => expect(docText()).toBe('# B\n\nnew\n'));
  type('!');
  await user.keyboard('{Control>}s{/Control}');
  await screen.findByRole('dialog');
  await user.keyboard('{Enter}');
  await waitFor(() => expect(commits()).toHaveLength(1));
  expect(commits()[0][1]).toMatchObject({ path: 'b.md', sha: 'b2' });
});
