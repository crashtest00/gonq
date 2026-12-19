/** Tests the Nextcloud image request contract, response limits, relocation and link policy. */
import { describe, expect, it, vi } from 'vitest';
import { createApi } from '../api';
import { externalUrl, openExternal } from './external';

const oldPath = '/Notes/old.md';
const src = 'screens/café 1%23.png';

function documentResponse(path: string) {
  return Response.json({
    fileId: 42, path, name: 'note.md', userId: 'ann', content: '', version: 'v1',
    permissions: { read: true, update: true },
  });
}

function api(fetchImpl: typeof fetch, refreshRequestToken?: () => Promise<string>) {
  return createApi({
    apiBase: '/cloud/index.php/apps/gonq/api/v1',
    fileUrl: null, fileId: '42', userId: 'ann', requestToken: 'token',
  }, fetchImpl, refreshRequestToken);
}

describe('document images', () => {
  it('passes Markdown escapes through intact and binds the request to the opened path and account', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(documentResponse(oldPath))
      .mockResolvedValueOnce(new Response(new Uint8Array([137, 80, 78, 71]), {
        headers: { 'content-type': 'image/png' },
      }));
    const client = api(fetch);
    await client.read();
    await expect(client.readImage!(src, oldPath)).resolves.toBe('data:image/png;base64,iVBORw==');
    const [url, options] = fetch.mock.calls[1];
    const request = new URL(String(url));
    expect(request.pathname).toBe('/cloud/index.php/apps/gonq/api/v1/files/42/image');
    expect(Object.fromEntries(request.searchParams)).toEqual({ path: oldPath, src, expectedUser: 'ann' });
    expect(options).toMatchObject({ redirect: 'error', cache: 'no-store', headers: { requesttoken: 'token' } });
  });

  it('retries once with a fresh Nextcloud token when CSRF validation fails', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(documentResponse(oldPath))
      .mockResolvedValueOnce(Response.json({ message: 'CSRF check failed' }, { status: 412 }))
      .mockResolvedValueOnce(Response.json({ message: 'CSRF check failed' }, { status: 412 }));
    const refresh = vi.fn(async () => 'fresh-token');
    const client = api(fetch, refresh);
    await client.read();
    await expect(client.readImage!(src, oldPath)).rejects.toMatchObject({ kind: 'unauthenticated' });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[2][0]).toBe(fetch.mock.calls[1][0]);
    expect(fetch.mock.calls[2][1]?.headers).toMatchObject({ requesttoken: 'fresh-token' });
  });

  it('identifies a changed account from the image endpoint', async () => {
    const client = api(vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(documentResponse(oldPath))
      .mockResolvedValueOnce(Response.json({ code: 'account_mismatch', userId: 'sam' }, { status: 409 })));
    await client.read();
    await expect(client.readImage!(src, oldPath)).rejects.toMatchObject({ kind: 'identity-changed' });
  });

  it.each([
    'https://example.org/a.png', '//example.org/a.png', 'data:image/png;base64,AA',
    'blob:https://example.org/id', 'javascript:alert(1)', '/absolute.png',
  ])('blocks direct image sources before a network request (%s)', async (source) => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    await expect(api(fetch).readImage!(source, oldPath)).rejects.toThrow(/Only relative images/);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    [403, /permission/], [404, /found/], [413, /5 MiB/], [415, /contents do not match/],
  ] as const)('explains image API failure %i', async (status, message) => {
    const client = api(vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(documentResponse(oldPath))
      .mockResolvedValueOnce(Response.json({}, { status })));
    await client.read();
    await expect(client.readImage!(src, oldPath)).rejects.toThrow(message);
  });

  it.each([
    [new Response('image', { headers: { 'content-type': 'image/svg+xml' } }), /unsupported/],
    [new Response(new Uint8Array(5 * 1024 * 1024 + 1), { headers: { 'content-type': 'image/png' } }), /5 MiB/],
  ] as const)('rejects invalid successful responses', async (response, message) => {
    const client = api(vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(documentResponse(oldPath))
      .mockResolvedValueOnce(response));
    await client.read();
    await expect(client.readImage!(src, oldPath)).rejects.toThrow(message);
  });

  it('refuses a moved document context and uses the new path when reopened from Files', async () => {
    const newPath = '/Moved/new.md';
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(documentResponse(oldPath))
      .mockResolvedValueOnce(Response.json({ code: 'identity_changed' }, { status: 404 }))
      .mockResolvedValueOnce(documentResponse(newPath))
      .mockResolvedValueOnce(new Response('image', { headers: { 'content-type': 'image/png' } }));
    const opened = api(fetch);
    await opened.read();
    await expect(opened.readImage!(src, oldPath)).rejects.toThrow(/document moved/);
    await expect(opened.readImage!(src, newPath)).rejects.toThrow(/Reopen/);
    const reopened = api(fetch);
    await reopened.read();
    await reopened.readImage!(src, newPath);
    expect(new URL(String(fetch.mock.calls[3][0])).searchParams.get('path')).toBe(newPath);
  });
});

it('opens HTTPS links without opener or referrer and rejects unsafe navigation', async () => {
  const open = vi.spyOn(window, 'open').mockReturnValue(null);
  try {
    await openExternal('HTTPS://example.org/a');
    expect(open).toHaveBeenCalledWith('https://example.org/a', '_blank', 'noopener,noreferrer');
    for (const source of ['http://example.org', '//example.org', 'javascript:alert(1)', 'https://name@example.org']) {
      expect(externalUrl(source)).toBeUndefined();
      await expect(openExternal(source)).rejects.toThrow(/Only HTTPS/);
    }
    expect(open).toHaveBeenCalledTimes(1);
  } finally {
    open.mockRestore();
  }
});
