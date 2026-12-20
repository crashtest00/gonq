/**
 * The Nextcloud host boundary: the one list of services the page gets from its host, as types. `HostFileAccess` (read + save with the
 * opened-account, version and opened-path contract, implemented by api.ts), `HostImages` (document-relative image resolution, platform/images.ts),
 * `HostIdentity` (user captured at open), `HostLifecycle` (tab lock and draft store, tabLock.ts / drafts.ts) and `HostErrors`
 * (host.errors.noticeFor -> the page's error banner). `createHost` assembles them; main.tsx and tests build the page from a `Host`.
 * Documented in docs/nextcloud-host-boundary.md.
 */
import { t } from '../l10n';
import { fetchRequestToken } from '@nextcloud/auth';
import { ApiError, createApi, readConfig, type Api, type RemoteFile } from '../api';
import type { FileAccess } from '@gonq/editor/document/fileAccess';
import { acquireFileLock } from '../tabLock';
import { clearDrafts, loadDrafts, saveDraft, type Draft } from '../drafts';
import { loadImage } from '../platform/images';
import { noticeFor, type Notice } from './errors';
import { sameUser } from './identity';

/** File access over the backend: an opened file carries `version` and `path`; save sends both back with `expectedUser`. */
export type HostFileAccess = FileAccess<'versioned', RemoteFile>;

export interface HostImages {
  /** A URL an <img> can show for `src`, or a rejection whose message the editor shows. Only authorized document-relative raster images resolve. */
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
  onPageHidden(flush: () => void): () => void;
  warnOnLeave(isDirty: () => boolean, flush: () => void): () => void;
  downloadText(name: string, text: string): void;
  drafts: {
    load(fileId: string): Draft[];
    save(draft: Draft): boolean;
    clear(fileId: string, baseVersion?: string): void;
  };
}

export interface HostErrors {
  /** Turns any thrown value into the banner notice and its effect on saving. */
  noFileChosen(): Notice;
  readOnly(): Error;
  fileChanged(): Error;
  invalidResponse(message: string): Error;
  conflict(message: string): Error;
  noticeFor(e: unknown): { notice: Notice; canWrite?: false; blocked?: true; uncertain?: true };
}

export interface Host {
  files: HostFileAccess;
  images: HostImages;
  identity: HostIdentity;
  lifecycle: HostLifecycle;
  errors: HostErrors;
}

/** Offers `text` as a download so the user can always keep it, whatever state the server is in. */
function downloadText(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** Read the page configuration once and keep a live view of the page user for writes. */
export function createPageHost(root: HTMLElement) {
  const config = readConfig(root);
  const currentUser = () => {
    const oc = (window as Window & { OC?: { currentUser?: string } }).OC;
    const pageUser = root.dataset.userId;
    return !sameUser(config.userId, pageUser) ? pageUser : oc?.currentUser ?? pageUser;
  };
  return { fileId: config.fileId, host: createHost(createApi(config, undefined, fetchRequestToken), currentUser) };
}

/** Assemble the Nextcloud services for one page and opened identity. */
export function createHost(api: Api, currentUser: () => unknown = () => api.openedUser): Host {
  const user = api.openedUser;
  const identity: HostIdentity = { openedUser: user, matches: (current) => sameUser(user, current) };
  let identityChanged = false;
  const assertIdentity = (current: unknown) => {
    if (!identity.matches(current)) identityChanged = true;
    if (identityChanged) throw new ApiError('identity-changed', t("You are now signed in as a different user."));
  };
  const checkFailure = (error: unknown): never => {
    if (error instanceof ApiError && error.kind === 'identity-changed') identityChanged = true;
    throw error;
  };
  const locks = new Map<string, Promise<boolean>>();
  return {
    files: {
      read: async () => {
        assertIdentity(currentUser());
        const file = await api.read().catch(checkFailure);
        assertIdentity(currentUser());
        assertIdentity(file.userId);
        return file;
      },
      save: async (content, version) => {
        assertIdentity(currentUser());
        const result = await api.save(content, version, identity.openedUser).catch(checkFailure);
        assertIdentity(currentUser());
        return result;
      },
    },
    images: {
      resolve: async (src, path) => {
        if (!path || !api.readImage) return loadImage(src, path);
        assertIdentity(currentUser());
        const image = await api.readImage(src, path).catch(checkFailure);
        assertIdentity(currentUser());
        return image;
      },
    },
    identity,
    lifecycle: {
      acquireTabLock: (fileId) => {
        const existing = locks.get(fileId);
        if (existing) return existing;
        const pending = acquireFileLock(fileId).then((held) => {
          if (!held) locks.delete(fileId);
          return held;
        });
        locks.set(fileId, pending);
        return pending;
      },
      onPageHidden: (flush) => {
        const visibility = () => {
          if (document.visibilityState !== 'visible') flush();
        };
        window.addEventListener('pagehide', flush);
        document.addEventListener('visibilitychange', visibility);
        return () => {
          window.removeEventListener('pagehide', flush);
          document.removeEventListener('visibilitychange', visibility);
        };
      },
      warnOnLeave: (isDirty, flush) => {
        const warn = (event: BeforeUnloadEvent) => {
          if (!isDirty()) return;
          flush();
          event.preventDefault();
          event.returnValue = true;
        };
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
      },
      downloadText,
      drafts: {
        load: (fileId) => loadDrafts(identity.openedUser, fileId),
        save: (draft) => saveDraft(identity.openedUser, draft),
        clear: (fileId, baseVersion) => clearDrafts(identity.openedUser, fileId, baseVersion),
      },
    },
    errors: {
      noFileChosen: () => ({ kind: 'gone', message: 'No file was chosen. Use Open in Gonq from the Files app.' }),
      readOnly: () => new ApiError('permission', t("You have read-only access to this file now.")),
      fileChanged: () => new ApiError('not-found', t("The opened file was moved or replaced.")),
      invalidResponse: (message) => new ApiError('server', message),
      conflict: (message) => new ApiError('conflict', message),
      noticeFor,
    },
  };
}
