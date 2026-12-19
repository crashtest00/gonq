/** Tests the Nextcloud dirty-document guard, outage recovery, and restored stale drafts. */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { docText, type as typeInEditor } from '@gonq/editor/testing/editor';
import App from './App';
import { ApiError, createApi } from './api';
import { saveDraft } from './drafts';
import { createHost } from './host/boundary';

const server = { fileId: 42, name: 'notes.md', path: '/notes.md', content: 'Server\n', version: 'v2',
  userId: 'ann', permissions: { read: true, update: true } };

async function open() {
  const read = vi.fn(async () => ({ ...server, fileId: '42' }));
  const save = vi.fn(async (_text: string, _version: string) => ({ version: 'v3' }));
  const host = createHost({ openedUser: 'ann', read, save });
  const download = vi.spyOn(host.lifecycle, 'downloadText').mockImplementation(() => {});
  render(<App host={host} fileId="42" filesUrl="#files" />);
  await screen.findByTestId('editor');
  return { user: userEvent.setup(), read, save, download };
}

const button = (name: string) => screen.getByRole('button', { name });

it('cancels a dirty return to Files and requires discard before in-app reload', async () => {
  const { user, read, save } = await open();
  typeInEditor('Mine ');
  const warning = new Event('beforeunload', { cancelable: true });
  expect(window.dispatchEvent(warning)).toBe(false);
  await user.click(screen.getByRole('link', { name: 'Back to Files' }));
  await user.click(button('Cancel'));
  expect(docText()).toBe('Mine Server\n');
  expect(save).not.toHaveBeenCalled();
  await user.click(button('Reload'));
  expect(read).toHaveBeenCalledTimes(1);
  await user.click(button('Discard current edits'));
  await screen.findByTestId('editor');
  expect(read).toHaveBeenCalledTimes(2);
  expect(docText()).toBe('Server\n');
  expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(true);
});

it('keeps the editor open when text changes during a confirmed save-and-leave', async () => {
  const { user, save } = await open();
  let acknowledge!: (result: { version: string }) => void;
  save.mockReturnValueOnce(new Promise((resolve) => { acknowledge = resolve; }));
  typeInEditor('Mine ');
  await user.click(button('Close editor'));
  await user.click(button('Save and leave'));
  await waitFor(() => expect(save).toHaveBeenCalledWith('Mine Server\n', 'v2', 'ann'));
  typeInEditor('More ');
  acknowledge({ version: 'v3' });
  await waitFor(() => expect(button('Save')).toBeEnabled());
  expect(docText()).toBe('Mine More Server\n');
  await user.click(button('Save'));
  expect(save).toHaveBeenLastCalledWith('Mine More Server\n', 'v3', 'ann');
});

it.each([
  ['unauthenticated', /signed out of Nextcloud/],
  ['network', /Check your connection/],
  ['unavailable', /server is unavailable/],
] as const)('keeps failed save-and-leave text downloadable on %s and retries conditionally', async (kind, message) => {
  const { user, read, save, download } = await open();
  save.mockRejectedValueOnce(new ApiError(kind, 'Try again.'));
  if (kind !== 'unauthenticated') read.mockRejectedValueOnce(new ApiError(kind, 'Try again.'));
  typeInEditor('Mine ');
  await user.click(button('Close editor'));
  await user.click(button('Save and leave'));
  await screen.findByText(message);
  expect(docText()).toBe('Mine Server\n');
  expect(screen.queryByText('Saved', { exact: true })).toBeNull();
  await user.click(button('Download my text'));
  expect(download).toHaveBeenCalledWith('notes.md', 'Mine Server\n');

  if (kind !== 'unauthenticated') {
    read.mockResolvedValueOnce({ ...server, fileId: '42', version: 'v9', content: 'Newer' });
    await user.click(button('Check save status'));
  } else {
    save.mockRejectedValueOnce(new ApiError('conflict', 'Someone saved a newer version.'));
    await user.click(button('Save'));
    expect(save).toHaveBeenLastCalledWith('Mine Server\n', 'v2', 'ann');
  }
  await screen.findByText(/Saving now would overwrite/);
  expect(docText()).toBe('Mine Server\n');
});

it('requires explicit conflict resolution after restoring a stale draft', async () => {
  saveDraft('ann', { fileId: '42', baseVersion: 'v1', text: 'Draft\n', savedAt: 1 });
  const { user, save } = await open();
  await user.click(button('Restore draft'));
  await user.click(button('Save'));
  expect(save).not.toHaveBeenCalled();
  expect(docText()).toBe('Draft\n');
  await screen.findByText(/older server version/);
});

it('reports a moved path in the existing session and opens the new path in a fresh session', async () => {
  const renamed = { ...server, path: '/Archive/renamed.md', name: 'renamed.md' };
  const fetchFile = vi.fn<typeof fetch>().mockImplementation(async () => Response.json(renamed))
    .mockImplementationOnce(async () => Response.json(server));
  const config = { fileId: '42', userId: 'ann', requestToken: '', fileUrl: null, apiBase: '/files' };
  const api = createApi(config, fetchFile);
  await expect(api.read()).resolves.toMatchObject({ path: server.path });
  await expect(api.read()).rejects.toThrow(/Reopen it from Files/);
  await expect(createApi(config, fetchFile).read()).resolves.toMatchObject({ path: renamed.path, name: renamed.name });
});
