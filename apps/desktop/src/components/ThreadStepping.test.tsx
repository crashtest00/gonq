/** Covers the comments sidebar's Previous/Next thread buttons through renderApp: marker order with wrap-around, skipping resolved threads, start from no shown thread, disabled-but-visible with no open thread, one thread staying put. */
import { screen, waitFor } from '@testing-library/react';
import { expect, test } from 'vitest';
import { openDocument, renderApp, testDoc } from '../testing/renderApp';

const id = (c: string) => `c20260910143022${c.repeat(6)}`;
const [A, B, C] = [id('a'), id('b'), id('c')];
const blk = (i: string, status: string, body: string) => `<!--\n@thread ${i}\n@status ${status}\n\n[User | 2026-09-10T14:30:22+02:00]\n${body}\n-->`;
const mk = (i: string, glyph = '💬') => `[${glyph}](#md-thread-${i})`;
// Created A, B, C; markers in text order B, A, C.
const doc = (resolved: string[] = []) =>
  `One ${mk(B, resolved.includes(B) ? '✅' : '💬')}\n\nTwo ${mk(A, resolved.includes(A) ? '✅' : '💬')}\n\nThree ${mk(C, resolved.includes(C) ? '✅' : '💬')}\n\n` +
  [[A, 'body-a'], [B, 'body-b'], [C, 'body-c']].map(([i, b]) => blk(i, resolved.includes(i) ? 'resolved' : 'open', b)).join('\n\n') + '\n';

async function start(text: string) {
  const app = renderApp({ docs: testDoc(text) });
  await openDocument(app.user);
  await app.user.click(screen.getByRole('button', { name: 'Comments' }));
  return app.user;
}
const prev = () => screen.getByRole('button', { name: 'Previous thread' });
const next = () => screen.getByRole('button', { name: 'Next thread' });
const shown = (body: string) => waitFor(() => expect(screen.getByText(body)).toBeInTheDocument());

// Jenkins measured 5.83–5.92 s under CPU contention while rendering the app and stepping through six thread changes.
test('Next shows B, A, C, B; Previous steps back and wraps', async () => {
  const user = await start(doc());
  for (const b of ['body-b', 'body-a', 'body-c', 'body-b']) {
    await user.click(next());
    await shown(b);
  }
  await user.click(prev());
  await shown('body-c');
  await user.click(prev());
  await shown('body-a');
}, 30_000);

test('with no thread shown, Previous opens the last open thread; Next the first', async () => {
  const user = await start(doc());
  await user.click(prev());
  await shown('body-c');
  await user.click(screen.getByRole('button', { name: 'Close thread' }));
  await user.click(next());
  await shown('body-b');
});

test('resolved threads are skipped', async () => {
  const user = await start(doc([A]));
  await user.click(next());
  await shown('body-b');
  await user.click(next());
  await shown('body-c');
  await user.click(prev());
  await shown('body-b');
});

test('no open threads: buttons are visible but disabled', async () => {
  await start(doc([A, B, C]));
  expect(prev()).toBeDisabled();
  expect(next()).toBeDisabled();
});

test('one open thread: both buttons stay on it', async () => {
  const user = await start(`Only ${mk(A)}\n\n${blk(A, 'open', 'body-a')}\n`);
  await user.click(next());
  await shown('body-a');
  await user.click(next());
  await shown('body-a');
  await user.click(prev());
  await shown('body-a');
});
