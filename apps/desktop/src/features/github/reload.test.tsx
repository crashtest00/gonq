/** Covers File > Reload on github:// tabs (editable and read-only with an open PR): the branch tip's text replaces the tab, the tab is clean, and the next commit sends the freshly read blob sha. */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../App';
import { docText, editorView, settleEditors, type } from '@gonq/editor/testing/editor';
import { openGithub, type FileAccess } from '@gonq/editor/platform/files';
import { githubPath } from '@gonq/editor/platform/github';
import { clearSessionBranches } from '@gonq/editor/features/github/sessionBranches';
import { menu } from '../../testing/renderApp';

let read = { content: '# A\n', sha: 'blob1', commit_sha: 'tip1' };
let prOpen = false;
const invoke = vi.fn(async (cmd: string, args?: Record<string, unknown>): Promise<unknown> => {
  if (cmd === 'recent_documents_list' || cmd === 'recent_documents_add' || cmd === 'recent_documents_remove') {
    return [{ path: githubPath({ owner: 'octo', repo: 'notes', branch: 'gonq/fix', path: 'a.md' }), opened_at: 1 }];
  }
  if (cmd === 'take_launch_paths') return [];
  if (cmd === 'github_status') return { signed_in: true, login: 'me', storage: 'keychain' };
  if (cmd === 'github_list_branches') return { default_branch: 'main', branches: ['main'], next_page: null };
  if (cmd === 'github_list_folder') return { entries: [], truncated: false };
  if (cmd === 'github_read_file') return { path: 'a.md', name: 'a.md', ...read };
  if (cmd === 'github_open_pulls_for_branches') {
    return (args!.branches as string[]).map((branch) => ({ branch, pull: prOpen ? { number: 7, html_url: 'https://github.com/octo/notes/pull/7', draft: false, title: null } : null }));
  }
  if (cmd === 'github_commit_file') return { status: 'committed', sha: 'blob3', commit_sha: 'tip3' };
  return undefined;
});
vi.mock('@gonq/editor/platform/bindings', async () => (await import('@gonq/editor/testing/mockBindings')).bindingsMock((...a: [string, Record<string, unknown>?]) => invoke(...a)));
vi.mock('@gonq/editor/platform/lifecycle', () => ({ guardClose: () => () => {} }));
vi.mock('@gonq/editor/platform/openPaths', () => ({ takePendingOpenPaths: async () => [], listenOpenPaths: () => () => {} }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(), save: vi.fn() }));

const commits = () => invoke.mock.calls.filter((c) => c[0] === 'github_commit_file');

beforeEach(() => {
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  read = { content: '# A\n', sha: 'blob1', commit_sha: 'tip1' };
  invoke.mockClear();
  clearSessionBranches();
});
afterEach(() => {
  cleanup();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

async function openTab() {
  const files: FileAccess = { pickDocument: async () => null, saveDocument: vi.fn(), saveDocumentAs: async () => null, openPath: openGithub };
  const user = userEvent.setup();
  render(<App files={files} />);
  await user.click(screen.getByTitle('Folder navigator'));
  await user.click(await screen.findByRole('button', { name: /^a\.md/ }));
  await settleEditors(document.body);
  await waitFor(() => expect(docText()).toBe('# A\n'));
  return user;
}

describe('Reload on a github:// tab', () => {
  it('editable: shows the branch tip, is clean, and the next commit uses the new blob sha', async () => {
    const user = await openTab();
    read = { content: '# A\n\nfrom the tip\n', sha: 'blob2', commit_sha: 'tip2' };
    await menu(user, 'File', 'Reload');
    await waitFor(() => expect(docText()).toBe('# A\n\nfrom the tip\n'));
    expect(screen.getByRole('tab', { name: /a\.md/ }).textContent).not.toMatch(/•|unsaved/i);
    type('!');
    await user.keyboard('{Control>}s{/Control}');
    await screen.findByRole('dialog');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(commits()).toHaveLength(1));
    expect(commits()[0][1]).toMatchObject({ branch: 'gonq/fix', path: 'a.md', sha: 'blob2' });
  });

  it('read-only (open PR): the text still updates and the tab stays clean and read-only', async () => {
    prOpen = true;
    const user = await openTab();
    await screen.findByTestId('read-only-banner');
    read = { content: '# A\n\npushed to the PR\n', sha: 'blob2', commit_sha: 'tip2' };
    await menu(user, 'File', 'Reload');
    await waitFor(() => expect(docText()).toBe('# A\n\npushed to the PR\n'));
    expect(screen.getByRole('tab', { name: /a\.md/ }).textContent).not.toMatch(/•|unsaved/i);
    expect(editorView().state.readOnly).toBe(true);
    expect(screen.getByTestId('read-only-banner')).toBeInTheDocument();
    expect(commits()).toHaveLength(0);
  });
});
