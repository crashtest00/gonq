# Markdown images and links in Nextcloud

Open a Markdown document from Files. Write images as `![Alt text](images/photo.png)`. Use angle brackets for literal spaces (for example, `![Map](<images/café map.png>)`) or percent-encode the filename. Encode literal `#`, `?` and `%` as `%23`, `%3F` and `%25`. Image paths are relative to the document folder. The image insertion action is excluded in v1. Upload attachments through Files before referencing them.

The app requests images from the same-origin document endpoint with the opened file ID, path and account. The server checks current read permission on the document and asset, decodes path segments once, and accepts PNG, JPEG, GIF and WebP when the stored media type matches the bytes. The limit is 5 MiB per image. The editor uses a raster data URL created from the validated response bytes and shows an image placeholder with an explanation on failure. Direct image URLs, including remote HTTP(S), inline data, blob, absolute and protocol-relative URLs, are blocked. The app does not proxy external resources or widen the page CSP.

Ctrl/Cmd-click opens a credential-free HTTPS link in a new tab with opener and referrer disabled. The link insertion dialog uses the same URL policy.

Reopen moved or renamed documents from Files. The endpoint rejects the old document path, and a newly opened page resolves images from the new location. An image already rendered in an open editor can remain visible until the page reloads or its widget is rebuilt. Immediate invalidation after an external move requires relocation notification and image-widget invalidation support.

## Source and build provenance

- Base `origin/dev` = `9aaff4fb2dd24683377e1d2d7d51d9add9f8d1ca`.
- Release reference `v0.3.0` = `0592bd6dff0d8da9caacc4b1fde85d53e02287a8`.
- Image API contract reviewed at `9c607756befadacc21047bb19f58f13e5ee0815d`.
- Target app version 0.3.0 on Nextcloud 35.0.4. Build from this change's Git commit using the root lockfile, `npm ci` and `npm run build -w @gonq/nextcloud` on Node 22.23.3. The build checks the editor and Files action bundles.
- npm 10.9.9. Local build SHA-256 values:

| File | SHA-256 |
| --- | --- |
| `package-lock.json` | `f8837dfb389914179542e92fccb616b3eb64872816d4c4c454399d8685aef429` |
| `dist/assets/gonq-editor.js` | `9f7dd6eb44a99bef077529c077b0ce5721e18d464bf21d3360e37e0e7caf1e9e` |
| `dist/assets/gonq-editor.css` | `7a911c8c67b3635e659531f699712b10564c89c9ab638e906e168dbb58cf0844` |
| `js/gonq-files-action.js` | `d1d3cd2626c0efd8b6c83038ced4517481b2b077000538629b019c1a6732e0f7` |
