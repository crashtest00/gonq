/** Covers the mobile Comments sheet's Previous/Next thread buttons through renderMobileApp: marker order with wrap-around, skipping resolved threads, start from the list, disabled-but-visible with no open thread, one thread staying put, 44px hit area. */
import { screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

vi.hoisted(() => ((window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}));
const invoke = vi.fn();
vi.mock('@gonq/editor/platform/bindings', async () =>
  (await import('@gonq/editor/testing/mockBindings')).bindingsMock((c, a) => invoke(c, a)),
);
const disk = vi.hoisted(() => ({ text: '' }));
vi.mock('@tauri-apps/plugin-fs', async (orig) => ({
  ...(await orig<object>()),
  readFile: vi.fn(async () => new TextEncoder().encode(disk.text)),
  writeTextFile: vi.fn(),
}));

import { settleEditors } from '@gonq/editor/testing/editor';
import { renderMobileApp } from '../testing/renderMobileApp';

const id = (c: string) => `c20260910143022${c.repeat(6)}`;
const [A, B, C] = [id('a'), id('b'), id('c')];
const blk = (i: string, status: string, body: string) => `<!--\n@thread ${i}\n@status ${status}\n\n[User | 2026-09-10T14:30:22+02:00]\n${body}\n-->`;
const mk = (i: string, glyph = '💬') => `[${glyph}](#md-thread-${i})`;
const doc = (resolved: string[] = []) =>
  `One ${mk(B, resolved.includes(B) ? '✅' : '💬')}\n\nTwo ${mk(A, resolved.includes(A) ? '✅' : '💬')}\n\nThree ${mk(C, resolved.includes(C) ? '✅' : '💬')}\n\n` +
  [[A, 'body-a'], [B, 'body-b'], [C, 'body-c']].map(([i, b]) => blk(i, resolved.includes(i) ? 'resolved' : 'open', b)).join('\n\n') + '\n';

beforeEach(() => {
  invoke.mockReset().mockImplementation((cmd: string) => {
    if (cmd === 'recent_documents_list') return Promise.resolve([{ path: '/d/a.md', opened_at: Date.now() }]);
    if (cmd === 'github_status') return Promise.resolve({ signed_in: false, login: null, storage: 'keychain' });
    if (cmd === 'path_exists') return Promise.resolve(true);
    return Promise.resolve(undefined);
  });
});

async function start(text: string) {
  disk.text = text;
  const app = await renderMobileApp();
  await app.user.click(await screen.findByRole('button', { name: /^a\.md/ }));
  await screen.findByRole('toolbar', { name: 'Editing' });
  await settleEditors(document.body);
  await app.user.click(screen.getByRole('button', { name: 'Comments' }));
  await screen.findByRole('dialog', { name: 'Comments' });
  return app.user;
}
const sheet = () => within(screen.getByRole('dialog', { name: 'Comments' }));
const prev = () => sheet().getByRole('button', { name: 'Previous thread' });
const next = () => sheet().getByRole('button', { name: 'Next thread' });
const shown = async (body: string) => expect(await sheet().findByText(body)).toBeInTheDocument();

it('Next shows B, A, C, B from the list; Previous steps back and wraps', async () => {
  const user = await start(doc());
  for (const b of ['body-b', 'body-a', 'body-c', 'body-b']) {
    await user.click(next());
    await shown(b);
  }
  await user.click(prev());
  await shown('body-c');
  await user.click(prev());
  await shown('body-a');
});

it('from the list, Previous opens the last open thread; resolved threads are skipped', async () => {
  const user = await start(doc([C]));
  await user.click(prev());
  await shown('body-a');
  await user.click(next());
  await shown('body-b');
});

it('no open threads: buttons visible but disabled; one open thread: both stay on it', async () => {
  await start(doc([A, B, C]));
  expect(prev()).toBeDisabled();
  expect(next()).toBeDisabled();
});

it('one open thread stays put and the buttons are .m-tap', async () => {
  const user = await start(`Only ${mk(A)}\n\n${blk(A, 'open', 'body-a')}\n`);
  expect(next()).toHaveClass('m-tap');
  await user.click(next());
  await shown('body-a');
  await user.click(prev());
  await shown('body-a');
});
