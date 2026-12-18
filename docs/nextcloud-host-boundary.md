# Nextcloud host boundary (NC-03)

The Nextcloud 35.0.4 entry point assembles one Host using `createPageHost` before rendering React. `App` injects the Host into `useGonqFile` and passes its image resolver to the shared Markdown editor.

| Service | Contract | Implementation |
|---|---|---|
| `files` | Reads the selected file by id. Saves its text with the expected version, opened path and opened user. | `host/boundary.ts`, `api.ts` |
| `images` | Resolves HTTP(S), data and blob URLs. Relative paths retain their existing error until NC-07 through NC-09. | `platform/images.ts` |
| `identity` | Captures the opened user. A different user observed in the page, in a read result or in a server error blocks writing for the life of the Host. Responses that omit the user remain compatible. | `host/boundary.ts`, `host/identity.ts`, `api.ts` |
| `lifecycle` | Acquires the per-file Web Lock, flushes drafts on page hide, offers downloads and stores drafts under the opened user, file and base version. | `host/boundary.ts`, `tabLock.ts`, `drafts.ts` |
| `errors` | Maps service failures to notices and their effects on saving. | `host/errors.ts` |

The shared editor package provides a versioned mode of `FileAccess` for a file selected by the host. Nextcloud reuses the `useDocument` session for edits, dirty state, write snapshots and reloads. Its page controller owns the version, permissions and draft recovery. The desktop and mobile controller adds platform file pickers, recents and GitHub sign-in, which require native platform modules.

The client sends `expectedUser` from Host identity on each save and checks the page identity before sending the request. A session change that the page cannot observe requires a user id in the server response. Server enforcement of `expectedUser` is deferred.

The Nextcloud bundle uses browser adapters for the editor's platform imports. `host/noNative.test.ts` checks source imports, and `scripts/check-bundle.mjs` checks the production bundle for Tauri, GitHub API, SSH, native keyring, Android storage and Rust plugin code.
