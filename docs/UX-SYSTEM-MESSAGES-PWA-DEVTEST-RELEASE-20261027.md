# UX system messages + Inbox compact + PWA — Development/Test release — 2026-10-27

Status: Web RELEASED AND VERIFIED. Physical Android acceptance: PENDING. Project Sources synchronization: DOC_SYNC_BLOCKED (25-file limit).

## Approved source and actual deployment

- Application source: `beb521e6b9daaae8a7960b523ff35f02e6d0d484`, branch `work/ux-system-messages-pwa`.
- Previous approved Web: `05c305d5ea5c66b57b27bd591219e06cf270eb8c`.
- Railway: talented-wisdom, project `a7e9f609-19e0-43c6-bb00-0f2b0f3e6941`, production (logical Development/Test), environment `d1e67287-4880-47c7-aae5-f98f48141298`.
- Web service `424378c4-f2a9-48b1-a95c-620871339aa8`: deployment `80d71670-4d68-4191-8689-42ee8215364a`, SUCCESS, approved commit metadata; created 2026-10-27T07:45:45Z, successful 07:46:38Z.
- Public Web HTTP 200 serves `/assets/index-C7vI8RE2.js`. The downloaded public bundle contains `inbox-section-summary`, the new PWA progress/prepared/safety text and the safe Push error identifier `push_activation_failed`. Authenticated browser DOM loads the same asset and renders the compact Inbox. This is served-content evidence in addition to the Railway source pin.
- API is UNCHANGED: deployment `b8529da6-7cb7-4ef8-9a14-0fb74e6c2ad4`, source `05c305d5ea5c66b57b27bd591219e06cf270eb8c`, original branch and settings. No API deployment/restart was triggered.

## Gates and isolation

Branch/HEAD and the focused commit were checked. The difference from previous application source contains only approved Web changes/tests plus release documentation; no backend/contracts/schema/infrastructure changes. Previous source is an ancestor; experimental `825d823` is not. Four preexisting dirty documents remained byte-identical and excluded from commits.

Pre-release readiness returned HTTP 200 with the existing compatible reassignment/reconciliation protocols. Read-only SQL confirmed schema max version 20, zero PENDING reassignments, zero PROCESSING Push deliveries and zero other open operational transactions in the checked snapshot. The retained PWA recovery-store guard also allowed the explicit hosted activation; no unknown operation was cleared or replayed. These are bounded snapshots, not an audit of every historical browser session.

There were no pending Railway changes before staging. The reviewed patch contained exactly two Web source fields: branch and pinned commit SHA. No variable, command, region, permission, Edge Rule, API or other setting was changed. Only that patch was committed. No staged/applying work remained after deployment.

Client Production keeps `owners-release` and API/Web deployments `16108e58-187c-4cad-816e-dccf7af71953` / `13dbe738-54c6-4b19-9083-647d3ca64da7`. Commercial keeps `commercial/simple-supabase` and API/Web deployments `5244ab84-6f7c-4f06-9a70-31794d048d66` / `4b01df3d-fcb1-49d7-89e5-7b02b785f487`. Per-service IDs, branches and deployment IDs matched before/after; neither environment had staged changes. No mutation targeted either instance.

## Hosted checks and limits

- Existing authenticated Manager session successfully restored with the new Web and unchanged API. Home, Inbox, new-request form and Workload navigation work. The new-request form was only opened, never completed/submitted. Workload returned 0 tasks and its existing clear empty-state message.
- Inbox displayed `0 de rezolvat`, `Nu ai acțiuni restante.`, `1 necitită`, preserved read history and the existing bulk-read action for that unread notice. No mark-read, ACK, assignment, Task transition or other business write was performed. Inbox count/card logic is unchanged.
- Hosted responsive inspection at 390×900 confirmed compact summary and no horizontal overflow. Viewport override was reset afterward. Existing exact-source local 0/1/3 and desktop tests were reused; no records were created merely to force counts.
- PWA: the new JavaScript displayed the waiting-update prompt. One explicit click progressed to `Actualizarea este pregătită.`. `Actualizează` disappeared; the remaining button was `Închide mesajul`. The page did not forcibly reload. The instruction to save/check all windows and close/reopen remained visible. A controlled browser reload with no edited form then loaded the new asset again. This is not a complete automatic single-click update, nor physical Android acceptance.
- Dirty forms, active calls/uploads, uncertain writes, offline activation, redundant/old worker, activation failure/timeout and warning recovery remain covered by accepted local tests. They were not artificially induced on the hosted instance. The error branches and safety checks were verified in the actual served bundle. Push errors were not forced by changing permissions/configuration or sending notifications. No claim of newly executed hosted error-path acceptance is made.
- Existing local evidence reused: 167 focused unit/mounted tests, 25 selected Task/recovery regressions, 8 Chromium cases, Web typecheck/build PASS. These were not rerun for the release.
- Browser error/warning capture was empty in the checked tab. The bounded API deploy-log error filter returned zero matching entries; this does not establish unlimited log coverage. API readiness remained HTTP 200 after publishing and browser checks; no preventive restart was performed.
- Push backend, worker deployment, secrets, VAPID and subscription data are unchanged. No live Push test or subscription/permission action was executed.

## Rollback

AVAILABLE: previous Web deployment `29d0e8b4-5bf2-4a70-b373-38d37557f018` at `05c305d5ea5c66b57b27bd591219e06cf270eb8c` still reports canRollback/canRedeploy=true after replacement. Restore only this Web image through Railway's official existing-build mechanism if separately authorized. No API/DB rollback is required. A rollback does not immediately replace JavaScript already open or cached on every PWA device; preserve controlled redopening and operation recovery. No rollback was executed.

## Documentation and Project Sources

DOCUMENTATION UPDATE REQUIRED: completed through this new release record and a link from the historical local implementation audit. Prior records and the four unrelated dirty documents are preserved.

Project Sources NOT UPDATED: the Barrel Hub Instructor Sources tab showed 25 existing files. Add sources displayed `Project file limit reached` and disabled Upload and Paste text, offering an upgrade to 40 files. No file was deleted/replaced and no plan was changed. A dated supplement is prepared locally for later authorized synchronization. Repository files, the read-only mirror and a prepared supplement are not equivalent to a successful Sources update. Resolving the capacity limit requires a separate choice about consolidation/archive or the plan; do not claim SYNCED.

## Android acceptance — PENDING

Verify on the installed physical Android PWA: update prompt to prepared state, disappearance of the repeat button, controlled close/reopen of every app window, new version after reopening, Inbox readability/navigation, reconnect behavior and normal Push/error presentation. Do not force real business writes solely to exercise an error. Implementation, hosted publication and physical acceptance are distinct stages.

No migration, SQL mutation, credential/configuration change, notification send, Client Production/Commercial mutation or permanent EAUTHPROTOCOL fix. Stop after this release.
