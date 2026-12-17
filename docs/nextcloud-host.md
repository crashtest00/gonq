# Nextcloud host (apps/nextcloud)

The browser side of the Gonq Nextcloud app: one page that mounts the shared `@gonq/editor` editor on one Markdown file. Nothing in
`packages/editor` was changed. The only native-flavoured shared modules the editor reaches (`platform/images`, `platform/external`) are
swapped at build time for adapters in `apps/nextcloud/src/platform/` (vite plugin in `vite.config.ts`), and `npm run build -w @gonq/nextcloud`
fails if the bundle mentions Tauri, a gonq plugin command, the GitHub API or SSH (`scripts/check-bundle.mjs`).

## Page settings

The PHP template `templates/main.php` serves the page for `/apps/gonq/f/<fileId>` (`PageController`), loading `dist/assets/gonq-editor.js` and `.css` and setting
`<div id="gonq-root" data-file-id="42" data-user-id="ann" data-file-url="<generated API URL of this file>">`. The client reads `data-file-url` first (right for
subdirectory installs); without it, it builds `{apiBase}/files/{fileId}` from `data-api-base` (default `/index.php/apps/gonq/api/v1`). `data-file-id` may be replaced
by `?fileId=42`; the request token is read from `<head data-requesttoken>`. The Files app loads `js/gonq-files-action.js`, which adds **Open in Gonq** for
Markdown (registered in `window._nc_files_scope.v4_0.fileActions`, the registry the Nextcloud 35 Files app reads; the legacy `_nc_fileactions` array is also filled)
and opens `/apps/gonq/f/<id>` in a new tab; a second tab on the same file is refused by the page's Web Lock.

## Backend contract as the frontend uses it

Routes (`appinfo/routes.php`): `GET /apps/gonq/f/{fileId}` (page), `GET` and `PUT /apps/gonq/api/v1/files/{fileId}` (API, session-authenticated).

`GET` → `200 {fileId, name, path, content, version, permissions: {read, update}}`

`PUT` with `{content, expectedVersion, path}` (`path` = the path returned by the read) → `200 {fileId, version, mtime, size}`

Errors are JSON `{code, message, ...}`; a `409` also carries `current` (content, version, permissions). The client maps by `code` first, then status: `identity_changed`
(file moved or replaced under its id) and `404`/`410` → moved or deleted, `locked`/`423` → retry later, `401` signed out, `403` permission revoked,
`409`/`412` stale version (conflict), anything else a server error. `version` is opaque (the ETag). The client's `identity-changed` kind (shown as "signed in as a
different user") exists but the server does not emit it yet; see the open item under Reconciliation.

## Behaviour

- Save is an explicit button; it is always shown and says why when disabled (read-only, another tab owns the file, nothing to save).
- One tab per file: an exclusive Web Lock `gonq-nextcloud-file-<id>`; a second tab is read-only with a *Check again* button.
- Unsaved edits are written to localStorage (`gonq.nc.draft|user|fileId|baseVersion`) 300 ms after each change and when the page is hidden; a
  successful save clears them. A reload offers *Restore draft* / *Discard draft*. A failed save never touches them.
- Conflict choices: overwrite (re-reads the server version, then saves against it), load the server's version (the replaced text is kept and
  offered back as a draft), download my text, keep editing.
- Theme follows Nextcloud (`data-theme-dark`, `data-themes`, `data-theme-light`, else the OS scheme) through the shared `.dark` class.

## Not in this page yet

Comment-thread side panel and formatting toolbar (markers render and the text is editable), pictures stored beside the file.

# Production host boundary (NC-01: Nextcloud 35.0.4, Gonq 0.3.0)

This section is the target the production build is accepted against. Compatibility with any Nextcloud other than 35.0.4 is unverified and
makes no claim. Everything Nextcloud-specific lives in `apps/nextcloud` (browser side and the PHP backend in `lib/`); `packages/editor`,
`apps/desktop` and `apps/mobile` are not changed by it.

## Boundary

1. **Identity.** The server trusts only the Nextcloud session user (`IUserSession`), never a user id sent by the page. No session is 401
   `unauthorized`. The page carries the user id it was rendered for (`data-user-id`). Target: every API call lets the server detect that the
   session user is no longer that user and answer `identity-changed` (the client then blocks saving, keeps the draft keyed by the old user, and
   never shows it to the new one). **Open: the server does not do this yet** (see Reconciliation). Today draft keys include the user id, so a draft is never shown to another account.
2. **Authorized Markdown access.** Per `fileId`, resolved inside the session user's own folder (so shares, group folders and mounts apply):
   read needs READ, save needs UPDATE (`isUpdateable()`), re-checked at write time. Only Markdown (`.md .markdown .mdown .mkd` or
   `text/markdown`); anything else is 415. Unknown, deleted or inaccessible ids are 404 without revealing existence; 403 only when the file is
   reachable but the permission is missing. Content is capped at 20 MiB (413).
3. **Explicit Save only, with an expected version.** There is no autosave, no background write and no save without `expectedVersion` (400).
   The version is the file's ETag, read from the storage cache row (not a memoized node), compared after stripping `W/` and quotes.
4. **Theme.** The page follows Nextcloud (`data-theme-dark`, `data-themes`, `data-theme-light`, else OS scheme) by toggling the shared `.dark`
   class; no editor theme code is forked.
5. **Shared editor unchanged.** The page mounts the shared `MarkdownEditor` from `@gonq/editor` as is. The file on disk stays plain Markdown
   with the embedded comment-thread format of `packages/editor/src/comment-threads/README.md`, byte-for-byte what the native apps read and
   write; the host never rewrites, normalizes or strips content. The bundle contains no Tauri, GitHub or SSH code (`check-bundle.mjs`).

## Protected save (the 35.0.4 overlapping-PUT edge case)

On 35.0.4, overlapping WebDAV PUTs carrying the same `If-Match` ETag can both succeed: Sabre compares against an ETag memoized before the
request takes the file lock. A browser save through DAV is therefore not safe, and the production save is **not** a DAV PUT. It is
`PUT /index.php/apps/gonq/api/v1/files/{fileId}` with `{content, expectedVersion, path}` and runs in one protected operation
(`DocumentService::save`):

1. Cheap input checks (version present, size), then resolve by id, Markdown, UPDATE.
2. Take a per-file Gonq mutex (`gonq/save/<fileId>`, exclusive) so two Gonq saves queue; the loser fails its version check.
3. Take the file's lock from Nextcloud's lock provider: shared, then upgraded to exclusive, retrying up to 3 s, else 423 `locked`
   with `Retry-After: 1`. No other writer (DAV, sync client, another Gonq save) can write while it is held.
4. **Under the exclusive lock, re-verify**: the id still resolves, to the same storage and internal path as the locked node, and at the
   `path` the client opened (else 404 `identity_changed`); UPDATE still holds; the storage cache is refreshed, then the current ETag must
   equal `expectedVersion` (else 409 `conflict`).
5. Write, update the cache, downgrade to shared, fire the node-written events, return `200 {fileId, version, mtime, size}` with the new ETag.

A concurrent DAV writer therefore either completes before the check (Gonq answers 409) or starts after the write (its own If-Match fails).
`lib/Dav/FreshIfMatchPlugin.php` closes the same hole for DAV itself, re-checking If-Match under the shared lock (412).

On every error path nothing is written and the response says so; the client keeps its draft (localStorage, untouched on failure) and, for
409, receives `current` (content, version, permissions) so it can offer overwrite, load theirs, download mine or keep editing. Statuses:
400, 401, 403, 404, 409 (stale version; 412 is accepted from DAV and treated the same), 413, 415, 423, 5xx (`write_failed`; draft unchanged).
Overwrite is only ever a new save against the freshly read version, never a blind write.

Release gate: the DAV-vs-Gonq "Gate" tests in `apps/nextcloud/tests` (`scripts/run-tests.sh`); a pass on 35.0.4 is the evidence, not this text.

## Reconciliation with PR #352 (frontend) and #353 (backend): one item open

The page and the client now agree with the backend, except the item marked not done (checked by `GonqServerTest` on Nextcloud 35.0.4, and `src/api.test.ts`):

- `templates/main.php` loads `dist/assets/gonq-editor.js` (module script with the CSP nonce) and `.css`, and sets `data-file-id`, `data-user-id` (draft isolation per account) and `data-file-url`, the URL Nextcloud generated for the file's API route, so a subdirectory install works. Build first: `npm run build -w @gonq/nextcloud` (the test script refuses to run without `dist`).
- The client reads the backend's `{code, message, current}` errors (`identity_changed` and `not_found` both show "moved or deleted", `locked` shows a retry message, 409 has `current.version`) and sends the `path` it opened with every save, so the server's moved/replaced check runs.
- The Files action opens `/apps/gonq/f/<id>` only (`js/gonq-files-action.js`); the unused `src/filesAction.ts` was removed.
- **Open (not done):** live session-user change detection. The session user is not compared by the server on each request (a different user simply gets 404 or their own file); drafts are keyed by the user id the page was rendered for.

Host service contract (identity, images, lifecycle, errors): [nextcloud-host-boundary.md](nextcloud-host-boundary.md).

## Production target

Target server, PHP and browser versions, release verification, app ID and ownership: [nextcloud-target.md](nextcloud-target.md).
