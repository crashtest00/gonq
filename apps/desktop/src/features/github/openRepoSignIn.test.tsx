/** GitHub > Open Repo… while signed out: the sign-in dialog opens (once), success continues to the repository picker, cancel opens nothing else. */
import { screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

vi.hoisted(() => ((window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}));
const invoke = vi.fn();
vi.mock('@gonq/editor/platform/bindings', async () => (await import('@gonq/editor/testing/mockBindings')).bindingsMock((c, a) => invoke(c, a)));
vi.mock('@gonq/editor/platform/lifecycle', () => ({ guardClose: () => () => {} }));
vi.mock('@gonq/editor/platform/openPaths', () => ({ takePendingOpenPaths: async () => [], listenOpenPaths: () => () => {} }));
vi.mock('@gonq/editor/platform/external', () => ({ openExternal: vi.fn(), opensExternallyNatively: () => true, REPO_URL: '' }));

import { renderApp, menu } from '../../testing/renderApp';

const start = { user_code: 'ABCD-1234', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 5 };
let signedIn = false;
beforeEach(() => {
  signedIn = false;
  localStorage.clear();
  invoke.mockReset().mockImplementation((cmd: string) => {
    switch (cmd) {
      case 'github_status':
        return Promise.resolve({ signed_in: signedIn, login: signedIn ? 'octo' : null, storage: 'keychain' });
      case 'github_start':
        return Promise.resolve(start);
      case 'github_poll':
        signedIn = true;
        return Promise.resolve({ signed_in: true, login: 'octo', storage: 'keychain' });
      case 'github_list_repos':
        return Promise.resolve({ repos: [{ owner: 'octo', name: 'notes', full_name: 'octo/notes', private: false, default_branch: 'main', can_push: true, pushed_at: null }], next_page: null });
      case 'recent_documents_list':
      case 'take_launch_paths':
        return Promise.resolve([]);
      default:
        return Promise.resolve(undefined);
    }
  });
});

it('opens the sign-in dialog (no Settings), and once approved opens the repository picker', async () => {
  const { user } = renderApp();
  await menu(user, 'GitHub', 'Open Repo…');
  const dialog = await screen.findByRole('dialog', { name: 'Sign in to GitHub' });
  expect(screen.queryByRole('dialog', { name: 'Settings' })).toBeNull();
  await user.click(await within(dialog).findByRole('button', { name: 'Start' }));
  await user.click(await within(dialog).findByRole('button', { name: 'Done' }));
  expect(await screen.findByRole('button', { name: /octo\/notes/ })).toBeInTheDocument();
  expect(screen.queryByRole('dialog', { name: 'Sign in to GitHub' })).toBeNull();
});

it('cancelling the sign-in opens nothing else', async () => {
  const { user } = renderApp();
  await menu(user, 'GitHub', 'Open Repo…');
  const dialog = await screen.findByRole('dialog', { name: 'Sign in to GitHub' });
  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(invoke.mock.calls.some((c) => c[0] === 'github_list_repos')).toBe(false);
});

it('Open Repo again while the sign-in dialog is open does not stack a second dialog', async () => {
  const { user } = renderApp();
  await menu(user, 'GitHub', 'Open Repo…');
  await screen.findByRole('dialog', { name: 'Sign in to GitHub' });
  await menu(user, 'GitHub', 'Open Repo…');
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  const dialog = screen.getByRole('dialog', { name: 'Sign in to GitHub' });
  await user.click(await within(dialog).findByRole('button', { name: 'Start' }));
  await user.click(await within(dialog).findByRole('button', { name: 'Done' }));
  expect(await screen.findByRole('button', { name: /octo\/notes/ })).toBeInTheDocument();
});
