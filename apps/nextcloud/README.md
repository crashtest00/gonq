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

On pull requests to `dev`, the independent Nextcloud PHPUnit check has a 25-minute limit including downloads and the editor build. It runs for app or shared editor changes, root npm inputs and the check itself. Markdown and docs directories are excluded. The full suite includes `tests/Integration/LifecycleTest.php`. The separate LifecycleTest check reads the same PHPUnit report (up to two additional minutes) and can pass while other tests fail the full check. Check the job summary for setup versus PHPUnit failures.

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

### Embedded thread build provenance

Built Gonq 0.3.0 for Nextcloud 35.0.4 from source commit
`9210058a4c7a6033b79f52ed263bc6b1a765283c` on base `origin/dev`
`6f5300b552b2a6262e71f9e2a1912fa78aa9c131`. The release reference
`v0.3.0` points to `0592bd6dff0d8da9caacc4b1fde85d53e02287a8`.

Build from the repository root using Node 22.23.3 and npm 10.9.9.

```sh
npm ci
npm run build -w @gonq/nextcloud
find apps/nextcloud/dist apps/nextcloud/js -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum
```

| File | SHA-256 |
| --- | --- |
| `package-lock.json` | `f8837dfb389914179542e92fccb616b3eb64872816d4c4c454399d8685aef429` |
| `dist/assets/gonq-editor.js` | `b28d6eb77f109a6967ca188da85333b728e82b071f7be1344d2f8235c98b3302` |
| `dist/assets/gonq-editor.css` | `885312ef14dd87ac2e873a3ff2ae98c954bc7c03db396ad6e97629e6e72a60dd` |
| `js/gonq-files-action.js` | `d1d3cd2626c0efd8b6c83038ced4517481b2b077000538629b019c1a6732e0f7` |

The full build-output manifest digest is
`5ca4541bba29b823276b619ef13309706eb654a116f76b199d26f460c2c0c032`.

## NC-13 development archive

From a clean checkout on Linux with Node 24, Python 3 and xmllint
(libxml2-utils), run the following from the repository root.

```sh
npm ci -w @gonq/nextcloud -w @gonq/editor
npm run versions:check
cd apps/nextcloud
npm run package
npm run verify
export GONQ_ARCHIVE="$PWD/artifacts/gonq-nextcloud-0.3.0.tar.gz"
GONQ_FETCH_PHP=1 GONQ_PHP="$HOME/.cache/gonq-nextcloud/php/php" scripts/run-tests.sh
```

Verification compares the entire gzip stream and checksum with a canonical
rebuild from the current production files on the same toolchain. The manifest
includes both browser bundles, local fonts and their licenses. PHP uses the
server's APIs and has no Composer dependencies. Update the manifest when
adding runtime files. The schema in scripts/info.xsd is a snapshot of
https://apps.nextcloud.com/schema/apps/info.xsd. The app license follows the
AGPL declaration in info.xml.

The server harness installs the verified archive in a fresh Nextcloud 35.0.4
SQLite instance with PHP 8.3.30. Test hooks install separately. Only pass a
trusted locally verified archive. The manual build-nextcloud workflow also
compares two builds and uploads the archive, checksum and source/run evidence
for development. Jenkins owns dispatch. Publication requires NC-12 and
separate NC-15 approval.

Run the [installed browser acceptance gate](BROWSER-ACCEPTANCE.md) against the
same archive with Nextcloud Text enabled.
