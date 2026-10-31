# Final Inbox release — Development/Test — 2026-10-27

Status: RELEASED, API before Web. Physical Android acceptance: PENDING.

## Source and deployed evidence

Approved cumulative source: `05c305d5ea5c66b57b27bd591219e06cf270eb8c`, branch `work/inbox-action-card-parity`. Includes badge/card correction `f79040a8ab942059bc93744212d4340998a5ec2d` and the Inbox copy/count simplification in `05c305d`. Experimental `825d823` is not an ancestor. No new application changes during this release.

Target: Railway talented-wisdom / project a7e9f609-19e0-43c6-bb00-0f2b0f3e6941 / production (logical DevTest), environment d1e67287-4880-47c7-aae5-f98f48141298. Database: Supabase ogjorcenpvkrknjvarve, LEGACY v20.

- API service c1bb2912-88df-49d1-9d47-d8de2338050c: deployment `b8529da6-7cb7-4ef8-9a14-0fb74e6c2ad4` — SUCCESS, approved 05c305d image active.
- Web service 424378c4-f2a9-48b1-a95c-620871339aa8: deployment `29d0e8b4-5bf2-4a70-b373-38d37557f018` — SUCCESS, approved 05c305d image active.
- API became active and passed health/live, health/ready, health and authenticated-session checks before the Web source was staged/deployed.
- Active-deployment status and commit metadata were verified, not just desired source configuration. Web HTTP 200 serves `/assets/index-CLb8Mu4b.js`; downloaded public bundle contains `taskActions`, `de rezolvat` and singular `necitită`, and excludes the removed long technical explanation. The actual authenticated UI renders the backend-projected Task action reason instead of the prior fixed label.

## Essential gates and reused evidence

Repository/branch/approved ancestry verified. Four preexisting dirty/untracked documents remained byte-identical and excluded: docs/05-ui-spec.md, docs/AI-PROJECT-CONTEXT.md, docs/PROJECT-CURRENT-STATE.md, docs/UX2-DEVTEST-RELEASE-20261023.md.

Before release: readiness 200, schema v20 available, zero uncertain/in-flight Push deliveries, zero operational open transactions in the checked snapshot, no staged Railway changes. Previous API/Web deployments reported rollback-capable. The API warning was associated with the prior failed builder attempt; running API was healthy with no recent matching runtime errors. The warning cleared after successful API deployment.

Railway incident QORAHHDA page at verification still reported global Identified and EU West recovering, rather than fully resolved globally. The current authorized builds nevertheless succeeded. No region change, repeated restart, security workaround or permanent EAUTHPROTOCOL fix was used.

Accepted tests were reused without full reruns: parity 21 API / 85 Web / 20 Chromium, plus UX 59 Web / 8 focused Chromium cases at 390/1280 px including 0/1/3 counts, typecheck and API/Web builds. These overlap and must not be presented as one new summed suite.

## Hosted functional verification

- Authenticated existing Manager Barrels Pub session verified on new API and new Web; application update applied through the normal PWA prompt.
- No active filters: Inbox badge 1, `1 de rezolvat`, exactly one visible action card for BT-2026-0045. This Task is ASSIGNED/unacknowledged and overdue, with personal/managerial-monitoring reasons. Multiple reasons contribute one distinct Task/card key. The old long explanatory text is absent.
- Individual information reads verified `4 necitite` → `3 necitite` → `2 necitite` → `1 necitită`; bulk read confirmed the last information notice and displayed `0 necitite`. Reading never removed the outstanding action: badge/card/count stayed 1. Bulk button became disabled at zero. Zero unread persisted after reload.
- Four per-user read receipts on existing synthetic DevTest notices were intentionally changed through the authorized UI test. No direct SQL write or business operation was executed; no Task ACK, status, assignment or seen marker was changed by this release verification. Read-only SQL confirmed BT-2026-0045 still ASSIGNED, with seenAt/acknowledgedAt null.
- Inbox read/category filters and restoration to All verified; action card remained visible under Unread + Task. Semantic navigation to Workload succeeded, with the expected BT-2026-0045 card and unacknowledged/overdue reasons. Browser error/warning capture empty.
- Task data loads correctly within the action and Workload cards. The standalone Task page was not automatically opened: its existing mount intentionally marks unseen assigned Tasks as seen, and one unseen Task exists for this session. Existing Task-page regression/Android acceptance evidence was reused to preserve operational data. New physical Android acceptance is still PENDING.
- The live session covers a Location Manager's own pending Task. The Executive/scoped-manager request-justification card branch was covered by the accepted backend/Chromium tests at the exact published source; no account switch, role change or synthetic hosted Task operation was used solely to force that branch.
- Hosted mobile layout was not separately emulated through the user browser; the accepted 390px Chromium proof at the exact source covers mobile presentation and navigation. Physical Android verification remains Product Owner acceptance.

## Safety, Push and rollback

API health/live, health/ready and health returned 200; readiness remained 200 after functional checks. Schema remains v20. No new runtime errors observed in the bounded deployment logs. No migrations, SQL mutation, deletion, authentication/permission change, secret/VAPID/Push-variable/start-command/pre-deploy/Edge Rule changes. Service config excluding the expected source branch/SHA and variable-name inventory matched the pre-release snapshot. Push remains configured/active with its existing worker bootstrap; no manual notification send or duplicate reminder test was performed. No uncertain Push dispatch was observed after release.

Client Production and Commercial remain isolated on owners-release and commercial/simple-supabase; post-release identity/deployment comparison confirmed the same branches and deployment IDs, with no staged changes. No operation targeted their deployment/configuration.

Rollback source: `81bd60a3804a1c3416d77e5539040f59a4d0a901`.
Previous API image: `a35247dc-4932-4c56-9b08-6610ed3fc6ce`.
Previous Web image: `c23f41ae-152a-4e35-9bf5-33c71ce17652`.
Both remain reported canRollback/canRedeploy=true after replacement. If required, restore old Web first, then old API; keep all existing settings. No DB rollback is required; new read receipts are backward compatible. No rollback was executed.

## Documentation and acceptance

This report supersedes the current-state claims in the historical local-only and Railway-blocked release records, which are preserved with links here. Project Sources receives a new dated supplement; prior sources remain historical, not deleted. New source/deployment identifiers and verification limits must be retained.

Android acceptance: PENDING. Suggested final check: update app, compare badge/card/remaining count, verify unread copy/read controls and mobile navigation. No additional feature work is authorized by this release.

Project Sources update completed and verified in Preview: `WORK-INBOX-FINAL-DEVTEST-RELEASE-2026-10-27.txt`. Source SHA, API/Web deployment IDs and ending/acceptance limits were read back; historical sources preserved. Final Railway status: both active deployments SUCCESS, 1/1 running each, zero warnings/criticals/pending work; bounded API error logs empty.
