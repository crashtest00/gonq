# Windows code signing

Release builds (`release-desktop.yml`, `v*` tags) sign every Windows binary Tauri
produces — the app exe, the NSIS installer and its uninstaller — with Azure
Artifact Signing. PR builds (`build-desktop.yml`) stay unsigned and never receive
the credentials.

## How it works

- `apps/desktop/src-tauri/tauri.windows-signing.conf.json` sets
  `bundle.windows.signCommand`. Only the Windows release step passes it, via
  `npm run tauri build -- --config src-tauri/tauri.windows-signing.conf.json`.
- The command is `trusted-signing-cli` 0.11.0 (installed with `cargo install`),
  which logs in through the Azure CLI and calls `signtool` with the Artifact
  Signing dlib. Timestamps come from `http://timestamp.acs.microsoft.com`.
- "Verify Windows signatures" fails the leg if any exe is not `Valid`, so an
  unsigned installer can never reach the GitHub Release.

## Azure

| Setting | Value |
|---|---|
| Endpoint | `https://eus.codesigning.azure.net` |
| Artifact Signing account | `vertair-signing` |
| Certificate profile | `windowsrelease` |
| App registration | `github-windows-signing`, role *Artifact Signing Certificate Profile Signer* |

## GitHub repository secrets

`AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET` (a client secret on
`github-windows-signing`). When the client secret expires, create a new one in
Azure and replace `AZURE_CLIENT_SECRET`; the release's Windows leg fails at
"Build signed package (Windows)" until then.
