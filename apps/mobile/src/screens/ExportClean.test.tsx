/** Covers File > Export… > Clean in the mobile ⋯ menu through renderMobileApp on the fake SAF plugin: the submenu lists Clean, the system create-document picker receives the text without comment syntax, cancelling writes nothing, and the untitled tab keeps its text and name. */
import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

vi.hoisted(() => ((window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}));
import { fakeSafPlugin } from '@gonq/editor/testing/mockBindings';
import { docText, settleEditors, type as typeText } from '@gonq/editor/testing/editor';

const saf = fakeSafPlugin();
const invoke = vi.fn();
vi.mock('@tauri-apps/api/core', () => ({ invoke: (cmd: string, args?: Record<string, unknown>) => (cmd.startsWith('plugin:gonq-saf|') ? saf.invoke(cmd, args) : Promise.resolve(undefined)) }));
vi.mock('@gonq/editor/platform/bindings', async () =>
  (await import('@gonq/editor/testing/mockBindings')).bindingsMock((c, a) => invoke(c, a)),
);

import { openMenu } from '../testing/menu';
import { renderMobileApp, type User } from '../testing/renderMobileApp';

const DOC = 'content://com.android.externalstorage.documents/document/primary%3ADocuments%2Fclean.md';
const typed = 'Hello [💬](#md-thread-c1) world.';

beforeEach(() => {
  saf.calls.length = 0;
  saf.granted.clear();
  saf.nextPick = null;
  saf.nextDocument = null;
  invoke.mockReset().mockImplementation(async (cmd: string) => (cmd === 'github_status' ? { signed_in: false, login: null, storage: 'keychain' } : cmd.startsWith('recent_documents_') ? [] : undefined));
});

async function untitledWithComment() {
  const app = await renderMobileApp();
  await app.user.click(screen.getByRole('button', { name: 'New' }));
  await settleEditors(document.body);
  typeText(typed);
  return app;
}

async function exportClean(user: User) {
  await openMenu(user, 'File', 'Export…');
  await user.click(within(screen.getByRole('menu', { name: 'Export…' })).getByRole('menuitem', { name: 'Clean' }));
}

it('lists Clean under File > Export…, writes the cleaned copy and leaves the untitled tab as it was', async () => {
  const { user } = await untitledWithComment();
  saf.nextDocument = { uri: DOC, name: 'clean.md' };
  await exportClean(user);
  await waitFor(() => expect(saf.text(DOC, '')).toBe('Hello  world.'));
  expect(docText()).toBe(typed);
  expect(screen.getByRole('tab', { name: /Untitled\.md/ })).toBeInTheDocument();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('writes nothing when the picker is cancelled', async () => {
  const { user } = await untitledWithComment();
  await exportClean(user);
  await waitFor(() => expect(saf.calls.map(([c]) => c)).toContain('local_create_document'));
  expect(saf.calls.map(([c]) => c)).not.toContain('local_create');
  expect(docText()).toBe(typed);
  expect(screen.queryByRole('alert')).toBeNull();
});
