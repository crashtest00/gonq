/** Open Recent of a content:// file (Android picker): no existence check or folder grant is tried, and a file whose access was lost shows an error naming it and opens no tab. */
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

vi.hoisted(() => ((window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}));
const invoke = vi.fn();
vi.mock('@gonq/editor/platform/bindings', async () => (await import('@gonq/editor/testing/mockBindings')).bindingsMock((c, a) => invoke(c, a)));
vi.mock('@gonq/editor/platform/lifecycle', () => ({ guardClose: () => () => {} }));
vi.mock('@gonq/editor/platform/openPaths', () => ({ takePendingOpenPaths: async () => [], listenOpenPaths: () => () => {} }));

import { renderApp } from '../../testing/renderApp';

const URI = 'content://com.android.providers.downloads.documents/document/primary%3ADocuments%2Fnotes.md';

beforeEach(() => {
  localStorage.clear();
  invoke.mockReset().mockImplementation((cmd: string) => {
    if (cmd === 'recent_documents_list') return Promise.resolve([{ path: URI, opened_at: Date.now() }]);
    if (cmd === 'take_launch_paths') return Promise.resolve([]);
    return Promise.resolve(undefined);
  });
});

it('shows the lost-access error naming the file and opens no tab', async () => {
  const openPath = vi.fn(async () => {
    throw new Error('notes.md could not be opened: access to it was lost, or it was moved or deleted.');
  });
  const { user } = renderApp({ files: { openPath } });
  await user.click(screen.getByRole('menuitem', { name: 'File' }));
  const trigger = await screen.findByRole('menuitem', { name: 'Open Recent' });
  await waitFor(() => expect(trigger).not.toHaveAttribute('aria-disabled', 'true'));
  await user.click(trigger);
  fireEvent.click(await screen.findByRole('menuitem', { name: 'notes.md' }));
  expect(await screen.findByText(/notes\.md could not be opened: access to it was lost/)).toBeInTheDocument();
  expect(openPath).toHaveBeenCalledWith(URI);
  expect(invoke).not.toHaveBeenCalledWith('path_exists', expect.anything());
  expect(invoke).not.toHaveBeenCalledWith('allow_recent_document', expect.anything());
  expect(screen.queryByRole('tab')).toBeNull();
});
