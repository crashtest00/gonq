# Gonq for Nextcloud (server side)

App id `gonq`, version 0.3.0, Nextcloud 35.0.4 only. The PHP app serves two browser bundles and needs no native extensions or Git dependencies.

- `GET /index.php/apps/gonq/api/v1/files/{fileId}` opens Markdown and returns the authenticated `userId`, file ID, path, name, content, ETag as `version`, and effective permissions. The optional query parameters are `path` and `expectedUser`.
- `PUT /index.php/apps/gonq/api/v1/files/{fileId}` saves `{content, expectedVersion, path, expectedUser}`. The server checks file identity, update permission and version under the file's exclusive lock. A stale version returns 409 `conflict` with the current snapshot when readable.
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
