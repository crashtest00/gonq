# Nextcloud host (apps/nextcloud)

The browser side of the Gonq Nextcloud app: one page that mounts the shared `@gonq/editor` editor on one Markdown file. Nothing in
`packages/editor` was changed. The only native-flavoured shared modules the editor reaches (`platform/images`, `platform/external`) are
swapped at build time for adapters in `apps/nextcloud/src/platform/` (vite plugin in `vite.config.ts`), and `npm run build -w @gonq/nextcloud`
fails if the bundle mentions Tauri, a gonq plugin command, the GitHub API or SSH (`scripts/check-bundle.mjs`).

## Page settings

The PHP template serves `dist/index.html` (or its own page) with `<div id="gonq-root" data-api-base="/apps/gonq/api" data-file-id="42" data-user-id="ann">`,
loading `assets/gonq-editor.js` and `assets/index.css`. `data-file-id` may be replaced by `?fileId=42`; the request token is read from
`<head data-requesttoken>`. The Files app loads `assets/gonq-files-action.js`, which adds **Open in Gonq** for `text/markdown` and opens
`/apps/gonq/?fileId=<id>` in a window named `gonq-file-<id>`, so the same file reuses its tab and another file gets another.

## Backend contract as the frontend expects it (PR #352)

`GET {apiBase}/files/{fileId}` → `200 {fileId, name, path, content, version, permissions: {read, update}}`

`PUT {apiBase}/files/{fileId}` with `{content, expectedVersion}` → `200 {version}`

Errors are JSON `{error?, message?, currentVersion?}` with the status deciding the kind: `401` signed out, `403` permission revoked,
`404`/`410` moved or deleted, `409`/`412` stale version (conflict), and `{error: "identity-changed"}` (any status) when the session user is no
longer the one who opened the page. `version` is opaque (the ETag).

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
   `unauthorized`. The page carries the user id it was rendered for (`data-user-id`); every API call must let the server detect that the
   session user is no longer that user and answer `identity-changed` (the client then blocks saving, keeps the draft keyed by the old user, and
   never shows it to the new one). Draft keys include the user id.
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

## Reconciliation with PR #352 (frontend) and #353 (backend): gaps found

Candidate evidence only; acceptance stays open until these are closed and the Gate tests pass on 35.0.4.

| # | Gap | Where |
|---|-----|-------|
| 1 | URL mismatch: client calls `{apiBase}/files/{id}` with default `/apps/gonq/api`; backend serves `/index.php/apps/gonq/api/v1/files/{id}`. The template sets only `data-file-id`, so neither `data-api-base` nor `data-user-id` is provided. | `src/api.ts`, `templates/main.php`, `appinfo/routes.php` |
| 2 | Error body shape: backend sends `{code, message, ...}`; client reads `{error, message, currentVersion}`. So `identity_changed` (404) shows as not-found, and `423 locked` as a generic server error. Conflict data is `current.version`, the client reads `currentVersion`. | `DocumentController::run`, `kindOf` in `src/api.ts` |
| 3 | Client never sends `path`, so the server's moved/replaced check is skipped (`path` null) and only id and version protect the write. | `createApi().save` |
| 4 | Session-user change is not detectable: the client sends no expected user id and the server does not compare, so `identity-changed` is never produced; a different user simply gets 404/403 or their own file. | both |
| 5 | Open-page URLs differ: the Files action opens `/apps/gonq/f/<id>` (PHP, window name per file) while `src/filesAction.ts` builds `/apps/gonq/?fileId=`. | `js/gonq-files-action.js`, `src/filesAction.ts`, `routes.php` |
| 6 | Read response has `permissions.{read,update}` plus extras; compatible. Save response `{version}` is compatible. | ok |
| 7 | Acceptance evidence on a real 35.0.4 instance (Gate tests, one run) is not part of either PR. | tests |

Fixes belong in `apps/nextcloud` only; the status/code vocabulary should be settled in one place (this doc) and both sides changed to it.
