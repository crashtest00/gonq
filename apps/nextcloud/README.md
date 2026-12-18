# Gonq for Nextcloud (server side)

App id `gonq`, version 0.3.0, Nextcloud 35.0.4 only. PHP only: no native extensions, no Git dependencies.

- `GET  /index.php/apps/gonq/api/v1/files/{fileId}?path=&expectedUser=` opens a Markdown file: UTF-8 content (up to 20 MiB), userId, fileId, name, path, `version` (ETag), permissions.
- `PUT  /index.php/apps/gonq/api/v1/files/{fileId}` saves `{content, expectedVersion, path, expectedUser}`. Identity, update right and version are checked and the write happens under the file's exclusive lock. 200 new version, 409 `conflict` (body has `current`), 404 `not_found`/`identity_changed`, 403 `forbidden`, 423 `locked` (retry), 400/413/415. Nothing is written on an error, so the client keeps its draft. Send the `OCS-APIRequest: true` header or a request token (CSRF).
- Both routes accept an optional `expectedUser`. If it differs from the authenticated user, the response is 409 `account_changed` with the current `userId` and no file data. Requests that omit it still use the authenticated user’s file scope.
- `lib/Dav/FreshIfMatchPlugin.php` makes DAV PUT re-check its If-Match under the lock (35.0.4 checks a stale cached ETag, so two PUTs with the same If-Match can both return 204).
- The app has no tables, repair steps or file writes: disabling or enabling it leaves user files untouched.

Tests (the DAV-vs-Gonq "Gate" tests are the release gate): `scripts/run-tests.sh` (`--unit-only` for unit tests only; `GONQ_FETCH_PHP=1` downloads a static PHP 8.3).

Local development instance (install, enable/disable, rebuild, subdirectory): [docs/nextcloud-dev.md](../../docs/nextcloud-dev.md), `scripts/dev.sh`.
