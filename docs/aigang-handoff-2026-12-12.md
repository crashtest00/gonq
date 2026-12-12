# AI Gang handoff: where Gonq had to work around or patch the platform

**Purpose:** list every place where Gonq, built by AI Gang on a self-hosted install, had to work around AI Gang or fill a gap in it. Each entry ends with a suggested upstream fix.

**Date:** 2026-12-12

**Audience:** the maintainer of [crashtest00/ai-gang](https://github.com/crashtest00/ai-gang).

## How to read this

- Entries are grouped by component. The numbers in the summary table match the numbers in the sections.
- Each entry has: **Gap** (how it breaks, with AI Gang file:line), **Impact**, **What we did**, **Status**, **Ask**, **Source**.
- AI Gang file:line references are as of the time each problem was found. Lines may have moved since.
- "Gonq #N" is a Gonq pull request. `docs/<file>` is a file in the Gonq repo.
- "Local AI Gang commit" means a commit on a branch of the AI Gang repo that exists only on the Gonq build host. It was never pushed, and any of them can be provided as a patch.

### Status legend

| Status | Meaning |
|---|---|
| **patched locally (live)** | Changed on the build host and running today. Not upstream. |
| **patched locally (not live)** | A local change exists but is not running today. |
| **worked around** | Handled with a manual step or a standing process rule. Nothing in AI Gang was changed. |
| **open** | Logged only. Nothing was done. |
| **resolved in Gonq only** | Fixed in the Gonq repo's own copy of an AI Gang-owned file, such as its Jenkinsfile. The AI Gang template is unchanged. |

---

## Current state of the build host

States below were checked on 2026-12-12.

**Parallel sessions are only half deployed** (local branch `feat/parallel-agent-sessions`; see entries 50-53):
- **Live:** the ScrumMaster half, which is the reaper, the Active Agent Roster and the dispatch fixes. The librarian's worktree delivery is also live.
- **Not live:** the agent subscriber half. Since the gonq-dev container came back after a host reboot on 2026-12-05, pm2 has been running the old serial `/agent-docs/subscriber.js`. The parallel subscriber is staged in the container but not running.
- **Effect:** the reaper has logged no resumes since that reboot. Ack-on-start, the per-dispatch worktrees and the subscriber's half of the stale-resume fix are all off.

**Running today, patched locally:**
- **ScrumMaster image.** It matches `fix/serialize-implementation-dispatch` (097fd8a) byte for byte. That covers:
  - the implementation dispatch gate;
  - the conflict check;
  - per-role dispatch limits;
  - one dispatch per arrival at `ready`;
  - the ScrumMaster half of the reaper fix.
- **core-api and core-consumers.** They match `fix/rollup-unblocks-dependents` (0f97d19), the rollup-unblock fix.
- **Jenkins:**
  - the release tag follows the app version (`dev` 0c0e1b9);
  - a compose override mounts `jenkins/` and a Jenkins-owned project clone;
  - an overridden `jenkins.yaml` skips the prod-server deploy;
  - the multibranch scan runs every minute.
- **Config overrides (untracked files):**
  - ScrumMaster `JENKINS_URL` uses the container DNS name;
  - ScrumMaster gets `GITHUB_TOKEN`;
  - the librarian runs as UID 1001.
- **Agent-definition overlays.** The devops, frontend and backend definitions are bind-mounted read-only over `/agent-docs/agents/` in the project container.
- **Gonq project container.** It builds the agent user as UID/GID 1001 and adds the Chromium libraries.

---

## Summary

| # | Title | Component | Status | Upstream ask |
|---|---|---|---|---|
| 1 | Librarian UID hard-coded to 1000 | Install / core compose | patched locally (live) | Derive UID/GID from the install user |
| 2 | Tauri template's `useradd` collides with base image; fixed UID | Templates | patched locally (not live as template) | `userdel -r node`; UID/GID build arg |
| 3 | Tauri template lacks Chromium system libs | Templates | patched locally (live, project only) | Add `libnss3`, `libnspr4` |
| 4 | Project image has no YAML parser | Templates | open | Add `yq` or python3-yaml |
| 5 | Project registration dirties tracked `projects.json` | Install | worked around | Keep runtime registration untracked |
| 6 | Install pitfalls not covered by docs | Install docs | worked around | Document and preflight-check them |
| 7 | Beta Traefik pin rejected by current Docker | Beta VM compose | worked around | Bump the Traefik pin |
| 8 | Jenkins compose doesn't mount scripts or projects path | Jenkins | patched locally (live) | Mount `jenkins/`; jobs clone their own workspace |
| 9 | Release jobs need a Jenkins-owned authenticated clone | Jenkins | patched locally (live) | Clone and auth from `github-token` credential |
| 10 | ScrumMaster `JENKINS_URL` unset or wrong in its container | Install / ScrumMaster | patched locally (live) | Default to container DNS name |
| 11 | Release trigger is a silent no-op but logs success | ScrumMaster | open | Throw, comment on Release, validate at startup |
| 12 | Recreating Jenkins drops pass-through env vars | Jenkins docs | worked around | Say "source root `.env`" in recreate steps |
| 13 | Multibranch job polls every 5 min; no webhook | Jenkins | patched locally (live) | Trigger scan from ScrumMaster on PR events |
| 14 | Agents can't reach Jenkins logs | Jenkins / network | worked around | Make logs reachable or embed excerpts |
| 15 | Failure comments and `pipeline_retry` carry no cause | Jenkinsfile template | worked around | Include failing stage and log tail |
| 16 | Post-merge failure comment always blames deploy | Jenkinsfile template | worked around | Name the actual failing stage |
| 17 | Infra failures sent to the agent as code rework | Jenkinsfile / pipeline_retry | worked around | Detect infra failures; re-run instead |
| 18 | Groovy compile error gives no signal | Jenkins pipeline | worked around | Report load failures like build failures |
| 19 | Unattributable pipeline/deploy events only logged | core-consumers | worked around | Alert; attribute by branch name |
| 20 | Later deploy credits only the newest PR's item | core-consumers | worked around | Credit every item whose PR is in the deploy |
| 21 | Deploy failure after promote can't be retried | Jenkinsfile template | open | Make the deploy re-runnable |
| 22 | ~54% of executor time on duplicate builds | Jenkinsfile template | resolved in Gonq only | Fold tested-tree skip into template |
| 23 | Template runs no Rust tests | Jenkinsfile template | resolved in Gonq only | Add a Rust check stage for Tauri projects |
| 24 | Workflow, native and Windows changes untested before release | Jenkins / desktop lane | open | Native check or `actionlint` on relevant PRs |
| 25 | PR build doesn't build the Beta image | Jenkinsfile template | open | Build (no push) when Dockerfile/manifests change |
| 26 | No browser e2e lane | Jenkins pipeline | resolved in Gonq only | Offer an e2e lane |
| 27 | Native builds only via a Release; undocumented | ScrumMaster / core / docs | worked around | Document; add a non-release native check |
| 28 | `trigger-native-build.sh` swallows dispatch errors | Jenkins scripts | open | Capture stderr, fail fast |
| 29 | Preview URL hard-coded `https://`, no port | `jenkins.yaml` | open | Configurable `PREVIEW_BASE_URL` |
| 30 | Release gate refuses RC while any item is in-review | core | worked around | Test-build path before acceptance |
| 31 | Release tag ignores the app's version | Jenkins scripts | patched locally (live) | Merge 0c0e1b9 |
| 32 | production-promote deploys to a prod server before tagging | `jenkins.yaml` | patched locally (live) | Release target per project; irreversible steps last |
| 33 | "Confirm on the release" stage always crashes | `jenkins.yaml` | worked around | Fix `$body` escaping; add a Job DSL test |
| 34 | Promote failure comment always says PR still open | `jenkins.yaml` | worked around | Name the failed stage; check PR state |
| 35 | Release PR into `prod` always conflicts | Release branch model | worked around | Don't squash into prod |
| 36 | `buildWithParameters` returns 400 for production-promote | Jenkins | worked around | Fix or document the re-trigger path |
| 37 | Abandoned Release leaves branch and prod PR open; no re-cut | Jenkins / core | worked around | Close PR and delete branch on abandon; document re-cut |
| 38 | `release-desktop` fails the whole release on one flaky test | Desktop release workflow | worked around | Re-run a single failed test first |
| 39 | Failed publish leaves a tag with no GitHub Release | Release flow | worked around | Report publish outcome on the Release |
| 40 | macOS builds are Apple-silicon only, undocumented | Desktop handbook | open | Document, or build universal |
| 41 | Desktop scaffold ships no `.gitattributes` | Desktop scaffold | open | Ship `* text=auto eol=lf` |
| 42 | Shared `/workspace` never reset between dispatches | Subscriber | patched locally (not live) | Per-dispatch worktree from fresh origin |
| 43 | Stream reclaim re-runs any session over 10 min | Subscriber (`streams.js`) | patched locally (not live) | Ack on start; reaper; merge branch |
| 44 | Agent-created subtasks dispatched twice | ScrumMaster dispatch | patched locally (live) | Merge 78e9a7c |
| 45 | Reaper resumes and fails already-finished Tasks | ScrumMaster reaper / subscriber | patched locally (partly live) | Merge 6eaecaf |
| 46 | Reaper fails items that reported at PR open, then pushed fixes | ScrumMaster reaper | open | Treat "completed with open PR" as reported |
| 47 | Subscriber still re-ran completed tickets (2026-11-27) | Subscriber | open | Investigate; dedupe by Task state |
| 48 | Session that ends without `a2a-submit` goes unnoticed | Subscriber / gateway | worked around | Treat as error: re-prompt or flag |
| 49 | Gateway A2A Tasks live only in memory | ScrumMaster gateway | worked around | Persist Tasks or rebuild at startup |
| 50 | No implementation serialization; auto-merge stalls on conflict | ScrumMaster dispatch | patched locally (live) | Adopt the dispatch gate |
| 51 | Conflicting PRs stall silently | ScrumMaster | patched locally (live) | Adopt conflict check plus a dedicated prompt |
| 52 | One project-wide limit serializes disjoint roles | ScrumMaster dispatch | patched locally (live) | Per-role limits in project config |
| 53 | Held items re-offered only when something leaves flight | ScrumMaster dispatch | worked around | Re-offer at startup and on limit change |
| 54 | Rework prompt and transition semantics are wrong after merge | ScrumMaster prompts / core | worked around | Post-merge rework prompt |
| 55 | `in-progress` set at dispatch, not when the agent starts | ScrumMaster / subscriber | open | Separate "queued" from "running" |
| 56 | Dispatches inside a usage-limit window fail and re-run | Subscriber / dispatch | worked around | Detect limit; pause dispatch |
| 57 | No alert for stalled or blocked items | ScrumMaster / core | worked around | Built-in stall and blocked alerts |
| 58 | Open gaps in the parallel-sessions design | Subscriber / container | open | Address before upstreaming |
| 59 | Updating the subscriber requires a container recreate | Project container | open | Versioned subscriber, not baked into image |
| 60 | Rollup to `done` never unblocks dependents | core `store.py` | patched locally (live) | Merge 0f97d19 |
| 61 | Story auto-completes before any story-level check | core rollup | worked around | A `verifying` state |
| 62 | A cancelled blocker blocks its dependent forever | core link gating | worked around | Count `cancelled` as resolved |
| 63 | Operator can't edit or delete work-item or artifact links | Admin / permissions | worked around | Let operator edit/remove links |
| 64 | No API to create work items or set the assignee | core API / admin | worked around | Create and assignee endpoints |
| 65 | A status-changing admin save drops other edits | Django admin | worked around | Apply all edits, or reject the save |
| 66 | Work-item add form has silent traps | Django admin | worked around | Validate and fail loudly |
| 67 | Release-detail inline silently dropped without permission | Django admin / roles | worked around | 400 on forbidden inlines; fix operator role |
| 68 | Grouping stories need full story fields to close | core `store.py` | worked around | Exempt grouping stories |
| 69 | Same-status transition is a silent no-op | core transitions | worked around | Reject or re-dispatch explicitly |
| 70 | Priority scale inverted and undocumented | core model / admin | worked around | Document; critical-path flag |
| 71 | Spec-link `requirementId` is unchecked free text | Gateway / model | worked around | Validate it, or label it free text |
| 72 | Actor attribution is unauthenticated free text | core API (`X-Actor`) | worked around | Derive actor from credentials |
| 73 | DevOps agent definition can't complete a work item | Agent definitions | patched locally (live) | Adopt the workflow overlay |
| 74 | Definitions hard-code `main` and branch from a stale base | Agent definitions | patched locally (live) | Fresh `origin/<default branch>` |
| 75 | Branch-prefix rule contradicts refinement; PR body skips criteria | Agent definitions / refinement | patched locally (live) | One shared branch rule; criteria section |
| 76 | Hand-edited CLAUDE.md map is the top conflict hotspot | Agent definitions / scaffold | patched locally (live) | Generated map in scaffold |
| 77 | No supported per-project agent-definition override | Agent definitions / container | worked around | Supported override mechanism |
| 78 | Frontend agent never checks UI in a real browser | Agent definitions | open | Browser check per visible criterion |
| 79 | Agent tests that cannot fail are accepted | Agent definitions | open | Require a test that fails without the change |
| 80 | DevOps agent verifies CI in a dirty workspace | Agent definitions | open | Verify from a clean checkout |
| 81 | Agents edit outside their subtask's role scope | Agent definitions / refinement | open | Repo-wide subtasks or relaxed scopes |
| 82 | Agents stack PRs on unmerged siblings | Agent definitions / dispatch | worked around | Always branch from origin default branch |
| 83 | Refinement can't order sibling subtasks | Refinement / dispatch | worked around | `blocks` between subtasks, gated |
| 84 | Refinement prescribes "one shared PR" that can't happen | Refinement | worked around | Don't prescribe branch layout |
| 85 | Frontend/backend halves diverge at the contract | Refinement | worked around | Copy contracts verbatim; generated bindings |
| 86 | Subtask without literal "Acceptance" heading has no criteria | Refinement / agent definitions | worked around | Copy story criteria verbatim |
| 87 | Setup omits PAT permission "Actions: Read and write" | GitHub / setup | worked around | Document and probe the token |
| 88 | Multibranch job and repo settings configured by hand | GitHub / init | worked around | Generate them from init and JCasC |
| 89 | A PR with no merge ref never builds, silently | GitHub / Jenkins | worked around | Flag open PRs with no build |
| 90 | PR build that fails at checkout notifies nobody | GitHub / Jenkins | worked around | Retry checkout; attribute via `CHANGE_ID` |
| 91 | `GH_TOKEN` readable via `pm2 jlist` | Project container | open | Keep secrets out of pm2 env dumps |
| 92 | Delivered `artifacts/` sit untracked in the repo tree | Librarian | open | Deliver outside the tree or ignore it |
| 93 | Librarian delivers only into `<project>/src` | Librarian | patched locally (live, unused) | Worktree-aware delivery |
| 94 | Multi-repo projects are promised but unbuilt | Project model, many | worked around | See the 12 sub-gaps |
| 95 | Platform has no verification (QE) stage | Lifecycle | worked around | Verification stage that gates dependents |
| 96 | No desktop, native or device verification lane | Platform lanes | worked around | Fake-backend web mode, or a native smoke job |
| 97 | Auto-merge lands before review; rework to merged PR is lost | Jenkins / lifecycle | worked around | Refuse pushes to merged PR branches; rework prompt |
| 98 | No path for platform or tooling branches in a project repo | Jenkinsfile / process | worked around | Reserved prefix with defined CI behaviour |
| 99 | Jenkins container memory default (768M) too small | Jenkins | patched locally (live) | Make the limit configurable |
| 100 | Disk sweep can't reclaim per-PR multibranch workspaces | Jenkins | worked around | Prune workspaces of closed/merged PR jobs |

---

## A. Install, setup and templates

**1. Librarian UID is hard-coded to 1000**
- **Gap:**
  - `services/core/docker-compose.yml:126` sets the librarian to `user: "1000:1000"`.
  - On this host, `projects/` is owned by UID 1001.
- **Impact:** every artifact delivery failed with `copy_failed: Permission denied`. No artifact could reach any project, and the agent went `needs-clarification`.
- **What we did:** an untracked `services/core/docker-compose.override.yml` sets `librarian.user: "1001:1001"`.
- **Status:** patched locally (live)
- **Ask:** derive the UID/GID from the install user (or the owner of `projects/`) at init time, or make it an env var.
- **Source:** `docs/overnight-build-2026-10-08.md` (06:13 row, "Local AI Gang changes"). Quote: "no artifact can be delivered into any project."

**2. The Tauri Dockerfile template fails to build and uses a fixed UID**
- **Gap:**
  - `Docker Templates/Dockerfile-tauri.template:21` runs `useradd -m -u 1000 aigang` on `node:22-bookworm`, which already has `node` at UID 1000. Every build exits with code 4.
  - Even when fixed, UID 1000 can't write a `/workspace` owned by a 1001 install user.
- **Impact:** the project container could not be built from the template.
- **Also found:**
  - After swapping to the Tauri template, `ai-gang.config.json` still said web/node-express, because startup leaves an existing Dockerfile alone.
  - The template command doesn't run `gh auth setup-git`, so agents' `git push` had no credentials.
- **What we did:**
  - Local AI Gang commit `fix/tauri-template-uid` 1c22ae6 runs `userdel -r node` first.
  - Gonq's own untracked `projects/gonq/Dockerfile` carries the same fix, builds the user as UID/GID 1001 via build args, and runs `gh auth setup-git` from the compose command.
- **Status:** patched locally (not live as a template; the project's own Dockerfile is live)
- **Ask:**
  - Merge 1c22ae6.
  - Add a UID/GID build arg to the templates.
  - Add `gh auth setup-git` to the template command.
  - Update the project type when the template changes.
- **Source:** finding on the build host (2026-10-07); local commit 1c22ae6.

**3. The Tauri template lacks the system libraries headless Chromium needs**
- **Gap:** `Dockerfile-tauri.template` has no `libnss3` or `libnspr4`, so Playwright's headless shell cannot start.
- **Impact:**
  - Agents' and QE's browser checks failed, or needed the libraries hand-extracted under `/tmp` with `LD_LIBRARY_PATH`.
  - One story's e2e acceptance failed on this.
- **What we did:** added both packages to Gonq's project Dockerfile.
- **Status:** patched locally (live, project only)
- **Ask:** add the NSS libraries to the Tauri template.
- **Source:** finding on the build host (2026-10-10).

**4. The project image has no YAML parser**
- **Gap:** the DevOps definition makes a YAML parse check mandatory, but the image has no parser.
- **Impact:** the check was skipped ("no YAML parser was available here") until the agent was told to use `npx js-yaml`.
- **What we did:** told the agent to use `npx js-yaml`.
- **Status:** open
- **Ask:** add `yq` or python3-yaml to the project image.
- **Source:** `docs/github-builds-aigang-issues-2026-10-09.md` (15:48, 16:18, bug #7).

**5. Project registration dirties a tracked file**
- **Gap:** `init-project.sh` registers the project in the tracked `services/scrummaster/config/projects.json`.
- **Impact:** the install's main checkout always shows a modified file, which can be swept into an unrelated commit.
- **What we did:** a standing rule never to commit it.
- **Status:** worked around
- **Ask:** keep runtime project registration in an untracked or ignored file.
- **Source:** finding on the build host.

**6. Install pitfalls not covered by the docs**
- **Gap:** three problems hit during setup that the docs don't cover:
  - the install user was not in the `docker` group;
  - the OAuth token was truncated by terminal line-wrapping (a valid token is 108 characters);
  - the fine-grained PAT was created read-only.
- **Impact:** setup failures that had to be diagnosed by hand.
- **What we did:** fixed each by hand.
- **Status:** worked around
- **Ask:** document these, and have init preflight-check group membership, token length and token scopes.
- **Source:** finding on the build host (2026-10-07).

**7. The Beta Traefik pin is rejected by current Docker**
- **Gap:** beta-vm/traefik pins Traefik v3.1. Docker Engine 29 rejects it ("client version 1.24 is too old").
- **Impact:** the Beta stand-in could not use the repo's Traefik compose file.
- **What we did:** run `traefik:v3.6.1` from a local directory outside the repo.
- **Status:** worked around
- **Ask:** bump the Traefik pin.
- **Source:** finding on the build host (2026-10-07).

---

## B. Jenkins and release flow

### B1. Jenkins setup

**8. Jenkins compose doesn't mount the job scripts or the projects path**
- **Gap:**
  - In `jenkins/jenkins.yaml`, the jobs run `node /home/aigang/ai-gang/jenkins/scripts/*.js`.
  - The release jobs `git` in `PROJECT_DIR=/home/aigang/ai-gang/projects/${PROJECT_NAME}/src` (`jenkins.yaml:93`, `:223`).
  - `jenkins/docker-compose.yml:11-19` mounts neither path.
  - `init-jenkins.sh` passes `-f` explicitly, so override files are skipped.
- **Impact:** release-candidate and production-promote failed at their first stage. The cleanup jobs couldn't find their scripts.
- **What we did:** an untracked `jenkins/docker-compose.override.yml`:
  - mounts the checkout's `jenkins/` read-only;
  - mounts a Jenkins-owned projects tree (entry 9) at `/home/aigang/ai-gang/projects`;
  - mounts the overridden `jenkins.yaml` (entry 32).
- **Status:** patched locally (live)
- **Ask:**
  - Mount the scripts in the base compose file.
  - Have the release jobs clone into their own workspace (`checkout scm`) instead of using a host path.
- **Source:** `docs/github-builds-aigang-issues-2026-10-09.md` (15:30/15:37, bug #4, local change #1).

**9. Release jobs need a Jenkins-owned, authenticated clone**
- **Gap:** `jenkins.yaml:107-110` runs `git checkout -B release/<sha>` and `git push` in the project path. If that path is the agents' `/workspace`:
  - it switches the branch under the agents;
  - Jenkins (UID 1000) hits "dubious ownership" on a tree owned by UID 1001;
  - `origin` has no credentials for `git push`.
- **Impact:** the release jobs could not run safely or push.
- **What we did:** a separate clone at `<host>/jenkins-projects/gonq/src`, owned by UID 1000, with `credential.helper "!gh auth git-credential"`. gh reads `GITHUB_TOKEN`.
- **Status:** patched locally (live)
- **Ask:** the jobs clone for themselves and set up git auth from the `github-token` credential (`gitUsernamePassword`), as the Jenkinsfile already does.
- **Source:** `docs/github-builds-aigang-issues-2026-10-09.md` (15:30 row 5, 15:38, bug #5, local change #2).

**10. ScrumMaster's `JENKINS_URL` is never set, and the root value is wrong inside its container**
- **Gap:**
  - `scripts/init-jenkins.sh:98-108` writes `http://localhost:8080` (or a droplet or tunnel URL) to the root `.env` only.
  - Nothing copies it into `services/scrummaster/.env`.
  - `services/scrummaster/.env.example:28` points at the wrong file.
  - Inside the ScrumMaster container, `localhost` is ScrumMaster itself.
- **Impact:** release-candidate never triggered.
- **What we did:** set `JENKINS_URL=http://ai-gang-jenkins:8080` in `services/scrummaster/.env` and recreated ScrumMaster.
- **Status:** patched locally (live)
- **Ask:**
  - Default to the container DNS name, as `WORKITEM_SERVICE_URL=http://core:9100` already does.
  - Keep the external URL for humans only.
  - Fail loudly when it is unset.
- **Source:** `docs/github-builds-aigang-issues-2026-10-09.md` (17:25/17:32, bug #13, local change #3).

**11. ScrumMaster's release trigger is a silent no-op, but still logs success**
- **Gap:**
  - In `services/scrummaster/src/jenkins.js:11-15`, `invoke` returns quietly when `JENKINS_URL` is unset.
  - `:40-42` then logs "Triggered" anyway.
- **Impact:** the Release sat `in-progress` with no job behind it and nothing on the item. The log read: "`[jenkins] JENKINS_URL not set — skipping release-candidate trigger` immediately followed by `[jenkins] Triggered release-candidate …`".
- **What we did:** fixed the config (entry 10), then re-requested the Release by moving it in-progress → proposed → in-progress.
- **Status:** open (the code bug; the config is fixed locally)
- **Ask:** `invoke` throws when the URL is unset, the handler comments on the Release, and ScrumMaster validates the setting at startup.
- **Source:** `docs/github-builds-aigang-issues-2026-10-09.md` (17:25, bug #12).

**12. Recreating Jenkins with the override silently drops pass-through env vars**
- **Gap:** `docker compose … up -d` without the root `.env` sourced dropped `BETA_VM_HOST`, with no error. No doc warns about this.
- **Impact:** Beta deploys would break silently.
- **What we did:**
  - A standing rule: recreate with both `-f` files and the root `.env` sourced.
  - Gate the recreate on zero busy executors, because one recreate interrupted a running dev build.
- **Status:** worked around
- **Ask:** the recreate instructions should say to source the root `.env`. Better, fail when a pass-through var is empty.
- **Source:** `docs/overnight-build-2026-10-08.md` (18:07). Quote: "The first recreate **dropped the pass-through env BETA_VM_HOST**".

**13. The multibranch job polls every 5 minutes, with no webhook**
- **Gap:**
  - `PeriodicFolderTrigger H/5` is set outside `jenkins.yaml`.
  - It adds 0-5 minutes twice per cycle: once to pick up the PR, once to pick up `dev`.
  - A LAN install can't receive GitHub webhooks.
- **Impact:** builds and Beta lagged merges. At first a scan was triggered by hand after every PR open and merge.
- **What we did:** changed the job's runtime `config.xml` to scan every minute (`* * * * *`), keeping a backup.
- **Status:** patched locally (live; runtime job config, not in JCasC)
- **Ask:** ScrumMaster already sees "PR opened", so it could trigger the scan through the Jenkins API. Keep a slow fallback scan.
- **Source:** `docs/overnight-build-2026-10-08.md` (07:22, bug #7); `docs/aigang-field-notes-2026-10-26.md` (16:07, summary #4); `docs/orchestrator-skill.md` ("The build chain").

### B2. Pipeline and CI feedback

**14. Agents can't reach Jenkins logs**
- **Gap:** from the project container, Jenkins is at `localhost:8080`, which gives connection refused or 403.
- **Impact:** a red build reaches the agent only as a generic comment. This is the root cause of entries 15-18.
- **What we did:** the orchestrator reads the console and posts the failing lines on the work item, every time.
- **Status:** worked around
- **Ask:** make logs reachable from project containers, or embed an excerpt in the comment (entry 15).
- **Source:**
  - `docs/overnight-build-2026-10-08.md` (08:48)
  - `docs/aigang-parallel-agent-sessions-spec.md` ("Known gaps")
  - `docs/aigang-field-notes-2026-10-29.md` (#4)
  - `docs/editor-bugfix-review-2026-10-24.md` ("Pipeline")

**15. Failure comments and `pipeline_retry` carry no failing stage, test or log excerpt**
- **Gap:** agents get only "Pipeline failed… please review and fix". Rust test and clippy names are not passed on either.
- **Impact:** agents misdiagnosed test failures as infrastructure, went `needs-clarification`, or asked for re-runs.
- **What we did:** the orchestrator posts the failing test name, the panic text and the file:line on the item.
- **Status:** worked around
- **Ask:** include the failing stage and the tail of the log, including test names, in the comment and in `pipeline_retry`.
- **Source:**
  - `docs/overnight-build-2026-10-08.md` (08:48)
  - `docs/aigang-field-notes-2026-10-26.md` (18:16, 23:35)
  - `docs/aigang-concurrency-research-2026-10-26.md` (§8)
  - `docs/aigang-field-notes-2026-10-29.md` (#4)

**16. The post-merge failure comment always blames "beta promotion / deploy"**
- **Gap:** the deploy stage is "skipped due to earlier failure", but the comment names the deploy even when Test failed.
- **Impact:** agents blocked on "infrastructure" for test failures they had caused.
- **What we did:** grep the console before believing the comment.
- **Status:** worked around
- **Ask:** name the stage that actually failed.
- **Source:** `docs/editor-bugfix-review-2026-10-24.md` ("What went wrong" #4).

**17. Infrastructure failures are sent to the agent as code rework**
- **Gap:** three cases:
  1. A build killed by a Jenkins restart (`exit code -1`, "Resuming build … after Jenkins restart") publishes `pipeline_retry` and redispatches the agent.
  2. A network timeout pushing to GitHub during promote, after all tests passed, leaves the item `in-progress` and tells nobody.
  3. A flaky test bounces the agent with rework instead of getting a re-run.
- **Impact:** agents were redispatched for failures they didn't cause, and some items stalled silently.
- **What we did:**
  - Re-ran builds by hand.
  - Posted "infrastructure, no code change" clarifications.
  - Did not count these as rework rounds.
- **Status:** worked around
- **Ask:**
  - Treat exit -1 and resume-after-restart as infrastructure, and re-run.
  - Retry promote once, then comment.
  - Re-run on a known-flaky failure.
- **Source:**
  - `docs/overnight-build-2026-10-08.md` (18:17)
  - `docs/github-builds-aigang-issues-2026-10-09.md` (15:47, bug #9)
  - `docs/aigang-field-notes-2026-10-26.md` (06:32, 21:03)
  - `docs/aigang-concurrency-research-2026-10-26.md` (§8)

**18. A Jenkinsfile Groovy compile error gives the agent no signal**
- **Gap:** `WorkflowScript: 289: unexpected char` fails before any stage runs, so the failure-comment step never runs.
- **Impact:** the agent had already reported `completed`, so the item would have sat in-progress forever.
- **What we did:** posted the error on the item and re-readied it.
- **Status:** worked around
- **Ask:** report a pipeline that fails to load like any other PR-build failure.
- **Source:** `docs/aigang-field-notes-2026-10-29.md` (#3).

**19. Unattributable pipeline and deploy events are only logged**
- **Gap:** when no item claims a PR, core-consumers logs `Unresolved delivery reference … nothing could be attributed` and tells no one.
- **Impact:** PR #35 (docs), PR #37 (the agent skipped a2a-submit) and PR #140 (after a ScrumMaster restart) were deployed with no item updated. Nobody learned that the Beta deploy was skipped.
- **What we did:** recorded the PR artifact by hand and moved the items.
- **Status:** worked around
- **Ask:** surface it on a project-level item or alert the operator. Attribute by head branch name (`*/<work-item-uuid>-*`).
- **Source:** `docs/github-builds-aigang-issues-2026-10-09.md` (15:47, 17:08); `docs/aigang-field-notes-2026-10-26.md` (04:25).

**20. A later deploy is credited only to the newest PR's item**
- **Gap:** when an earlier PR's dev build failed and a later build deployed both changes, only the newest PR's work item is credited.
- **Impact:** the earlier item stays `failed` or `needs-clarification`.
- **What we did:** moved it by hand.
- **Status:** worked around
- **Ask:** credit every item whose PR is contained in the deployed SHA.
- **Source:** finding on the build host (2026-10-24).

**21. A deploy that fails after the promote step can't be retried**
- **Gap:** the Jenkinsfile gate `PROMOTE_SHA != BETA_SHA` makes a rebuild skip the deploy once the promote step has run.
- **Impact:** build #88 failed after promote. Rebuild #89 skipped the deploy, so item 46ccd441 got no Beta record.
- **What we did:** logged it.
- **Status:** open
- **Ask:** make the deploy re-runnable, for example by recording a successful deploy rather than a successful promote.
- **Source:** finding on the build host (2026-10-18).

**22. About 54% of Jenkins executor time went to builds nobody reads**
- **Gap:** three causes:
  1. Merged branches were not deleted (`delete_branch_on_merge=false`), so each was rebuilt as a plain branch alongside the dev build. 4 of 24 such builds failed silently.
  2. The push to `beta` re-tests a tree that has already been tested.
  3. In 85% of merges the dev build re-tests the exact tree the PR build already tested.
- **Impact:** slow cycles and noise. The first skipped dev build took 2.6 minutes instead of 12-17.
- **What we did:**
  - The owner enabled auto-delete of merged branches.
  - Gonq #154 posts a `gonq/tested-tree` status from PR builds.
  - The dev build skips Install/Test/Build when the tree was already tested.
  - Beta, prod and leftover builds skip Install/Test/Build.
  - Rust checks run in parallel.
- **Status:** resolved in Gonq only (the template is unchanged)
- **Ask:**
  - Fold this into `setup/Jenkinsfile.template`, with a timeout and an abort rethrow around the status lookup.
  - Have init set `delete_branch_on_merge`.
- **Source:** `docs/aigang-field-notes-2026-10-26.md` (16:05, 17:20); `docs/aigang-concurrency-research-2026-10-26.md` (§2); Gonq #154.

**23. The Jenkinsfile template runs no Rust tests**
- **Gap:** backend Rust tests were never run in CI for a Tauri project.
- **Impact:** QE had to run `cargo test` in throwaway containers.
- **What we did:** Gonq's Jenkinsfile added a "Rust checks" stage (`cargo test` and clippy), dispatched to GitHub Actions and run in parallel.
- **Status:** resolved in Gonq only
- **Ask:** add a Rust check stage to the template for Tauri projects.
- **Source:** `docs/overnight-build-2026-10-08.md` (01:03, bug #8); `docs/aigang-field-notes-2026-10-26.md` (17:20).

**24. Workflow, native and Windows changes go untested until release**
- **Gap:**
  - The PR build is web-only.
  - A broken `.github/workflows/*` or a `src-tauri` change goes green and auto-merges.
  - A path filter on `src-tauri/` skips PRs that change only workflows, so new CI steps never ran on their own PRs.
  - Windows is first exercised at release time.
- **Impact:** CRLF bugs failed 4 tests in RC #1. Later RCs hit 31 Windows test failures and an ungated `.ino()`.
- **What we did:** caught some problems by reading the diff, and carried checks into the next Rust PR. Windows fixes went into bugfix stories.
- **Status:** open
- **Ask:** when a PR touches workflows or `src-tauri/**`, dispatch `build-desktop` for the PR head, or at least run `actionlint` plus a clean-checkout Linux `cargo test`.
- **Source:** `docs/github-builds-aigang-issues-2026-10-09.md` (15:48, 18:04, bugs #8, #14); `docs/aigang-field-notes-2026-10-29.md`.

**25. The PR build doesn't build the Beta Docker image**
- **Gap:** the Dockerfile is built only post-merge.
- **Impact:** a Dockerfile that copied only the root `package.json` (`tsc: not found`) passed the PR build and failed the post-merge deploy (dev #215), blocking Beta.
- **What we did:** a fix PR after the merge (Gonq #230).
- **Status:** open
- **Ask:** build the Beta image, without pushing, in the PR build when the Dockerfile or manifests change.
- **Source:** `docs/aigang-field-notes-2026-10-29.md` (#7).

**26. There is no browser e2e lane**
- **Gap:** Jenkins runs `npm ci` and `npm test` only.
- **Impact:**
  - Playwright specs went stale.
  - PRs falsely claimed "Jenkins ran the e2e".
  - A stale spec later blocked a desktop publish.
- **What we did:** Gonq's own `e2e.yml` (GitHub Actions) is dispatched by the orchestrator by SHA and gates the `release-desktop` publish.
- **Status:** resolved in Gonq only (a release-time gate; there is still no per-PR e2e)
- **Ask:** offer an optional e2e lane in the template.
- **Source:** `docs/e2e-testing.md` ("Where it runs"). Quote: "**Not per PR, and not in Jenkins.**"

### B3. Release flow

**27. Native builds happen only through a Release, and nothing says so**
- **Gap:**
  - `build-desktop` runs only from release-candidate.
  - release-candidate runs only on a Release moving `proposed` → `in-progress` (`services/scrummaster/src/handlers.js:113-118`, `services/core/workitems/store.py:527-540`).
  - Nothing creates or requests a Release.
- **Impact:** "a finished desktop project never gets a native build unless someone knows this."
- **What we did:** created Releases as the operator account. Ran one-time manual dispatches with the owner's approval.
- **Status:** worked around
- **Ask:**
  - Say it in UserGuide.
  - Add a cheap non-release native check on dev merges, or a manual "native build" action.
- **Source:** `docs/github-builds-aigang-issues-2026-10-09.md` (15:30 row 3, bug #3).

**28. `trigger-native-build.sh` swallows dispatch errors**
- **Gap:** `jenkins/scripts/trigger-native-build.sh:25` runs `gh workflow run … >/dev/null 2>&1`.
- **Impact:** a failed dispatch showed only as `STATUS=unknown` with an empty URL, after about 60 s of polling. "Nothing in the job says 'token lacks Actions write'."
- **What we did:** dispatched by hand.
- **Status:** open
- **Ask:** capture stderr, print `STATUS=failed` with the error text, and skip the poll.
- **Source:** `docs/github-builds-aigang-issues-2026-10-09.md` (04:43 row 2, bug #2).

**29. The preview URL is hard-coded to `https://` with no port**
- **Gap:** `jenkins.yaml:128` builds `https://rc-<sha>.<PREVIEW_DOMAIN>`.
- **Impact:** on this install the preview is plain http on a non-default port, so the URL recorded on the Release is unreachable.
- **What we did:** noted it.
- **Status:** open
- **Ask:** build the URL from a configurable `PREVIEW_BASE_URL`.
- **Source:** `docs/github-builds-aigang-issues-2026-10-09.md` (15:30, 18:04, bug #6).

**30. The release gate refuses an RC while any item is in-review**
- **Gap:**
  - `ReleaseGateError` (REQ-11, `services/core/workitems/store.py`) refuses a release request while any item is `in-review`.
  - Beta is the web build, so desktop-only work can't be accepted there.
  - Native installers come only from the RC job.
- **Impact:**
  - The request was refused with "12 work item(s) are still awaiting acceptance on beta". The owner marked 12 subtasks done untested and tested them on the RC installers.
  - Unrelated in-review items also blocked RC requests (RC3, RC4, RC13).
- **What we did:**
  - Timed RC requests for an empty in-review set.
  - Every run ends with a hand-check list for the owner.
- **Status:** worked around
- **Ask:** a test-build path before acceptance, for example a native build of a candidate that doesn't need the gate, or a gate scoped to the items in the candidate.
- **Source:** finding on the build host (RC3 refused 2026-10-10; RC8 2026-10-19).

**31. The release tag ignores the app's version**
- **Gap:** `jenkins/scripts/tag-desktop-release.sh` tagged "last `v*` tag + 1 patch" and never read the app's version.
- **Impact:**
  - v0.1.1 shipped `Gonq_0.1.0_*` installers.
  - Later, `dev` declared 0.2.0 while the last tag was v0.1.5, so promote would have tagged v0.1.6 with 0.2.0 installers.
  - The Android versionCode, which comes from the tag, would have been 1006 instead of 2000.
- **What we did:** local AI Gang commit `dev` 0c0e1b9. It also updates `setup/JenkinsConfig.md`. The script now tags `v<root package.json version>` and refuses a version that:
  - is not MAJOR.MINOR.PATCH;
  - is already tagged on another commit;
  - is not above the latest tag.

  A re-run is a no-op, and projects with no package.json version keep the old rule. Gonq also still runs a version-bump story before every RC.
- **Status:** patched locally (live)
- **Ask:** merge 0c0e1b9 as is.
- **Source:** `docs/aigang-field-notes-2026-11-28.md` (Finding #1); `docs/gonq-mobile-stories-2026-10-29.md` (M-33).

**32. production-promote deploys to a prod server before tagging, even for desktop projects**
- **Gap:** in `jenkins.yaml:224-262` the order is:
  1. merge the release PR;
  2. `ssh prod-deploy@$PROD_VM_HOST`;
  3. tag.

  A desktop project's production target is the `v*` tag plus a GitHub Release.
- **Impact:** with no prod server, the irreversible merge happens and the deploy then fails, so no tag and no GitHub Release are made. A re-run fails at the merge that already happened.
- **What we did:**
  - An untracked copy of `jenkins.yaml`, mounted read-only as the CasC file, adds `when { expression { return (env.PROD_VM_HOST ?: '').trim() != '' } }` to the redeploy stage.
  - It must be re-synced whenever upstream changes. It is currently behind origin/dev 7df2827, which changed comment wording only.
- **Status:** patched locally (live)
- **Ask:**
  - Make the release target a project property: desktop means tag plus GitHub Release, with no server deploy.
  - Put irreversible steps last, or make the job re-runnable by skipping a merge that is already done.
- **Source:** `docs/github-builds-aigang-issues-2026-10-09.md` (19:40, bug #16, local change #4).

**33. production-promote's "Confirm on the release" stage always crashes**
- **Gap:** `jenkins.yaml:279` has `jq … '{body: \$body}'`. Job DSL consumes the `\$`, and the GString then throws `MissingPropertyException: No such property: body`.
- **Impact:** every promotion so far (#1-#8) reported FAILURE.
- **What we did:** verified the merge, tag and Release by hand each time, and posted correction comments.
- **Status:** worked around
- **Ask:**
  - Escape it as `\\$body`, or use `writeJSON` or a single-quoted `sh '''…'''`.
  - Add a test that renders `jenkins.yaml` through Job DSL and compiles each pipeline.
- **Source:** `docs/github-builds-aigang-issues-2026-10-09.md` (19:44 row 1, bug #17); `docs/aigang-field-notes-2026-10-26.md` (06:42).

**34. production-promote's failure comment always says the prod PR is still open**
- **Gap:** the post/failure block (`jenkins.yaml` ~288-300) has a fixed message, whatever stage failed.
- **Impact:** the PR had merged, so the comment told the owner to do the wrong thing.
- **What we did:** posted corrections on the Release.
- **Status:** worked around
- **Ask:** name the failed stage, and check the PR state before saying it is open.
- **Source:** `docs/github-builds-aigang-issues-2026-10-09.md` (19:44 row 2, bug #18).

**35. Every release PR into `prod` conflicts**
- **Gap:** production-promote squash-merges release PRs (`jenkins.yaml:232`). As a result, `prod` shares no history with `dev`, and every later `release/<sha>` → prod PR conflicts on every file both sides touched.
- **Impact:** every release since v0.1.1 needed manual git work.
- **What we did:** ran `git merge -s ours origin/prod` on the release branch after checking that its tree equals the candidate, pushed, then promoted.
- **Status:** worked around
- **Ask:** use merge commits (not squash) into `prod`, or fast-forward prod to the candidate.
- **Source:** `docs/aigang-field-notes-2026-10-26.md` (06:42 row).

**36. Re-triggering production-promote with `buildWithParameters` returns 400**
- **Gap:** the documented Jenkins re-trigger path fails for this job.
- **Impact:** promote can't be re-run the normal way.
- **What we did:** re-triggered through the generic webhook (`/generic-webhook-trigger/invoke?token=production-promote` with `{workItemId, projectName, candidateSha}`).
- **Status:** worked around
- **Ask:** fix the job's parameters, or document the webhook as the re-run path.
- **Source:** finding on the build host (2026-10-13).

**37. Abandoning a Release leaves its branch and prod PR open, with no re-cut path**
- **Gap:**
  - The `release-preview-teardown` job removes only the preview.
  - `release/<sha>` and its PR into prod stay open, and the Jenkins clone keeps the branch checked out.
  - `store.py:534-541` fires `requested` only on `proposed` → `in-progress`, and no re-cut path is documented.
- **Impact:** every abandoned candidate leaves an open prod PR that someone could merge by mistake.
- **What we did:**
  - Closed release PRs by hand (#38, #62, #68, #73, #84, #109).
  - Cancelled the Release and created a new one for each new candidate.
- **Status:** worked around
- **Ask:** on `abandoned`, close the release PR and delete `release/<sha>`. Document how to re-cut.
- **Source:** `docs/github-builds-aigang-issues-2026-10-09.md` (18:15/18:30, bug #15).

**38. `release-desktop` fails the whole release on one flaky test**
- **Gap:** one failing test on one runner fails the release workflow, and publishing is skipped.
- **Impact:** the macOS leg failed on a timing-dependent test, so publish was skipped.
- **What we did:** re-ran the failed job, and queued a test fix.
- **Status:** worked around
- **Ask:** let release-desktop re-run a single failed test before failing the release.
- **Source:** `docs/aigang-field-notes-2026-10-26.md` (06:42 row).

**39. A failed desktop publish leaves a tag with no GitHub Release**
- **Gap:** promote merges prod and pushes the tag before `release-desktop` publishes. Nothing reports the publish outcome back to the Release item. (This is our reading of the flow, from one occurrence.)
- **Impact:** for v0.2.0, the e2e gate failed and macOS got no runner, so publish was skipped. The tag existed, the GitHub Release returned 404, and the Release item didn't show it.
- **What we did:** the owner had the Release published by hand from the build artifacts.
- **Status:** worked around
- **Ask:** report the publish outcome on the Release item, and offer a "re-publish" path.
- **Source:** finding on the build host (2026-12-08).

**40. Desktop builds for macOS are Apple-silicon only, and this isn't documented**
- **Gap:** `macos-latest` produces only an aarch64 `.dmg`.
- **Impact:** Intel Macs get no installer.
- **What we did:** noted it.
- **Status:** open
- **Ask:** document it in `setup/DESKTOP_HANDBOOK_v1.md`, or add `--target universal-apple-darwin` or an x86_64 leg.
- **Source:** `docs/github-builds-aigang-issues-2026-10-09.md` (19:44, bug #19).

**41. The desktop scaffold ships no `.gitattributes`**
- **Gap:** the Windows runner checks out with CRLF line endings.
- **Impact:** CRLF parsing bugs surfaced only at release time.
- **What we did:** a Gonq bugfix story.
- **Status:** open
- **Ask:** ship `* text=auto eol=lf` for desktop projects. Document that Windows is first tested at release unless a PR-level native check exists (entry 24).
- **Source:** `docs/github-builds-aigang-issues-2026-10-09.md` (18:04, bug #14).

---

## C. ScrumMaster dispatch and agent sessions

**42. All dispatches share one long-lived `/workspace`, never reset**
- **Gap:**
  - Every agent in a project container works in the same `/workspace` (`setup/subscriber.js:118-125`), and nothing resets it between subtasks.
  - Untracked leftovers carry over between subtasks.
  - Parallel sessions would switch branches under each other.
- **Impact:**
  - A stale gitignored `dist/` masked a clean-runner check.
  - PRs were cut from stale bases.
  - The orchestrator had to release one story at a time.
- **What we did:**
  - The agent overlays branch from a fresh `origin/dev` (entry 74). This is live.
  - Local AI Gang branch `feat/parallel-agent-sessions` (cbbf586, 8abcbef) gives each dispatch its own git worktree at `/workspace/.wt/<id>`, detached at `origin/<default branch>`. This is not live (see "Current state").
- **Status:** patched locally (not live)
- **Ask:** give each dispatch its own worktree from a fresh origin default branch, or at least reset `/workspace` first.
- **Source:**
  - `docs/overnight-build-2026-10-08.md` (07:21, bug #1)
  - `docs/github-builds-aigang-issues-2026-10-09.md` (15:48/16:18)
  - `docs/aigang-parallel-agent-sessions-spec.md` ("Background")
  - `docs/orchestrator-skill.md`

**43. Stream reclaim re-runs any session longer than 10 minutes**
- **Gap:**
  - `setup/commons/tools/streams.js` acks the entry only when the session ends (`:284-285`).
  - `XAUTOCLAIM` with a 10-minute idle threshold (`retryDelayMs: 10 * 60 * 1000`) re-delivers live sessions, and jobs queued behind them. Each claim resets the clock.
- **Impact:** ticket `72e5b6d8` started 7 times, and 178 starts were logged in total. The re-runs could push.
- **What we did:** `feat/parallel-agent-sessions` cbbf586:
  - ack on start behind a limiter (`AGENT_MAX_CONCURRENT`);
  - a per-work-item session ledger;
  - an Active Agent Roster (`GET /roster`);
  - a ScrumMaster reaper that resumes orphans with `claude --resume`, then reports `failed` after `AGENT_MAX_RESUMES`.
- **Status:** patched locally (not live). The subscriber half is off since 2026-12-05.
- **Ask:** adopt the branch. The spec is in `docs/aigang-parallel-agent-sessions-spec.md`. At minimum, extend the claim while the handler runs.
- **Source:** `docs/aigang-parallel-agent-sessions-spec.md` ("Background and evidence"). Quote: "Before this change, any agent session longer than 10 minutes was run again."

**44. Agent-created subtasks are dispatched twice**
- **Gap:**
  - An agent-created subtask emits `work_item.created` and then `status_changed` (proposed → ready) milliseconds apart.
  - Both events see `ready`, and each was keyed on its own envelope id (`services/scrummaster/src/dispatchConsumer.js`, `handlers.js`).
  - This predates parallel sessions; the serial subscriber hid it.
- **Impact:** every such subtask got two sessions, which produced the duplicate PR #95.
- **What we did:** local commit 78e9a7c. The dispatch id is the status-history row that moved the item to `ready`, claimed in Redis (`SET NX`) before the Task is touched.
- **Status:** patched locally (live; the log shows "Skipped duplicate dispatch")
- **Ask:** merge 78e9a7c. It is independent of parallel sessions.
- **Source:** `docs/aigang-parallel-agent-sessions-spec.md` ("Bugs found and fixed", "One dispatch per arrival at ready").

**45. The reaper resumes, then fails, already-finished Tasks**
- **Gap:**
  - A duplicate dispatch reset a completed item's ledger. The reaper then resumed it twice and reported it failed.
  - Separately, a queued resume ran after its entry had closed.
- **Impact:** completed items `e9f2892e` and `46ccd441` were marked failed.
- **What we did:** local commit 6eaecaf:
  - the reaper checks ScrumMaster's own A2A Task, and a terminal or interrupted Task closes the entry;
  - the subscriber drops resumes for entries that are reported or closed.
- **Status:** patched locally (partly live: the ScrumMaster part is live, the subscriber part is not)
- **Ask:** merge 6eaecaf together with entry 43.
- **Source:** `docs/aigang-parallel-agent-sessions-spec.md` ("Bugs found and fixed").

**46. The reaper fails healthy items that reported at PR open and then pushed fixes**
- **Gap:**
  - The agent reported `completed` when it opened the PR.
  - A Jenkins failure redispatched it; it pushed a fix and ended without a new report.
  - `agentSessions.js` `decide` treats this as `ended_without_report`: two resumes, then `failed`.
  - Sessions that time out also run out of resumes.
- **Impact:**
  - False failures on M-03 and M-14.
  - `failed` also freed the dispatch slot, so a dependent subtask started before the backend PR merged.
- **What we did:** commented, and moved the item `failed` → `in-progress` by hand.
- **Status:** open
- **Ask:** treat "already reported completed, with a PR that is still open" as reported. Don't count a reaper `failed` as leaving flight.
- **Source:** `docs/aigang-field-notes-2026-10-29.md` (#5); `docs/mobile-build-postmortem-2026-11-02.md` ("Platform quirks").

**47. The subscriber still re-ran completed tickets on 2026-11-27**
- **Gap:** with the parallel subscriber still running (before the 2026-12-05 reboot), tickets showed 3 to 6 "Starting Claude" runs after they had completed. It looks like the stream-reclaim re-run that entries 43-45 were meant to stop. The cause is not established.
- **Impact:**
  - Duplicate PRs #295/#296, #307 (an empty merge) and #317 (conflicting, never built, nobody told).
  - Extra Jenkins builds.
- **What we did:** compared head SHA and diff with the merged PR, then closed the duplicate or let a no-op merge through.
- **Status:** open
- **Ask:** investigate before upstreaming entry 43. Refuse a dispatch whose A2A Task is already terminal.
- **Source:** finding on the build host (2026-11-27/28).

**48. A session that ends without `a2a-submit` goes unnoticed**
- **Gap:** an agent can end its session with text only. The item never records the PR.
- **Impact:**
  - The DevOps agent opened PR #37 and ended without reporting. The deploy was unattributable (entry 19), and the subtask sat `in-progress` with its work merged and deployed.
  - It recurred (sessions 90bb15f4, 266b9882).
- **What we did:**
  - Recorded the PR artifact by hand and moved the item.
  - Rule: a merged PR whose item hasn't moved for 30+ minutes is checked by hand.
  - The parallel-sessions reaper resumes `ended_without_report`, but it is not effective while the serial subscriber runs. Entry 46 is the flip side.
- **Status:** worked around
- **Ask:** treat a session that ends without a2a-submit as an error: re-prompt once, or comment and move to `needs-clarification`.
- **Source:** `docs/github-builds-aigang-issues-2026-10-09.md` (17:08, bug #10); `docs/orchestrator-skill.md` ("Known AI Gang issues").

**49. Gateway A2A Tasks live only in memory**
- **Gap:** the ScrumMaster gateway's task store is in memory.
- **Impact:**
  - After a restart, an agent's `completed` was dropped three times (`[gateway] Unknown task … dropping`).
  - The reaper failed the item, and its PR was never recorded (PR #140).
- **What we did:** corrected statuses by hand. Rule: restart or redeploy ScrumMaster only while the roster is empty.
- **Status:** worked around
- **Ask:** persist gateway Tasks in Redis, or rebuild them at startup from core and the session ledger.
- **Source:** `docs/aigang-field-notes-2026-10-26.md` (04:25); `docs/aigang-concurrency-research-2026-10-26.md` (§8); `docs/aigang-parallel-agent-sessions-spec.md` ("Operating rules").

**50. Implementation dispatch is not serialized, so parallel PRs conflict and auto-merge stalls silently**
- **Gap:**
  - Readying every story at once put sibling implementation subtasks in flight together. Each branched from a `dev` without the others' changes.
  - The later PRs went CONFLICTING, and `gh pr merge --auto` (`setup/Jenkinsfile.template:60-64`, with "require up to date" off) stops silently.
  - `writes_files`/`writes_services` exist on work items, but nothing fills or reads them.
- **Impact:** conflicts on #104/#105 and #111. One PR sat 9.5 hours.
- **What we did:** local branch `fix/serialize-implementation-dispatch` (4ad8b0a, 063f56c, plus the slot-release half of 720952c), in `dispatchConsumer.js` and `canonicalWorkItems.js`:
  - An implementation item is held at `ready` while another implementation item of the project is in flight. A 2-minute grace covers a dispatch whose status hasn't landed yet.
  - Held items are released by priority, then age.
  - "In flight" means in-progress or needs-clarification, so the slot frees at merge.
  - `DISPATCH_MAX_IMPLEMENTATION_IN_FLIGHT` sets the limit (default 1; 0 = off).
- **Status:** patched locally (live)
- **Ask:** adopt it. Add overlap-aware gating once refinement declares the files it will touch.
- **Source:** `docs/aigang-field-notes-2026-10-26.md` (04:30, 04:40, 13:46, 20:30); `docs/aigang-concurrency-research-2026-10-26.md` (§3, §6).

**51. A conflicting PR stalls silently**
- **Gap:** nothing tells the agent when its PR goes CONFLICTING.
- **Impact:** items sat in-progress with a dead PR.
- **What we did:** local commit 720952c adds `services/scrummaster/src/conflictCheck.js`:
  - Every 2 minutes it reads the recorded PRs of in-progress implementation items that have no live session.
  - When GitHub reports a PR as dirty, it comments merge instructions and moves the item in-progress → ready, once per head SHA.
  - It needs `GITHUB_TOKEN`, passed to ScrumMaster by an untracked compose override. `CONFLICT_CHECK_INTERVAL_MS=0` disables it.
- **Known gap:** a redispatch after a restart uses the fresh-task prompt, whose step 2 says to cut a new branch. Only the comment says to push to the same PR.
- **Status:** patched locally (live)
- **Ask:** adopt it, with the token in the base compose file. Add a dedicated "resolve conflicts on your open PR" prompt.
- **Source:** `docs/aigang-field-notes-2026-10-26.md` (15:44).

**52. A single project-wide limit serializes roles that touch disjoint trees**
- **Gap:** one implementation limit per project holds frontend, backend and devops work behind each other.
- **Impact:** needless queuing.
- **What we did:** local commit 097fd8a:
  - each assignee role gets its own limit, re-read on every check from the untracked `services/scrummaster/config/dispatch-limits.json` (`DISPATCH_LIMITS_PATH`);
  - `"*"` sets the default, and 0 means unlimited;
  - a missing file falls back to the env limit.

  The current file sets frontend 1, backend 1, devops 1 and `*` 1. Note the converse problem in entry 83: per-role parallelism also runs dependent sibling halves at once.
- **Status:** patched locally (live)
- **Ask:** make per-role limits part of project config.
- **Source:** `docs/aigang-field-notes-2026-10-29.md` ("Local changes"); local commit 097fd8a.

**53. Held items are re-offered only when something leaves flight**
- **Gap:**
  - After a deploy or a limit raise, items that are already held don't dispatch.
  - `AGENT_MAX_CONCURRENT` in the project container is configured separately from the gate limits.
- **Impact:** work stalled until an operator noticed.
- **What we did:** nudged held items ready → proposed → ready.
- **Status:** worked around
- **Ask:** re-offer held items at startup and when limits change. Put the session cap in the same config.
- **Source:** `docs/aigang-field-notes-2026-10-26.md` (20:37).

**54. The rework prompt and transition semantics are wrong after a merge**
- **Gap:**
  - Gonq PRs auto-merge before review, but the in-review → in-progress rework prompt tells the agent to push to the original (already merged) PR, and doesn't tell it to report `completed`.
  - Moving an item to `ready` gives the fresh-task prompt.
  - A double move (in-progress → in-review → in-progress) was followed by 6+ dispatches and duplicate PRs #295/#296.
- **Impact:** rework landed nowhere, or ran several times.
- **What we did:**
  - Every rework comment adds: "The original PR has merged. Cut a new branch from dev, open a NEW PR, and report `completed` through a2a-submit with that PR's URL."
  - Only a single in-review → in-progress move is used.
- **Status:** worked around
- **Ask:** a post-merge rework prompt (new branch, new PR, report completed), chosen when the item's PR has merged.
- **Source:** `docs/orchestrator-skill.md` ("The build chain" step 4); `docs/overnight-build-2026-10-08.md` (bug #5).

**55. `in-progress` is set at dispatch, not when the agent starts**
- **Gap:** dispatch is concurrent, but execution in a container was serial, and there is no FIFO across streams.
- **Impact:** a job waiting behind others looks like running work.
- **What we did:** watched subscriber logs and the roster.
- **Status:** open
- **Ask:** separate "queued" from "running", for example by setting `in-progress` when the subscriber starts the session.
- **Source:** finding on the build host (2026-10-10).

**56. Dispatches inside a Claude usage-limit window fail and run again**
- **Gap:** while the account's usage limit is active, each session fails with `exit_code_1` ×3 and the item goes `failed`. The gate then dispatches the next item, which fails too.
- **Impact:**
  - Five frontend subtasks failed in a row on 2026-10-31.
  - M-22, M-27, M-31 and M-23 failed and re-ran.
  - In-flight QE verdicts were lost.
- **What we did:**
  - Re-readied the failed items after the window.
  - Rule: check the quota and log a pause before dispatching.
- **Status:** worked around
- **Ask:** detect the usage-limit error, pause dispatch until the window resets, and don't count it as a failure.
- **Source:** `docs/mobile-build-postmortem-2026-11-02.md` ("What drove it" #5, "Usage-limit events").

**57. There is no alert for stalled or blocked items**
- **Gap:** nothing alerts the operator. Examples:
  - a `needs-clarification` sat unseen for 4 hours;
  - an agent's "please re-run" stalled 1.5 hours, because nothing acts on it;
  - a checkout-failed PR build sat about 50 minutes;
  - a `ready` story got no assignee and nothing started for about 100 minutes.
- **Impact:** hours of idle pipeline.
- **What we did:** orchestrator shell watchers that check every in-flight item, failed dev builds, and items in progress with no session for more than 10 minutes.
- **Status:** worked around
- **Ask:**
  - Built-in alerts for `needs-clarification`, and for "in-progress, no session, PR checks failed".
  - An agent's "please re-run" should trigger a rebuild or an alert.
- **Source:** `docs/aigang-field-notes-2026-10-26.md` (18:16, 23:35); `docs/aigang-concurrency-research-2026-10-26.md` (§8).

**58. Open gaps in the parallel-sessions design**
- **Gap:** known gaps in `feat/parallel-agent-sessions`:
  - recreating the container loses transcripts, because `~/.claude` is not on a volume;
  - parallel sessions collide on fixed dev-server and test ports;
  - each worktree runs its own `npm ci`;
  - slot order is not FIFO across roles;
  - the admin roster page (REQ-10) was not built, so `GET /roster` is the only view;
  - several containers per project are unsupported.
- **Impact:** accepted risks for the local deployment.
- **What we did:** documented them.
- **Status:** open
- **Ask:** address these before or while upstreaming entry 43.
- **Source:** `docs/aigang-parallel-agent-sessions-spec.md` ("Risks, gaps and open questions").

**59. Updating the subscriber requires recreating the project container**
- **Gap:**
  - The subscriber and its tools are snapshotted from `/agent-docs` into the project container.
  - Changing them means recreating the container. Here that was impossible: tools installed at runtime (the Rust toolchain) are not in the image, and `docker commit` failed.
- **Impact:**
  - The parallel subscriber runs from a staged copy (`/opt/aigang-setup`, via `AIGANG_MOUNT_SOURCE` from 8abcbef).
  - Any container restart reverts to the serial subscriber, which is what happened on 2026-12-05.
- **What we did:** a rule never to restart the container or pm2-start from `/agent-docs`.
- **Status:** open (currently reverted)
- **Ask:** load the subscriber from a versioned, mounted location that survives restarts, and put runtime toolchains in the image or on a volume.
- **Source:** `docs/aigang-parallel-agent-sessions-spec.md` ("Deployment on this install"); local commit 8abcbef.

---

## D. Core work items and admin

**60. A story rolled up to `done` never unblocks its dependents**
- **Gap:** `_recompute_parent_rollup` (`services/core/workitems/store.py:490-502`) records `done` without calling `_unblock_dependents`. Only a direct done does (`:733`).
- **Impact:** a story finished by its last subtask left its `blocks` dependents stuck at `waiting-on-dependency`. The 12-story chain would have stalled after story 1.
- **What we did:** local branch `fix/rollup-unblocks-dependents` 0f97d19. The rollup calls `_unblock_dependents(parent.id)` whenever it changes the parent, with a regression test (`test_req20_a_parent_rolled_up_to_done_unblocks_its_dependents`).
- **Status:** patched locally (live in core-api and core-consumers)
- **Ask:** merge 0f97d19 as is.
- **Source:** `docs/aigang-field-notes-2026-10-26.md` (05:01); `docs/aigang-concurrency-research-2026-10-26.md` (§8).

**61. A story auto-completes the instant its last subtask is done**
- **Gap:** there is no place for a story-level check.
- **Impact:** a failed story check after the last subtask closes would close a failing story and release its dependents.
- **What we did:**
  - Run story QE while the last subtask is still `in-review`.
  - On a failure, create the fix subtask before setting the last one done.
- **Status:** worked around
- **Ask:** a story whose subtasks are all `done` moves to a `verifying` state (or stays `in-review`) until something sets it `done`.
- **Source:** `docs/aigang-field-notes-2026-10-28.md` (#2); `docs/overnight-build-2026-10-08.md` (06:36, bug #9).

**62. A cancelled blocker blocks its dependent forever**
- **Gap:** core refuses `ready` unless every blocker is `done`, and `cancelled` never counts.
- **Impact:** deferred M-08 held M-09 (link 1d42e70c) for about a day.
- **What we did:** waited for the owner's admin account to delete the link (see entry 63).
- **Status:** worked around
- **Ask:** count `cancelled` as resolved.
- **Source:** `docs/aigang-field-notes-2026-10-29.md` (#8); `docs/mobile-build-postmortem-2026-11-02.md` ("Stale dependency link").

**63. The operator can't edit or delete work-item links or artifact links**
- **Gap:**
  - The link change form has no editable fields, and the operator role has no delete permission (the delete page returns 403).
  - Artifact links can be added but not removed or re-pointed.
- **Impact:** stories were recreated and the old ones cancelled to re-order a chain (twice). See also entry 62.
- **What we did:** recreate-and-cancel, or wait for the owner.
- **Status:** worked around
- **Ask:** let the operator role edit and remove links, at least those it created.
- **Source:** `docs/aigang-field-notes-2026-10-29.md` (#8).

**64. There is no API to create work items or set the assignee**
- **Gap:**
  - Stories and subtasks can only be created by posting the Django add form.
  - Status and comments have API endpoints (`POST /admin/work-items/<id>/transition`), but the assignee needs the change form.
  - A convenience script documents `create-story`/`create-subtask`, but neither is implemented.
- **Impact:** every orchestration step needs hand-built form posts.
- **What we did:** a helper that mixes the API and the form.
- **Status:** worked around
- **Ask:** an `/admin/work-items` create endpoint (title, type, parent, description, story detail) and an assignee endpoint, both logged with the actor.
- **Source:** `docs/aigang-field-notes-2026-10-28.md` (#7).

**65. An admin save that changes status silently drops the other edits in it**
- **Gap:** on the work-item change form, a POST that changes `status` applies the status but drops assignee, display name and description, and returns a 302 with no error.
- **Impact:** lost assignees and descriptions.
- **What we did:**
  - Every status change is its own save: assignee save first, then a status-only save.
  - Every write is read back.
- **Status:** worked around
- **Ask:** apply every edit in the save, or reject it with an error.
- **Source:** `docs/aigang-field-notes-2026-10-28.md` (#7).

**66. The work-item add form has silent traps**
- **Gap:**
  - The `story_detail` inline is ignored on create (302), so a second save is needed before the item can leave `proposed`.
  - An explicit `id` (uuid4) is required.
  - `project`, `type` and `status` are free text, and the parent is a select.
  - `writes_files: []` is stored as the literal `['[]']`.
  - Empty formset counts must be sent.
  - The "can't leave proposed" refusal shows only as an admin message on a 200 page, not as a form error.
  - An artifact upload redirects to the list, not to the new artifact.
- **Impact:** items were created half-configured, with no error shown.
- **What we did:** create the item, then re-save story detail on the change form, then read everything back.
- **Status:** worked around
- **Ask:** validate inputs, apply inlines on create, and return form errors instead of messages.
- **Source:** `docs/aigang-field-notes-2026-10-28.md` (#7).

**67. The release-detail inline is silently dropped for a user without permission**
- **Gap:**
  - For a staff user without release-detail permissions, the change form shows no `release_detail` inline. A POST with those fields returns 302 and saves nothing.
  - The operator role also needed `view_workitem`, or admin story search returns 403.
- **Impact:** "an inline write can vanish with a success redirect."
- **What we did:** put release notes in a comment. The candidate writeback creates the detail itself (`store.py:827-828`).
- **Status:** worked around
- **Ask:** return 400 for inline fields the user can't edit. Add release-detail add/change and `view_workitem` to the operator role.
- **Source:** `docs/github-builds-aigang-issues-2026-10-09.md` (17:15, bug #11).

**68. Grouping stories must carry full story fields to close**
- **Gap:** `store.py:698-706` refuses to let a story leave `proposed` without behavior and acceptance fields, even a grouping story whose children are all done.
- **Impact:** grouping story 92163acf couldn't be closed.
- **What we did:** added placeholder fields, then set it done.
- **Status:** worked around
- **Ask:** exempt grouping or epic stories, or derive their fields from their children.
- **Source:** finding on the build host (2026-10-12).

**69. A same-status transition is a silent no-op**
- **Gap:** an in-progress → in-progress transition returns OK and dispatches nothing.
- **Impact:** a rework request was lost for about 15 minutes. It recurred on 2026-11-27.
- **What we did:** the helper refuses same-status moves. Rework waits for `in-review`.
- **Status:** worked around
- **Ask:** reject it with an error, or offer an explicit "re-dispatch" action.
- **Source:** finding on the build host (2026-10-27).

**70. The priority scale is inverted and undocumented**
- **Gap:** a lower number means higher priority, and refinement creates subtasks at 0.
- **Impact:** setting an item to "priority 1" pushed it behind everything.
- **What we did:** set the critical path to 0 and everything else to 1.
- **Status:** worked around
- **Ask:** document the scale on the model and in the admin. Consider an explicit critical-path flag.
- **Source:** `docs/aigang-field-notes-2026-10-26.md` (07:26); `docs/aigang-concurrency-research-2026-10-26.md` (§8).

**71. A spec link's `requirementId` is unchecked free text**
- **Gap:** `gateway.js` (~841) validates `requirementId` "for shape only". Nothing parses the artifact or checks that the requirement exists.
- **Impact:** spec links promise requirement tracing that doesn't happen.
- **What we did:** never use spec links. Documents go to agents as plain artifact links.
- **Status:** worked around
- **Ask:** validate the requirement against the artifact, or label the field as free text in the admin.
- **Source:** finding on the build host.

**72. Actor attribution is unauthenticated free text**
- **Gap:** the `X-Actor` header on the core API is taken as given, so any caller can claim any actor.
- **Impact:**
  - Some automated writes went in as `human-operator`.
  - All orchestrator sessions share one operator identity, so dispatches from a third session couldn't be attributed.
- **What we did:**
  - Appended correction comments.
  - Rule: all automated writes use the operator account and say when they relay a human decision.
- **Status:** worked around
- **Ask:** derive the actor from the credential, and allow several distinct automation identities.
- **Source:** finding on the build host.

---

## E. Agent definitions and refinement

**73. The DevOps agent definition can't complete a work item**
- **Gap:** upstream `setup/agents/devops-agent.md` is a reference card only. It has no workflow, no `a2a-submit`, and no blocked or reporting section.
- **Impact:** a dispatched DevOps agent could never finish or report.
- **What we did:** a local overlay that adds lines 145-311, bind-mounted read-only over `/agent-docs/agents/` in the project container. It adds:
  - an 8-step workflow: orient, branch from origin/dev, implement from `Jenkinsfile.template`, verification gate, keep the project map accurate, commit, PR `--base dev`, `a2a-submit completed`;
  - "If You Are Blocked" and "Reporting to ScrumMaster" sections.
- **Status:** patched locally (live)
- **Ask:** adopt it in `setup/agents/devops-agent.md`. See entry 48: DevOps sessions still sometimes end without reporting.
- **Source:** finding on the build host; overlay file available on request.

**74. Agent definitions hard-code `main` and branch from a stale base**
- **Gap:**
  - Upstream frontend (`:126`) and backend (`:124`) run `git checkout main && git pull`, and a bare `gh pr create`.
  - Gonq's default branch is `dev`, and its Jenkinsfile auto-merges only PRs that target `dev`.
  - Origin `HEAD` isn't set in the clone.
  - The shared `/workspace` may hold a previous subtask's branch, which leaks commits into the new PR.
  - With worktrees, `git checkout main` fails outright.
- **Impact:** PR #7 was cut from a stale base, went dirty, and never got a Jenkins build.
- **What we did:** overlays for frontend, backend and devops (`:172`):
  - `git fetch origin; git checkout -B <type>/<ref>-slug origin/dev`, then check that HEAD equals origin/dev;
  - report `blocked` on uncommitted changes the agent didn't make;
  - `gh pr create --base dev`.

  The parallel subscriber also has `AGENT_DEFAULT_BRANCH=dev`.
- **Status:** patched locally (live)
- **Ask:** use the project's default branch, not a hard-coded `main`, and branch from a freshly fetched `origin/<default>` without checking it out.
- **Source:** `docs/overnight-build-2026-10-08.md` (07:08, 07:21, "Local AI Gang changes"); `docs/aigang-parallel-agent-sessions-spec.md` ("Agent definition changes").

**75. The branch-prefix rule contradicts refinement, and the PR body skips criteria**
- **Gap:**
  - Frontend and backend definitions require `feature/` (`frontend-agent.md:138`, `backend-agent.md:136`), while refinement writes `bugfix/` or `chore/` into subtasks.
  - Refinement names branches by story id; agents use the subtask id.
  - The PR body template (Step 7) is fixed to `## What` / `## How to test`, so criteria about the PR itself were skipped.
- **Impact:** 4 of 5 QE rework rounds included one of these misses.
- **What we did:** all three overlays:
  - `<type>` is `bugfix`, `chore` or `feature`, and a prefix named in the work item wins;
  - the PR body adds "Acceptance criteria" (one line per criterion, with evidence) and "Approach".

  Process-only misses are now logged, not reworked.
- **Status:** patched locally (live)
- **Ask:** adopt both, with one branch rule shared by refinement and the dev agents.
- **Source:** `docs/aigang-field-notes-2026-10-26.md` (09:00); `docs/aigang-concurrency-research-2026-10-26.md` (§8).

**76. The hand-edited CLAUDE.md project map is the top merge-conflict hotspot**
- **Gap:**
  - Step 5 ("Update CLAUDE.md") has every dev agent edit one shared file.
  - Tests appended to shared files also conflict.
  - The artifact store can't host a shared map: it is whole-file, human-uploaded, last-write-wins and unlisted.
- **Impact:**
  - 49 of 138 PRs touched CLAUDE.md. One entry was a single 2,357-character line.
  - Sibling PRs conflicted after squash merges (#70 after #69).
- **What we did:**
  - Gonq commit 25e9a3b (Gonq #156) generates the map from per-file header comments (`npm run map`, with `map:check` in `npm test`).
  - The overlays replace Step 5 with "Keep the project map accurate (file headers)" and put new tests in per-feature files. That rule names Gonq specifics (`renderApp`, `e2e/<feature>.spec.ts`).
- **Status:** patched locally (live, overlays) and in the Gonq repo
- **Ask:**
  - Ship the generator and the header rule in the scaffold, and make the per-feature test rule generic.
  - Proposal: a map in the artifact store with keyed entries, CAS/ETag, change events, a single writer (the post-merge build) and librarian delivery.
- **Source:** `docs/aigang-field-notes-2026-10-26.md` (16:05, 17:58, "Proposal: project map in the artifact store"); `docs/aigang-concurrency-research-2026-10-26.md` (§4, §5).

**77. There is no supported per-project agent-definition override**
- **Gap:** the only way to change agent behaviour for one project is to bind-mount single files over `/agent-docs/agents/`. Side effects:
  - the mount pins the inode, so a replaced file is invisible until the container restarts;
  - overlays must be re-synced by hand when upstream changes. The frontend and backend overlays already predate cbbf586's upstream definition change;
  - with parallel sessions they must also be re-staged into `/opt/aigang-setup`.
- **Impact:** fragile, hand-maintained divergence from upstream.
- **What we did:** in-place edits (`cat new > file`), backups and re-staging.
- **Status:** worked around
- **Ask:** a supported per-project override or extension, for example a project-level `agents/` directory merged over the defaults.
- **Source:** finding on the build host.

**78. The frontend agent never checks UI in a real browser**
- **Gap:** Step 5 asks only for jsdom tests. A real-browser check happens only when asked.
- **Impact:** jsdom-only tests missed real bugs (#49, #53).
- **What we did:**
  - Asked for browser checks in rework comments.
  - Post-merge QE on Beta.
  - Proposed a definition change (not applied).
- **Status:** open
- **Ask:** a Playwright check for each visible criterion.
- **Source:** `docs/editor-bugfix-review-2026-10-24.md` ("What went wrong" #2).

**79. Agent tests that cannot fail are accepted**
- **Gap:** nothing requires a test to fail when the behaviour is removed. Examples:
  - jsdom `scrollTop` tests that set a value and read it back;
  - class-name checks standing in for pixel gaps;
  - mocked `coordsAtPos` tests that passed while the feature threw.

  PR bodies also use their own numbering.
- **Impact:** QE rework rounds spent on test strength.
- **What we did:** QE rounds.
- **Status:** open
- **Ask:**
  - For every criterion, require a test that fails without the change, and name the one-line change that would make it fail.
  - Flag criteria that need a browser check.
  - A PR-body table: criterion → test → file:line → what makes it fail.
- **Source:** `docs/aigang-field-notes-2026-10-28.md` (#4, #5); `docs/editor-bugfix-review-2026-10-24.md` ("What went wrong" #2).

**80. The DevOps agent verifies CI changes in a dirty workspace**
- **Gap:** DevOps Step 4 ("Verify") runs in the shared `/workspace`.
- **Impact:** the first verification of a CI PR ran against a stale gitignored `dist/`. (The doc later corrected its own "would panic on a clean runner" claim, but the clean-checkout point stands.)
- **What we did:** logged it. Per-dispatch worktrees (entry 42) would help but are not live.
- **Status:** open
- **Ask:** require workflow and CI changes to be verified from a clean checkout (`git clean -xfd` or a fresh clone).
- **Source:** `docs/github-builds-aigang-issues-2026-10-09.md` (15:48, 16:18, bug #7).

**81. Agents edit files outside their subtask's role scope**
- **Gap:** role scopes are strict, but repo-wide stories cut across them.
- **Impact:** in M-01 the backend agent edited the Jenkinsfile, workflows and CLAUDE.md, which refinement had given to DevOps. The frontend agent fixed the Dockerfile.
- **What we did:** logged as process-only.
- **Status:** open
- **Ask:** drop strict per-role scopes for repo-wide stories, or have refinement make a single subtask for them.
- **Source:** `docs/aigang-field-notes-2026-10-29.md` (#6).

**82. Agents stack their PR on an unmerged sibling's branch**
- **Gap:** an agent can branch from a sibling's unmerged branch. After the sibling is squash-merged, the stacked PR carries pre-squash commits and goes dirty.
- **Impact:** PR #29 conflicted after PR #28 merged.
- **What we did:** rebase rework, holding the frontend rework until the backend rework merged.
- **Status:** worked around (the fresh-origin branching in entry 74 prevents most cases)
- **Ask:** always branch from the origin default branch. Stacked dispatch is not supported, so say so in the definitions.
- **Source:** `docs/overnight-build-2026-10-08.md` (01:01, 01:03, 01:48, bug #10); `docs/aigang-concurrency-research-2026-10-26.md` (§7).

**83. Refinement can't order sibling subtasks**
- **Gap:**
  - Refinement gives each agent only one subtask per story (`refinement-agent.md:52`) and can't create `blocks` links between its own subtasks.
  - Under per-role limits, backend, frontend and devops halves of one story run at once, even when later halves need the earlier merge (workspace conversion, generated bindings, a DevOps check that fails until the backend lands).
- **Impact:**
  - Big stories became one huge subtask.
  - Halves ran out of order (M-05).
- **What we did:**
  - The owner split releases into many small stories in one linear `blocks` chain.
  - Backend → frontend `blocks` links created by hand.
  - Dispatch limits held at one per role (entry 52).
- **Status:** worked around
- **Ask:** let refinement express `blocks` between its own subtasks, and gate dispatch on them.
- **Source:** `docs/aigang-field-notes-2026-10-29.md` (#2).

**84. Refinement prescribes "one shared PR", which can't happen**
- **Gap:** refinement wrote "All three subtasks land on ONE branch/PR…", but every dev agent opens its own PR, and the gate serializes them.
- **Impact:** the backend PR alone risked failing checks.
- **What we did:** accepted sequential PRs.
- **Status:** worked around
- **Ask:** refinement shouldn't prescribe branch layout, or the platform should support one PR per story.
- **Source:** `docs/aigang-field-notes-2026-10-29.md` (#1); `docs/mobile-build-postmortem-2026-11-02.md` ("Platform quirks").

**85. Frontend and backend halves diverge at the IPC contract**
- **Gap:**
  - Parallel halves guessed command names, argument keys, reply shapes and error kinds, and each half's tests mocked the other, so CI was green.
  - Refinement summarised a contract pasted into the story instead of copying it.
  - A contract posted mid-session was missed.
- **Impact:** mismatches in stories 8 and 9 and in resizable panes (`folder` vs `navigator`, `u32` vs `null`).
- **What we did:**
  - Wrote the contract into the story and re-posted it verbatim on both subtasks.
  - Added backend → frontend `blocks` links and contract tests.
  - Ran cross-half QE.

  Story 10, built contract-first, had zero mismatches.
- **Status:** worked around
- **Ask:**
  - Refinement copies a contract verbatim into every subtask, or links it, and never paraphrases it.
  - Agents read the latest comments at session start.
  - For a Tauri IPC seam, generated bindings (tauri-specta, ts-rs) fit better than an HTTP contract tool.
- **Source:** `docs/aigang-field-notes-2026-10-26.md` (02:56, 04:24); `docs/aigang-field-notes-2026-10-28.md` (#3); `docs/aigang-concurrency-research-2026-10-26.md` (§9.9).

**86. A subtask with no literal "Acceptance" heading is treated as having no criteria**
- **Gap:** dev agents look for an "Acceptance" heading. Refinement doesn't always write one.
- **Impact:** PRs #203 and #206 shipped partial work, with bodies saying "No explicit criteria in the ticket".
- **What we did:** before each subtask runs, post the story criteria verbatim under a literal `Acceptance` heading.
- **Status:** worked around
- **Ask:** refinement copies the story criteria verbatim into every subtask under `Acceptance`, with the story's numbering, and the PR answers each one.
- **Source:** `docs/aigang-field-notes-2026-10-28.md` (#1).

---

## F. GitHub integration

**87. Setup omits the PAT permission "Actions: Read and write"**
- **Gap:**
  - Desktop-lane projects dispatch `build-desktop.yml`, which needs this permission.
  - `setup/JenkinsConfig.md:82` lists it, but `docs/UserGuide.md:49-54` and `scripts/init-project.sh:674` and `:801` don't.
  - The Secrets API also returned 403 from the project container. Its consequence was not traced.
- **Impact:** HTTP 403 on dispatch: "a desktop-lane project can never start a native build."
- **What we did:** the owner added the permission to the PAT.
- **Status:** worked around
- **Ask:** add it to UserGuide and both init prompts. Better, probe the token (`GET /repos/{o}/{r}/actions/permissions`, or a dry dispatch) and warn.
- **Source:** `docs/github-builds-aigang-issues-2026-10-09.md` (04:43, bug #1).

**88. The multibranch job and repo settings are configured by hand**
- **Gap:**
  - The project's multibranch job had to be created through the Jenkins API and is not in `jenkins/jenkins.yaml`.
  - init's GitHub defaults didn't fit. `dev` needed the `continuous-integration/jenkins/pr-merge` check with strict off, and Allow auto-merge on.
- **Impact:** job config changes go through `config.xml` POSTs and are lost on a rebuild of Jenkins (see entry 13).
- **What we did:** configured everything by hand, with the owner's approval.
- **Status:** worked around
- **Ask:**
  - Generate the job per project in JCasC (from `projects.json`).
  - Have init set the required check, auto-merge and `delete_branch_on_merge` (entry 22).
- **Source:** finding on the build host (2026-10-07).

**89. A PR with no merge ref never builds, and nobody is told**
- **Gap:** a PR cut from a stale base is dirty, so GitHub provides no merge ref. The scan says only "'Jenkinsfile' not found", and no job is created.
- **Impact:** PRs #7 and #317 sat unbuilt and unnoticed.
- **What we did:** the orchestrator's watcher looks for open PRs with no job and sends rebase rework.
- **Status:** worked around (entry 51's conflict check covers items whose PR is recorded)
- **Ask:** Jenkins or core should flag an open PR that has no build.
- **Source:** `docs/overnight-build-2026-10-08.md` (07:08, 07:21, bug #2).

**90. A PR build that fails at checkout notifies nobody**
- **Gap:** two cases:
  1. "Error cloning remote repo": the pipeline can't name the PR, and Jenkins logs "PIPELINE FAILURE with nobody to notify".
  2. GitHub stopped serving `refs/pull/N/head` (#168, #252), so every rebuild failed at checkout. Closing and reopening the PR didn't help.
- **Impact:** a stall of about 50 minutes, caught only by the watcher.
- **What we did:** re-ran builds. For case 2, the agent pushed an empty commit, which regenerated the ref.
- **Status:** worked around
- **Ask:** retry checkout, and attribute the build via `CHANGE_ID` even when checkout fails.
- **Source:** `docs/aigang-field-notes-2026-10-26.md` (23:35 a, b); `docs/mobile-build-postmortem-2026-11-02.md` ("Platform quirks").

**91. `GH_TOKEN` is readable through `pm2 jlist` in the project container**
- **Gap:** the subscriber's environment, including `GH_TOKEN`, prints with `pm2 jlist`.
- **Impact:** the token was printed into an agent-session transcript once.
- **What we did:** advised the owner to rotate it.
- **Status:** open
- **Ask:** keep secrets out of the pm2 process env (read them from a file at startup), or document the exposure.
- **Source:** finding on the build host (2026-10-10).

---

## G. Librarian and artifacts

**92. Delivered `artifacts/` sit untracked in the repo tree**
- **Gap:** librarian deliveries land in an `artifacts/` directory inside the project's working tree.
- **Impact:** an agent could sweep the directory into a commit.
- **What we did:** logged it.
- **Status:** open
- **Ask:** deliver outside the repo tree, or add it to `.gitignore` in the scaffold.
- **Source:** `docs/overnight-build-2026-10-08.md` (00:15, bug #11).

**93. The librarian delivers only into `<project>/src`**
- **Gap:** `services/core/librarian/paths.py:100-108` targets `<project>/src` only.
  - It is not worktree-aware: under parallel sessions, one session's copy could become another session's answer.
  - It can't target a second repo.
- **Impact:** blocks parallel sessions and multi-repo projects (entry 94, sub-gap 9).
- **What we did:** `feat/parallel-agent-sessions` cbbf586 adds an optional `workspace` field that delivers into the requesting session's worktree, and skips `.wt` in content search (REQ-05).
- **Status:** patched locally (live in the librarian, but unused while the serial subscriber runs). The multi-repo part is open.
- **Ask:** adopt with entry 43. Let `destination_repo` name a repo.
- **Source:** `docs/aigang-parallel-agent-sessions-spec.md` ("One worktree per dispatch"); `docs/aigang-multi-repo-gaps-2026-10-27.md` (gap 9).

---

## H. Multi-repo projects

**94. Multi-repo projects are promised but unbuilt**
- **Gap:** "the rest of the platform is built around exactly one repository per project, and nothing multi-repo has ever been run or tested." The twelve sub-gaps:
  1. The "adding a repo" path is a TODO (`docs/ClaudeInstructions.md:824`).
  2. `init-project.sh` supports one repo and one container (`:716` `SRC_DIR`; `:755-764`, one service; `:784-789`, no `AGENT_CHANNEL_SUFFIX`).
  3. The documented layout contradicts the code. `docs/UserGuide.md:358-364` shows `frontend/` and `backend/`, but the code uses `projects/<name>/src` (`jenkins.yaml:93`, `:223`; `librarian/paths.py:100-108`; `init-project.sh:716`).
  4. A Release is one repo and one SHA (`models.py:132` `candidate_sha`; `jenkins.yaml:93`, `:223`, `:126`).
  5. Work items have no repo field, and links can't cross projects (`models.py:59`; `store.py:1292-1293`).
  6. Routing is by role only (`handlers.js:73`), so two repos with the same role collide.
  7. The documented suffixes (`mobile`, `api`, `web`) aren't in `agents.json`. A container started with one silently consumes nothing.
  8. Refinement sees one `/workspace` (`refinement-agent.md:50`).
  9. The librarian targets `<project>/src` only (entry 93).
  10. The multibranch job is one hard-coded repository (`jenkins.yaml:348-354`).
  11. `repository.url` is locked after its first success (`UserGuide.md:225-229`).
  12. No test covers two repos in one project.
- **Impact:** Gonq mobile couldn't be a second repo.
- **What we did:** converted Gonq to a single repo with Cargo and npm workspaces (M-01). It stays one project, one container, one Release and one SHA.
- **Status:** worked around
- **Ask:** decide the model, then fix the sub-gaps, or drop the multi-repo claim from the docs. Per-gap fixes are in the source doc.
- **Source:** `docs/aigang-multi-repo-gaps-2026-10-27.md` ("Gaps" table).

---

## I. Process rules forced by platform gaps

**95. The platform has no verification (QE) stage**
- **Gap:**
  - QE is "outside AI Gang today, run by the orchestrator".
  - Nothing checks work against criteria after merge or at story level.
  - Agents sometimes claim work they didn't do. One reported "no code change needed, already gated", and that was false.
- **Impact:** every failed attempt lands on `dev` and Beta before anyone reviews it.
- **What we did:** the whole Gonq orchestration process:
  - an independent QE agent per subtask and per story on Beta;
  - fix subtasks and capped rework rounds;
  - a list of unverifiable criteria for the owner;
  - process-only defects logged, not reworked.
- **Status:** worked around
- **Ask:** a verification stage that stays off the critical path but still gates the next dependent story. This is the open question in the concurrency research, §9.6.
- **Source:** `docs/aigang-concurrency-research-2026-10-26.md` (§1, §9.6); `docs/orchestrator-skill.md` ("Known AI Gang issues"); `docs/editor-bugfix-review-2026-10-24.md` ("Outcome").

**96. There is no desktop, native or device verification lane**
- **Gap:**
  - Beta is the web build. Folders, `ssh://`, sign-in, native persistence and native dialogs can't run there.
  - For mobile, agents have no Android SDK or emulator, and `build-mobile` dispatch is reserved for "a human, or … the orchestrator".
- **Impact:**
  - About a dozen criteria per run are `unverifiable` and move to the owner.
  - Emulator criteria fail for the agent through no fault of its own.
- **What we did:**
  - Unverifiable criteria don't block, and are listed for the owner's hand check.
  - The orchestrator runs its own emulator harness on a non-merging `aigang/` branch, batched at the end of each run.
- **Status:** worked around
- **Ask:** a fake-backend mode for the web build, or a Tauri-driver or emulator smoke job agents can trigger.
- **Source:** `docs/aigang-field-notes-2026-10-28.md` (#6); `docs/overnight-build-2026-10-08.md` ("Needs the owner"); `docs/mobile-local-folders.md`.

**97. Auto-merge lands before review, and rework pushed to a merged PR is lost**
- **Gap:**
  - Jenkins merges on green and moves the item to `in-review`, which means it is already merged and deployed.
  - Rework pushed to a merged PR's branch is silently lost (#53: commit ed11079 never reached `dev`).
  - A dev deploy can move a subtask to `in-review` while its rework is still running.
- **Impact:** lost fixes, and review happens only after merge.
- **What we did:**
  - Post-merge QE (entry 95).
  - All rework goes through a NEW PR (entry 54).
  - Agents check `gh pr view <n> --json state` before pushing.
  - origin/dev is verified after every merge.
- **Status:** worked around
- **Ask:** refuse or flag pushes to a merged PR's branch, and make the post-merge rework path first-class.
- **Source:** finding on the build host (2026-10-10); see also `docs/orchestrator-skill.md` ("The build chain").

**98. There is no path for platform or tooling branches in a project repo**
- **Gap:**
  - The project Jenkinsfile auto-merges only feature/bugfix/chore branches tied to a ticket, so `docs/` and `aigang/` PRs never merge on their own.
  - Every push to a tooling branch (`aigang/emulator-check`) starts a Jenkins branch build.
  - There is no documented place for AI Gang mechanics changes in a project repo.
- **Impact:** a platform change (the dev re-test skip) was first filed as a Gonq product story, mixing platform work into product history.
- **What we did:**
  - AI Gang changes now go as `aigang/` PRs (full build, not auto-merged), merged by hand pinned to the head SHA and logged in Gonq `docs/`.
  - The story was cancelled.
- **Status:** worked around
- **Ask:** a reserved branch prefix and a notes file for platform changes, with defined CI behaviour: build on PR, no auto-merge, no branch builds.
- **Source:** `docs/aigang-field-notes-2026-10-26.md` (16:30); `docs/mobile-local-folders.md`.

---

## J. Jenkins defaults and housekeeping

**99. Jenkins container memory default (768M) is too small for in-container builds**
- **Gap:** `jenkins/docker-compose.yml:40` caps the Jenkins container at `memory: 768M`. Install, test, build and deploy of a JS/Tauri project all run inside that container, so one build plus a concurrent branch build exceeds it.
- **Impact:** Jenkins was OOM-killed mid-build (Docker `oom`, then `die 137`, 2026-10-08); the restart policy brought it back and the build had to resume.
- **What we did:** the untracked `jenkins/docker-compose.override.yml` (entry 8) raises the jenkins service limit. Recreating with the override silently dropped pass-through env vars (for example `BETA_VM_HOST`) until the root `.env` was sourced in the shell.
- **Status:** patched locally (live)
- **Ask:** make the limit configurable (env var with a documented default sized for a project build), and have the recreate instructions source the root `.env`, or put the pass-through vars in an `env_file`, so a recreate can't drop them.
- **Source:** finding on the build host (2026-10-08).

**100. Jenkins disk-usage sweep can't reclaim per-PR multibranch workspaces**
- **Gap:** `jenkins-disk-usage-sweep` and `jenkins-cache-retention-nightly` (`jenkins/jenkins.yaml:381`, `:414`; `jenkins/scripts/disk-usage-sweep.js`) prune by a 14-day age / 5-superseded-per-job bound. A multibranch pipeline makes each PR its own job, so the superseded bound never applies, and `doWipeOutWorkspace` returns 404 for pipeline jobs.
- **Impact:** closed and merged PR workspaces (about 220 MB each) accumulate until the age bound, and the sweep can't bring usage back under target.
- **What we did:** closed-PR workspaces are wiped by hand.
- **Status:** worked around
- **Ask:** prune workspaces of closed or merged PR jobs (or of orphaned multibranch children) as part of the sweep.
- **Source:** finding on the build host (2026-10-09).

---

## Local patches available

Every commit below is on a local branch of the AI Gang repo that exists only on the Gonq build host. None was pushed, and checks against origin/dev 2dbd2a8 found no upstream equivalent. Any of them can be provided as a patch.

| Branch | SHA | Purpose | Entry | Live? |
|---|---|---|---|---|
| `dev` | 0c0e1b9 | Release tag follows the root package.json version | 31 | yes |
| `feat/parallel-agent-sessions` | cbbf586 | Ack on start, per-dispatch worktrees, session ledger, roster, reaper, worktree-aware librarian | 42, 43, 93 | partly: ScrumMaster and librarian yes; subscriber no (since 2026-12-05) |
| `feat/parallel-agent-sessions` | 8abcbef | `AIGANG_MOUNT_SOURCE`: snapshot from a staged `setup/` copy | 59 | no |
| `feat/parallel-agent-sessions` | 78e9a7c | One dispatch per arrival at `ready` | 44 | yes |
| `feat/parallel-agent-sessions` | 6eaecaf | Never resume or fail a finished Task; drop stale resumes | 45 | partly: ScrumMaster yes; subscriber no |
| `fix/serialize-implementation-dispatch` | 4ad8b0a | One implementation item in flight per project | 50 | yes |
| `fix/serialize-implementation-dispatch` | 063f56c | In-flight set includes needs-clarification (in-review removed later by 720952c) | 50 | yes |
| `fix/serialize-implementation-dispatch` | 720952c | Free the slot on merge; send conflicting PRs back (`conflictCheck.js`) | 50, 51 | yes |
| `fix/serialize-implementation-dispatch` | 097fd8a | Per-role dispatch limits read live from config | 52 | yes (the ScrumMaster image matches this head) |
| `fix/rollup-unblocks-dependents` | 0f97d19 | Rollup to `done` unblocks dependents, with a regression test | 60 | yes |
| `fix/tauri-template-uid` | 1c22ae6 | Remove `node` before `useradd` in the Tauri template | 2 | no (the project Dockerfile carries the equivalent) |
| `chore/remove-comment-threads` | d9aecf9 | Remove a stale `comment-threads/` folder (housekeeping only) | n/a | n/a |

`fix/serialize-implementation-dispatch` also contains the four `feat/parallel-agent-sessions` commits.

**Untracked local files (available on request):**

| File | Purpose | Entry | Live? |
|---|---|---|---|
| `jenkins/docker-compose.override.yml` | Mount `jenkins/`, the projects tree and the overridden `jenkins.yaml` | 8, 9, 32 | yes |
| Overridden `jenkins.yaml` (CasC) | Skip the prod-server deploy when `PROD_VM_HOST` is unset | 32 | yes (behind origin/dev 7df2827, wording only) |
| `services/scrummaster/.env` | `JENKINS_URL=http://ai-gang-jenkins:8080` | 10 | yes |
| `services/scrummaster/docker-compose.gh-token.override.yml` | Pass `GITHUB_TOKEN` to ScrumMaster | 51 | yes |
| `services/scrummaster/config/dispatch-limits.json` | Per-role limits (frontend 1, backend 1, devops 1, `*` 1) | 52 | yes |
| `services/core/docker-compose.override.yml` | Librarian `user: "1001:1001"` | 1 | yes |
| Agent overlays (`devops`, `frontend`, `backend`) | Workflow, branching, PR body, project-map rules | 73-76 | yes |
| Project `Dockerfile` / `docker-compose.yml` | UID/GID 1001, `userdel -r node`, Chromium libs, `gh auth setup-git`, overlay mounts | 2, 3 | yes |
| Jenkins job `config.xml` (runtime) | Multibranch scan every minute | 13 | yes |
