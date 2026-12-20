#!/usr/bin/env bash
# Stands up a disposable Nextcloud 35.0.4 (SQLite, PHP built-in server with parallel workers), installs the Gonq app
# and a test-only helper app, and runs the PHPUnit unit + integration suites against it. CI entry point:
#
#   apps/nextcloud/scripts/run-tests.sh [--unit-only] [phpunit args...]
#   --installed-browser runs explicit Chromium acceptance instead, on a fresh archive install.
#
# Needs: bash, curl, unzip, sha256sum and PHP >= 8.3 (with pdo_sqlite, curl, gd, zip, mbstring, dom, xml, openssl).
# Uses `php` from PATH, or $GONQ_PHP. With GONQ_FETCH_PHP=1 a static PHP 8.3 CLI is downloaded when none is usable.
# GONQ_ARCHIVE selects a locally verified tarball instead of copying the source tree.
# Env: GONQ_CACHE_DIR (downloads, default ~/.cache/gonq-nextcloud), GONQ_PORT (default 8089; the same instance is also
# served under the URL subdirectory /cloud on GONQ_PORT+1), GONQ_RACE_ROUNDS
# (rounds of each randomized race, default 15), GONQ_KEEP=1 (keep the work dir and server for debugging).
# Downloads are pinned by sha256. Nothing is installed outside GONQ_CACHE_DIR and a temp work dir.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(dirname "$HERE")"
NC_VERSION=35.0.4
NC_SHA256=d36c6fb0675e3acdba645ef866a669d218d9717ee643832db8878c8d93dff3f2
PHPUNIT_URL=https://phar.phpunit.de/phpunit-11.5.55.phar
PHPUNIT_SHA256=9d58674e826904add392d08c5ba3e9173ff36b242683cd8f368a476d2513b3bd
STATIC_PHP_URL=https://dl.static-php.dev/static-php-cli/common/php-8.3.30-cli-linux-x86_64.tar.gz
CACHE="${GONQ_CACHE_DIR:-$HOME/.cache/gonq-nextcloud}"
PORT="${GONQ_PORT:-8089}"
UNIT_ONLY=0
BROWSER_ONLY=0
if [ "${1:-}" = "--installed-browser" ]; then
  : "${GONQ_ARCHIVE:?verified archive required}"
  BROWSER_ONLY=1
fi
if [ "${1:-}" = "--unit-only" ]; then UNIT_ONLY=1; shift; fi
mkdir -p "$CACHE"

fetch() { # url sha256 dest
  if [ -f "$3" ] && echo "$2  $3" | sha256sum -c --status; then return; fi
  curl -fsSL -o "$3.part" "$1"
  echo "$2  $3.part" | sha256sum -c --status || { echo "checksum mismatch for $1" >&2; rm -f "$3.part"; exit 1; }
  mv "$3.part" "$3"
}

php_ok() { [ -n "${1:-}" ] && "$1" -r 'exit(PHP_VERSION_ID >= 80300 ? 0 : 1);' 2>/dev/null; }
PHP="${GONQ_PHP:-php}"
if ! php_ok "$(command -v "$PHP" || true)"; then
  if [ "${GONQ_FETCH_PHP:-0}" = 1 ]; then
    if [ ! -x "$CACHE/php/php" ]; then
      mkdir -p "$CACHE/php"; curl -fsSL "$STATIC_PHP_URL" | tar xz -C "$CACHE/php"
    fi
    PHP="$CACHE/php/php"
    echo "d2d034ea9c98f3f978f11741250521372be9bc7337ab3e07dd060a2032160637  $PHP" | sha256sum -c -
  else
    echo "PHP >= 8.3 not found (set GONQ_PHP, or GONQ_FETCH_PHP=1 to download a static CLI)" >&2; exit 2
  fi
fi
PHP="$(command -v "$PHP")"
if [[ -n "${GONQ_ARCHIVE:-}" ]]; then
  "$PHP" -r 'echo PHP_VERSION, PHP_EOL; exit(PHP_VERSION === "8.3.30" ? 0 : 1);'
fi
export GONQ_PHP="$PHP"

fetch "$PHPUNIT_URL" "$PHPUNIT_SHA256" "$CACHE/phpunit.phar"
fetch "https://download.nextcloud.com/server/releases/nextcloud-$NC_VERSION.zip" "$NC_SHA256" "$CACHE/nextcloud-$NC_VERSION.zip"

WORK="$(mktemp -d)"
SERVER_PID=""
SUBDIR_PID=""
cleanup() {
  [ -n "$SERVER_PID" ] && kill "$SERVER_PID" 2>/dev/null || true
  [ -n "$SUBDIR_PID" ] && kill "$SUBDIR_PID" 2>/dev/null || true
  if [ "${GONQ_KEEP:-0}" = 1 ]; then echo "kept $WORK"; else rm -rf "$WORK"; fi
}
trap cleanup EXIT

echo "== extracting Nextcloud $NC_VERSION into $WORK"
unzip -q "$CACHE/nextcloud-$NC_VERSION.zip" -d "$WORK"
export NEXTCLOUD_ROOT="$WORK/nextcloud"

if [ "$UNIT_ONLY" = 0 ]; then
  ADMIN_PASS="Adm1n-$(head -c 9 /dev/urandom | od -An -tx1 | tr -d ' \n')"
  export GONQ_ADMIN_PASS="$ADMIN_PASS"
  export GONQ_PAUSE_DIR="$WORK/pause"; mkdir -p "$GONQ_PAUSE_DIR"
  export GONQ_URL="http://127.0.0.1:$PORT"
  export GONQ_SUBDIR_URL="http://127.0.0.1:$((PORT + 1))/cloud"
  occ() { (cd "$NEXTCLOUD_ROOT" && "$PHP" -d memory_limit=512M occ "$@"); }

  echo "== installing (SQLite)"
  mkdir -p "$WORK/empty" "$WORK/data" "$NEXTCLOUD_ROOT/custom_apps"
  occ maintenance:install --database sqlite --admin-user admin --admin-pass "$ADMIN_PASS" --data-dir "$WORK/data" >/dev/null
  if [[ -n "${GONQ_ARCHIVE:-}" ]]; then
    if [[ -n "${GONQ_ARCHIVE_SHA256:-}" ]]; then
      echo "$GONQ_ARCHIVE_SHA256  $GONQ_ARCHIVE" | sha256sum -c -
    fi
    tar -xzf "$GONQ_ARCHIVE" -C "$NEXTCLOUD_ROOT/custom_apps"
  else
    [ -f "$APP_DIR/dist/assets/gonq-editor.js" ] || { echo "build the editor first" >&2; exit 2; }
    cp -r "$APP_DIR" "$NEXTCLOUD_ROOT/custom_apps/gonq"
  fi
  cp -r "$APP_DIR/tests/Integration/gonq_testhooks" "$NEXTCLOUD_ROOT/custom_apps/gonq_testhooks"
  cat > "$NEXTCLOUD_ROOT/config/gonq-test.config.php" <<PHPCFG
<?php
\$CONFIG = [
  'apps_paths' => [
    ['path' => '$NEXTCLOUD_ROOT/apps', 'url' => '/apps', 'writable' => false],
    ['path' => '$NEXTCLOUD_ROOT/custom_apps', 'url' => '/custom_apps', 'writable' => true],
  ],
  'trusted_domains' => ['127.0.0.1:$PORT', 'localhost:$PORT', '127.0.0.1:$((PORT + 1))'],
  'overwritewebroot' => getenv('GONQ_WEBROOT') ?: '',
  'overwrite.cli.url' => '$GONQ_URL',
  'gonq_pause_dir' => '$GONQ_PAUSE_DIR',
  'loglevel' => 2,
  'ratelimit.protection.enabled' => false,
  'auth.bruteforce.protection.enabled' => false,
  'memcache.local' => '\\\\OC\\\\Memcache\\\\APCu',
];
PHPCFG
  sed -i "/memcache.local/d" "$NEXTCLOUD_ROOT/config/gonq-test.config.php"  # DB locking, as on a default install
  occ app:enable gonq
  if [ "$BROWSER_ONLY" = 1 ]; then
    occ app:disable firstrunwizard
    occ app:enable text
    occ config:system:set default_language --value=en
    export GONQ_OWNER=author GONQ_READER=reviewer
    GONQ_OWNER_PASS="$(openssl rand -hex 24)"
    GONQ_READER_PASS="$(openssl rand -hex 24)"
    export GONQ_OWNER_PASS GONQ_READER_PASS
    OC_PASS="$GONQ_OWNER_PASS" occ user:add --password-from-env "$GONQ_OWNER"
    OC_PASS="$GONQ_READER_PASS" occ user:add --password-from-env "$GONQ_READER"
    echo "Text $(occ config:app:get text installed_version)"
    "$PHP" -r 'echo "SQLite ", SQLite3::version()["versionString"], PHP_EOL;'
  else
    occ app:enable gonq_testhooks
  fi

  echo "== starting server on $GONQ_URL"
  (cd "$NEXTCLOUD_ROOT" && PHP_CLI_SERVER_WORKERS=8 exec "$PHP" -d memory_limit=512M -S "127.0.0.1:$PORT" -t . >"$WORK/server.log" 2>&1) &
  SERVER_PID=$!
  # The same instance behind a "proxy" that mounts it at /cloud (overwritewebroot, see tests/Integration/subdir-router.php).
  (cd "$NEXTCLOUD_ROOT" && GONQ_WEBROOT=/cloud PHP_CLI_SERVER_WORKERS=4 exec "$PHP" -d memory_limit=512M -S "127.0.0.1:$((PORT + 1))" -t "$WORK/empty" "$APP_DIR/tests/Integration/subdir-router.php" >"$WORK/server-subdir.log" 2>&1) &
  SUBDIR_PID=$!
  for _ in $(seq 1 50); do
    curl -fs "$GONQ_URL/status.php" >/dev/null 2>&1 && break
    sleep 0.2
  done
  for _ in $(seq 1 50); do
    curl -fs "$GONQ_SUBDIR_URL/status.php" >/dev/null 2>&1 && break
    sleep 0.2
  done
  curl -fs "$GONQ_SUBDIR_URL/status.php" >/dev/null || { echo "subdirectory server did not come up" >&2; cat "$WORK/server-subdir.log" >&2; exit 1; }
  curl -fs "$GONQ_URL/status.php" | grep -q "\"version\":\"$NC_VERSION" || { echo "server did not come up" >&2; cat "$WORK/server.log" >&2; exit 1; }
fi

if [ "$BROWSER_ONLY" = 1 ]; then
  export GONQ_URL="$GONQ_URL/"
  export GONQ_PHP_VERSION="$("$PHP" -r 'echo PHP_VERSION;')"
  node "$HERE/browser-acceptance.cjs"
  exit 0
fi

echo "== running PHPUnit"
cd "$APP_DIR"
if [ "$UNIT_ONLY" = 1 ]; then SUITE=(--testsuite unit); else SUITE=(); fi
set +e
"$PHP" "$CACHE/phpunit.phar" -c tests/phpunit.xml "${SUITE[@]}" "$@"
STATUS=$?
set -e
[ "$STATUS" != 0 ] && [ "$UNIT_ONLY" = 0 ] && { echo "== last server log lines"; tail -n 20 "$WORK/server.log" || true; }
exit $STATUS
