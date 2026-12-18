# Gonq for Nextcloud (server side)

App id `gonq`, version 0.3.0, Nextcloud 35.0.4 only. PHP only: no native extensions, no Git dependencies.

- `GET /index.php/apps/gonq/api/v1/files/{fileId}` opens Markdown and returns the authenticated `userId`, file ID, path, name, content, ETag as `version`, and effective permissions. The optional query parameters are `path` and `expectedUser`.
- `PUT /index.php/apps/gonq/api/v1/files/{fileId}` saves `{content, expectedVersion, path, expectedUser}`. The server checks file identity, update permission and version under the file's exclusive lock. A stale version returns 409 `conflict` with the current snapshot when readable.
- Both routes resolve files in the authenticated account's folder. If supplied, `expectedUser` must match the session UID. A mismatch returns 409 `account_mismatch` with the session `userId` before file access. Moved files return 404 `identity_changed`.
- Reads and conflict snapshots accept UTF-8 Markdown up to 20 MiB, including empty files. They preserve the BOM and line endings. Oversize content returns 413, and invalid UTF-8 returns 422.
- Send the `OCS-APIRequest: true` header or a request token for CSRF protection.
- `lib/Dav/FreshIfMatchPlugin.php` makes DAV PUT re-check its If-Match under the lock (35.0.4 checks a stale cached ETag, so two PUTs with the same If-Match can both return 204).
- The app has no tables, repair steps or file writes: disabling or enabling it leaves user files untouched.

Tests (the DAV-vs-Gonq "Gate" tests are the release gate): `scripts/run-tests.sh` (`--unit-only` for unit tests only; `GONQ_FETCH_PHP=1` downloads a static PHP 8.3).

Local development instance (install, enable/disable, rebuild, subdirectory): [docs/nextcloud-dev.md](../../docs/nextcloud-dev.md), `scripts/dev.sh`.
