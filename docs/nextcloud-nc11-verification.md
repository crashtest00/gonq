# Gonq 0.3.0 for Nextcloud 35.0.4 · NC-11 verification

## Build provenance

- Source commit `0d1c6d77c0919160dcf4bc140fc7240e302b49fa`, based on `324706aa46fb1976f9d9b5ad337885967e1bfeb1` from `origin/dev`. This evidence document is a documentation-only follow-up to that build.
- Linux, Node 22.23.3, npm 10.9.9, Vite 5.4.21. Installed with `npm ci` and built with `npm run build -w @gonq/nextcloud`. TypeScript and the bundle boundary check passed. The emitted stylesheet has Gonq-scoped selectors and contains no font-face declarations.
- Local Nextcloud 35.0.4 (server build 35.0.4.3), provisioned with `apps/nextcloud/scripts/dev.sh`.

| Build input or output | SHA-256 |
| --- | --- |
| `package-lock.json` | `f8837dfb389914179542e92fccb616b3eb64872816d4c4c454399d8685aef429` |
| `dist/assets/gonq-editor.js` | `7ba654150ba6bd230cf0e29a0408b04b9abcd35a62186231ebec47cdd79e4155` |
| `dist/assets/gonq-editor.css` | `df6523f14eff76ade340c6b547932b4a2e31663e28131bd02db42e130d44e0b0` |
| `js/gonq-files-action.js` | `d1d3cd2626c0efd8b6c83038ced4517481b2b077000538629b019c1a6732e0f7` |

## Verification

- Repository `npm test` passed across desktop, mobile, Nextcloud, and the editor (1,854 tests), plus the project map, boundary and version checks. After the final adapter change, all 135 Nextcloud tests passed again.
- Playwright 1.64.0, Chromium 156.0.8078.4, on the disposable Nextcloud server. English LTR rendered with no Gonq dark class or desktop palette assigned to the document root. Enter opened the focused thread marker, Escape closed the dialog and returned focus to the marker, and an API-confirmed Save moved the live status to “Saved.”
- English RTL was exercised by switching the Nextcloud body direction at a 360 × 720 viewport. Outline reflow, horizontal fit, a 44 × 44 CSS-pixel minimum Save hit area, and touch-emulated Outline activation passed. That direction test used English content and labels.
- German LTR verified Save, the raw Markdown switch, and the CodeMirror search field using Nextcloud's German catalog. This is a sample of available translations. Untranslated catalog keys use their English source text.
- The server's dark high-contrast preference rendered a black editor background with white text (21.00:1 for that pair). Nextcloud mapped the configured administrator accent `#8c2867` to the accessible interactive color `#d88bbe`, which Gonq inherited. Search-match text measured 9.25:1 on its highlight. The German search panel accepted input and fit horizontally at 200% CSS content zoom.

## Scope and owner finding

The React host uses native form controls and dialogs with Nextcloud's palette variables. This follows the Nextcloud CSS guidance for non-Vue apps and keeps the existing editor runtime. [Nextcloud CSS guidance](https://docs.nextcloud.com/server/stable/developer_manual/html_css_design/css.html)

The shared formatted Markdown link is a span activated by modifier-click. Semantic keyboard access warrants a shared editor change and was raised for owner review. Screen-reader speech, physical touch hardware, browser zoom, and a full WCAG AA audit remain unverified. [Nextcloud universal access](https://docs.nextcloud.com/server/stable/user_manual/en/universal_access.html)
