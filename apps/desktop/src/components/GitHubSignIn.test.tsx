/** The device-flow panel (code display, browser opening, approval, session-only note, cancel) and the sign-in dialog it lives in, reached from Settings > GitHub > Sign In and from ensureSignedIn. */
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from '../App';
import { GitHubSignInPanel } from './GitHubSignInPanel';
import { ensureSignedIn, signInStatus, type GitHubStatus } from '@gonq/editor/platform/github';

vi.mock('@gonq/editor/platform/lifecycle', () => ({ guardClose: () => () => {} }));
const invoke = vi.fn();
vi.mock('@gonq/editor/platform/bindings', async () => (await import('@gonq/editor/testing/mockBindings')).bindingsMock((...a: [string, Record<string, unknown>?]) => invoke(...a)));
const openUrl = vi.fn();
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: (...a: unknown[]) => openUrl(...a) }));

const out: GitHubStatus = { signed_in: false, login: null, storage: null };
const start = { user_code: 'ABCD-1234', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 5 };
const approved: GitHubStatus = { signed_in: true, login: 'octo', storage: 'keychain' };

type Handler = (args: unknown) => unknown;
let handlers: Record<string, Handler>;
const calls = (cmd: string) => invoke.mock.calls.filter((c) => c[0] === cmd).length;

/** A poll that stays open until the test settles it. */
function deferredPoll() {
  let resolve!: (v: unknown) => void;
  let reject!: (e: unknown) => void;
  const p = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  handlers.github_poll = () => p;
  return { resolve, reject };
}

beforeEach(() => {
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  invoke.mockReset();
  openUrl.mockReset();
  handlers = {
    github_start: () => start,
    github_poll: () => new Promise(() => {}),
    github_status: () => out,
    github_sign_out: () => undefined,
  };
  invoke.mockImplementation(async (cmd: string, args: unknown) => {
    const h = handlers[cmd];
    if (!h) throw new Error(`unmocked ${cmd}`);
    return h(args);
  });
});
afterEach(() => {
  cleanup();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

const renderDialog = (onClose = vi.fn()) => {
  render(<GitHubSignInPanel onClose={onClose} />);
  return { user: userEvent.setup(), onClose };
};

it('shows the code large and copyable, and the waiting status', async () => {
  const { user } = renderDialog();
  await user.click(screen.getByRole('button', { name: 'Start' }));
  expect(await screen.findByLabelText('User code')).toHaveTextContent('ABCD-1234');
  expect(screen.getByText('https://github.com/login/device')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Copy code' })).toBeInTheDocument();
  expect(screen.getByText(/Waiting for approval/)).toBeInTheDocument();
  const open = screen.getByRole('button', { name: /Open github.com\/login\/device/ });
  const hint = screen.getByText(/or paste this link into your browser/);
  const link = screen.getByRole('link', { name: 'https://github.com/login/device' });
  expect(open.compareDocumentPosition(hint) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(hint.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it('opens the verification page in the browser', async () => {
  const { user } = renderDialog();
  await user.click(screen.getByRole('button', { name: 'Start' }));
  await user.click(await screen.findByRole('button', { name: /Open github.com\/login\/device/ }));
  expect(openUrl).toHaveBeenCalledWith('https://github.com/login/device');
});

it('keeps the code and address visible when the browser cannot be opened', async () => {
  openUrl.mockRejectedValue(new Error('no browser'));
  const { user } = renderDialog();
  await user.click(screen.getByRole('button', { name: 'Start' }));
  await user.click(await screen.findByRole('button', { name: /Open github.com\/login\/device/ }));
  expect(await screen.findByRole('alert')).toHaveTextContent('no browser');
  expect(screen.getByLabelText('User code')).toHaveTextContent('ABCD-1234');
  expect(screen.getByText('https://github.com/login/device')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Copy address' })).toBeNull();
  expect(screen.getByRole('link', { name: 'https://github.com/login/device' })).toBeInTheDocument();
});

it('says approved with the login once the poll resolves', async () => {
  const poll = deferredPoll();
  const { user, onClose } = renderDialog();
  await user.click(screen.getByRole('button', { name: 'Start' }));
  await screen.findByLabelText('User code');
  await act(async () => poll.resolve(approved));
  expect(await screen.findByText(/Signed in as octo/)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Done' }));
  expect(onClose).toHaveBeenCalledWith(true);
  expect(calls('github_sign_out')).toBe(0);
});

it('notes that a session-only sign-in lasts for this session', async () => {
  const poll = deferredPoll();
  const { user } = renderDialog();
  await user.click(screen.getByRole('button', { name: 'Start' }));
  await screen.findByLabelText('User code');
  await act(async () => poll.resolve({ ...approved, storage: 'session_only' }));
  expect(await screen.findByText(/this session only/)).toBeInTheDocument();
});

it.each([
  [{ kind: 'access_denied' }, /denied/],
  [{ kind: 'expired' }, /expired/],
  [{ kind: 'network', message: 'timed out' }, /Could not reach GitHub/],
])('shows %j and offers another try', async (error, text) => {
  const poll = deferredPoll();
  const { user } = renderDialog();
  await user.click(screen.getByRole('button', { name: 'Start' }));
  await screen.findByLabelText('User code');
  await act(async () => poll.reject(error));
  expect(await screen.findByRole('alert')).toHaveTextContent(text);
  expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
});

it('Cancel stops the polling and closes; a late reply is ignored', async () => {
  const poll = deferredPoll();
  const { user, onClose } = renderDialog();
  await user.click(screen.getByRole('button', { name: 'Start' }));
  await screen.findByLabelText('User code');
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(calls('github_sign_out')).toBe(1);
  expect(onClose).toHaveBeenCalledWith(false);
  await act(async () => poll.reject({ kind: 'cancelled' }));
});

it('stops polling when closed mid-approval, and reopening gives a fresh code', async () => {
  const first = renderDialog();
  await first.user.click(screen.getByRole('button', { name: 'Start' }));
  await screen.findByLabelText('User code');
  cleanup();
  expect(calls('github_sign_out')).toBe(1);
  handlers.github_start = () => ({ ...start, user_code: 'WXYZ-9999' });
  const second = renderDialog();
  await second.user.click(screen.getByRole('button', { name: 'Start' }));
  expect(await screen.findByLabelText('User code')).toHaveTextContent('WXYZ-9999');
});

it('does not stop anything on unmount when nothing is being polled', () => {
  renderDialog();
  cleanup();
  expect(calls('github_sign_out')).toBe(0);
});

it('shows a failed start', async () => {
  handlers.github_start = () => {
    throw { kind: 'network', message: 'connection failed' };
  };
  const { user } = renderDialog();
  await user.click(screen.getByRole('button', { name: 'Start' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('connection failed');
});

const openSettings = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole('menuitem', { name: 'Edit' }));
  await user.click(await screen.findByRole('menuitem', { name: /Settings/ }));
  return screen.findByRole('dialog', { name: 'Settings' });
};

it('the File menu does not list the GitHub items (they are in the GitHub menu)', async () => {
  render(<App />);
  await userEvent.setup().click(screen.getByRole('menuitem', { name: 'File' }));
  await screen.findByRole('menuitem', { name: /^Save As/ });
  expect(screen.queryByRole('menuitem', { name: /Sign (in|out)|Open Repo|Open PR|Commit/ })).toBeNull();
});

it('Settings > Sign In runs the device flow in its own dialog and ends signed in with a Sign Out', async () => {
  let signedIn = false;
  handlers.github_status = () => (signedIn ? approved : out);
  handlers.github_poll = async () => {
    signedIn = true;
    return approved;
  };
  render(<App />);
  const user = userEvent.setup();
  const settings = await openSettings(user);
  expect(await within(settings).findByText('Not signed in.')).toBeInTheDocument();
  await user.click(within(settings).getByRole('button', { name: 'Sign In' }));
  const dialog = await screen.findByRole('dialog', { name: 'Sign in to GitHub' });
  expect(screen.queryByRole('dialog', { name: 'Settings' })).toBeNull();
  expect(within(dialog).queryByLabelText('Author name')).toBeNull();
  expect(within(dialog).queryByRole('button', { name: 'Save' })).toBeNull();
  await user.click(await within(dialog).findByRole('button', { name: 'Start' }));
  expect(await within(dialog).findByText(/Approved/)).toBeInTheDocument();
  await user.click(within(dialog).getByRole('button', { name: 'Done' }));
  expect(screen.queryByRole('dialog', { name: /GitHub/ })).toBeNull();
  const back = await screen.findByRole('dialog', { name: 'Settings' });
  expect(await within(back).findByText('Signed in as octo.')).toBeInTheDocument();
  signedIn = false;
  await user.click(within(back).getByRole('button', { name: 'Sign Out' }));
  expect(await within(back).findByText('Not signed in.')).toBeInTheDocument();
  expect(calls('github_sign_out')).toBe(1);
});

it('Settings shows the login and Sign Out deletes the token', async () => {
  handlers.github_status = () => approved;
  render(<App />);
  const user = userEvent.setup();
  const settings = await openSettings(user);
  expect(await within(settings).findByText('Signed in as octo.')).toBeInTheDocument();
  handlers.github_status = () => out;
  await user.click(within(settings).getByRole('button', { name: 'Sign Out' }));
  await waitFor(() => expect(calls('github_sign_out')).toBe(1));
  expect(await within(settings).findByText('Not signed in.')).toBeInTheDocument();
  expect(within(settings).getByRole('button', { name: 'Sign In' })).toBeEnabled();
  expect(within(settings).queryByRole('button', { name: 'Sign Out' })).toBeNull();
});

it('on the web Settings says it needs the desktop app and Sign In shows the error in the sign-in dialog', async () => {
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  render(<App />);
  const user = userEvent.setup();
  const settings = await openSettings(user);
  expect(await within(settings).findByText('GitHub sign-in needs the Gonq desktop app.')).toBeInTheDocument();
  await user.click(within(settings).getByRole('button', { name: 'Sign In' }));
  const dialog = await screen.findByRole('dialog', { name: 'Sign in to GitHub' });
  await user.click(await within(dialog).findByRole('button', { name: 'Start' }));
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('Signing in to GitHub needs the Gonq desktop app');
});

it('Settings > GitHub shows the status line and one enabled Sign In when signed out', async () => {
  render(<App />);
  const settings = await openSettings(userEvent.setup());
  expect(await within(settings).findByText('Not signed in.')).toBeInTheDocument();
  expect(within(settings).getAllByRole('button', { name: /^Sign (In|Out)$/ })).toHaveLength(1);
  expect(within(settings).getByRole('button', { name: 'Sign In' })).toBeEnabled();
});

it('Settings > GitHub shows the status line and one Sign Out when signed in', async () => {
  handlers.github_status = () => approved;
  render(<App />);
  const settings = await openSettings(userEvent.setup());
  expect(await within(settings).findByText('Signed in as octo.')).toBeInTheDocument();
  expect(within(settings).getAllByRole('button', { name: /^Sign (In|Out)$/ })).toHaveLength(1);
  expect(within(settings).getByRole('button', { name: 'Sign Out' })).toBeEnabled();
});

it('Settings shows signed out when the sign-in is revoked while it is open', async () => {
  handlers.github_status = () => approved;
  render(<App />);
  const settings = await openSettings(userEvent.setup());
  expect(await within(settings).findByText('Signed in as octo.')).toBeInTheDocument();
  handlers.github_status = () => out;
  await act(async () => {
    await signInStatus();
  });
  expect(await within(settings).findByText('Not signed in.')).toBeInTheDocument();
  expect(within(settings).getByRole('button', { name: 'Sign In' })).toBeEnabled();
});

it('closing the sign-in dialog while waiting stops polling for the code (the panel unmounts)', async () => {
  const poll = deferredPoll();
  render(<App />);
  const user = userEvent.setup();
  const settings = await openSettings(user);
  await user.click(await within(settings).findByRole('button', { name: 'Sign In' }));
  const dialog = await screen.findByRole('dialog', { name: 'Sign in to GitHub' });
  await user.click(await within(dialog).findByRole('button', { name: 'Start' }));
  await within(dialog).findByText('ABCD-1234');
  within(dialog).getByRole('button', { name: 'Cancel' }).focus();
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('dialog', { name: 'Sign in to GitHub' })).toBeNull();
  expect(await screen.findByRole('dialog', { name: 'Settings' })).toBeInTheDocument();
  await act(async () => poll.resolve(approved));
  expect(screen.queryByText(/Approved/)).toBeNull();
});

it('ensureSignedIn opens the sign-in dialog and returns once it closes; asking again while open does not stack a second', async () => {
  render(<App />);
  const user = userEvent.setup();
  let done: boolean | null = null;
  const pending = ensureSignedIn().then((v) => (done = v));
  const dialog = await screen.findByRole('dialog', { name: 'Sign in to GitHub' });
  expect(await within(dialog).findByRole('button', { name: 'Start' })).toBeInTheDocument();
  expect(done).toBeNull();
  let second: boolean | null = null;
  const again = ensureSignedIn().then((v) => (second = v));
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  await user.click(within(dialog).getAllByRole('button', { name: 'Cancel' })[0]);
  await Promise.all([pending, again]);
  expect(done).toBe(false);
  expect(second).toBe(false);
  expect(screen.queryByRole('dialog')).toBeNull();
});
