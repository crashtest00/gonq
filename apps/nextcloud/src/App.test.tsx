/** Covers the Nextcloud page: load, explicit Save with the expected version, read-only, draft recovery, conflict choices, permission/moved/identity errors and the other-tab guard. */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { docText, settleEditors, type as typeInEditor } from '@gonq/editor/testing/editor';
import App from './App';
import { ApiError, type Api, type RemoteFile } from './api';
import { loadDrafts, saveDraft } from './drafts';

vi.mock('./tabLock', () => ({ useFileLock: () => ({ held: !(globalThis as { __otherTab?: boolean }).__otherTab, retry: () => {} }) }));

const file = (over: Partial<RemoteFile> = {}): RemoteFile => ({
  fileId: '42', name: 'notes.md', path: '/Notes/notes.md', content: '# Title\n', version: 'v1', permissions: { read: true, update: true }, ...over,
});

function fakeApi(initial: RemoteFile = file()) {
  const api = { openedUser: 'ann', read: vi.fn(async () => initial), save: vi.fn(async (_c: string, _v: string) => ({ version: 'v2' })) };
  return api satisfies Api;
}

async function open(api: Api, userId = 'ann') {
  const user = userEvent.setup();
  render(<App api={api} userId={userId} fileId="42" />);
  await screen.findByTestId('editor');
  settleEditors();
  return user;
}

const saveBtn = () => screen.getByRole('button', { name: 'Save' });

describe('Nextcloud page', () => {
  it('loads the file into the shared editor', async () => {
    await open(fakeApi());
    expect(docText()).toBe('# Title\n');
    expect(screen.getByRole('heading', { name: 'notes.md' })).toBeInTheDocument();
    expect(saveBtn()).toBeDisabled(); // nothing to save yet
  });

  it('saves only on the Save button, sending the expected version, and clears the draft', async () => {
    const api = fakeApi();
    const user = await open(api);
    typeInEditor('more ');
    await waitFor(() => expect(saveBtn()).toBeEnabled());
    expect(api.save).not.toHaveBeenCalled();
    await waitFor(() => expect(loadDrafts('ann', '42')).toHaveLength(1));
    await user.click(saveBtn());
    await waitFor(() => expect(api.save).toHaveBeenCalledWith('more # Title\n', 'v1'));
    await screen.findByText('Saved');
    expect(loadDrafts('ann', '42')).toEqual([]);
  });

  it('shows read-only access with Save visible, disabled and explained', async () => {
    await open(fakeApi(file({ permissions: { read: true, update: false } })));
    expect(saveBtn()).toBeDisabled();
    expect(screen.getByText(/Read-only: you do not have permission/)).toBeInTheDocument();
  });

  it('offers a stored draft on load, and restores it', async () => {
    saveDraft('ann', { fileId: '42', baseVersion: 'v1', text: '# Draft\n', savedAt: Date.now() });
    const user = await open(fakeApi());
    expect(docText()).toBe('# Title\n');
    await user.click(screen.getByRole('button', { name: 'Restore draft' }));
    expect(docText()).toBe('# Draft\n');
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
  });

  it('discards a draft on request', async () => {
    saveDraft('ann', { fileId: '42', baseVersion: 'v1', text: '# Draft\n', savedAt: Date.now() });
    const user = await open(fakeApi());
    await user.click(screen.getByRole('button', { name: 'Discard draft' }));
    expect(loadDrafts('ann', '42')).toEqual([]);
    expect(screen.queryByText(/Unsaved edits from/)).not.toBeInTheDocument();
  });

  it('keeps the draft when a save fails', async () => {
    const api = fakeApi();
    api.save.mockRejectedValueOnce(new ApiError('network', 'Could not reach Nextcloud.'));
    const user = await open(api);
    typeInEditor('x');
    await waitFor(() => expect(saveBtn()).toBeEnabled());
    await user.click(saveBtn());
    await screen.findByText(/Saving failed/);
    expect(loadDrafts('ann', '42')[0]?.text).toBe('x# Title\n');
    expect(docText()).toBe('x# Title\n');
  });

  it('on a conflict offers choices; overwriting saves against the server version', async () => {
    const api = fakeApi();
    api.save.mockRejectedValueOnce(new ApiError('conflict', 'The file changed on the server since you opened it.', 'v7'));
    api.read.mockResolvedValueOnce(file()).mockResolvedValueOnce(file({ content: 'server\n', version: 'v7' }));
    const user = await open(api);
    typeInEditor('mine ');
    await waitFor(() => expect(saveBtn()).toBeEnabled());
    await user.click(saveBtn());
    await screen.findByText(/Saving now would overwrite/);
    expect(screen.getByRole('button', { name: /Load the server's version/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download my text' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Overwrite with my version' }));
    await waitFor(() => expect(api.save).toHaveBeenLastCalledWith('mine # Title\n', 'v7'));
    expect(docText()).toBe('mine # Title\n');
  });

  it('on a conflict, taking the server copy keeps my text as a draft offer', async () => {
    const api = fakeApi();
    api.save.mockRejectedValueOnce(new ApiError('conflict', 'The file changed on the server since you opened it.'));
    api.read.mockResolvedValueOnce(file()).mockResolvedValueOnce(file({ content: 'server\n', version: 'v7' }));
    const user = await open(api);
    typeInEditor('mine ');
    await waitFor(() => expect(saveBtn()).toBeEnabled());
    await user.click(saveBtn());
    await user.click(await screen.findByRole('button', { name: /Load the server's version/ }));
    await waitFor(() => expect(docText()).toBe('server\n'));
    const offer = await screen.findByRole('button', { name: 'Restore draft' });
    expect(loadDrafts('ann', '42')[0]?.text).toBe('mine # Title\n');
    await user.click(offer);
    expect(docText()).toBe('mine # Title\n');
  });

  it('disables Save after permission is revoked, keeping the text and draft', async () => {
    const api = fakeApi();
    api.save.mockRejectedValueOnce(new ApiError('permission', 'No access.'));
    const user = await open(api);
    typeInEditor('x');
    await waitFor(() => expect(saveBtn()).toBeEnabled());
    await user.click(saveBtn());
    await screen.findByText(/permission to change this file was removed/);
    expect(saveBtn()).toBeDisabled();
    expect(loadDrafts('ann', '42')).toHaveLength(1);
  });

  it('says so when the file was moved or deleted after opening', async () => {
    const api = fakeApi();
    api.save.mockRejectedValueOnce(new ApiError('not-found', 'Gone.'));
    const user = await open(api);
    typeInEditor('x');
    await waitFor(() => expect(saveBtn()).toBeEnabled());
    await user.click(saveBtn());
    await screen.findByText(/moved or deleted/);
    expect(saveBtn()).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Download my text' })).toBeInTheDocument();
  });

  it('blocks saving after the signed-in user changed', async () => {
    const api = fakeApi();
    api.save.mockRejectedValueOnce(new ApiError('identity-changed', 'Different user.'));
    const user = await open(api);
    typeInEditor('x');
    await waitFor(() => expect(saveBtn()).toBeEnabled());
    await user.click(saveBtn());
    await screen.findByText(/signed in as a different Nextcloud user/);
    expect(saveBtn()).toBeDisabled();
  });

  it('reports a file that cannot be opened and still offers the stored draft', async () => {
    saveDraft('ann', { fileId: '42', baseVersion: 'v1', text: 'kept', savedAt: Date.now() });
    const api = fakeApi();
    api.read.mockRejectedValueOnce(new ApiError('not-found', 'The file was moved or deleted.'));
    render(<App api={api} userId="ann" fileId="42" />);
    expect(await screen.findByText('The file was moved or deleted.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download my draft' })).toBeInTheDocument();
  });

  it('refuses Save in a second tab on the same file', async () => {
    (globalThis as { __otherTab?: boolean }).__otherTab = true;
    try {
      await open(fakeApi());
      expect(saveBtn()).toBeDisabled();
      expect(screen.getByText(/open for editing in another browser tab/)).toBeInTheDocument();
    } finally {
      delete (globalThis as { __otherTab?: boolean }).__otherTab;
    }
  });
});
