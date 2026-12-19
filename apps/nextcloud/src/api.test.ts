/** Covers the Nextcloud API client: config reading, request shape (expected version, request token) and HTTP error to ApiError kind mapping. */
import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApi, readConfig, type HostConfig } from './api';

const cfg: HostConfig = { apiBase: '/index.php/apps/gonq/api/v1', fileUrl: null, fileId: '42', userId: 'ann', requestToken: 'tok' };
const reply = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

describe('readConfig', () => {
  it('prefers data attributes, falls back to the URL and the head token', () => {
    document.head.setAttribute('data-requesttoken', 'headtok');
    const root = document.createElement('div');
    expect(readConfig(root, { search: '?fileId=7' })).toMatchObject({ apiBase: '/index.php/apps/gonq/api/v1', fileId: '7', requestToken: 'headtok' });
    root.dataset.fileId = '9';
    root.dataset.apiBase = '/x/api/';
    root.dataset.userId = 'bo';
    expect(readConfig(root, { search: '?fileId=7' })).toMatchObject({ apiBase: '/x/api', fileId: '9', userId: 'bo' });
    document.head.removeAttribute('data-requesttoken');
  });
});

describe('createApi', () => {
  it('uses the generated file URL and sends the opened path with the save', async () => {
    const f = vi.fn(async (_u: string, init: RequestInit) =>
      new Response(JSON.stringify(init.method === 'GET' ? { fileId: 42, userId: 'ann', name: 'a.md', path: '/Notes/a.md', content: '', version: 'v1', permissions: { read: true, update: true } } : { fileId: 42, version: 'v2' })),
    );
    const api = createApi({ ...cfg, fileUrl: '/sub/index.php/apps/gonq/api/v1/files/42' }, f as unknown as typeof fetch);
    await api.read();
    await api.save('x', 'v1');
    expect(f.mock.calls[1][0]).toBe('/sub/index.php/apps/gonq/api/v1/files/42');
    expect(JSON.parse(f.mock.calls[1][1].body as string).path).toBe('/Notes/a.md');
  });

  it('reads the file', async () => {
    const f = reply(200, { fileId: 42, userId: 'ann', name: 'a.md', path: '/a.md', content: '# Hi', version: 'v1', permissions: { read: true, update: true } });
    const file = await createApi(cfg, f as unknown as typeof fetch).read();
    expect(file.content).toBe('# Hi');
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(new URL(url).pathname).toBe('/index.php/apps/gonq/api/v1/files/42');
    expect(new URL(url).searchParams.get('expectedUser')).toBe('ann');
    expect(file.fileId).toBe('42');
    expect((init.headers as Record<string, string>).requesttoken).toBe('tok');
  });

  it.each(['0', '-1', '4/2', '1e2', '9007199254740993'])('rejects invalid route file ID %s before fetching', async (fileId) => {
    const fetchFile = reply(200, {});
    await expect(createApi({ ...cfg, fileId }, fetchFile).read()).rejects.toThrow(/Invalid Nextcloud file ID/);
    expect(fetchFile).not.toHaveBeenCalled();
  });

  it('replaces any existing account query parameter and preserves other parameters', async () => {
    const fetchFile = reply(409, { code: 'account_mismatch', userId: 'bo' });
    const api = createApi({ ...cfg, userId: 'ann+qa@example.test', fileUrl: '/sub/files/42?x=1&expectedUser=bo' }, fetchFile);
    await expect(api.read()).rejects.toMatchObject({ kind: 'identity-changed' });
    const [url] = fetchFile.mock.calls[0] as unknown as [string];
    expect(new URL(url).pathname).toBe('/sub/files/42');
    expect([...new URL(url).searchParams]).toEqual([['x', '1'], ['expectedUser', 'ann+qa@example.test']]);
  });

  it('requires the account on a successful read', async () => {
    const api = createApi(cfg, reply(200, { content: 'unverified' }));
    await expect(api.read()).rejects.toMatchObject({ kind: 'identity-changed' });
  });

  it.each([null, { userId: 'ann', fileId: 43 }, { userId: 'ann', fileId: 42, content: null }])(
    'rejects an invalid successful file response (%j)',
    async (body) => {
      await expect(createApi(cfg, reply(200, body)).read()).rejects.toMatchObject({ kind: 'server' });
    },
  );

  it('saves with the expected version', async () => {
    const f = reply(200, { fileId: 42, version: "v2" });
    await expect(createApi(cfg, f as unknown as typeof fetch).save('text', 'v1')).resolves.toEqual({ version: 'v2' });
    const init = (f.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(init.method).toBe('PUT');
    expect(JSON.parse(init.body as string)).toEqual({ content: 'text', expectedVersion: 'v1', path: null, expectedUser: 'ann' });
  });

  it.each([null, { version: 'v2' }, { fileId: 43, version: 'v2' }, { fileId: 42, version: '  ' }])(
    'rejects a malformed or wrong-file save acknowledgment (%j)',
    async (body) => {
      await expect(createApi(cfg, reply(200, body)).save('text', 'v1')).rejects.toMatchObject({ kind: 'server' });
    },
  );

  it.each([
    [409, {}, 'conflict'],
    [412, {}, 'conflict'],
    [403, {}, 'permission'],
    [404, {}, 'not-found'],
    [401, {}, 'unauthenticated'],
    [404, { code: 'identity_changed' }, 'not-found'],
    [423, { code: 'locked' }, 'locked'],
    [500, {}, 'unavailable'],
  ])('maps %i %j to %s', async (status, body, kind) => {
    const e = await createApi(cfg, reply(status, body) as unknown as typeof fetch).save('t', 'v1').catch((x) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect(e.kind).toBe(kind);
  });

  it('recognizes an expired session redirected to login under a Nextcloud subdirectory', async () => {
    const signIn = new Response('<html>Sign in</html>');
    Object.defineProperties(signIn, {
      redirected: { value: true },
      url: { value: 'https://cloud.example/nextcloud/index.php/login?redirect_url=%2Fapps%2Fgonq' },
    });
    const fetchLogin = vi.fn<typeof fetch>().mockResolvedValue(signIn);
    await expect(createApi(cfg, fetchLogin).save('text', 'v1')).rejects.toMatchObject({ kind: 'unauthenticated' });
  });

  it('refreshes a stale session token and retries the same conditional save', async () => {
    const fetchFile = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ message: 'CSRF check failed' }, { status: 412 }))
      .mockResolvedValueOnce(Response.json({ code: 'conflict', current: { version: 'v9' } }, { status: 409 }));
    const refresh = vi.fn(async () => 'renewed-token');
    await expect(createApi(cfg, fetchFile, refresh).save('text', 'v1')).rejects.toMatchObject({
      kind: 'conflict', currentVersion: 'v9',
    });
    expect(refresh).toHaveBeenCalledTimes(1);
    const original = fetchFile.mock.calls[0][1];
    const retry = fetchFile.mock.calls[1][1];
    expect(retry?.headers).toMatchObject({ requesttoken: 'renewed-token' });
    expect(retry?.body).toBe(original?.body);
    expect(JSON.parse(String(retry?.body))).toMatchObject({ expectedVersion: 'v1', expectedUser: 'ann' });
  });

  it('carries the current version of a conflict and reports network failure', async () => {
    const e = await createApi(cfg, reply(409, { code: 'conflict', current: { version: 'v9' } }) as unknown as typeof fetch).save('t', 'v1').catch((x) => x);
    expect(e.currentVersion).toBe('v9');
    const down = vi.fn(async () => Promise.reject(new TypeError('offline')));
    await expect(createApi(cfg, down as unknown as typeof fetch).read()).rejects.toMatchObject({ kind: 'network' });
  });
});
