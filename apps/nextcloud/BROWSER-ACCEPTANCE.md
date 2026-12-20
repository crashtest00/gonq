# Installed Nextcloud browser acceptance

Run this explicit release gate against a fresh disposable Nextcloud 35.0.4
instance on SQLite with PHP 8.3.30 and the bundled Text app enabled. Follow
[the support matrix](../../docs/nextcloud-target.md). Install Gonq by unpacking
the verified archive into `custom_apps/` and enabling it with `occ app:enable
gonq`. The development script creates a symlink during installation. If you use
it to provision the server, stop the server and replace that link with the
extracted archive before starting the browser run.

Set up two local accounts with English UI and automatic share acceptance,
and disable the first-run welcome app on this disposable instance. The run
creates uniquely named fixtures and a share. Dispose of the instance after
the checks.

From the checkout whose SHA is under test:

```sh
npm ci
npx playwright install chromium
npm run package -w @gonq/nextcloud
npm run verify -w @gonq/nextcloud
export GONQ_SOURCE_SHA="$(git rev-parse HEAD)"
export GONQ_ARCHIVE="$PWD/apps/nextcloud/artifacts/gonq-nextcloud-0.3.0.tar.gz"
export GONQ_URL=http://localhost:8090/
export GONQ_PHP_VERSION=8.3.30
# Set GONQ_OWNER, GONQ_READER, GONQ_OWNER_PASS and GONQ_READER_PASS
# through the local secret environment with shell tracing disabled.
node apps/nextcloud/scripts/browser-acceptance.cjs
```

Keep the archive checksum, source SHA, server and browser versions, and the
stage result with the release evidence. The script exits nonzero on the first
failure and emits its stage name. Keep raw server logs and browser diagnostics
private. Run the server integration suite separately for write-boundary races
and server-side rejection checks. A failed browser or integration run blocks
release.
