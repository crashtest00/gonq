/** Covers the mobile GitHub sign-in screen through renderMobileApp with mocked bindings: every state, copy feedback, open failure, no auto-start, session-only vs keychain, ensureSignedIn reachability, web wording and the opener allow-list. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const invoke = vi.fn();
vi.mock('@gonq/editor/platform/bindings', async () =>
  (await import('@gonq/editor/testing/mockBindings')).bindingsMock((c, a) => invoke(c, a)),
);
const copyText = vi.fn();
const openExternal = vi.fn();
vi.mock('@gonq/editor/platform/clipboard', () => ({
  copyText: (t: string) => copyText(t),
}));
vi.mock('@gonq/editor/platform/external', () => ({
  openExternal: (u: string) => openExternal(u),
}));

import { ensureSignedIn } from '@gonq/editor/platform/github';
import { openMenu } from '../testing/menu';
import { renderMobileApp } from '../testing/renderMobileApp';

const begun = {
  user_code: 'WDJB-MJHT',
  verification_uri: 'https://github.com/login/device',
  expires_in: 900,
  interval: 5,
};
const out = { signed_in: false, login: null, storage: null };
let poll: { resolve: (v: unknown) => void; reject: (e: unknown) => void };
let status: unknown;

function native() {
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
}

beforeEach(() => {
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  status = out;
  copyText.mockReset().mockResolvedValue(undefined);
  openExternal.mockReset().mockResolvedValue(undefined);
  invoke.mockReset().mockImplementation((cmd: string) => {
    if (cmd === 'github_status') return Promise.resolve(status);
    if (cmd === 'github_start') return Promise.resolve(begun);
    if (cmd === 'github_poll') return new Promise((resolve, reject) => (poll = { resolve, reject }));
    if (cmd === 'github_sign_out') return Promise.resolve();
    return Promise.resolve({ pending: false, expires_at_ms: null });
  });
});

/** Open Repo… (ensureSignedIn) reads the status once and sees signed out; the sign-in screen's own read then sees `next`. */
async function signedInAfterFirstRead(next: unknown) {
  let reads = 0;
  const base = invoke.getMockImplementation()!;
  invoke.mockImplementation((cmd: string, ...rest: unknown[]) =>
    cmd === 'github_status' && ++reads > 1 ? Promise.resolve(next) : base(cmd, ...rest),
  );
}

async function toIdle() {
  native();
  const r = await renderMobileApp();
  await r.user.click(screen.getByRole('button', { name: 'Open Repo…' }));
  await screen.findByRole('button', { name: 'Start' });
  return r;
}

async function toCode() {
  const r = await toIdle();
  await r.user.click(screen.getByRole('button', { name: 'Start' }));
  await screen.findByLabelText('User code');
  return r;
}

it('idle: the desktop sentence, Cancel and Start, and no code is requested before Start', async () => {
  await toIdle();
  expect(screen.getByText('Gonq shows a code to type on github.com. Your password and token never pass through this window.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
  expect(invoke).not.toHaveBeenCalledWith('github_start', expect.anything());
  expect(invoke.mock.calls.map((c) => c[0])).not.toContain('github_start');
});

it('Cancel on idle goes back to the Documents home', async () => {
  const { user } = await toIdle();
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByRole('img', { name: 'Gonq' })).toBeInTheDocument();
});

it('starting: shows "Asking GitHub for a code…" with Cancel', async () => {
  invoke.mockImplementation((cmd: string) =>
    cmd === 'github_start' ? new Promise(() => {}) : Promise.resolve(cmd === 'github_status' ? out : undefined),
  );
  native();
  const { user } = await renderMobileApp();
  await user.click(screen.getByRole('button', { name: 'Open Repo…' }));
  await user.click(await screen.findByRole('button', { name: 'Start' }));
  expect(await screen.findByText('Asking GitHub for a code…')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
});

it('waiting: code, address text, copy code, open, link under Open, with Copied feedback', async () => {
  const { user } = await toCode();
  expect(screen.getByText('Enter this code on GitHub:')).toBeInTheDocument();
  expect(screen.getByLabelText('User code')).toHaveTextContent('WDJB-MJHT');
  expect(screen.getByText('https://github.com/login/device')).toBeInTheDocument();
  expect(screen.getByText('Waiting for approval on github.com…')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Copy code' }));
  expect(copyText).toHaveBeenCalledWith('WDJB-MJHT');
  expect(await screen.findByText('Copied')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Copy address' })).toBeNull();
  expect(openExternal).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Open github.com/login/device' }));
  expect(openExternal).toHaveBeenCalledTimes(1);
  expect(openExternal).toHaveBeenCalledWith('https://github.com/login/device');
  const names = screen.getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent);
  expect(names.indexOf('Copy code')).toBeLessThan(names.indexOf('Open github.com/login/device'));
  const open = screen.getByRole('button', { name: 'Open github.com/login/device' });
  const link = screen.getByRole('link', { name: 'https://github.com/login/device' });
  const hint = screen.getByText('or paste this link into your browser');
  expect(open.compareDocumentPosition(hint) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(hint.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it('shows Copy failed when the clipboard rejects', async () => {
  copyText.mockRejectedValue(new Error('no clipboard'));
  const { user } = await toCode();
  await user.click(screen.getByRole('button', { name: 'Copy code' }));
  expect(await screen.findByText('Copy failed')).toBeInTheDocument();
});

it('shows the open-failure alert when the browser cannot be opened', async () => {
  openExternal.mockRejectedValue(new Error('no browser'));
  const { user } = await toCode();
  await user.click(screen.getByRole('button', { name: 'Open github.com/login/device' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Could not open the browser (no browser). Open the link below yourself and type the code.',
  );
});

it('denied and expired offer Cancel and Try again; expired has no code box', async () => {
  for (const [kind, text] of [
    ['access_denied', 'Sign-in was denied on github.com.'],
    ['expired', 'The code expired before it was approved.'],
  ]) {
    const { user, unmount } = await toCode();
    await act(async () => poll.reject({ kind }));
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByLabelText('User code')).toBeNull();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByLabelText('User code');
    unmount();
  }
});

it('failed shows the error text with Cancel and Try again', async () => {
  const { user } = await toCode();
  await act(async () => poll.reject({ kind: 'network', message: 'offline' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/offline/);
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByLabelText('User code');
});

it('approved with keychain: title, login, Done, and no session-only notice', async () => {
  const { user } = await toCode();
  await act(async () => poll.resolve({ signed_in: true, login: 'octo', storage: 'keychain' }));
  expect(await screen.findByRole('heading', { name: 'Signed in to GitHub' })).toBeInTheDocument();
  expect(screen.getByText('Approved. Signed in as octo.')).toBeInTheDocument();
  expect(screen.queryByText(/session only/)).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Done' }));
  expect(screen.getByRole('img', { name: 'Gonq' })).toBeInTheDocument();
});

it('approved without a login says "You are signed in." and session_only adds the notice', async () => {
  await toCode();
  await act(async () => poll.resolve({ signed_in: true, login: null, storage: 'session_only' }));
  expect(await screen.findByText('Approved. You are signed in.')).toBeInTheDocument();
  expect(screen.getByText('No keychain is available, so this sign-in lasts for this session only.')).toBeInTheDocument();
});

it('already signed in shows @login only, no avatar or badge, and can sign out', async () => {
  status = out;
  native();
  const { user } = await renderMobileApp();
  await signedInAfterFirstRead({ signed_in: true, login: 'octo', storage: 'keychain' });
  await user.click(screen.getByRole('button', { name: 'Open Repo…' }));
  expect(await screen.findByText('@octo')).toBeInTheDocument();
  expect(screen.queryByRole('img')).toBeNull();
  expect(screen.queryByText(/session only/)).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Sign Out' }));
  expect(invoke).toHaveBeenCalledWith('github_sign_out', undefined);
  expect(await screen.findByRole('button', { name: 'Start' })).toBeInTheDocument();
});

it('already signed in with session_only shows the notice', async () => {
  status = out;
  native();
  const { user } = await renderMobileApp();
  await signedInAfterFirstRead({ signed_in: true, login: 'octo', storage: 'session_only' });
  await user.click(screen.getByRole('button', { name: 'Open Repo…' }));
  expect(await screen.findByText('@octo')).toBeInTheDocument();
  expect(screen.getByText(/session only/)).toBeInTheDocument();
});

it('ensureSignedIn opens the screen and resolves true after approval and Done', async () => {
  native();
  const { user } = await renderMobileApp();
  let result: boolean | undefined;
  await act(async () => {
    void ensureSignedIn().then((v) => (result = v));
  });
  await user.click(await screen.findByRole('button', { name: 'Start' }));
  await screen.findByLabelText('User code');
  status = { signed_in: true, login: 'octo', storage: 'keychain' };
  await act(async () => poll.resolve(status));
  expect(result).toBeUndefined();
  await user.click(await screen.findByRole('button', { name: 'Done' }));
  await waitFor(() => expect(result).toBe(true));
});

it('ensureSignedIn resolves false when the user cancels', async () => {
  native();
  const { user } = await renderMobileApp();
  let result: boolean | undefined;
  await act(async () => {
    void ensureSignedIn().then((v) => (result = v));
  });
  await user.click(await screen.findByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(result).toBe(false));
});

it('on mobile web, Start shows the "Gonq app" error in the shell banner and stays retryable', async () => {
  const { user } = await renderMobileApp();
  await openMenu(user, 'Edit');
  await user.click(await screen.findByRole('menuitem', { name: 'Settings…' }));
  await user.click(await screen.findByRole('button', { name: 'Sign In' }));
  await user.click(await screen.findByRole('button', { name: 'Start' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Signing in to GitHub needs the Gonq app'));
  expect(screen.getByRole('alert')).not.toHaveTextContent('desktop');
  expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
  expect(invoke).not.toHaveBeenCalled();
});

it('keeps the opener allow-list in mobile.json exactly as it is', () => {
  const cap = JSON.parse(readFileSync(join(process.cwd(), 'src-tauri/capabilities/mobile.json'), 'utf8'));
  const opener = cap.permissions.find((p: unknown) => typeof p === 'object' && (p as { identifier: string }).identifier === 'opener:allow-open-url');
  expect(opener.allow).toEqual([{ url: 'https://github.com/crashtest00/gonq' }, { url: 'https://github.com/login/device' }, { url: 'https://github.com/*/pull/*' }]);
});
