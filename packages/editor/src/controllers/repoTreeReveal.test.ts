/** Covers useRepoTree's reveal: the folders above the followed file are expanded and listed, on a loaded root and while a new root loads. */
import { describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { githubPath } from '../platform/github';

const at = { owner: 'o', repo: 'r', branch: 'main' };
vi.mock('../platform/folders', async (orig) => ({
  ...(await orig<typeof import('../platform/folders')>()),
  listFolderPage: vi.fn(async (path: string) => ({ entries: ['a', 'b'].map((name) => ({ name, path: `${path}/${name}`, isDir: true })), truncated: false })),
}));
import { useRepoTree } from './repoTree';

const p = (path: string, branch = 'main') => githubPath({ ...at, branch, path });

describe('useRepoTree reveal', () => {
  it('expands and lists the folders above the file on an already loaded root', async () => {
    const { result, rerender } = renderHook(({ reveal }) => useRepoTree(at, () => {}, 0, undefined, reveal), { initialProps: { reveal: null as null | { key: number; paths: string[] } } });
    await waitFor(() => expect(result.current.listings.get(result.current.root)?.state).toBe('ok'));
    act(() => rerender({ reveal: { key: 1, paths: [p('a'), p('a/b')] } }));
    await waitFor(() => expect(result.current.listings.get(p('a/b'))?.state).toBe('ok'));
    expect([...result.current.expanded].sort()).toEqual([p('a'), p('a/b')]);
  });
  it('takes the reveal up with the root when the branch changes with it', async () => {
    const { result, rerender } = renderHook(({ repo, reveal }) => useRepoTree(repo, () => {}, 0, undefined, reveal), {
      initialProps: { repo: at, reveal: null as null | { key: number; paths: string[] } },
    });
    await waitFor(() => expect(result.current.listings.get(result.current.root)?.state).toBe('ok'));
    act(() => rerender({ repo: { ...at, branch: 'dev' }, reveal: { key: 2, paths: [p('a', 'dev')] } }));
    await waitFor(() => expect(result.current.expanded.has(p('a', 'dev'))).toBe(true));
    expect(result.current.listings.get(p('a', 'dev'))?.state).toBe('ok');
  });
});
