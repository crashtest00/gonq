/** Covers the navigator follow rule (followDecision) and useNavigatorFollow: local inside/outside the root, GitHub then local, ssh://, local://, tabs without a location, last activation wins. */
import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { followDecision, useNavigatorFollow, type NavigatorRoot } from './navigatorFollow';
import { githubPath } from '../platform/github';
import { localPath } from '../platform/local';

const none: NavigatorRoot = { folder: null, repo: null };
const gh = { owner: 'o', repo: 'r', branch: 'main', path: 'docs/a/b.md', sha: 's', commitSha: 'c' };

describe('followDecision', () => {
  it('keeps the root and reveals the folders when a local file is inside it', () => {
    expect(followDecision({ path: '/p/notes/sub/deep/a.md' }, { folder: '/p/notes', repo: null })).toEqual({ kind: 'keep', reveal: ['/p/notes/sub', '/p/notes/sub/deep'] });
    expect(followDecision({ path: '/p/notes/a.md' }, { folder: '/p/notes', repo: null })).toEqual({ kind: 'keep', reveal: [] });
  });
  it('switches to the parent folder when the file is outside the root, or there is none', () => {
    expect(followDecision({ path: '/p/other/a.md' }, { folder: '/p/notes', repo: null })).toEqual({ kind: 'folder', folder: '/p/other', reveal: [] });
    expect(followDecision({ path: '/p/notes2/a.md' }, { folder: '/p/notes', repo: null })).toMatchObject({ kind: 'folder', folder: '/p/notes2' });
    expect(followDecision({ path: 'C:\\w\\a.md' }, none)).toEqual({ kind: 'folder', folder: 'C:\\w', reveal: [] });
  });
  it('shows a GitHub tab at its branch, keeping the repo when it matches', () => {
    const repo = { owner: 'o', repo: 'r', branch: 'main' };
    expect(followDecision({ path: githubPath(gh), github: gh }, { folder: null, repo })).toEqual({ kind: 'keep', reveal: [githubPath({ ...gh, path: 'docs' }), githubPath({ ...gh, path: 'docs/a' })] });
    expect(followDecision({ path: githubPath(gh), github: gh }, { folder: '/x', repo: { ...repo, branch: 'dev' } })).toMatchObject({ kind: 'repo', repo });
  });
  it('replaces a repository with the folder of a local tab, using the held folder when it contains the file', () => {
    const repo = { owner: 'o', repo: 'r', branch: 'main' };
    expect(followDecision({ path: '/p/notes/a.md' }, { folder: null, repo })).toMatchObject({ kind: 'folder', folder: '/p/notes' });
    expect(followDecision({ path: '/p/notes/s/a.md' }, { folder: '/p/notes', repo })).toEqual({ kind: 'folder', folder: '/p/notes', reveal: ['/p/notes/s'] });
  });
  it('follows ssh:// files', () => {
    const root = { folder: 'ssh://me@host/home/me', repo: null };
    expect(followDecision({ path: 'ssh://me@host/home/me/n/a.md' }, root)).toEqual({ kind: 'keep', reveal: ['ssh://me@host/home/me/n'] });
    expect(followDecision({ path: 'ssh://me@host/srv/a.md' }, root)).toEqual({ kind: 'folder', folder: 'ssh://me@host/srv', reveal: [] });
    expect(followDecision({ path: 'ssh://me@other/home/me/a.md' }, root)).toMatchObject({ kind: 'folder', folder: 'ssh://me@other/home/me' });
  });
  it('follows local:// files, and ignores single-document grants', () => {
    const tree = 'content://auth/tree/primary%3ANotes';
    const root = { folder: localPath({ tree, rel: '' }), repo: null };
    expect(followDecision({ path: localPath({ tree, rel: 'a/b.md' }) }, root)).toEqual({ kind: 'keep', reveal: [localPath({ tree, rel: 'a' })] });
    expect(followDecision({ path: localPath({ tree: 'content://auth/tree/primary%3AOther', rel: 'x/b.md' }) }, root)).toMatchObject({ kind: 'folder', folder: localPath({ tree: 'content://auth/tree/primary%3AOther', rel: 'x' }) });
    expect(followDecision({ path: localPath({ tree: 'content://auth/document/42', rel: '' }) }, root)).toEqual({ kind: 'none' });
  });
  it('leaves the navigator alone for tabs without a location', () => {
    expect(followDecision({ path: null }, { folder: '/p', repo: null })).toEqual({ kind: 'none' });
    expect(followDecision({ path: 'content://x/y' }, { folder: '/p', repo: null })).toEqual({ kind: 'none' });
  });
});

describe('useNavigatorFollow', () => {
  const setup = (session: { activeId: number | null; meta: { name: string; path: string | null; github?: typeof gh } | null }) => {
    const showFolder = vi.fn();
    const showRepo = vi.fn();
    const hook = renderHook((s: typeof session) => useNavigatorFollow({ session: s, folder: '/p/notes', repo: null, showFolder, showRepo }), { initialProps: session });
    return { showFolder, showRepo, hook };
  };
  it('follows each activation, the last one winning, and does nothing for an untitled tab', () => {
    const { showFolder, showRepo, hook } = setup({ activeId: 1, meta: { name: 'a', path: '/p/notes/a.md' } });
    expect(showFolder).not.toHaveBeenCalled();
    expect(hook.result.current).toMatchObject({ paths: [] });
    act(() => hook.rerender({ activeId: 2, meta: { name: 'b', path: '/p/else/b.md' } }));
    act(() => hook.rerender({ activeId: 3, meta: { name: 'c', path: null } }));
    expect(showFolder).toHaveBeenCalledTimes(1);
    expect(showFolder).toHaveBeenCalledWith('/p/else');
    act(() => hook.rerender({ activeId: 4, meta: { name: 'd', path: githubPath(gh), github: gh } }));
    expect(showRepo).toHaveBeenCalledWith({ owner: 'o', repo: 'r', branch: 'main' });
    expect(hook.result.current?.paths).toEqual([githubPath({ ...gh, path: 'docs' }), githubPath({ ...gh, path: 'docs/a' })]);
  });
  it('does not run again when nothing about the active tab changed', () => {
    const { showFolder, hook } = setup({ activeId: 1, meta: { name: 'a', path: '/p/else/a.md' } });
    hook.rerender({ activeId: 1, meta: { name: 'a', path: '/p/else/a.md' } });
    expect(showFolder).toHaveBeenCalledTimes(1);
  });
});
