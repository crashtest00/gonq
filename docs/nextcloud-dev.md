# Local Nextcloud development (NC-02)

How to run the Gonq app (`apps/nextcloud`, app id `gonq`) in a throwaway Nextcloud **35.0.4** on your machine. Development only: the production
server needs no Docker, no Tauri runtime and no Rust backend, just the app directory (PHP files plus the built `dist/`), see [nextcloud-target.md](nextcloud-target.md).

Needs: bash, curl, unzip, Node 22 with `npm ci` done at the repo root, and PHP >= 8.3 (`GONQ_PHP=/path/to/php`, or `GONQ_FETCH_PHP=1` to download the same static CLI
`run-tests.sh` uses). No Docker. Everything goes through one script, `apps/nextcloud/scripts/dev.sh` (run from anywhere):

| Command | What it does |
|---|---|
| `dev.sh build` | `npm run build -w @gonq/nextcloud` (type-check, bundle to `apps/nextcloud/dist/`, bundle check) |
| `dev.sh install` | Extracts the checksum-pinned Nextcloud 35.0.4 into `~/.cache/gonq-nextcloud/dev`, installs it on SQLite, links `apps/nextcloud` as `custom_apps/gonq` and runs `occ app:enable gonq` |
| `dev.sh start` / `stop` / `status` | Serves it with PHP's built-in server in the background at `http://localhost:8090` |
| `dev.sh enable` / `disable` | `occ app:enable gonq` / `occ app:disable gonq` (no tables, no file writes: user files are untouched) |
| `dev.sh occ …` | Any `occ` command, e.g. `dev.sh occ files:scan admin` |
| `dev.sh reset` | Stops and deletes the instance (the download cache stays) |

First run: `dev.sh build && dev.sh install && dev.sh start`, then log in as `admin` (password in `~/.cache/gonq-nextcloud/dev/admin-password`), upload a `.md` file in Files
and use **Open in Gonq** (or open `/index.php/apps/gonq/f/<fileId>`).

- **Installed directory = app id.** `custom_apps/gonq` is a symlink to `apps/nextcloud`, so the directory name is `gonq` as `info.xml` requires, and PHP edits are live.
- **Rebuilding assets.** `dev.sh build`, then hard-reload the page (the asset URL only carries `?v=0.3.0`, so the browser may keep the old file). The link serves the
  new `dist/assets/gonq-editor.js` and `.css` at once; no restart or `occ` step. For a faster loop use `npm run dev -w @gonq/nextcloud` for the UI alone (port 1422).
- **Under a URL subdirectory.** `GONQ_SUBDIR=/nextcloud dev.sh install` (and the same on `start`) sets `overwritewebroot` and serves the instance at
  `http://localhost:8090/nextcloud`. The page's `data-file-url` then is `/nextcloud/index.php/apps/gonq/api/v1/files/<id>` and assets load from `/nextcloud/custom_apps/gonq/dist/`.
- **Other settings.** `GONQ_PORT` (8090), `GONQ_DEV_DIR` (instance location), `GONQ_CACHE_DIR` (downloads). Changing the port or subdirectory needs `reset` + `install`
  (they are written into `config/gonq-dev.config.php`).
- **Tests.** `apps/nextcloud/scripts/run-tests.sh` makes its own disposable server; it does not touch the dev instance.

## Verified (2026-12-17, Linux container, PHP 8.3.30 static CLI, Nextcloud 35.0.4)

Run for real: `build`; `install`, `start`, `status`, `stop` (no php process left), `reset`; with and without `GONQ_SUBDIR`; `occ app:disable`/`enable` (API 404 while disabled,
200 after, the Markdown file unchanged); the read API and the editor page at `/nextcloud/index.php/apps/gonq/…` (`data-file-url` carries the subdirectory); the built
`gonq-editor.js` served through the link byte-identical to `dist/`. **Not run:** a real browser session (Open in Gonq click), and any Docker setup (none is provided).
