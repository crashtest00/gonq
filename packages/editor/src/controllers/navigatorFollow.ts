/**
 * The navigator-follows-the-active-tab rule, shared by the desktop and mobile shells. `followDecision` is the pure rule
 * (given the active tab and the navigator's current root, keep the root and reveal the file, switch to the file's own
 * folder or repository and branch, or do nothing for a tab without a location); `useNavigatorFollow` runs it whenever
 * the active tab or its location changes and calls the shell's `showFolder` / `showRepo`, returning the `reveal` target
 * (folders to expand, a key that changes per follow) the trees use to expand the folders above the open file. It
 * never opens, reloads or changes tabs, and expansion in an unchanged root is only ever added to.
 */
import { useEffect, useRef, useState } from 'react';
import type { useDocument } from '../document/useDocument';
import { githubPath, type GithubLocation } from '../platform/github';
import { LOCAL_SCHEME, isDocumentGrant, localPath, parseLocalPath } from '../platform/local';
import { isSshPath } from '../platform/remote';
import type { RepoState } from './github';

/** What the navigator shows now: a local or ssh:// folder, or a repository and branch (which takes the folder's place). */
export interface NavigatorRoot {
  folder: string | null;
  repo: RepoState | null;
}

/** The folders to expand (top-down, the root excluded) so the open file is visible; `key` changes with every follow. */
export interface RevealTarget {
  key: number;
  paths: string[];
}

export type FollowDecision =
  | { kind: 'none' }
  | { kind: 'keep'; reveal: string[] }
  | { kind: 'folder'; folder: string; reveal: string[] }
  | { kind: 'repo'; repo: RepoState; reveal: string[] };

/** A path split into its location prefix and segments, with `build` to join segments back into the same kind of path. */
interface Located {
  prefix: string;
  segs: string[];
  ci: boolean;
  build: (segs: string[]) => string;
}

function locate(path: string): Located | null {
  if (isSshPath(path)) {
    const m = /^(ssh:\/\/[^/]+)(\/.*)?$/i.exec(path);
    if (m === null) return null;
    const segs = (m[2] ?? '').split('/').filter(Boolean);
    return { prefix: m[1].toLowerCase(), segs, ci: false, build: (s) => `${m[1]}/${s.join('/')}` };
  }
  if (path.slice(0, LOCAL_SCHEME.length).toLowerCase() === LOCAL_SCHEME) {
    const h = parseLocalPath(path);
    // A single-document grant has no folder to show.
    if (h === null || isDocumentGrant(h.tree)) return null;
    return { prefix: h.tree, segs: h.rel.split('/').filter(Boolean), ci: false, build: (s) => localPath({ tree: h.tree, rel: s.join('/') }) };
  }
  if (path.includes('://')) return null;
  const sep = path.includes('\\') && !path.includes('/') ? '\\' : '/';
  const parts = path.split(/[\\/]/);
  while (parts.length > 1 && parts[parts.length - 1] === '') parts.pop();
  // The first segment ('' for a POSIX root, 'C:' for a drive) is the prefix.
  const [first, ...segs] = parts;
  return {
    prefix: first,
    segs,
    ci: sep === '\\',
    build: (s) => (s.length === 0 ? (first === '' ? '/' : `${first}${sep}`) : [first, ...s].join(sep)),
  };
}

const same = (a: string, b: string, ci: boolean) => (ci ? a.toLowerCase() === b.toLowerCase() : a === b);

/** The folders above `file` below `root`, top-down, when `file` is inside `root`; null when it is not. */
function insideRoot(root: Located, file: Located): string[] | null {
  if (!same(root.prefix, file.prefix, root.ci) || file.segs.length <= root.segs.length) return null;
  if (!root.segs.every((s, i) => same(s, file.segs[i], root.ci))) return null;
  const reveal: string[] = [];
  for (let n = root.segs.length + 1; n < file.segs.length; n++) reveal.push(file.build(file.segs.slice(0, n)));
  return reveal;
}

/** The github:// folders above `file` in the repository, top-down. */
const repoReveal = (at: GithubLocation): string[] => {
  const segs = at.path.split('/').filter(Boolean);
  const out: string[] = [];
  for (let n = 1; n < segs.length; n++) out.push(githubPath({ ...at, path: segs.slice(0, n).join('/') }));
  return out;
};

/** The rule: what the navigator should do when the tab with this location becomes active. */
export function followDecision(tab: { path: string | null; github?: GithubLocation | null }, root: NavigatorRoot): FollowDecision {
  if (tab.github) {
    const g = tab.github;
    const target: RepoState = { owner: g.owner, repo: g.repo, branch: g.branch };
    const r = root.repo;
    const reveal = repoReveal(g);
    return r !== null && r.owner === g.owner && r.repo === g.repo && r.branch === g.branch ? { kind: 'keep', reveal } : { kind: 'repo', repo: target, reveal };
  }
  if (tab.path === null) return { kind: 'none' };
  const file = locate(tab.path);
  if (file === null) return { kind: 'none' };
  if (root.folder !== null) {
    const rootLoc = locate(root.folder);
    const reveal = rootLoc === null ? null : insideRoot(rootLoc, file);
    // A folder still held behind a repository comes back when it contains the file.
    if (reveal !== null) return root.repo === null ? { kind: 'keep', reveal } : { kind: 'folder', folder: root.folder, reveal };
  }
  if (file.segs.length === 0) return { kind: 'none' };
  const parent = file.build(file.segs.slice(0, -1));
  return { kind: 'folder', folder: parent, reveal: [] };
}

export interface NavigatorFollowOptions {
  session: Pick<ReturnType<typeof useDocument>, 'activeId' | 'meta'>;
  folder: string | null;
  repo: RepoState | null;
  /** Make `folder` the navigator's root (replacing any repository). Must not open tabs or the navigator itself. */
  showFolder: (folder: string) => void;
  /** Make `repo` the navigator's root (replacing any folder). */
  showRepo: (repo: RepoState) => void;
}

/** Runs followDecision when the active tab, its path or its GitHub location changes; returns what to reveal. */
export function useNavigatorFollow(options: NavigatorFollowOptions): RevealTarget | null {
  const latest = useRef(options);
  latest.current = options;
  const [reveal, setReveal] = useState<RevealTarget | null>(null);
  const seq = useRef(0);
  const { activeId, meta } = options.session;
  const path = meta?.path ?? null;
  const gh = meta?.github;
  const ghKey = gh === undefined ? null : githubPath({ owner: gh.owner, repo: gh.repo, branch: gh.branch, path: gh.path });
  useEffect(() => {
    if (activeId === null) return;
    const { folder, repo, showFolder, showRepo } = latest.current;
    const d = followDecision({ path, github: gh ?? null }, { folder, repo });
    if (d.kind === 'none') return;
    if (d.kind === 'folder') showFolder(d.folder);
    else if (d.kind === 'repo') showRepo(d.repo);
    setReveal({ key: ++seq.current, paths: d.reveal });
    // The rule runs on activation or relocation only, never because the root changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId, path, ghKey]);
  return reveal;
}
