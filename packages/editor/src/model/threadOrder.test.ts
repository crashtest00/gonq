/** Covers openThreadsByMarker and stepThreadKey in model/threads: marker-position order, resolved/orphaned threads, wrap-around, no shown thread, same-line markers, edits between presses, resolved while shown. */
import { openThreadsByMarker, stepThreadKey } from './threads';

const id = (c: string) => `c20260910143022${c.repeat(6)}`;
const [A, B, C] = [id('a'), id('b'), id('c')];
const blk = (i: string, status = 'open') => `<!--\n@thread ${i}\n@status ${status}\n\n[User | 2026-09-10T14:30:22+02:00]\nHi\n-->`;
const mk = (i: string, glyph = '💬') => `[${glyph}](#md-thread-${i})`;
// Created A, B, C; markers in text order B, A, C.
const doc = (o: { glyph?: Record<string, string>; status?: Record<string, string>; body?: string } = {}) =>
  `One ${mk(B, o.glyph?.[B])}\n\nTwo ${mk(A, o.glyph?.[A])}\n\nThree ${mk(C, o.glyph?.[C])}\n\n${o.body ?? ''}` +
  [A, B, C].map((i) => blk(i, o.status?.[i] ?? 'open')).join('\n\n') + '\n';
const keys = (text: string) => openThreadsByMarker(text).map((t) => t.thread.id);
const k = (i: string) => `${i}#0`;

test('orders by marker position, not creation order', () => expect(keys(doc())).toEqual([B, A, C]));

test('Next walks B, A, C, B; Previous walks back and wraps', () => {
  const text = doc();
  let cur: string | null = null;
  const seen: string[] = [];
  for (let n = 0; n < 4; n++) seen.push((cur = stepThreadKey(text, cur, 'next'))!);
  expect(seen).toEqual([k(B), k(A), k(C), k(B)]);
  expect(stepThreadKey(text, k(B), 'previous')).toBe(k(C));
  expect(stepThreadKey(text, k(C), 'previous')).toBe(k(A));
});

test('no shown thread: Next is first, Previous last', () => {
  expect(stepThreadKey(doc(), null, 'next')).toBe(k(B));
  expect(stepThreadKey(doc(), null, 'previous')).toBe(k(C));
});

test('resolved threads are skipped', () => {
  const text = doc({ glyph: { [A]: '✅' }, status: { [A]: 'resolved' } });
  expect(keys(text)).toEqual([B, C]);
  expect(stepThreadKey(text, k(B), 'next')).toBe(k(C));
  expect(stepThreadKey(text, k(C), 'previous')).toBe(k(B));
});

test('no open threads gives null; one open thread stays on itself', () => {
  expect(stepThreadKey(doc({ glyph: { [A]: '✅', [B]: '✅', [C]: '✅' }, status: { [A]: 'resolved', [B]: 'resolved', [C]: 'resolved' } }), null, 'next')).toBeNull();
  const one = `Only ${mk(A)}\n\n${blk(A)}\n`;
  expect(stepThreadKey(one, k(A), 'next')).toBe(k(A));
  expect(stepThreadKey(one, k(A), 'previous')).toBe(k(A));
});

test('an orphaned block (no marker) is excluded without crashing', () => {
  const text = `Only ${mk(A)}\n\n${blk(A)}\n\n${blk(B)}\n`;
  expect(keys(text)).toEqual([A]);
  expect(stepThreadKey(text, k(B), 'next')).toBe(k(A));
});

test('markers on one line are ordered by offset', () => {
  const text = `x ${mk(C)} y ${mk(A)} z ${mk(B)}\n\n${blk(A)}\n\n${blk(B)}\n\n${blk(C)}\n`;
  expect(keys(text)).toEqual([C, A, B]);
});

test('order follows edits between presses', () => {
  const before = doc();
  expect(stepThreadKey(before, k(B), 'next')).toBe(k(A));
  const after = `Zero ${mk(C)}\n\n` + before.replace(`Three ${mk(C)}`, 'Three');
  expect(stepThreadKey(after, k(B), 'next')).toBe(k(A));
  expect(stepThreadKey(after, null, 'next')).toBe(k(C));
});

test('a thread resolved while shown steps from its marker position', () => {
  const text = doc({ glyph: { [A]: '✅' }, status: { [A]: 'resolved' } });
  expect(stepThreadKey(text, k(A), 'next')).toBe(k(C));
  expect(stepThreadKey(text, k(A), 'previous')).toBe(k(B));
  const last = doc({ glyph: { [C]: '✅' }, status: { [C]: 'resolved' } });
  expect(stepThreadKey(last, k(C), 'next')).toBe(k(B));
  expect(stepThreadKey(last, k(C), 'previous')).toBe(k(A));
  expect(stepThreadKey(text, 'gone#0', 'next')).toBe(k(B));
  expect(stepThreadKey(text, 'gone#0', 'previous')).toBe(k(C));
});
