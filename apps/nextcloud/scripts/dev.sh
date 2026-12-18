#!/usr/bin/env bash
# Local development instance of Nextcloud 35.0.4 with this app linked in as custom_apps/gonq (development only; production needs none of this).
# SQLite + PHP's built-in server, no Docker. Reuses the pinned, checksummed download of run-tests.sh.
#
#   apps/nextcloud/scripts/dev.sh <command>
#     install    extract Nextcloud, run occ maintenance:install, link this app dir as custom_apps/gonq, enable it
#     start      serve in the background (stop: `stop`); prints the URL
#     stop       stop the server
#     status     server state and `occ app:list` entry for gonq
#     enable     occ app:enable gonq          (user files are untouched)
#     disable    occ app:disable gonq
#     build      npm run build -w @gonq/nextcloud (the link serves the new dist/ at once; hard-reload the page)
#     occ ...    run occ with any arguments
#     reset      stop and delete the instance (not the download cache)
#
# Env: GONQ_DEV_DIR (instance, default ~/.cache/gonq-nextcloud/dev), GONQ_PORT (default 8090), GONQ_SUBDIR (serve under a URL
# subdirectory such as /nextcloud, default none; set it before `install`), GONQ_PHP / GONQ_FETCH_PHP=1 (as run-tests.sh),
# GONQ_CACHE_DIR (downloads). Login: admin / the password printed by `install` (kept in $GONQ_DEV_DIR/admin-password).
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(dirname "$HERE")"
REPO="$(cd "$APP_DIR/../.." && pwd)"
NC_VERSION=35.0.4
NC_SHA256=d36c6fb0675e3acdba645ef866a669d218d9717ee643832db8878c8d93dff3f2
STATIC_PHP_URL=https://dl.static-php.dev/static-php-cli/common/php-8.3.30-cli-linux-x86_64.tar.gz
CACHE="${GONQ_CACHE_DIR:-$HOME/.cache/gonq-nextcloud}"
DEV="${GONQ_DEV_DIR:-$CACHE/dev}"
PORT="${GONQ_PORT:-8090}"
SUBDIR="${GONQ_SUBDIR:-}"; SUBDIR="${SUBDIR%/}"
[ -z "$SUBDIR" ] || SUBDIR="/${SUBDIR#/}"
NC="$DEV/nextcloud"
URL="http://localhost:$PORT$SUBDIR"

find_php() {
  local p="${GONQ_PHP:-php}"
  ok() { [ -n "${1:-}" ] && "$1" -r 'exit(PHP_VERSION_ID >= 80300 ? 0 : 1);' 2>/dev/null; }
  if ok "$(command -v "$p" || true)"; then command -v "$p"; return; fi
  if [ "${GONQ_FETCH_PHP:-0}" = 1 ] || [ -x "$CACHE/php/php" ]; then
    if [ ! -x "$CACHE/php/php" ]; then mkdir -p "$CACHE/php"; curl -fsSL "$STATIC_PHP_URL" | tar xz -C "$CACHE/php"; fi
    echo "$CACHE/php/php"; return
  fi
  echo "PHP >= 8.3 not found (set GONQ_PHP, or GONQ_FETCH_PHP=1 to download a static CLI)" >&2; exit 2
}
occ() { (cd "$NC" && "$PHP" -d memory_limit=512M occ "$@"); }
need_instance() { [ -f "$NC/occ" ] || { echo "no instance: run '$0 install' first" >&2; exit 1; }; }
stop_server() { pkill -P "$(cat "$DEV/server.pid")" 2>/dev/null || true; kill "$(cat "$DEV/server.pid")" 2>/dev/null || true; } # workers, then the master
running() { [ -f "$DEV/server.pid" ] && kill -0 "$(cat "$DEV/server.pid")" 2>/dev/null; }

cmd="${1:-}"; shift || true
case "$cmd" in
  install)
    PHP="$(find_php)"
    [ ! -f "$NC/occ" ] || { echo "already installed in $DEV (use reset first)" >&2; exit 1; }
    mkdir -p "$CACHE" "$DEV"
    zip="$CACHE/nextcloud-$NC_VERSION.zip"
    if ! { [ -f "$zip" ] && echo "$NC_SHA256  $zip" | sha256sum -c --status; }; then
      curl -fsSL -o "$zip.part" "https://download.nextcloud.com/server/releases/nextcloud-$NC_VERSION.zip"
      echo "$NC_SHA256  $zip.part" | sha256sum -c --status || { echo "checksum mismatch" >&2; rm -f "$zip.part"; exit 1; }
      mv "$zip.part" "$zip"
    fi
    unzip -q "$zip" -d "$DEV"
    pass="Adm1n-$(head -c 9 /dev/urandom | od -An -tx1 | tr -d ' \n')"
    mkdir -p "$DEV/data" "$NC/custom_apps"
    occ maintenance:install --database sqlite --admin-user admin --admin-pass "$pass" --data-dir "$DEV/data" >/dev/null
    (umask 077; echo "$pass" > "$DEV/admin-password")
    cat > "$NC/config/gonq-dev.config.php" <<PHPCFG
<?php
\$CONFIG = [
  'apps_paths' => [
    ['path' => '$NC/apps', 'url' => '/apps', 'writable' => false],
    ['path' => '$NC/custom_apps', 'url' => '/custom_apps', 'writable' => true],
  ],
  'trusted_domains' => ['localhost:$PORT', '127.0.0.1:$PORT'],
  'overwrite.cli.url' => '$URL',
  'overwritewebroot' => '$SUBDIR',
  'debug' => true,
];
PHPCFG
    # installed directory == app id: the link is named gonq, so edits and rebuilt dist/ are live
    ln -sfn "$APP_DIR" "$NC/custom_apps/gonq"
    [ -f "$APP_DIR/dist/assets/gonq-editor.js" ] || echo "note: no build yet; run '$0 build' before opening the editor" >&2
    occ app:enable gonq
    echo "installed. Log in as admin, password in $DEV/admin-password; then '$0 start' ($URL)"
    ;;
  start)
    PHP="$(find_php)"; need_instance
    if running; then echo "already running: $URL"; exit 0; fi
    root="$NC"
    if [ -n "$SUBDIR" ]; then # docroot holding a link named after the subdirectory
      root="$DEV/www"; rm -rf "$root"; mkdir -p "$root/$(dirname "${SUBDIR#/}")"; ln -sfn "$NC" "$root/${SUBDIR#/}"
    fi
    (cd "$root" && PHP_CLI_SERVER_WORKERS=4 exec nohup "$PHP" -d memory_limit=512M -S "localhost:$PORT" -t . >"$DEV/server.log" 2>&1) &
    echo $! > "$DEV/server.pid"
    for _ in $(seq 1 50); do curl -fs "$URL/status.php" >/dev/null 2>&1 && break; sleep 0.2; done
    curl -fs "$URL/status.php" | grep -q "\"version\":\"$NC_VERSION" || { echo "server did not come up; see $DEV/server.log" >&2; exit 1; }
    echo "running: $URL"
    ;;
  stop)
    if running; then stop_server; echo stopped; else echo "not running"; fi
    rm -f "$DEV/server.pid"
    ;;
  status)
    PHP="$(find_php)"; need_instance
    if running; then echo "server: running at $URL"; else echo "server: stopped"; fi
    occ app:list --output=plain | grep -E "^\s*- gonq:|^(Enabled|Disabled):" || true
    ;;
  enable)  PHP="$(find_php)"; need_instance; occ app:enable gonq ;;
  disable) PHP="$(find_php)"; need_instance; occ app:disable gonq ;;
  occ)     PHP="$(find_php)"; need_instance; occ "$@" ;;
  build)   (cd "$REPO" && npm run build -w @gonq/nextcloud) ;;
  reset)
    if running; then stop_server; fi
    rm -rf "$DEV"; echo "removed $DEV"
    ;;
  *) sed -n '2,19p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 2 ;;
esac
