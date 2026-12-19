/** Covers the Nextcloud page: load, explicit Save with the expected version, read-only, draft recovery, conflict choices, permission/moved/identity errors, uncertain save recovery and the other-tab guard. */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { docText, select, settleEditors, type as typeInEditor } from '@gonq/editor/testing/editor';
import App from './App';
import { createHost } from './host/boundary';
import { ApiError, createApi, type Api, type RemoteFile } from './api';
import { loadDrafts, saveDraft } from './drafts';

const file = (over: Partial<RemoteFile> = {}): RemoteFile => ({
  fileId: '42', name: 'notes.md', path: '/Notes/notes.md', content: '# Title\n', version: 'v1', permissions: { read: true, update: true }, ...over,
});

function fakeApi(initial: RemoteFile = file()) {
  const api = { openedUser: 'ann', read: vi.fn(async () => initial), save: vi.fn(async (_c: string, _v: string) => ({ version: 'v2' })) };
  return api satisfies Api;
}

async function open(api: Api, host = createHost(api)) {
  const user = userEvent.setup();
  render(<App host={host} fileId="42" />);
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
    await waitFor(() => expect(api.save).toHaveBeenCalledWith('more # Title\n', 'v1', 'ann'));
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

  it('round trips BOM, Unicode and CRLF through the shared editor and download', async () => {
    const api = fakeApi(file({ content: '\uFEFFcafé\r\n日本語\r\n' }));
    const host = createHost(api);
    const download = vi.spyOn(host.lifecycle, 'downloadText').mockImplementation(() => {});
    const user = await open(api, host);
    expect(docText()).toBe('\uFEFFcafé\n日本語\n');
    await user.click(screen.getByRole('button', { name: 'Download copy' }));
    expect(download).toHaveBeenCalledWith('notes.md', '\uFEFFcafé\r\n日本語\r\n');
    select(1);
    typeInEditor('é');
    await waitFor(() => expect(saveBtn()).toBeEnabled());
    await user.click(saveBtn());
    expect(api.save).toHaveBeenCalledWith('\uFEFFécafé\r\n日本語\r\n', 'v1', 'ann');
  });

  it('opens an empty shared file with its visible name, path and read-only editor', async () => {
    await open(fakeApi(file({
      name: 'shared.md', path: '/Shared/shared.md', content: '', permissions: { read: true, update: false },
    })));
    expect(docText()).toBe('');
    expect(screen.getByRole('heading', { name: 'shared.md' })).toHaveAttribute('title', '/Shared/shared.md');
    expect(screen.getByRole('textbox')).toHaveAttribute('contenteditable', 'false');
    expect(saveBtn()).toBeDisabled();
  });

  it.each([
    { status: 422, code: 'invalid_encoding', message: 'Only UTF-8 Markdown can be opened in Gonq' },
    { status: 413, code: 'too_large', message: 'File exceeds the 20 MiB limit' },
    { status: 400, code: 'bad_request', message: 'Invalid file id or path' },
  ])('shows $code before editing and binds the retry to the original account', async ({ status, code, message }) => {
    const fetchFile = vi.fn(async (_url: RequestInfo | URL) => Response.json({ code, message }, { status }));
    fetchFile.mockResolvedValueOnce(Response.json({ code, message }, { status }))
      .mockResolvedValueOnce(Response.json({ code: 'account_mismatch', userId: 'bo' }, { status: 409 }));
    const api = createApi({ apiBase: '/api', fileId: '42', fileUrl: null, userId: 'ann', requestToken: 'token' }, fetchFile);
    render(<App host={createHost(api)} fileId="42" />);
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.queryByTestId('editor')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/different user/);
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(fetchFile.mock.calls.map(([url]) => new URL(String(url)).searchParams.get('expectedUser'))).toEqual(['ann', 'ann']);
  });

  it('keeps the draft when a save fails', async () => {
    const api = fakeApi();
    api.save.mockRejectedValueOnce(new ApiError('network', 'Could not reach Nextcloud.'));
    const user = await open(api);
    typeInEditor('x');
    await waitFor(() => expect(saveBtn()).toBeEnabled());
    await user.click(saveBtn());
    await screen.findByText(/Check your connection/);
    expect(loadDrafts('ann', '42')[0]?.text).toBe('x# Title\n');
    expect(docText()).toBe('x# Title\n');
  });

  it('acknowledges a committed write after its response is lost and keeps newer editor text dirty', async () => {
    const api = fakeApi();
    let rejectSave!: (error: Error) => void;
    api.save.mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectSave = reject; }));
    api.read.mockResolvedValueOnce(file()).mockResolvedValue(file({ content: 'x# Title\n', version: 'v2' }));
    const user = await open(api);
    typeInEditor('x');
    await user.click(saveBtn());
    await screen.findByText('Saving…');
    typeInEditor('y');
    await user.click(saveBtn());
    expect(api.save).toHaveBeenCalledTimes(1);
    rejectSave(new ApiError('network', 'Lost response'));
    await screen.findByText('Unsaved changes');
    expect(loadDrafts('ann', '42')[0]).toMatchObject({ baseVersion: 'v2', text: 'xy# Title\n' });
    await user.click(saveBtn());
    await screen.findByText('Saved');
    expect(api.save).toHaveBeenLastCalledWith('xy# Title\n', 'v2', 'ann');
  });

  it('checks a malformed save response without marking unconfirmed text saved', async () => {
    const remote = file({ userId: 'ann' });
    const fetchFile = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => (
      init?.method === 'PUT' ? Response.json({ fileId: 99, version: 'v2' }) : Response.json(remote)
    ));
    const api = createApi({ apiBase: '/api', fileId: '42', fileUrl: null, userId: 'ann', requestToken: 'token' }, fetchFile);
    const user = await open(api);
    typeInEditor('x');
    await user.click(saveBtn());
    await screen.findByText(/invalid save acknowledgment/);
    expect(screen.queryByText('Saved')).toBeNull();
    expect(fetchFile.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'PUT', 'GET']);
    expect(fetchFile.mock.calls[2][1]?.cache).toBe('no-store');
    expect(loadDrafts('ann', '42')[0]?.text).toBe('x# Title\n');
  });

  it('allows an explicit retry against the original version after an uncommitted write', async () => {
    const api = fakeApi();
    api.save.mockRejectedValueOnce(new ApiError('network', 'Lost response'));
    const user = await open(api);
    typeInEditor('x');
    await user.click(saveBtn());
    await screen.findByText(/Check your connection/);
    expect(api.read).toHaveBeenCalledTimes(2);
    expect(api.save).toHaveBeenCalledTimes(1);
    await user.click(saveBtn());
    await screen.findByText('Saved');
    expect(api.save).toHaveBeenLastCalledWith('x# Title\n', 'v1', 'ann');
  });

  it.each(['network', 'unauthenticated'] as const)('blocks writes after a %s reconciliation failure until a fresh check succeeds', async (kind) => {
    const api = fakeApi();
    api.save.mockRejectedValueOnce(new ApiError('network', 'Lost response'));
    api.read.mockResolvedValueOnce(file())
      .mockRejectedValueOnce(new ApiError(kind, 'Cannot check'))
      .mockResolvedValueOnce(file({ content: 'x# Title\n', version: 'v2' }));
    const user = await open(api);
    typeInEditor('x');
    await user.click(saveBtn());
    await screen.findByText('Save unconfirmed');
    expect(saveBtn()).toBeDisabled();
    expect(loadDrafts('ann', '42')[0]?.text).toBe('x# Title\n');
    await user.click(screen.getByRole('button', { name: 'Check save status' }));
    await screen.findByText('Saved');
    expect(api.save).toHaveBeenCalledTimes(1);
  });

  it('requires deliberate overwrite after a changed reconciliation read and reports a racing conflict', async () => {
    const api = fakeApi();
    api.save.mockRejectedValueOnce(new ApiError('network', 'Lost response'))
      .mockRejectedValueOnce(new ApiError('conflict', 'Another edit raced the overwrite'));
    api.read.mockResolvedValueOnce(file()).mockResolvedValue(file({ content: 'other\n', version: 'v3' }));
    const user = await open(api);
    typeInEditor('x');
    await user.click(saveBtn());
    await user.click(await screen.findByRole('button', { name: 'Keep editing' }));
    await user.click(saveBtn());
    expect(api.save).toHaveBeenCalledTimes(1);
    await user.click(await screen.findByRole('button', { name: 'Overwrite with my version' }));
    await screen.findByText(/Another edit raced/);
    expect(api.save).toHaveBeenLastCalledWith('x# Title\n', 'v3', 'ann');
    expect(loadDrafts('ann', '42')[0]?.text).toBe('x# Title\n');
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
    await waitFor(() => expect(api.save).toHaveBeenLastCalledWith('mine # Title\n', 'v7', 'ann'));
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
    await user.click(screen.getByRole('button', { name: 'Discard current edits' }));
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

  it('refuses a save before sending it when the page user switches', async () => {
    const api = fakeApi();
    let currentUser = 'ann';
    const user = await open(api, createHost(api, () => currentUser));
    typeInEditor('mine ');
    await waitFor(() => expect(saveBtn()).toBeEnabled());
    currentUser = 'bo';
    await user.click(saveBtn());
    await screen.findByText(/signed in as a different Nextcloud user/);
    expect(api.save).not.toHaveBeenCalled();
    expect(saveBtn()).toBeDisabled();
    expect(loadDrafts('ann', '42')[0]?.text).toBe('mine # Title\n');
    expect(loadDrafts('bo', '42')).toEqual([]);
  });

  it('rejects a file read for another user before mounting the editor', async () => {
    render(<App host={createHost(fakeApi(file({ userId: 'bo' })))} fileId="42" />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/different user/);
    expect(screen.queryByTestId('editor')).toBeNull();
  });

  it('blocks retries when a save error identifies a different user', async () => {
    const fetchFile = vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === 'PUT'
        ? Response.json({ code: 'conflict', userId: 'bo' }, { status: 409 })
        : Response.json(file({ userId: 'ann' })),
    );
    const api = createApi({ apiBase: '/api', fileId: '42', fileUrl: null, userId: 'ann', requestToken: 'token' }, fetchFile as typeof fetch);
    const user = await open(api);
    typeInEditor('mine ');
    await waitFor(() => expect(saveBtn()).toBeEnabled());
    await user.click(saveBtn());
    await screen.findByText(/signed in as a different Nextcloud user/);
    expect(saveBtn()).toBeDisabled();
    expect(JSON.parse(String(fetchFile.mock.calls[1][1]?.body))).toMatchObject({ expectedUser: 'ann' });
  });

  it('resolves document images through the supplied Host', async () => {
    const api = fakeApi(file({ content: '![example](test.png)\n' }));
    const host = createHost(api);
    const resolve = vi.spyOn(host.images, 'resolve').mockResolvedValue('https://example.com/resolved.png');
    await open(api, host);
    expect(await screen.findByRole('img', { name: 'example' })).toHaveAttribute('src', 'https://example.com/resolved.png');
    expect(resolve).toHaveBeenCalledWith('test.png', '/Notes/notes.md');
  });

  it('reports a file that cannot be opened and still offers the stored draft', async () => {
    saveDraft('ann', { fileId: '42', baseVersion: 'v1', text: 'kept', savedAt: Date.now() });
    const api = fakeApi();
    api.read.mockRejectedValueOnce(new ApiError('not-found', 'The file was moved or deleted.'));
    render(<App host={createHost(api)} fileId="42" />);
    expect(await screen.findByText('The file was moved or deleted.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download my draft' })).toBeInTheDocument();
  });

  it('refuses Save in a second tab on the same file', async () => {
    const api = fakeApi();
    const host = createHost(api);
    host.lifecycle.acquireTabLock = async () => false;
    await open(api, host);
    expect(saveBtn()).toBeDisabled();
    expect(screen.getByText(/open for editing in another browser tab/)).toBeInTheDocument();
  });
});
