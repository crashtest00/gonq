/**
 * The Nextcloud host boundary: the one list of services the page gets from its host, as types. `HostFileAccess` (read + save with the
 * version and opened-path contract, implemented by api.ts), `HostImages` (document-relative image resolution, platform/images.ts),
 * `HostIdentity` (user captured at open), `HostLifecycle` (tab lock and draft store, tabLock.ts / drafts.ts) and `HostErrors`
 * (host.errors.noticeFor -> the page's error banner). `createHost` assembles them; main.tsx and tests build the page from a `Host`.
 * Documented in docs/nextcloud-host-boundary.md.
 */
import type { Api } from '../api';
import { acquireFileLock } from '../tabLock';
import { clearDrafts, loadDrafts, saveDraft, type Draft } from '../drafts';
import { loadImage } from '../platform/images';
import { noticeFor, type Notice } from './errors';
import { sameUser } from './identity';

/** File access over the backend: an opened file carries `version` and `path`; save sends both back with `expectedUser`. */
export type HostFileAccess = Pick<Api, 'read' | 'save'>;

export interface HostImages {
  /** A URL an <img> can show for `src`, or a rejection whose message the editor shows. Only http(s), data and blob resolve until NC-07..NC-09. */
  resolve(src: string, docPath: string | null): Promise<string>;
}

export interface HostIdentity {
  /** The Nextcloud user id the file was opened as; fixed for the page's life. */
  readonly openedUser: string;
  /** False when `current` is a user other than the opened one (nothing named counts as the same). */
  matches(current: unknown): boolean;
}

export interface HostLifecycle {
  /** Takes the one-tab-per-file lock; true when this tab owns it. */
  acquireTabLock(fileId: string): Promise<boolean>;
  drafts: {
    load(fileId: string): Draft[];
    save(draft: Draft): boolean;
    clear(fileId: string, baseVersion?: string): void;
  };
}

export interface HostErrors {
  /** Turns any thrown value into the banner notice and its effect on saving. */
  noticeFor(e: unknown): { notice: Notice; canWrite?: false; blocked?: true };
}

export interface Host {
  files: HostFileAccess;
  images: HostImages;
  identity: HostIdentity;
  lifecycle: HostLifecycle;
  errors: HostErrors;
}

/** The production host: the file API, the Nextcloud image adapter, and the browser's Web Lock and localStorage. */
export function createHost(api: Api): Host {
  const user = api.openedUser;
  return {
    files: { read: () => api.read(), save: (c, v) => api.save(c, v) },
    images: { resolve: loadImage },
    identity: { openedUser: user, matches: (current) => sameUser(user, current) },
    lifecycle: {
      acquireTabLock: (fileId) => acquireFileLock(fileId),
      drafts: {
        load: (fileId) => loadDrafts(user, fileId),
        save: (draft) => saveDraft(user, draft),
        clear: (fileId, baseVersion) => clearDrafts(user, fileId, baseVersion),
      },
    },
    errors: { noticeFor },
  };
}
