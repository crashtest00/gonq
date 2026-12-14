/** Covers controllers/threadEdits: the shared Reply, Resolve/Reopen and per-message edit give byte-identical documents to the library calls the desktop sidebar made before they were shared, on the same inputs (open, resolved, duplicate ids, missing marker, a ✅ on an open thread). */
import { appendToThread, setThreadStatus } from '../comment-threads';
import { listThreads } from '../model/threads';
import { editText, replyText, statusText } from './threadEdits';

const A = 'c20260910143022a3f9c1';
const blk = (id: string, status: string, body: string) => `<!--\n@thread ${id}\n@status ${status}\n\n[User | 2026-09-10T14:30:22+02:00]\n${body}\n-->`;
const DOCS: Record<string, string> = {
  open: `Para [💬](#md-thread-${A}) here.\n\n${blk(A, 'open', 'First?')}\n`,
  resolved: `Para [✅](#md-thread-${A}) here.\n\n${blk(A, 'resolved', 'First?')}\n`,
  duplicate: `One [💬](#md-thread-${A}) two [💬](#md-thread-${A}).\n\n${blk(A, 'open', 'First?')}\n\n${blk(A, 'open', 'Second?')}\n`,
  noMarker: `Para here.\n\n${blk(A, 'open', 'First?')}\n`,
  glyphMismatch: `Para [✅](#md-thread-${A}) here.\n\n${blk(A, 'open', 'First?')}\n`,
};

describe.each(Object.entries(DOCS))('%s', (_name, doc) => {
  const items = listThreads(doc);
  test.each(items.map((i) => i.key))('status of %s matches the desktop path, both ways', (key) => {
    const item = items.find((i) => i.key === key)!;
    const ref = { id: item.thread.id, ordinal: item.ordinal };
    const resolved = statusText(doc, item, 'resolved');
    expect(resolved).toBe(setThreadStatus(doc, ref, 'resolved'));
    expect(statusText(resolved, item, 'open')).toBe(setThreadStatus(setThreadStatus(doc, ref, 'resolved'), ref, 'open'));
  });
  test.each(items.map((i) => i.key))('reply to %s matches the desktop path', (key) => {
    const item = items.find((i) => i.key === key)!;
    const ref = { id: item.thread.id, ordinal: item.ordinal };
    expect(replyText(doc, item, 'User', '  Thanks \n')).toBe(appendToThread(doc, ref, 'User', 'Thanks'));
  });
});

test('Resolve then Reopen on a plain open thread returns the original bytes', () => {
  const item = listThreads(DOCS.open)[0];
  expect(statusText(statusText(DOCS.open, item, 'resolved'), item, 'open')).toBe(DOCS.open);
});

describe('editText with a message index', () => {
  const B = 'c20260910143022a3f9c2';
  const doc = `Para [💬](#md-thread-${B}) here.\n\n<!--\n@thread ${B}\n@status open\n\n[User | 2026-09-10T14:30:22+02:00]\nFirst?\n\n[bot | 2026-09-10T14:31:00+02:00]\nAnswer.\n-->\n`;
  const item = listThreads(doc)[0];

  test('replaces only the indexed message, keeping author, timestamp and the others', () => {
    expect(editText(doc, item, 1, '  Better. \n')).toBe(doc.replace('Answer.', 'Better.'));
    expect(editText(doc, item, 0, 'Why?')).toBe(doc.replace('First?', 'Why?'));
  });
  test('an index past the last message throws instead of corrupting the file', () => {
    expect(() => editText(doc, item, 2, 'x')).toThrow(/no message 2/);
  });
});
