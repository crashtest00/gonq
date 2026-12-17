# Nextcloud production target (Gonq 0.3.0)

Decision record for NC-01. Documentation only: it changes no source, workflow, tag or release asset. The API contract and page
behaviour are in [nextcloud-host.md](nextcloud-host.md).

## 1. Production target and what is claimed

- **Production target: Nextcloud 35.0.4**, and only that version. The backend's `appinfo/info.xml` pins `min-version` and `max-version` to `35.0.4`.
- **PHP: 8.3.30** (the static CLI that `apps/nextcloud/scripts/run-tests.sh` pins; the script accepts any PHP >= 8.3 but NC-12/NC-13 evidence is
  taken on 8.3.30 only). The evidence records `php -v` output from the verification server.
- **Browsers** exercised by NC-12/NC-13, driven by the repo's Playwright (`@playwright/test` 1.64.0, project `nextcloud`):
  - Chromium, the build bundled with Playwright 1.64.0. The exact build string (`browser.version()`) is copied into the evidence.
  - No other browser is listed: Firefox, Safari/WebKit and mobile browsers are **not** part of the verification plan. If NC-12 adds one, it
    is added to this list with its exact version in the same change.
- **Claims are limited to what was tested.** Support is stated only for the combination above (Nextcloud 35.0.4, PHP 8.3.30, the listed
  browser builds, the database the disposable server used). Any other Nextcloud version, PHP version, browser or database is **unverified**
  and must not be described as supported in release notes, the README or App Store text.

## 2. Release verification (NC-12, with NC-13's archive)

Runs on a **disposable Nextcloud 35.0.4 server** (never a shared or production instance), created from the pinned
`nextcloud-35.0.4.zip` (sha256 in `run-tests.sh`) and thrown away afterwards. Required checks:

1. **Files open**: "Open in Gonq" on a Markdown file in Files opens the editor on that file's content.
2. **Successful saves**: an explicit save writes the file, returns a new version, and Files/WebDAV show the new content.
3. **Stale-draft recovery**: a draft kept in localStorage against an older version is offered on reload, restored or discarded, and a failed
   save never deletes it.
4. **Overlapping writes to the same file**, including a **concurrent WebDAV writer** racing a Gonq save: exactly one writer wins, the loser gets
   a conflict (409/412, never a silent overwrite), and the winner's content is what is on disk.

Known server finding, from the disposable-server runs: on 35.0.4, **overlapping WebDAV PUTs carrying the same ETag (`If-Match`) can both
succeed** (both return 204), because the DAV layer checks a stale cached ETag. The backend's `FreshIfMatchPlugin` re-checks `If-Match` under
the file lock to close this. Check 4 must therefore include two WebDAV PUTs with the same ETag and assert that only one succeeds. A run where
both succeed is a release-blocking failure.

**Installable and traceable.** The package under test must be installed on that server as a normal app archive (not from a working tree), and
it is built from the exact commit being verified. The evidence records the source **SHA**, the archive file name and its sha256, and the
server/PHP/browser versions. A result for one SHA says nothing about another: a new commit means a new archive and a new run.

## 3. App ID and release ownership

- **App ID: `gonq`** (`<id>gonq</id>` in `appinfo/info.xml`, routes under `/index.php/apps/gonq/`, as in backend PR #353 and the frontend's
  `/apps/gonq/api` default). It does not change between rehearsals and release; it has not been reserved on the App Store, which is NC-14.
- **Ownership**:
  - Build (archive from the exact SHA): NC-13, run through the DevOps/CI flow; Jenkins owns tags and GitHub Actions dispatch, not this document.
  - Verification: NC-12, against the checks in section 2.
  - Publication: not in this document; see section 4.

## 4. Existing release and out of scope

- The **v0.3.0 tag and its release assets are preserved**: never retag, move or replace them. Nextcloud archives get their own artifact
  names and are tied to the SHA they were built from.
- Public publication and App Store submission remain under the separate release decision in **NC-15** (App Store readiness is NC-14). Nothing
  here authorises either.
