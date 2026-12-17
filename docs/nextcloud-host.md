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

## Backend contract (what the frontend expects; the backend subtask implements it)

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

## Production target

Target server, PHP and browser versions, release verification, app ID and ownership: [nextcloud-target.md](nextcloud-target.md).
