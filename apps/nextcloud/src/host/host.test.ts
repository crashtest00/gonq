/** Covers the Nextcloud host boundary: identity comparison, opened-user contract of the API, error mapping, image boundary, lifecycle services. */
import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApi, type HostConfig } from '../api';
import { noticeFor } from './errors';
import { createHost } from './boundary';
import { sameUser } from './identity';

const cfg: HostConfig = { apiBase: '/api', fileUrl: null, fileId: '42', userId: 'ann', requestToken: 't' };
const file = { fileId: '42', name: 'a.md', path: '/a.md', content: 'x', version: 'v1', permissions: { read: true, update: true } };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

describe('identity', () => {
  it('compares the opened user with the one a server answer names', () => {
    expect(sameUser('ann', 'ann')).toBe(true);
    expect(sameUser('ann', 'bo')).toBe(false);
    expect(sameUser('ann', undefined)).toBe(true); // backend does not say yet
    expect(sameUser('', 'bo')).toBe(true); // nothing to compare against
  });

  it('read rejects with identity-changed when the answer is for another user', async () => {
    const api = createApi(cfg, (async () => json(200, { ...file, userId: 'bo' })) as unknown as typeof fetch);
    await expect(api.read()).rejects.toMatchObject({ kind: 'identity-changed' });
  });

  it('rejects an in-flight read if the page switches accounts and latches the save block', async () => {
    let current = 'ann';
    const fetchFile = vi.fn(async () => {
      current = 'bo';
      return json(200, { ...file, userId: 'ann' });
    });
    const host = createHost(createApi(cfg, fetchFile), () => current);
    await expect(host.files.read()).rejects.toMatchObject({ kind: 'identity-changed' });
    current = 'ann';
    await expect(host.files.save('draft', 'v1')).rejects.toMatchObject({ kind: 'identity-changed' });
    expect(fetchFile).toHaveBeenCalledTimes(1);
  });

  it('save sends the opened user and maps an error answered for another user to identity-changed', async () => {
    const f = vi.fn(async (_u: string, init: RequestInit) => (init.method === 'GET' ? json(200, { ...file, userId: 'ann' }) : json(409, { code: 'conflict', userId: 'bo' })));
    const api = createApi(cfg, f as unknown as typeof fetch);
    await api.read();
    await expect(api.save('y', 'v1')).rejects.toMatchObject({ kind: 'identity-changed' });
    expect(JSON.parse(f.mock.calls[1][1].body as string)).toMatchObject({ expectedUser: 'ann', expectedVersion: 'v1', path: '/a.md' });
  });

  it('an identity change blocks saving and is reported as a notice', () => {
    expect(noticeFor(new ApiError('identity-changed', 'm'))).toMatchObject({ notice: { kind: 'identity' }, canWrite: false, blocked: true });
    expect(noticeFor(new Error('boom'))).toEqual({ notice: { kind: 'failed', message: 'boom' }, uncertain: true });
  });
});

describe('host services', () => {
  const host = createHost(createApi(cfg, (async () => json(200, file)) as unknown as typeof fetch));

  it('keeps the image boundary: direct URLs resolve, pictures beside the file are refused', async () => {
    await expect(host.images.resolve('https://x/y.png', '/a.md')).resolves.toBe('https://x/y.png');
    await expect(host.images.resolve('data:image/png;base64,AA', null)).resolves.toMatch(/^data:/);
    await expect(host.images.resolve('pics/y.png', '/Notes/a.md')).rejects.toThrow(/not shown in Gonq yet/);
    await expect(host.images.resolve('file:///etc/passwd', null)).rejects.toThrow();
  });

  it('keys drafts by the opened user', () => {
    host.lifecycle.drafts.save({ fileId: '42', baseVersion: 'v1', text: 'mine', savedAt: 1 });
    expect(host.lifecycle.drafts.load('42')).toHaveLength(1);
    expect(host.identity.openedUser).toBe('ann');
    expect(localStorage.key(0)).toContain('ann');
    host.lifecycle.drafts.clear('42');
    expect(host.lifecycle.drafts.load('42')).toHaveLength(0);
  });

  it('takes the tab lock through the host', async () => {
    expect(await host.lifecycle.acquireTabLock('42')).toBe(true);
  });
});
