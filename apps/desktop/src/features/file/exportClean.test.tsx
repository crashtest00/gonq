/** Covers File > Export… > Clean through renderApp: the menu entry, the exported text, an untitled tab, cancelling, a taken path and the active tab left unchanged. */
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { docText } from '@gonq/editor/testing/editor';
import { AGENT_GUIDANCE, formatCommentMarker, serializeCommentThread } from '@gonq/editor/comment-threads';
import { PathTakenError } from '@gonq/editor/platform/files';
import { menu, openDocument, renderApp, testDoc, type User } from '../../testing/renderApp';

vi.mock('@gonq/editor/platform/lifecycle', () => ({ guardClose: () => () => {} }));
vi.mock('@gonq/editor/platform/openPaths', () => ({ takePendingOpenPaths: async () => [], listenOpenPaths: () => () => {} }));
afterEach(cleanup);

const thread = serializeCommentThread({ id: 'c1', status: 'open', messages: [{ author: 'User', timestamp: '2026-01-01T00:00:00+00:00', body: 'Note' }] });
const marker = formatCommentMarker('c1');
const commented = `# Title\n\nA paragraph${marker} here.\n\n- item ${marker}\n\n| a | b |\n| - | - |\n| x${marker} | y |\n\n${AGENT_GUIDANCE}\n\n${thread}\n`;
const clean = '# Title\n\nA paragraph here.\n\n- item \n\n| a | b |\n| - | - |\n| x | y |\n';

const exportClean = async (user: User) => {
  await user.click(screen.getByRole('menuitem', { name: 'File' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Export…' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Clean' }));
};

it('lists Clean under File > Export…', async () => {
  const { user } = renderApp({ docs: testDoc(commented) });
  await openDocument(user);
  await user.click(screen.getByRole('menuitem', { name: 'File' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Export…' }));
  expect(within(screen.getByRole('menu', { name: 'Export…' })).getByRole('menuitem', { name: 'Clean' })).toBeInTheDocument();
});

it('opens Save As with the cleaned text and leaves the tab untouched', async () => {
  const { user, saveDocumentAs, saveDocument } = renderApp({ docs: testDoc(commented) });
  await openDocument(user);
  await exportClean(user);
  expect(saveDocumentAs).toHaveBeenCalledTimes(1);
  expect((saveDocumentAs.mock.calls as unknown[][])[0][0]).toEqual({ name: 'a.md', text: clean });
  expect(saveDocument).not.toHaveBeenCalled();
  expect(docText()).toBe(commented);
  const tab = screen.getByRole('tab', { name: /a\.md/ });
  expect(tab.textContent).not.toMatch(/•|unsaved|copy/i);
  expect(screen.queryByRole('tab', { name: /copy\.md/ })).toBeNull();
});

it('works on an untitled tab', async () => {
  const { user, saveDocumentAs } = renderApp();
  await menu(user, 'File', /^New/);
  await screen.findByTestId('editor');
  await exportClean(user);
  expect(saveDocumentAs).toHaveBeenCalledWith({ name: 'Untitled.md', text: '' }, expect.any(Function));
});

it('writes nothing when Save As is cancelled', async () => {
  const saveDocumentAs = vi.fn(async () => null);
  const { user, saveDocument } = renderApp({ docs: testDoc(commented), files: { saveDocumentAs } });
  await openDocument(user);
  await exportClean(user);
  expect(saveDocumentAs).toHaveBeenCalledTimes(1);
  expect(saveDocument).not.toHaveBeenCalled();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(docText()).toBe(commented);
});

it('shows a failure in the error banner and refuses a file another tab holds', async () => {
  const saveDocumentAs = vi.fn(async (_doc: unknown, taken?: (p: string) => boolean) => {
    if (taken?.('/d/a.md')) throw new PathTakenError('/d/a.md');
    throw new Error('disk full');
  });
  const { user } = renderApp({ docs: testDoc(commented), files: { saveDocumentAs } });
  await openDocument(user);
  await exportClean(user);
  expect(await screen.findByText(/already open/i)).toBeInTheDocument();
});
