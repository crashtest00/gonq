# Gonq for Nextcloud (server side)

App id `gonq`, version 0.3.0, Nextcloud 35.0.4 only. The PHP app serves two browser bundles and needs no native extensions or Git dependencies.

- `GET /index.php/apps/gonq/api/v1/files/{fileId}` opens Markdown and returns the authenticated `userId`, file ID, path, name, content, ETag as `version`, and effective permissions. The optional query parameters are `path` and `expectedUser`.
- `PUT /index.php/apps/gonq/api/v1/files/{fileId}` saves `{content, expectedVersion, path, expectedUser}`. The server checks file identity, update permission and version under the file's exclusive lock. A stale version returns 409 `conflict` with the current snapshot when readable.
- `GET /index.php/apps/gonq/api/v1/files/{fileId}/image` requires the normal request token and the `expectedUser`, opened `path`, and Markdown image `src` query parameters. Encode all query parameters using normal URL query encoding. The server decodes Markdown percent escapes once per path segment and resolves the image under the current Markdown file’s parent in the signed-in user’s filesystem. A moved or renamed document must be reopened at its new path.
- The image endpoint returns a private, non-cacheable attachment of at most 5 MiB. PNG, JPEG, GIF and WebP must match the stored media type. Unavailable files return 403 or 404, an account mismatch returns 409, unsafe references return 400, and media failures return 413 or 415. The editor adapter can use the image fallback for any failure.
- Both routes resolve files in the authenticated account's folder. If supplied, `expectedUser` must match the session UID. A mismatch returns 409 `account_mismatch` with the session `userId` before file access. Moved files return 404 `identity_changed`.
- Reads and conflict snapshots accept UTF-8 Markdown up to 20 MiB, including empty files. They preserve the BOM and line endings. Oversize content returns 413, and invalid UTF-8 returns 422.
- Send the `OCS-APIRequest: true` header or a request token for CSRF protection.
- `lib/Dav/FreshIfMatchPlugin.php` makes DAV PUT re-check its If-Match under the lock (35.0.4 checks a stale cached ETag, so two PUTs with the same If-Match can both return 204).
- The app has no tables or repair steps. Disabling or enabling it leaves user files untouched.

Tests (the DAV-vs-Gonq "Gate" tests are the release gate): `scripts/run-tests.sh` (`--unit-only` for unit tests only; `GONQ_FETCH_PHP=1` downloads a static PHP 8.3).

Local development instance (install, enable/disable, rebuild, subdirectory): [docs/nextcloud-dev.md](../../docs/nextcloud-dev.md), `scripts/dev.sh`.


In Files, use **New → Text document** with Nextcloud Text enabled and select the
empty template when prompted. Files handles the filename, destination permissions
and creation. In the new document’s Files row menu, choose **Open in Gonq**.
Gonq opens a new tab for the authenticated file ID and keeps the Files tab at its
current location. The action is available for a single readable Markdown file,
including a read-only share. The built-in Text handler still opens on normal
file activation.

Build with `npm run build -w @gonq/nextcloud` before installing. The app directory
must include the generated `js/gonq-files-action.js` alongside `dist/assets/`.

See [Markdown images and links](MARKDOWN-MEDIA.md) for the editor policy and build provenance.

## Embedded comment threads

Select text in a paragraph, heading or list item, or put the cursor in the block,
then choose **Add comment**. Open a marker to inspect the thread, move the caret
to its marker, reply, edit a message, resolve or reopen the thread, or delete it
with confirmation. Editing a message with a different author label also asks for
confirmation. An edit keeps the original author label and timestamp. Users with
read-only access can inspect threads and navigate to markers. In edit mode,
thread changes support Undo and Redo and are persisted by the document’s **Save**.

New messages use the signed-in Nextcloud account’s display name captured when the
page opens. If it is missing, blank or contains characters that would break the
Markdown comment header, Gonq tries the account ID and then uses `Nextcloud user`.
Author labels and message bodies are displayed as text. A body that cannot be
stored losslessly in the existing format is rejected with an explanation.

These threads live in the Markdown file. The author labels are editable document
metadata. Nextcloud Files comments and real-time collaboration are outside this flow.
