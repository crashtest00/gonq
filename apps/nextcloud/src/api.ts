/**
 * The Nextcloud host's client for the Gonq app's backend endpoints (see apps/nextcloud/README.md). Exports readConfig (page
 * settings from the root element, the URL and Nextcloud's request token), createApi (validated document and image responses and save acknowledgments for one file ID) and ApiError,
 * whose `kind` the host maps to its banners: conflict, permission, not-found, identity-changed, unauthenticated, network, server.
 */
import { t } from './l10n';
import { assertRelativeImage, rasterDataUrl } from './platform/images';
import { sameUser } from './host/identity';

export function usableVersion(version: unknown): version is string {
  return typeof version === 'string' && version.trim().length > 0;
}

function matchesFileId(actual: unknown, expected: string | null): boolean {
  return (typeof actual === 'number' || typeof actual === 'string') && String(actual) === expected;
}

export interface HostConfig {
  /** Absolute path prefix of the backend routes, without a trailing slash (default `/index.php/apps/gonq/api/v1`). */
  apiBase: string;
  /** Full URL of this file's endpoint as Nextcloud generated it (right for subdirectory installs); wins over apiBase. */
  fileUrl: string | null;
  fileId: string | null;
  /** The signed-in Nextcloud user id; part of the draft key so another account never sees a draft. */
  userId: string;
  requestToken: string;
}

export interface RemoteFile {
  fileId: string;
  name: string;
  path: string;
  content: string;
  /** Opaque version (the ETag): sent back as `expectedVersion` on save. */
  version: string;
  permissions: { read: boolean; update: boolean };
  /** The Nextcloud user the server answered for. */
  userId?: string;
}

export type ApiErrorKind = 'conflict' | 'permission' | 'not-found' | 'identity-changed' | 'unauthenticated' | 'network' | 'locked' | 'unavailable' | 'server';

export class ApiError extends Error {
  constructor(
    readonly kind: ApiErrorKind,
    message: string,
    /** For a conflict: the version the server holds now, when it says. */
    readonly currentVersion?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Page settings: data attributes on the root element win over the URL's `?fileId=`; the request token comes from <head data-requesttoken>. */
export function readConfig(root: HTMLElement, loc: Pick<Location, 'search'> = location, doc: Document = document): HostConfig {
  const d = root.dataset;
  return {
    apiBase: (d.apiBase ?? '/index.php/apps/gonq/api/v1').replace(/\/+$/, ''),
    fileUrl: d.fileUrl || null,
    fileId: d.fileId || new URLSearchParams(loc.search).get('fileId') || null,
    userId: d.userId ?? '',
    requestToken: d.requestToken ?? doc.head.getAttribute('data-requesttoken') ?? '',
  };
}

function assertSameUser(opened: string, current: unknown): void {
  if (!sameUser(opened, current)) throw new ApiError('identity-changed', MESSAGES['identity-changed']);
}

const MESSAGES: Record<ApiErrorKind, string> = {
  conflict: t("The file changed on the server since you opened it."),
  permission: t("You no longer have permission to do that with this file."),
  'not-found': t("The file was moved or deleted."),
  'identity-changed': t("You are now signed in as a different user."),
  unauthenticated: t("You are signed out of Nextcloud."),
  network: t("Could not reach Nextcloud."),
  locked: t("The file is being written by someone else. Try saving again in a moment."),
  unavailable: t("The Nextcloud server is unavailable."),
  server: t("Nextcloud reported an error."),
};

/** The backend's error body: `{code, message, ...}`; a 409 carries `current` (the file as it is now). */
interface ErrorBody {
  code?: string;
  message?: string;
  current?: { version?: string };
  userId?: string;
}

function kindOf(status: number, body: ErrorBody): ApiErrorKind {
  if (body.code === 'account_mismatch') return 'identity-changed';
  if (body.code === 'identity_changed') return 'not-found'; // the file was moved or replaced under its id
  if (body.code === 'locked' || status === 423) return 'locked';
  if (status >= 500) return 'unavailable';
  if (status === 401) return 'unauthenticated';
  if (status === 403) return 'permission';
  if (status === 404 || status === 410) return 'not-found';
  if (status === 409 || status === 412) return 'conflict';
  return 'server';
}

export interface Api {
  /** The user the file was opened as (the page's user id): captured at construction, sent with every read and save as `expectedUser`. */
  readonly openedUser: string;
  read(): Promise<RemoteFile>;
  readImage?(src: string, path: string): Promise<string>;
  /** Writes `content` if the file is still at `expectedVersion`; resolves with the new version. */
  save(content: string, expectedVersion: string, expectedUser?: string): Promise<{ version: string }>;
}

export function createApi(
  cfg: HostConfig,
  fetchImpl: typeof fetch = (...a) => fetch(...a),
  refreshRequestToken?: () => Promise<string>,
): Api {
  const url = cfg.fileUrl ?? `${cfg.apiBase}/files/${encodeURIComponent(cfg.fileId ?? '')}`;
  const openedUser = cfg.userId;
  let requestToken = cfg.requestToken;
  /** The path the file was opened at; sent with every save so the server refuses a file moved or replaced under that id. */
  let openedPath: string | null = null;
  async function refreshToken(status: number, body: ErrorBody, mayRefresh: boolean): Promise<boolean> {
    if (status !== 412 || body.message !== 'CSRF check failed') return false;
    if (mayRefresh && refreshRequestToken) {
      try {
        requestToken = await refreshRequestToken();
        return true;
      } catch {
        // A failed Nextcloud token refresh requires signing in again.
      }
    }
    throw new ApiError('unauthenticated', MESSAGES.unauthenticated);
  }
  async function call<T>(init: RequestInit, requestUrl = url, mayRefresh = true): Promise<T> {
    let res: Response;
    try {
      res = await fetchImpl(requestUrl, {
        credentials: 'same-origin',
        ...init,
        headers: { Accept: 'application/json', requesttoken: requestToken, 'OCS-APIRequest': 'true', ...(init.headers as Record<string, string>) },
      });
    } catch {
      throw new ApiError('network', MESSAGES.network);
    }
    if (res.redirected && /\/login(?:\/|$)/.test(new URL(res.url).pathname)) {
      throw new ApiError('unauthenticated', MESSAGES.unauthenticated);
    }
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      /* not JSON */
    }
    if (!res.ok) {
      const b = (body ?? {}) as ErrorBody;
      assertSameUser(openedUser, b.userId);
      if (await refreshToken(res.status, b, mayRefresh)) return call<T>(init, requestUrl, false);
      const kind = kindOf(res.status, b);
      throw new ApiError(kind, b.message || MESSAGES[kind], b.current?.version);
    }
    return body as T;
  }
  const validateRoute = () => {
    if (!cfg.fileId || !/^[1-9][0-9]*$/.test(cfg.fileId) || !Number.isSafeInteger(Number(cfg.fileId))) {
      throw new ApiError('not-found', t("Invalid Nextcloud file ID. Open the file from the Files app."));
    }
    if (!openedUser) throw new ApiError('unauthenticated', MESSAGES.unauthenticated);
  };
  return {
    openedUser,
    read: async () => {
      validateRoute();
      const readUrl = new URL(url, location.href);
      readUrl.searchParams.set('expectedUser', openedUser);
      const f = await call<Omit<RemoteFile, 'fileId'> & { fileId: number | string }>({ method: 'GET', cache: 'no-store' }, readUrl.href);
      if (!f || typeof f !== 'object') throw new ApiError('server', t("Nextcloud returned an invalid file response."));
      if (f.userId !== openedUser) throw new ApiError('identity-changed', MESSAGES['identity-changed']);
      if (!matchesFileId(f.fileId, cfg.fileId) || typeof f.name !== 'string' || typeof f.path !== 'string' ||
          typeof f.content !== 'string' || !usableVersion(f.version) ||
          typeof f.permissions?.read !== 'boolean' || typeof f.permissions.update !== 'boolean') {
        throw new ApiError('server', t("Nextcloud returned an invalid file response."));
      }
      if (!f.permissions.read) throw new ApiError('permission', MESSAGES.permission);
      if (openedPath !== null && openedPath !== f.path) throw new ApiError('not-found', t("The file was renamed or moved. Reopen it from Files at its new location."));
      openedPath = f.path;
      return { ...f, fileId: String(f.fileId) };
    },
    readImage: async (src, path) => {
      validateRoute();
      assertRelativeImage(src);
      if (!openedPath || path !== openedPath) {
        throw new Error(t("Reopen this document from Nextcloud Files to display its images."));
      }
      const imageUrl = new URL(url, location.href);
      if (imageUrl.origin !== location.origin) throw new Error(t("Invalid Nextcloud image endpoint."));
      imageUrl.pathname += '/image';
      imageUrl.search = new URLSearchParams({ expectedUser: openedUser, path, src }).toString();
      const requestImage = async (mayRefresh: boolean): Promise<string> => {
        const response = await fetchImpl(imageUrl.href, {
          credentials: 'same-origin', redirect: 'error', cache: 'no-store',
          headers: { requesttoken: requestToken, 'OCS-APIRequest': 'true' },
        }).catch(() => { throw new Error(t("Could not load the image from Nextcloud.")); });
        if (response.ok) return rasterDataUrl(response);
        const body = (await response.json().catch(() => null) ?? {}) as ErrorBody;
        if (await refreshToken(response.status, body, mayRefresh)) return requestImage(false);
        assertSameUser(openedUser, body.userId);
        if (body.code === 'account_mismatch') throw new ApiError('identity-changed', MESSAGES['identity-changed']);
        if (body.code === 'identity_changed') {
          throw new ApiError('not-found', t("The document moved. Reopen it from Files to display its images."));
        }
        const reasons: Record<number, string> = {
          400: t("This relative image path is unsupported."),
          401: t("Sign in to Nextcloud to display this image."),
          403: t("You do not have permission to view this image."),
          404: t("This image could not be found."),
          413: t("This image exceeds Nextcloud’s 5 MiB limit."),
          415: t("This image type is unsupported or its contents do not match its type."),
        };
        throw new Error(reasons[response.status] ?? t("Nextcloud could not display this image."));
      };
      return requestImage(true);
    },
    save: async (content, expectedVersion, expectedUser = openedUser) => {
      validateRoute();
      assertSameUser(openedUser, expectedUser);
      const ack = await call<{ fileId: unknown; version: unknown; userId?: unknown }>({
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content, expectedVersion, path: openedPath, expectedUser: openedUser }),
      });
      if (!ack || !matchesFileId(ack.fileId, cfg.fileId) || !usableVersion(ack.version)) {
        throw new ApiError('server', t("Nextcloud returned an invalid save acknowledgment."));
      }
      assertSameUser(openedUser, ack.userId);
      return { version: ack.version };
    },
  };
}
