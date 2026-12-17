# Nextcloud host boundary (NC-03)

The browser side (`apps/nextcloud/src`) reaches its host only through the services typed in `src/host/boundary.ts` (`Host`, built by `createHost(api)`). Nothing in `packages/editor`, `apps/desktop` or `apps/mobile` changed.

| Service | Contract | Implementation |
|---|---|---|
| `files` (`HostFileAccess`) | `read()` returns `{fileId, name, path, content, version, permissions, userId?}`. `save(content, expectedVersion)` sends `{content, expectedVersion, path, expectedUser}`: `path` is the opened path from the last read, `expectedUser` the opened user. The shared `FileAccess` (pick/save dialogs, paths) is not used: the page opens one file by id. | `src/api.ts` |
| `images` | `resolve(src, docPath)`: http(s), data and blob resolve; any path beside the document rejects with "not shown in Gonq yet". Boundary only; pictures stored next to the file belong to NC-07..NC-09. | `src/platform/images.ts` (swapped in for the shared module by vite.config.ts) |
| `identity` | `openedUser` is the page's `data-user-id`, captured when the file opens. Every read answer and every error body that names a `userId` is compared with it; a difference is `identity-changed`, which blocks saving (drafts stay keyed by the opened user). A server that names no user is treated as the same user. | `src/host/identity.ts`, `src/api.ts` |
| `lifecycle` | Mount/unmount of the page, the one-tab-per-file Web Lock, and the localStorage draft store keyed by user, file and base version. | `src/tabLock.ts`, `src/drafts.ts` |
| `errors` | `noticeFor(e)` turns any thrown value into the page's error banner notice and its effect on saving. | `src/host/errors.ts` |

**Server side of identity (not done here).** `expectedUser` is sent now and ignored by today's PHP (extra body fields are not bound). For the server to enforce it, `DocumentService::save` should answer 409/403 `{code: "identity_changed", userId: <session user>}` when `expectedUser` differs from the session user, and reads should include `userId`; the client already maps both. This is a backend change outside this ticket.

**Shared logic.** CodeMirror, Markdown, tables, embedded comment threads and the outline come from `@gonq/editor` (`editor/MarkdownEditor`, `model/outline`); the page has an Outline toggle over `outlineOf` that calls the editor's `reveal`.

**No native code.** The entry point imports no Tauri, GitHub, SSH, keyring, Android-storage or plugin module and none of the import-all-features `commands` barrel, and registers no feature. Enforced by `src/host/noNative.test.ts` (sources) and `scripts/check-bundle.mjs` (built bundle, part of `npm run build -w @gonq/nextcloud`).
