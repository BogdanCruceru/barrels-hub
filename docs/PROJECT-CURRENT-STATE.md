# Barrel Hub — operational current state

## UX v24 Web în Development/Test · 6 decembrie 2026

Development/Test servește Web `52dab727` cu branding Barrels Hub. API `66f6f45` și LEGACY v23, ledger 1–23, au fost reconfirmate. Acceptarea manuală locală a trecut 9/9. Predarea PWA găzduită și navigarea verificată au trecut. Probele găzduite cu Taskuri eligibile și Informări necitite așteaptă fixture-uri QA, iar acceptarea fizică Android/iPhone rămâne deschisă. [Dovezi, revenire și acceptare](DEVTEST-UX-V24-RELEASE.md).

## Release B · candidat local, 30 noiembrie 2026

Informările cu text, fotografii și documente PDF au fost implementate pe baza Release A. Acceptarea Product Owner și promovarea Development/Test sunt etape distincte. [Specificație livrată, pornire și probe locale](RELEASE-B-INFORMARI-v23.md).

## Development/Test v22 migration compatibility · 2026-11-26

The first hosted v22 attempt rolled back before commit. Development/Test resumed Slice 0 Web/API on LEGACY v21. A local correction removes the exact legacy attachment grant to `service_role` in the v22 transaction and retains the owner-only verification. Migration, a pre-commit failure, and normal/fallback startup were exercised on private clones of the restored checkpoint. The corrected candidate requires separate promotion approval. See the [incident, permissions preflight and checkpoint rules](DEVTEST-CONSOLIDATED-V22.md#incident-și-preflight-de-permisiuni--26-noiembrie-2026).

## Consolidated v22 preparation · 2026-11-25

Slices 0, A, B and C form a linear local release candidate. The historical Task list assertions were aligned with the approved ranking and single-detail navigation. Follow-up, branding and browser reassignment fixtures were also verified against the Slice 0 baseline. The Development/Test migration operator now accepts only the explicit LEGACY v21 → v22 transition under its existing target and maintenance checks. See the [checkpoint, commands, device acceptance and promotion gates](DEVTEST-CONSOLIDATED-V22.md).

## Conversation photos and archive · local Slice C, 2026-11-25

Slice B `d0580e140f1b9bfc20d0b2a0e9d55030392bf62d` is the accepted local baseline. Slice C adds photo-only messages, photos alongside text or official corrections, a distinct authorized archive count, private thumbnails and the v22 reader for rollback. The v21 → v22 rehearsal and PostgreSQL/object recovery use synthetic local fixtures. Physical Android/iPhone acceptance and target-specific rollback image verification are part of the consolidated release. [Local design and verification plan](TASK-CONVERSATION-PHOTOS-V22.md).

## Unified Task conversation — local Slice B, 2026-11-24

Slice B builds on locally accepted Slice A `9be87bdda24a5b6e9e2b2544bbcf6c0d432b636b`. The Web/API candidate adds a paged Task timeline and an atomic correction command using the existing LEGACY v21 tables. Review, justification and follow-up retain their existing entry points. Backend tests use disposable PostgreSQL 17.6. Local browser checks exercise the built Web, real correction/timeline HTTP routes and synthetic identities on loopback. Android/iPhone device acceptance stays with the consolidated A/B/C release.

Local verification covered nine transaction interruption points, simultaneous decisions, lost replies, revoked scope, old idempotency keys, pagination and mixed Web/API versions. The previous API starts in verify mode and reads the committed conversation and official history. Returning to B reconstructs the linked entry. The focused API checks passed. The Web run had 265 passes and ten existing Task list/navigation assertions that also fail on the exact Slice A baseline.

Development/Test remains at Slice 0 `08aba1222c9f2c248fd26a8fd8251c47ddbce936` per Product Owner acceptance. Its local background polling check passed and its hosted check is inconclusive. The 26 November Supabase comparison remains passive. Slice C and release promotion have separate approval gates. [Interface](05-ui-spec.md#conversație-istoric-și-corectare--slice-b-local) · [Rollback](RELEASE-ROLLBACK.md#unified-task-conversation--local-slice-b)

## Task Detail and Photo Viewer — local Slice A, 2026-11-24

The Product Owner accepted Slice 0 in Development/Test at `08aba1222c9f2c248fd26a8fd8251c47ddbce936`. Background polling passed locally. Its hosted verification remains inconclusive. The passive Supabase usage comparison is due on 26 November.

Slice A is a local Web candidate based on that commit. It updates Task details, the resolution review layout and the existing authorized photo galleries. Account, Task and delegated-source boundaries still apply. Reverting Slice A returns the Web to the Slice 0 commit. API, PostgreSQL LEGACY v21 and stored photos require no recovery action for this change. The Product Owner accepted Slice A locally before authorizing Slice B. The planned A/B/C release has a separate promotion gate. [Web UX specification](05-ui-spec.md#detaliul-taskului-și-fotografiile--slice-a-local-24-noiembrie-2026)

Local Chromium verified click, touch, portrait and landscape, pinch, mouse-wheel zoom, dragging, navigation and focus restoration on synthetic photos at 390 and 1366 px. A separate integration fixture mounted the gallery inside the conversation dialog and verified Back twice, an unsent draft and a reduced mobile viewport. At 320 px with enlarged text the two review actions wrapped without horizontal overflow. All test traffic stayed on loopback. Physical Android and iPhone verification belongs to consolidated release validation.

## Local Task UX — conversation-based resolution correction, 2026-11-19

The local `codex/task-correction-conversation` candidate uses the same application source as `79c01fb178a66479c2ca0e54821401a21ba9aefc` plus prior release documentation. The shared panel removes the duplicate correction text field and adds explicit, confirmed selection of the reviewer's persisted message from the current resolution. Only Web behavior/tests and documentation change; existing API, database ledger and the Push/photo contracts remain intact. Validation: 241/253 focused Web tests pass; the 12 failures in older Task-list/filter and follow-up navigation assertions reproduce identically on the exact base. 100 isolated PostgreSQL regression tests pass. Web typecheck and both brand production builds pass. Chromium verifies the actual local built UI at 390 px and 1440 px with synthetic API responses, including no eligible message, explicit selection, denied access and long-message scrolling. [Detailed evidence and limitations](TASK-RESOLUTION-CORRECTION-CHAT-20261119.md). Technical local result is not a hosted deployment or Product Owner acceptance; the last verified Development/Test source remains the release below. No new hosted reads/writes or changes in any instance occurred.

## Task Push Android — Development/Test, 2026-11-19

**RELEASE AND PHYSICAL ANDROID ACCEPTANCE PASS for the three new Push types.** Both API `0e619ebe-74f3-440f-9690-c88f0493498f` and Web `1cd850a9-b5a0-41e9-835b-322ac7a2438c` are SUCCESS at approved `79c01fb178a66479c2ca0e54821401a21ba9aefc` from `codex/task-push-android`. API remains normal/verify; PostgreSQL LEGACY v21 and attachment/Inbox contracts are unchanged. The existing problem Push and photos passed hosted checks. All 49 provider deliveries for the new types on the synthetic Task were SENT without duplicates; the Product Owner confirmed fresh takeover, start and chat notifications with system sound in background and correct Task/conversation navigation. A stale device may omit new types until its service worker updates; the initial phone update warning resolved without establishing its cause. See [exact release evidence and limitations](TASK-PUSH-ANDROID-DEVTEST-20261119.md), [delivery, recipient guards and expiry](11-generic-web-push.md#task-push-android--developmenttest-2026-11-19) and [controlled release and rollback](RELEASE-ROLLBACK.md#task-push-android--developmenttest).

Retained local validation: 226 API Push tests, 43 tests on task-owned loopback PostgreSQL 17.11, and 158 focused Web tests passed. Eight legacy failures in `TaskNotificationUx.mounted.spec.tsx` were reproduced with the identical Inbox-badge assertions on the exact v21.3 build. API/Web typecheck and production builds, including Report & Track, passed. Three Chromium scenarios verified Task and closed-conversation links, the denied reporter, the accessible composer and removal of local sound on 390 px and desktop. The compiled service worker accepted the three new payloads, opened existing and new clients and preserved the prior problem notification. These local results were synthetic; hosted and physical delivery were subsequently verified as above.

## Development/Test Task UX v21.3 — 2026-11-18

Historical API `88c4c4e1-0144-4208-a7bc-6e8edc166ccc` and Web `e0cc1762-7725-4c13-8352-74109654a947` both served `971121565b1d546c59e9eea0352837c4ce8284d7` and are the exact rollback snapshots for the current Push release. The API start command enabled photos in Development/Test. The hosted request and Task upload checks passed, and the original 17 test objects retained their inventory fingerprint. See [attachment activation and rollback](TASK-UX-V21-3-DEVTEST-20261118.md#attachment-activation--developmenttest-2026-11-18). PostgreSQL LEGACY v21 passed verification. The hosted test confirmed one division save, one start notice per eligible manager, Inbox sorting and receipt persistence, and retained conversation authorization. An isolated rollback and reinstall preserved read and unread state without duplicates. Physical-device acceptance for that UX checkpoint was pending. See [release evidence and manual checks](TASK-UX-V21-3-DEVTEST-20261118.md).

## Local BEGIN correction — 2026-11-15

The isolated `codex/fix-begin-phase-safe-logs` candidate starts at `b11f5ff60486771beafc87734e4f55bef94d020d`. An unconfirmed BEGIN before the callback discards its connection and propagates the error without creating a false rollback-unknown marker. Existing business SQL/COMMIT/ROLLBACK uncertainty, ReleaseState drain/admission and worker retry policies remain protected. New safe logs identify first unresolved category, release/database phase, safe error code and attachment recovery/processing stage. Schema stays v20; no migration, auth/permission/API/Web/config change. See [local verification, limitations and rollback](DATABASE-PRE-SQL-RECOVERY-20261027.md#begin-phase-correction--local-only-2026-11-15). Hosted Development/Test validation remains pending separate approval; Client Production and Commercial are untouched. No push/merge/deployment/restart or hosted SQL occurred; no monitoring service was added. The initial production connection fault is not established by this local fix.

## Local UX-2 candidate — 2026-10-22

The local-only `work/ux-2-compaction` branch starts at UX-1 `9b60a235e36b0c8fc40ce46cf1252c63917f1b35`, excluding experimental Push `825d823`. ACK is at y=505–554 px in the identical captured 390×900 scenario (previously 889–938); Tasks/Workload show two complete mobile cards and three desktop cards. Inbox retains all records/actions while grouping actions before information with stable component identity. Desktop navigation is in normal page flow, with an active managerial Workload destination. No backend/schema/auth/worker/Push/instance change. Relevant Web regressions 277 PASS + Chromium 10 PASS; typecheck/build PASS. See [current UX-2 behavior, measurements and acceptance limits](05-ui-spec.md#ux-2--compactare-și-prioritizare-locală-2026-10-22). Local commit is not push, deployment or physical-device acceptance. Earlier local UX-1 and hosted checkpoints below are historical evidence.


## Local workflow UX simplification — 2026-10-20

`codex/ux-workflow-simplification`, based on `d90387f`, changes only Web presentation/tests and documentation: essential Task summaries, expandable secondary details, explicit list return, clearer Inbox context and compact managerial Workload. Existing authorization, actions, persistent notifications, filters and attachment state are preserved. See [implemented UX scope and limits](05-ui-spec.md#simplificare-ux-implementată-local--2026-10-20). Experimental Push commits remain on their existing branch and are not included in this candidate. No hosted access, configuration change or deployment occurred during this task; the hosted evidence below is retained, not reverified by this local UI work. Physical-device acceptance and any promotion require separate verification/authorization.

Validation: 388 mounted/unit Web tests across 16 focused suites and 10 real Chromium checks across mobile 390 px and desktop 1280 px, all PASS with zero skipped. These cover Task/Request access revalidation, BLOCK/fulfillment UI, justification/review/Inbox regressions, role visibility, details/navigation, filters, empty/error states, branding, horizontal fit and fixed-navigation clearance. Web typecheck and production/PWA build PASS; existing bundle-size and Vite/PWA configuration warnings remain. Browser checks intercept synthetic API responses on loopback, reject mutations and assert no external requests; they do not certify physical Android/iOS acceptance or backend behavior beyond retained regressions. No API/business/schema/authentication/configuration files changed.

## Latest Development/Test release — 2026-10-20

**Current operational override:** Inbox-only assignment/reminder generation is authorized and enabled on API `b5510fba`, deployment `52f00183-9146-46f0-b18c-86d3e4b70800`. Schema remains LEGACY v20, normal/verify; Push delivery and attachment processing/cleanup remain disabled, Edge Rules active and autodeploy disabled. Web is unchanged at `133f41d`. Controlled hosted assignment, five-minute reminder, ACK suppression, Inbox persistence and same-assignee reassignment passed. The final controlled checks now also pass pre-threshold BLOCK suppression, different-recipient reassignment and backend list exclusion after temporary synthetic Location-access revocation. Original access and memberships were restored and verified; zero duplicates/recipient mismatches and unchanged Push counters. This completes the specified Inbox reminder acceptance only; broader Slice 3–5 and device Push acceptance remain separate. No code/schema or other-instance changes. See [current evidence and limits](DEVTEST-V19-RELEASE.md#final-inbox-acceptance-checks--2026-10-20); older unconfirmed/disabled-generation statements below retain historical provenance.

Latest hotfix: API `b5510fba5ccca9dcc7120486a7cd9a0a7330ee34` is deployed from `codex/fix-justification-inbox-routing`; Web remains `133f41d`, unchanged. Inbox justification GET now returns 200 in the operator session after refresh; routing blocker resolved. Health/readiness and unauthenticated/invalid-token rejection pass. Schema v20/verify, disabled reminder generation/Push/attachments, Edge Rules and disabled autodeploy remain intact; no migration or other-instance changes. Acceptance remains partial: authenticated hosted request-detail GET and a designated denied-account check are not executed. See [execution evidence](DEVTEST-V19-RELEASE.md#routing-hotfix-deployed--2026-10-20). The blocked 133f41d API snapshot below is historical; retained local evidence is 193 focused API tests and typecheck/build PASS.

Approved Workload/reminder source `133f41de7082653f0f92e4d535b0959ba25fc0c8` is now deployed on API/Web from `codex/devtest-workload-reminders-release`, superseding eec13557 as the hosted application source. Schema remains LEGACY v20, normal/verify; no migration was run. Reminder generation, Push and attachment processing remain explicitly disabled; Edge Rules are active and autodeploy disabled. Health/readiness and authenticated Workload smoke passed; release acceptance is **BLOCKED / partial**, because the justification Inbox route is shadowed by `requests/:id` and returns 500. No code fix or rollback was attempted; the same route ordering exists in the preceding source. See [release evidence and next correction](DEVTEST-V19-RELEASE.md#workload-release-execution--2026-10-20). Earlier local and hosted records below are historical and do not override this state. Client Production and Commercial remain unchanged.

## Local managerial Workload and assignment reminders — 2026-10-20

Branch `codex/workload-assignment-reminders`, base `a368170b09e0448168177c96aa8e11a959170306`: persistent personal TASK_ASSIGNED and five-minute TASK_UNACKNOWLEDGED_REMINDER events reuse existing Inbox/outbox/Push delivery and v19 cycles on schema v20, without a migration. New event generation is disabled by default (`TASK_ASSIGNMENT_NOTIFICATIONS_ENABLED` absent/false). Workload is a scoped read API plus mobile-friendly Web view, one Task with all applicable attention reasons; existing Task projection/filter helpers are reused. See [architecture, timing and uncertain-delivery limitations](ARCHITECTURE.md#local-workload-and-assignment-reminders--2026-10-20) and [permissions](PERMISSIONS.md#workload-and-assignment-notifications--local-candidate).

Local evidence: 472 distinct API tests across 13 focused suites, including 20 new real PostgreSQL cases, plus 188 Web tests across eight suites; zero skipped in the final applicable gates. Counts combine distinct suites with impacted reruns, not repeated executions or a full-repository suite. New cases cover assignment persistence, five-minute eligibility, ACK/BLOCK/terminal/undated cycles, same-assignee reassignment, restart, concurrent scans, rollback, current management scopes/access, clarification states, lock races with revocation/ACK/BLOCK, synthetic Push dispatch and durable no-replay versus reclaimable unattempted reservations. Existing BLOCK, fulfillment, assignment-cycle, resume/clarification, justification, Task-filter/read and Push regressions pass. API/Web typecheck/build pass; existing Vite/PWA bundle/config warnings remain. PostgreSQL 17.11 is task-owned, loopback-only, tmpfs-backed and guarded by PostgresTestHarness; all credentials/senders are synthetic, with no hosted DB/Storage or external Push access. Tests found and corrected a subscription-lock/receipt self-wait; final dispatch shares one serialized connection/transaction. Earlier diagnostic failures/skips are not counted as PASS. Physical-device and hosted acceptance remain unexecuted.

This is local implementation/test evidence only. Hosted source remains eec13557 / LEGACY v20, deployed with partial acceptance as recorded below. No hosted worker, Push, attachment processing, autodeploy or general public access is enabled; Client Production and Commercial remain unchanged. The existing incomplete Slice 3–5 acceptance is not converted into PASS. Physical device delivery/sound and controlled hosted acceptance remain pending; any release or flag change needs separate authorization.

## Report & Track Slice 5 — local managerial review, 2026-10-19

Branch `codex/slice-5-justification-review`, parent `c6e214ca8d807ceb260902da77ae2da9542da3c2`: additive v20 `task_justification_review_events` preserves the initial audit-linked response and an append-only chain of ANALYZED, CLARIFICATION_REQUESTED and CLARIFICATION_RESPONDED events. Multiple clarification rounds have no arbitrary limit. UUID/fingerprint replay checks, canonical Task/request locks and expected predecessor prevent duplicate or conflicting writes. Review, audit and recipient Inbox insertion commit atomically. ANALYZED records analysis only, never acceptance/rejection or a professional assessment.

Managers need existing backend Task write authority; readers gain no new write permission. Active identity, current Location access, current unended assignment cycle and original recipient are rechecked transactionally, including before retries. Reassignment/revocation blocks unauthorized actions without deleting history. Replies notify the manager who requested that round; manager actions notify the current authorized recipient. No Push, email, outbox delivery, historical job, automatic deadline, sanction or escalation. Web shows the original explanation and ordered history; uncertain responses retain their operation identity while mounted and reconcile through canonical reads. Remount reloads history before allowing the next action; no separate durable browser journal is added.

Final focused validation: 252 API tests across eight migration/initialization/justification suites plus 133 managed CLEAN-profile tests, all PASS with zero skipped; 223 mounted Web tests across five suites PASS. API/Web typecheck/build PASS. Earlier passing Task lifecycle, BLOCK, fulfillment, assignment/reconciliation and release-unit regressions were retained where subsequent edits did not affect them; these counts are focused evidence, not a full-repository run. Tests use disposable PostgreSQL 17.11 on loopback with tmpfs and the guarded harness, plus PGlite/CLEAN regressions. Historical v19 fixtures explicitly stop at v19. Provider-profile tests use their documented dedicated loopback-only trust-authenticated synthetic cluster; this is not hosted certification. No hosted resource is accessed. Existing Vite/PWA build warnings remain.

Slice 3–5 and the v20 release preparation are now deployed at eec13557 / LEGACY v20, with partial acceptance. The dated implementation/test evidence in these candidate sections remains historical; see the current handoff below and the single Development/Test runbook. No downgrade or old-binary rollback is approved. Client Production and Commercial are unchanged.

## Report & Track Slice 4 — local persistent justification notifications, 2026-10-19

Branch `codex/slice-4-justification-inbox`, based on Slice 3 commit `9c96d1d6e55b6589db3e4b1bcf22e125a374e1da`: targeted in-app request/reply notifications reuse `manager_notifications` without schema changes. Creation pins the first requesting manager; response/audit/notification are atomic. Retries do not duplicate events. Inbox persists read state and opens the canonical Task only after renewed backend authorization. Current identity, Location, cycle and managerial-read checks prevent exposure after reassignment or revocation; the old general managerial endpoints exclude these personal events. See [permissions and legacy-event boundary](PERMISSIONS.md#report--track-slice-4--recipient-scoped-justification-inbox).

This slice was locally reviewed/committed and is now deployed in the combined v20 release; authenticated hosted acceptance remains deferred. No Push, email, outbox/historical jobs, escalation or manager decisions. Older requests without a recorded requester are not backfilled. The dedicated Justifications section does not change existing operational Inbox filters/counters. Development/Test is deployed at eec13557 / LEGACY v20 with partial acceptance and existing restrictions; Client Production and Commercial are untouched.

Local evidence: 293 distinct API tests across six relevant suites (41 justification/PostgreSQL/HTTP plus 252 regressions), and 110 Web tests across eight suites (including eight dedicated Inbox tests). The initially omitted Task READ suite was rerun with its distinct test-URL key; no skipped test is counted as PASS. Disposable PostgreSQL 17.11 on loopback, tmpfs and `bh103.disposable_cluster=on`, with `PostgresTestHarness` generated databases; no hosted access. API/Web typecheck/build PASS. Existing Vite/PWA/jsdom warnings remain. The Slice 3 evidence below is historical for its own candidate, not an additional Slice 4 full-suite run. Current next gate: the deferred authenticated hosted acceptance; this historical local test record authorizes no new push/merge/deployment.

## Report & Track Slice 3 — local manual justification candidate, 2026-10-19

Branch `codex/slice-3-manual-justification`, based on `d75ae5cab902020c4ae5729ff771f87fe1907345`: manual manager creation, assignee response and authorized managerial read are implemented locally on the existing v19 model. No schema/migration changes. Response text is stored atomically in audit, linked by the existing `response_reference`; request/cycle uniqueness and invalidation are preserved. See [endpoint authorization and retry rules](PERMISSIONS.md#report--track-slice-3--manual-justification-local-candidate).

This candidate was locally reviewed and committed and is now deployed in the combined eec13557 / v20 release, with partial acceptance. Its original local implementation changed no hosted infrastructure or other instance. Slice 3 alone supplied no notifications or managerial decisions; the combined Slice 4/5 now supplies persistent Inbox and analysis/clarification history. Automatic thresholds, historical batches, Push integration, escalation and workload remain future scope. Current next gate: deferred authenticated acceptance; no further promotion is authorized.

Local validation: 26 new API/PostgreSQL/HTTP tests plus 481 relevant API regression cases across 12 distinct suites in total; 9 new mounted Web tests plus 224 relevant Web regression cases across six distinct suites in total. These are distinct passing cases across focused runs, not a claim that every repository test was executed. Two PostgreSQL suites initially omitted for their separate test-URL keys were rerun successfully against the same disposable loopback target; no critical omission is counted as PASS. PostgreSQL 17.11, marker `bh103.disposable_cluster=on`, tmpfs storage and `PostgresTestHarness` generated/drop-guarded databases provide isolation. No live database or provider access. API/Web typecheck and builds pass using installed `node_modules` CLIs directly (Corepack's pnpm bootstrap was unavailable). Existing Vite config-loader, bundle-size and PWA deprecation warnings remain. No schema, dependency, environment or release configuration changes. Reproduction: build contracts with its local TypeScript CLI; run API/Web `node node_modules/vitest/vitest.mjs run` with the relevant files, setting `BH103_V14_POSTGRES_URL`, `BH103_V15_POSTGRES_URL` and `BH103_LINKED_APPROVALS_POSTGRES_URL` only to a verified disposable local cluster and `API_SCHEMA_POLICY=apply` only in that synthetic test process. The new suites are `task-justifications.postgres.spec.ts` and `TaskJustificationPanel.mounted.spec.tsx`.

## Development/Test v20 — deployed, partial acceptance, 2026-10-20

**DEPLOYED, PARTIAL ACCEPTANCE; not fully accepted.** Approved API/Web source `eec13557b18b2f0b055099a633d81e29453c4cf9` is deployed from `codex/devtest-v20-release` to Railway `talented-wisdom` (provider environment `production`, logical Development/Test), Supabase `ogjorcenpvkrknjvarve`, LEGACY v20. The one-shot migration, data-preservation and scoped RLS/ACL/integrity checks passed. API runs normal/verify; direct and Web-proxied readiness returned 200, unauthenticated Task reads 401. API deployment `2a4e1949-5e58-4561-b0df-1cbeec1a77b8` and Web `3d97c7f7-b8da-40b2-a008-fc2d260a7fd3` were online with one running replica each; temporary migration Pre-Deploy command/timeout were absent, no pending work or errors observed. Old v19 writers were zero at the migration gate. Do not rerun migration. The [canonical v20 handoff](DEVTEST-V19-RELEASE.md#deployed-v20-state-and-development-handoff--2026-10-20) records exact evidence and limits; this documentation closeout performs no new hosted checks.

API/Web autodeploy remain disabled. Both public services retain enabled Edge Rules: priority 10 allows operator IPv4 `95.76.72.144` (verified at activation), priority 20 blocks all other public sources/all paths, including IPv6. General access remains closed; private networking is separate. Process overrides `WEB_PUSH_DELIVERY_ENABLED=false ATTACHMENTS_ENABLED=false` keep Push delivery and attachment API/processing/cleanup disabled. No reopening or enablement is authorized.

Product Owner defers authenticated manual acceptance to continue separately scoped development. Slice 3 manual request/response/manager read and deduplication; Slice 4 participant Inbox, persistence/read state and Task navigation; Slice 5 ANALYZED, required-message clarification/reply, subsequent analysis and multiple ordered rounds; backend wrong-actor/revoked-access/changed-cycle denial and retry/concurrency tests are **NOT EXECUTED / BLOCKED, not PASS** on the hosted release. Existing operator-session refresh passed smoke checking but is not the designated manager/executor acceptance flow. Earlier v19 reassignment/PWA evidence remains historical; BLOCK/fulfillment/revoked-access acceptance is still incomplete. No exhaustive mobile/PWA or worker acceptance is claimed.

Post-activation scoped integrity checks retained 37 Tasks, 47 Requests, three assignment cycles, zero justification requests/review events, zero orphan review references and duplicate ordinals; Push delivery records remained 388. These checks do not validate workflows with no test records. Product Owner accepts disposable Development/Test data and waives full v18/Vault recovery only; no reset/deletion or current full-state backup is certified. Client Production and Commercial remain unchanged. Cross-instance isolation is Product Owner-supplied evidence, not inferred from provider names.

### Report & Track MVP development boundary

Implemented and deployed: existing lifecycle/BLOCK/fulfillment and transactional authorization; v19 assignment/deadline persistence and durable reassignment/reconciliation; cross-tab/PWA recovery and release controls; Slice 3 explicitly manual unacknowledged-cycle justification request/response/read; Slice 4 targeted persistent in-app Inbox; Slice 5 ANALYZED and append-only clarification history on additive v20. Deployment is not functional acceptance.

Remaining: authenticated hosted acceptance above; separately scoped overdue orchestration, Push integration, controlled historical batches, one alternative-manager escalation stage and workload visibility limited to authorized Task reads. No automatic BLOCK, permission widening, lifecycle redesign, sanctions or disciplinary scoring. No automatic threshold or historical job is introduced by these slices. Future functional work needs a separate scope; do not silently include the ACKNOWLEDGE/START atomicity issue.

## Checkpoint identity

The dated candidate subsections below retain their original local test/permission boundaries. Their statements such as “no hosted migration” or “release BLOCKED” describe those checkpoints, not the deployed v20 state above.

### Slice 2B.2B Web/PWA safety — local candidate, 2026-10-18

Source `codex/slice-2b2a-api-release-safety` at `479c202bb564901f0c4103d78215b91636db5d1d` was clean; isolated implementation branch is `codex/slice-2b2b-web-pwa-release-safety`. Source/instance refs remain unchanged. The implementation task authorized no commit, integration or hosted action. The Product Owner subsequently authorized final review and one local commit only; consult Git for its exact identity. Integration and hosted operations remain separately gated.

The approved minimal API extension adds fixed public readiness protocol identifiers with no-store responses, preserving actual DB/schema readiness. Web gates new reassignment on fresh compatibility and never falls back to the old route. Strict IndexedDB transactions coordinate reservations and immutable operation identity across tabs in the same origin/profile, with account/API context partitioning, conflict-preserving legacy import and failure-closed storage handling. UNKNOWN survives navigation/remount/refresh; only reauthorized terminal outcomes plus canonical current Task reads release that exact reservation. No automatic abandonment/replay occurs. PWA updates request activation without forced reload; unresolved identities/storage failure defer update. Caddy revalidation preserves immutable hashed assets. See [architecture](ARCHITECTURE.md#local-slice-2b2b-webpwa-release-safety--2026-10-18) for retention, privacy and old-client limitations.

Final local validation: API 1,275 PASS and Web 1,170 PASS, zero failed/skipped. API/Web typecheck and build PASS. Retained JSON evidence outside the repository: `C:/Users/barte/AppData/Local/Temp/bh-web-pwa-api-final.json` and `C:/Users/barte/AppData/Local/Temp/bh-web-pwa-web-final.json`. Web includes 16 real Chrome 155.0.8059.80 scenarios using native IndexedDB transactions (including without BroadcastChannel), concurrent live forms, UNKNOWN across tabs/refresh/navigation, semantic import conflicts, quota/unsupported-storage failures, account switch/revocation, old readiness/404/405, canonical COMPLETED/ABORTED refresh, delayed A/B, privacy/terminal retention and crashed activation-lease recovery. A real built service worker waits while UNKNOWN exists and activation does not reload tabs. Resume is a synthetic pageshow lifecycle event in real Chrome, not an actual installed-mobile/OS suspension certification. Mounted UI fixtures deliberately use a single-tab adapter; they are not the concurrency evidence. Browser HTTP is synthetic; actual PostgreSQL idempotency/concurrency/zero-duplicate effects are verified separately by the API regression suites.

API isolation: task-owned local PostgreSQL 17.11 image `sha256:18cfe3ef5e6815560c98237d6216d1e5119702fb0f3894c8785dd58b8bbe5d73`, loopback-only `127.0.0.1:64220`, tmpfs, and `bh103.disposable_cluster=on`; live database/Storage/Push credentials were scrubbed and the safe harness generated/dropped isolated databases. After success, all generated databases were absent and the label-verified owned container was removed. Caddy validation and actual HTTP headers PASS in an existing local Caddy-based image with network disabled, read-only candidate files and a synthetic upstream: shell route, worker and manifest revalidate; hashed asset is immutable. That owned test container was removed too. No hosted service was started/stopped or accessed. Secret-pattern, whitespace and full scope review PASS; no schema/contracts/business-API/configuration-variable changes. Existing Vite configuration/chunk warnings and jsdom navigation limitations are not hosted acceptance evidence.

Hosted release remains BLOCKED by old-writer/restart controls, old-client exclusion/acceptance, fresh v18 recovery evidence, Storage scope and immutable v19 recovery artifacts. A real installed mobile PWA/provider-network acceptance is separate from a synthetic local browser lifecycle rehearsal. No hosted backup/restore, database mutation, notification, configuration change or Client Production/Commercial operation is claimed.

### Slice 2B.2A API release safety — local candidate, 2026-10-18

Implementation branch `codex/slice-2b2a-api-release-safety`, based on approved `d743d138e0f7aadc95ca78d017847430477928d9` (parent `968a563f5ba5a0f3dbb2a26c431b989797500487`). Source branch and Development/Test/Client Production/Commercial refs are preserved. The Product Owner subsequently authorized final review and one local commit only; consult Git for its exact identity. This is local API work, not a hosted deployment or Web/PWA change.

Maintenance boot serves only non-cacheable liveness/503 responses without AppModule, DB, initialization or delivery workers. Normal mode defaults to current-schema verification; explicit `API_SCHEMA_POLICY=apply` retains migration behavior only when chosen. A default new-binary start on v18 is intentionally refused, with no migration: a separately authorized rollout choice is required. No hosted settings were changed. Readiness queries the actual database and validates schema/provenance; public output is generic. Optional connection tags contain only non-secret release identity.

Process-local drain closes admission and scheduling/claim boundaries before awaiting accepted requests, PostgreSQL operations and worker cycles. Client disconnect does not complete a handler; timeouts and unresolved database/external outcomes fail the gate. Database resources close only after COMPLETE. Unknown Push outcome preserves records/leases without local retry and requires investigation; other replicas/restarts remain outside this process-local guarantee. Suspended/multiple-tab/PWA work is not part of this slice.

Local validation: 1,274 API tests PASS, zero failed/skipped (JSON report outside the repository: `%TEMP%/bh-release-api-final.json`); API typecheck and build PASS. The run includes release boot/drain, database initialization/v18/v19/CLEAN, Task authorization/BLOCK/fulfillment/reassignment/reconciliation, Push and attachment regressions. Actual built maintenance startup refused AppModule/pg imports despite enabled worker/database settings. Built normal startup refused v18 without migration and verified v19; its real shutdown coordinator was exercised by a synthetic SIGTERM event (not provider OS/grace-period certification), with tagged PostgreSQL connections gone after COMPLETE. The disconnected-handler test committed its synthetic row after disconnect and refused new admission during drain. No Web/PWA tests or hosted smoke tests are claimed.

Isolation evidence: task-owned Docker Desktop local PostgreSQL 17.11, loopback-only `127.0.0.1:50153`, tmpfs data, image `sha256:18cfe3ef5e6815560c98237d6216d1e5119702fb0f3894c8785dd58b8bbe5d73`, and `bh103.disposable_cluster=on`; PostgresTestHarness generated/dropped isolated databases. Test environment scrubbed live database/storage/Push credentials, child startup used an isolated cwd/environment, and external adapters were synthetic. All generated databases were absent at final cleanup and the label-verified owned container was removed. No live resource was used. Full diff/scope/whitespace and secret review completed; no schema, migration, configuration-file, contract or Web changes.

Hosted release remains BLOCKED by old-writer exclusion/restart controls, in-flight legacy outcomes, current backup/provider-compatible restore/object scope, exact immutable recovery artifacts and browser/PWA acceptance. Full manual MVP acceptance remains DEFERRED. No push, hosted migration, backup/restore, service stop or real notification was performed. The later local commit authorization does not authorize integration or hosted operations.

### Slice 2B.1 local mixed-version reassignment guard — 2026-10-17

Local-only corrections on `codex/slice-2a-assignment-persistence`, based on committed Slice 2A `968a563f5ba5a0f3dbb2a26c431b989797500487` (parent `31607dff90a060b0f830e8830bc2c002a480f8fe`). The implementation/validation checkpoint involved no integration, commit, push or hosted operation. The Product Owner subsequently authorized one local guard commit only; consult Git for its exact identity. The deployment-tracked branch is unchanged.

New Web exclusively calls `POST /api/v1/requests/tasks/:taskId/reassign-v19`, absent from old API. The controller requires the operation UUID and uses existing secure business logic. There is no fallback; 404/405 guidance preserves UNKNOWN and immutable identity across recovery/remount, including hidden forms. Legacy Web without UUID still receives 409 from the new persistent API without writes. Real historical Nest HTTP/v18 persistence tests prove old baseline success and new-route 404 with unchanged Task, Request, audit/outbox and notification data. New-route tests cover UUID validation, duplicates, reconciliation and current canonical authorization. No schema or notification workflow change is introduced.

Final local validation: API **44 files / 1250 PASS / zero failures/skips**; mounted Web **2 files / 176 PASS / zero failures/skips**; API/Web typecheck and build PASS. The final assignment/HTTP test file was rerun separately after its CommonJS-loader correction: **39 PASS / zero failures/skips**. Earlier test-fixture/typecheck failures were corrected and are not PASS evidence. Existing Vite config-loader, bundle-size and PWA deprecation warnings remain. Reports outside Git: `C:\Users\barte\AppData\Local\Temp\bh-slice2b1-api-final.json`, `bh-slice2b1-api-focused-final.json` and `bh-slice2b1-web-final.json` in the same directory; these are temporary local reports, not immutable release artifacts.

Isolation: verified local Docker Desktop pipe, pinned PostgreSQL 17.11 image `sha256:18cfe3ef5e6815560c98237d6216d1e5119702fb0f3894c8785dd58b8bbe5d73`, loopback-only dynamic port, tmpfs and owned `barrels.slice2b1` label, with `bh103.disposable_cluster=on`. Database/provider/credential environment variables were scrubbed; harness roots used the owned cluster only. Both historical v18 and current v19 initializers ran only on generated disposable child databases. HTTP listeners bound loopback; token verification used synthetic principals while actual guards/routes and business authorization ran. Push/attachment delivery stayed disabled. No hosted restore/startup or real notifications were tested.

Pre-commit review PASS: exactly 11 modified allowed files (three production, two tests, six documents), initially no new or staged files, no service/repository/contracts/schema/configuration changes, whitespace and secret-pattern checks clear. The reviewed parent is the approved Slice 2A commit; local Development/Test remains `31607dff90a060b0f830e8830bc2c002a480f8fe`. All generated child databases were absent before the exact label/name-verified owned container was stopped and removed. Local commit review PASS; READY FOR HOSTED RELEASE: NO. The later local commit does not authorize integration, push, deployment or hosted migration.

Hosted release/migration remains BLOCKED: optional PWA updates, old cached bundles, already-running old API writers, in-flight old operations, exact target isolation, fresh v18 backup/provider-compatible restore, Object Storage recovery scope and immutable final guarded v19 recovery artifacts still require separately authorized verification. Full manual MVP acceptance remains DEFERRED. Last verified deployed Development/Test remains the Slice 1 API and existing Web recorded below; Client Production and Commercial are unchanged.

### Slice 2A local persistence candidate — 2026-10-17

Local implementation branch: codex/slice-2a-assignment-persistence; reviewed base 31607dff90a060b0f830e8830bc2c002a480f8fe, parent c967a34ccf9f3d6b51b0c36ab9bd5bf98cf9c2e4. All legitimate prior Slice 2A changes are preserved. The reconciliation extension adds the explicitly authorized controller change: 36 candidate files: 30 modified and six new, with an initially empty index. The eight additional API regression files are now explicitly approved. At that validation checkpoint no commit, push, deployment or hosted database access/migration had occurred. The Product Owner subsequently authorized one local implementation commit only; consult Git for its identity. The deployed-service table below remains historical verified evidence, not a new live observation.

The correction implements durable COMPLETED/ABORTED operation receipts, database uniqueness and a shared Task/user/authority/operation lock order. Reconciliation first fences a delayed execution; execution first produces COMPLETED. Unknown transport results remain UNKNOWN. New Web recovery remains visible outside the reassignment form, preserves the original UUID/payload, protects storage/busy state from late callbacks across navigation and token refresh, reauthorizes stored terminal hints, and ignores historical Task response snapshots. A successful authorized canonical read is required before releasing the identity for a new intent. Reconciliation changes only the operation record; no new Task, Request, cycle, audit/outbox, justification, Inbox or Push effects are generated by it. Existing BLOCK/fulfillment and deadline/cycle behavior are preserved; ACKNOWLEDGE/START atomicity remains a separate existing issue. No justification workflow, historical generator, escalation or Slice 2B work was added.

Final API gate: **44 files / 1248 PASS / zero failures / zero skips**. It includes deterministic real PostgreSQL lock races in both winning orders, concurrent duplicate reconciliation, lost original/reconciliation HTTP response, ownership/payload conflict, inactive/revoked authority, rollback, ABORTED after persistence restart, terminal-shape constraints and earlier-v19-schema rejection, plus BLOCK/fulfillment/lifecycle/read/scope/Push and LEGACY/CLEAN regressions. Final mounted Web gate: **2 files / 171 PASS / zero failures / zero skips**, including the delayed A/B response trace, permanent rejection then explicit safe abort, UNKNOWN across remount/navigation, hidden BLOCKED/RESOLVED/ADMIN_CLOSED form, historical replay with fresh canonical state, stale canonical reads, generic denied recovery, untrusted terminal hints and token-context retry ordering. API/Web typecheck and build PASS; existing Vite bundle-size/config-loader and PWA deprecation warnings remain. These are local technical checks, not manual Product Owner acceptance. Earlier diagnostic failures/skips are not PASS evidence.

Isolation: verified local npipe:////./pipe/dockerDesktopLinuxEngine, pinned PostgreSQL 17.11 image sha256:18cfe3ef5e6815560c98237d6216d1e5119702fb0f3894c8785dd58b8bbe5d73, loopback-only dynamically bound port, tmpfs, owned label barrels.slice2a.reconciliation and bh103.disposable_cluster=on. Harness URLs explicitly target the disposable local cluster; inherited database/provider/credential variables are removed and Push is disabled. No live credentials/data are used. Retained temporary JSON reports outside Git: C:\Users\barte\AppData\Local\Temp\bh-slice2a-reconcile-api-final.json and bh-slice2a-reconcile-web-final.json in the same directory. Reports are not immutable release artifacts.

Final synthetic recovery PASS: all 22 public tables/counts/fingerprints and constraints/security/sequences matched, zero checked orphans; restored 11 Tasks, 10 cycles, one request and two operation results (COMPLETED/ABORTED). The actual built v19 API started on the restored clone, persistent PostgreSQL health passed, Push/attachment workers stayed disabled and the entire snapshot remained unchanged. Existing synthetic audit/outbox counts were 2/2; manager notifications/Push deliveries stayed zero. Temporary archive: 100775 bytes, SHA-256 84c51867d43f4085f31b04e41105689c9ded6c19ad390146dfe82579ed2b6c51; helper-owned resources were cleaned. No current real Development/Test backup or hosted-provider recovery is claimed.

**Hosted release/migration: BLOCKED.** The actual historical request-schema probe confirms old API accepts but strips operationId. Old Web ordinary reassignment is rejected by new API without writes, so refresh/cache mitigation remains required. Old already-running API writers are not fenced by a startup schema check. A coordinated maintenance window is only a candidate until separately approved and tested against target-specific writer quiescence, cache/forced-refresh and in-flight operation handling. No capability protocol was added. Fresh v18 backup/isolated restore, object recovery scope and an exact approved immutable final-v19 recovery artifact remain missing release prerequisites; old Slice 1 binary rejects v19. Full manual functional acceptance remains DEFERRED until the complete MVP. Client Production and Commercial remain unchanged.

Final review: allowed-file inventory (36), whitespace, historical v18 SQL/security/verifier preservation, unchanged Slice 1 BLOCK method and secret-pattern review PASS. Before staging, the six new files were untracked and the other 30 files were unstaged; branch and base HEAD matched the authorization; remote Development/Test was rechecked at c967a34ccf9f3d6b51b0c36ab9bd5bf98cf9c2e4. All harness child databases were absent before the exact owned reconciliation container was removed; restore-helper resources were separately cleaned. READY FOR DEVELOPMENT/TEST INTEGRATION REVIEW: YES after the authorized local commit; READY FOR HOSTED MIGRATION: NO.

Exact changed-file inventory (repository root `C:\Dev\barrels-hub`; six new files marked NEW):

```text
apps/api/src/attachments/attachments-v9.postgres.spec.ts
apps/api/src/database/database-clean-start.spec.ts
apps/api/src/database/database-initialization.spec.ts
apps/api/src/database/database-initialization.ts
apps/api/src/database/database-v18.spec.ts
apps/api/src/database/database-v19.spec.ts (NEW)
apps/api/src/database/database.service.ts
apps/api/src/database/schema-v18.ts
apps/api/src/database/schema-v19.ts (NEW)
apps/api/src/work-requests/linked-approvals-decision.postgres.spec.ts
apps/api/src/work-requests/task-assignment-cycles.repository.ts (NEW)
apps/api/src/work-requests/task-justification-requests.repository.ts (NEW)
apps/api/src/work-requests/work-requests.assignment-cycles.postgres.spec.ts (NEW)
apps/api/src/work-requests/work-requests.block-authorization.postgres.spec.ts
apps/api/src/work-requests/work-requests.controller.ts
apps/api/src/work-requests/work-requests.justification-requests.postgres.spec.ts (NEW)
apps/api/src/work-requests/work-requests.management-scopes.postgres.spec.ts
apps/api/src/work-requests/work-requests.reassignment-eligibility.postgres.spec.ts
apps/api/src/work-requests/work-requests.repository.ts
apps/api/src/work-requests/work-requests.responsible-division.postgres.spec.ts
apps/api/src/work-requests/work-requests.resume-plan.postgres.spec.ts
apps/api/src/work-requests/work-requests.service.spec.ts
apps/api/src/work-requests/work-requests.service.ts
apps/api/src/work-requests/work-requests.task-management.postgres.spec.ts
apps/web/src/TasksPage.mounted.spec.tsx
apps/web/src/TasksPage.responsible-division.mounted.spec.tsx
apps/web/src/TasksPage.tsx
apps/web/src/api.ts
packages/contracts/src/index.ts
scripts/disposable-restore-drill.cjs
docs/ARCHITECTURE.md
docs/BACKUP-RESTORE.md
docs/INSTANCE-REGISTRY.md
docs/PERMISSIONS.md
docs/PROJECT-CURRENT-STATE.md
docs/RELEASE-ROLLBACK.md
```

Recovery remains a future hosted gate: historical pre-v18 database-only backup is not a current full-state checkpoint. Require fresh v18 backup/provider-compatible isolated restore, object recovery scope and exact approved immutable v19-compatible recovery artifact before any hosted migration/push. The previous Slice 1 binary rejects v19 and cannot serve as rollback. See [recovery](BACKUP-RESTORE.md#slice-2a-v19-recovery-gate--local-evidence) and [release boundary](RELEASE-ROLLBACK.md#slice-2a-v19-local-candidate-and-future-release-gate). Full manual functional acceptance remains DEFERRED until complete MVP implementation. Client Production and Commercial are unchanged.

| Item | State |
|---|---|
| Normal Windows repository | `C:\Dev\barrels-hub` |
| Current local development branch / hosted source branch | `codex/slice-5-justification-review` / `codex/devtest-v20-release`; shared `feature/task-deadline` was not merged by this release |
| Stable checkpoint at the **beginning** of Slice 3 | `b8f26d564b61ac2a1d0dae150ec8afc49cb0a1c4` |
| Historical Slice 3 branch | `codex/mvp-stabilization-backup-docs` |
| Slice 3 historical checkpoint | `8c7bd327ca9e4148142325e1cc46c2c7af8cb7a8` — completed, reviewed, committed and promoted |
| Slice 4 historical checkpoint | `08493c4518f819e7cc790a67f67b0aa2f6530c52` — completed, reviewed, committed and promoted |
| Final technical gate candidate / historical gated SHA | `36119baf2c0777bcdad96d84a027e4ce3046f30c` — complete local gate executed on this exact candidate |
| Current phase | v20 deployed, partial acceptance; manual testing paused; functional development handoff, no general reopening |
| Application schema | Development/Test LEGACY v20; original 1–19 history/provenance retained, one v20 entry |
| Verified Development/Test source release | `eec13557b18b2f0b055099a633d81e29453c4cf9` |
| Verified deployed Web / API | Both approved source SHA; Web deployment `3d97c7f7-b8da-40b2-a008-fc2d260a7fd3`, normal API `2a4e1949-5e58-4561-b0df-1cbeec1a77b8`; verify-only schema startup |

Dated checkpoint SHAs above are historical; the explicitly labeled current release fields record the 2026-10-20 handoff, not an evergreen “latest SHA” claim. Authoritative current repository state comes from Git: `git rev-parse HEAD`, `git status --short` and the relevant local/tracking release/development refs. `origin/feature/task-deadline` is not automatically the hosted release source. Verify deployment source SHAs separately. Record each resulting promotion SHA in its release record; this document does not predict its own future commit SHA.

## What is implemented

React/PWA Web, modular NestJS API, shared Zod/TypeScript contracts; persistent users and JWT authentication; optional renewable sessions; Admin Users, Locations, Divisions, mappings, memberships and Management Scopes; scoped Task visibility and writes; scoped independent Work Requests; linked approvals, decisions, supersession and fulfillment completion gates; image attachments; generic Web Push with PostgreSQL outbox; Task and Request preview/XLSX reporting; audit and idempotency/concurrency protection. Development/Test now has accepted Slice B manager clarification of a currently BLOCKED Task with durable v18 event/history, atomic Task/Request/audit/outbox persistence and affected-executor push. The historical v18/Slice B release recorded above predates Slice C behavior; it is not the latest deployment claim.

Slice C1/C2 are implemented, deployed and manually accepted on Development/Test. Correction keeps the same Task with durable `RESOLUTION_CORRECTION` history and unchanged review authority. Shared Inbox/Task detail review supports close, correction and authorized follow-up. BLOCKED continuation preserves a future deadline; an expired deadline requires explicit future replacement, never automatic extension. Independent Problem Report follow-up atomically accepts the predecessor, creates one linked child and moves canonical Request `assignedTaskId`; the Request stays operational. Executive Location access or active exact Division Manager scope is required; Location/Department Managers gain no follow-up permission. Capability reads expose minimal options without broadening Request read access. Correction stays on one Task report row, follow-up adds a Task row, Request remains one row, columns/order unchanged. Memory follow-up mutation remains unsupported (503); PostgreSQL/PGlite transactions are supported. See [implemented behavior](TASK-FOLLOWUP-PERSISTENCE-V18.md) and [accepted release](INSTANCE-REGISTRY.md#developmenttest-slice-c-close-out).

Membership is assignment eligibility, not management authority. Roles, current user location access and active Management Scopes have distinct purposes. See [permissions](PERMISSIONS.md), not the original role matrix, for current behavior. API authorization is not replaced by hidden Web controls.

Completed stabilization includes Task lifecycle and assignment/responsible divisions, Task and Work Request authorization, Inbox/push security, Admin User mutation + audit transaction safety, Docker context hardening, Slice 2 deterministic PostgreSQL test isolation, Slice 3 operational documentation/synthetic restore proof, Slice 4 targeted AppShell UX stabilization, and the Slice 5 final technical gate. Technical completion does not imply Product Owner acceptance or completed real backups.

## Environments and known deployment evidence

- Local: PGlite by default; PostgreSQL for disposable technical proof. Memory mode is nonpersistent and not a production substitute.
- Development/Test: Railway `talented-wisdom`, environment **named `production`**, services `@barrels/api` and `@barrels/web`. This label is **not Client Production**.
- Client Production: separate, protected `https://hub.foodstation.ro`; DO NOT TOUCH without separate explicit Client Production authorization. Slice 5 does not authorize a release there.

User-supplied verified evidence at the Slice 3 base: API deployment SUCCESS, build/startup PASS, PostgreSQL connected, schema v16 ready. Web SKIPPED for that SHA because no relevant Web runtime source changed. This work does not independently revalidate deployment or live variables. See [environment registry](ENVIRONMENTS.md).

### Development/Test BLOCK authorization release — 2026-10-17

The approved security commit was pushed normally to `feature/task-deadline`; remote SHA and direct parent were verified, with no unrelated commit. Railway project `talented-wisdom`, provider environment `production`, auto-deployed API `0ef3e9eb-4b29-4e20-8d96-58e3368d971b` successfully at `c967a34ccf9f3d6b51b0c36ab9bd5bf98cf9c2e4`. Web skipped this commit and retained its healthy Slice C deployment. Post-deployment health returned HTTP 200 / persistent PostgreSQL; startup confirmed v18 and successful Nest start. Web root/current JS and login rendering passed; unauthenticated session/Task reads returned 401. No runtime warnings/errors were observed in the reviewed startup log window. See the [release evidence and acceptance boundary](INSTANCE-REGISTRY.md#developmenttest-block-authorization-security-release--2026-10-17).

Subsequent Product Owner-supplied manual evidence confirms authenticated login and the Task list were verified and the BLOCK UI action is visible. These observations are supplied acceptance evidence, not additional Codex browser tests. Full manual functional acceptance is DEFERRED until the complete MVP is implemented; session persistence/renewal, Task detail, authorized and revoked-access BLOCK execution, fulfillment and Inbox/Web Push end-to-end behavior are not certified by the limited checks. Retained local evidence is 37 API suites / 1104 tests, no skips, including disposable real PostgreSQL concurrency/rollback tests, plus API typecheck/build PASS. No migration, variable change or operational notification test was performed during this release workflow. Client Production and Commercial remained unchanged. This documentation closeout does not claim full functional acceptance or a new backup checkpoint.

### Historical Development/Test Slice C close-out — 2026-10-03

Product Owner manual acceptance is **C1 PASS / C2 PASS** for correction, shared review actions, BLOCKED clarification/deadline UX, linked follow-up, refresh/no duplicates, operational Request, Task/Request reporting and role visibility/authorization. Both deployed services are `00a2621e17685834ab10763fd79abf13d43159b6`; schema remains v18, with no new migration or manual DB mutation. Promotion verified API PostgreSQL/persistent health, Web root/current JS HTTP 200 and no important startup/runtime errors. This documentation commit advances shared source only; manual acceptance is supplied by the Product Owner, not inferred from deployment SUCCESS. Project Sources refresh remains pending.

### Historical Development/Test v18 and Slice B close-out — 2026-10-03

Product Owner manual acceptance is **PASS** for Slice B, past-deadline UX and representative TaskDeadlinePicker flows. Web/API legitimately have different deployed SHAs because the later deadline-feedback commits were Web-only and API was correctly skipped. See the [canonical release evidence](INSTANCE-REGISTRY.md#developmenttest-v18-and-slice-b-close-out), including accepted read-only v18 migration/object/RLS verification. The current docs task does not rerun suites or connect to the live database.

The accepted [pre-v18 database-only recovery checkpoint](BACKUP-RESTORE.md#developmenttest-pre-v18-database-only-checkpoint) restores v17 and excludes Object Storage binaries. It does not preserve post-checkpoint v18 actions or establish complete application/attachment recovery. Previous dated checkpoints remain intact. Client Production and Commercial are not accessed or verified by this close-out.

### Historical Development/Test source and recovery checkpoint — 2026-09-17

The following preferred-checkpoint and deployed-SHA statements describe that historical date only.

Development/Test branch: `feature/task-deadline`. Verified application/recovery source baseline for this checkpoint: `a85c01f43653937e96d91dbc46bed63cbe2ae9fe`, schema v17. Deployed API: `a85c01f43653937e96d91dbc46bed63cbe2ae9fe`. Deployed Web: `bc9b126a1c20cff522aff1a37d2918fe67fd17a7`. Later docs-only commits may advance branch HEAD without changing this baseline or either deployed service SHA.

The preferred checkpoint at that date was `C:\Backups\BarrelHub\Development-Test\devtest-20260917-110700`, **VERIFIED DEVELOPMENT CHECKPOINT — DB RESTORE-TESTED / OBJECT STORAGE INTENTIONALLY EXCLUDED**. Tracked source archive, Git bundle, DB dump, v17 migration ledger, isolated DB restore, application-aware verification, `schema_initialization` v17 verification, checksum coverage/sidecar, ACL security and secret scan all passed; prior backups remain preserved. Migration 17 adds `schema_initialization` provenance metadata with immutability and PostgreSQL security controls.

Development/Test contains 17 attachment metadata rows and 17 observed Storage objects. Their binaries were intentionally excluded as disposable test data with Product Owner acceptance. This checkpoint restores the documented source and database scope, but does not restore those 17 attachment binaries and must not be described as full Object Storage recovery.

Local encrypted archive `development-test-recovery-20260917-110700.7z` uses 7zAES and passed its local 7-Zip test with **Everything is Ok**. Google Drive encrypted-copy synchronization was confirmed by the Product Owner; off-site byte-level/hash identity was not independently reverified.

### Historical accepted final Railway verification — Slice 5

After the local Slice 5 gate, ChatGPT independently verified Railway Development/Test; the final PASS below is accepted evidence supplied for this close-out, not a new infrastructure check performed during this documentation edit.

- Target: `talented-wisdom` / internally named `production` / `@barrels/api` and `@barrels/web`. This is Development/Test, **NOT Client Production**.
- Final gated candidate `36119baf2c0777bcdad96d84a027e4ce3046f30c` differs from the Slice 4 runtime parent only in `docs/PROJECT-CURRENT-STATE.md`. Candidate Web **SKIPPED — correct**; candidate API **SKIPPED — correct**.
- Approved Web runtime `08493c4518f819e7cc790a67f67b0aa2f6530c52`: deployment **SUCCESS**, build **PASS**, Railway healthcheck `/` **PASS**.
- Current API runtime at verification: **SUCCESS**. Startup evidence: **PostgreSQL connected; schema v16 ready; Nest application successfully started**.
- Material Railway startup/runtime findings: **NONE**. No candidate redeployment was required merely to match the documentation-only SHA. No Railway access or modification is part of this close-out.

## Technical validation baseline

Slice 2: two full API runs on distinct fresh disposable PostgreSQL resources, each **2122 passed / 0 failed / 2 unchanged external HEIC fixture skips**. API typecheck/build and diff check passed. These are accepted prior results, not suites rerun for documentation.

Slice 4 historical accepted evidence: polling focused **23/23 PASS**, existing AppShell mounted **7/7 PASS**, full Web **766 PASS / 0 FAIL**, Web typecheck PASS and Web build PASS. These and the Slice 2 results are earlier-slice evidence, NOT Slice 5 execution results.

The first Slice 5 attempt stopped at the documentation precheck; that historical blockage was resolved before the accepted final gate below. Reproduction commands and required database setup: [MVP test gate](MVP-TEST-GATE.md). Product Owner browser/device testing remains a separate acceptance step.

### Accepted final Slice 5 local technical gate

**FINAL TECHNICAL GATE CANDIDATE / HISTORICAL GATED SHA:** `36119baf2c0777bcdad96d84a027e4ce3046f30c`. These are results from the complete gate on that exact candidate, not inherited Slice 2/Slice 4 results and not tests rerun for this close-out. The future documentation commit will naturally have a newer SHA; Git remains authoritative for current HEAD.

| Gate | Accepted result |
|---|---|
| Full API Run 1 | 91 files; 2122 passed; 0 failed; 2 skipped |
| Full API Run 2 | 91 files; 2122 passed; 0 failed; 2 skipped |
| PostgreSQL isolation / repeatability | Fresh distinct disposable resources for each run; same two pre-existing external-fixture HEIC skips; deterministic PASS; cleanup PASS |
| Full Web | 55 files; 766 passed; 0 failed; 0 skipped |
| Contracts | Typecheck/build PASS |
| API | Typecheck PASS; build PASS |
| Web | Typecheck PASS; build PASS |
| Focused API security/reporting gate | 59 files; 1630 passed; 0 failed; 0 skipped |

**Final security gate — all PASS:** authentication/session; scoped Task visibility; Task management writes / Management Scope enforcement; independent Work Request authorization; linked approvals; approval supersession; fulfillment/completion gate; attachment/download BOLA; push revalidation; Executive reporting authorization; Admin User real PostgreSQL atomic rollback.

**Final reporting gate — all PASS:** Task reporting; Request reporting; filters; timezone/DST; 10,000 accepted / 10,001 rejected; XLSX; formula-injection protection for dangerous leading `=`, `+`, `-`, `@`. Focused reporting evidence: **138 tests in 9 API files**, included in the focused API gate above.

**Final AppShell gate — all PASS:** single-flight; polling storm prevention; cross-context isolation; stale success; stale 401/403; semantic role/location context; recovery; unmount/StrictMode; Escape/focus. **30 focused AppShell tests PASS**.

**Final Docker / secret gate:** local Docker confirmed; API image PASS; Web image PASS; `.dockerignore` PASS; sensitive build-context findings **NONE**; focused secret scan **NO SECRETS FOUND**. `VITE_AUTH_RENEWABLE_SESSIONS_MODE` is verified/documented public build configuration, not secret material: **NON-BLOCKING HEURISTIC WARNING**. No live variable values are recorded here.

The isolated gate checkout had no source changes; disposable containers, gate images and worktree were cleaned after evidence collection. No live Development/Test database or Client Production access was part of the local gate.

## Historical stabilization and recovery status — Slice 5

- Slice 3: COMPLETE. Operational documentation and **synthetic disposable** database restore drill PASS: PostgreSQL 17.11, schema v16 → v16, real pg_dump / pg_restore, all 17 table counts/fingerprints matched, relationships/orphans, sequences, RLS/ACL and audit/outbox PASS; cleanup PASS. **SYNTHETIC RESTORE PROOF != REAL DEVELOPMENT/TEST BACKUP.** See [backup/restore and drill evidence](BACKUP-RESTORE.md).
- Slice 4: COMPLETE. AppShell badge polling stabilized with per-endpoint and cross-context single-flight, no polling-only serialized request storm, stale success/error isolation, semantic role/location context normalization, transient-error state preservation, recovery, and StrictMode/unmount safety. Focused Escape/focus improvement completed; bottom navigation investigated, with no demonstrated code change required.
- Slice 5: **COMPLETE — MVP TECHNICAL GATE PASS**. Complete local gate and subsequent independent ChatGPT Railway verification PASS; final technical evidence is recorded above against the historical gated SHA.
- Historical 2026-09-09 technical-gate status: real Development/Test DB backup **NOT EXECUTED**; real Development/Test object/attachment backup **NOT EXECUTED**; Product Owner manual sign-off **PENDING**. The later 2026-09-17 checkpoint superseded only that Development/Test DB recovery evidence; Client Production backup was **NOT EXECUTED / DO NOT ACCESS** at the technical gate. The 2026-10-03 close-out does not reverify Client Production.
- Backup frequency, retention, RPO/RTO and object-backup automation remain explicit operational decisions, not completed capabilities.

## Historical final technical verdict and classification — Slice 5

**MVP TECHNICAL GATE PASS — DEVELOPMENT/TEST READY AS MVP STABLE CANDIDATE**

- **TECHNICALLY DONE: YES.**
- **Historical operational-sign-off status: PENDING.** At the 2026-09-09 technical gate, real Development/Test DB backup and attachment/object backup were not executed and Product Owner manual validation was pending. The later 2026-09-17 checkpoint establishes DB restore-tested evidence only; its intentional Object Storage exclusion remains in force.
- **Client Production (`https://hub.foodstation.ro`): NOT TOUCHED. No release performed.** Development/Test MVP technical completion does **not** authorize a Client Production release.

Demonstrated non-blocking **POST-MVP** technical debt: main Web bundle code splitting; Vite future config-loader compatibility warning; PWA `inlineDynamicImports` deprecation. Caddyfile formatting cleanup is not added as a finding because it was not observed in the final local gate. No security or data-correctness defect is deferred under this classification.

## Historical Product Owner manual checklist — Slice 5

**MANUAL PRODUCT OWNER SIGN-OFF — PENDING.** Prepare/execute separately with appropriate authorization; none of these checks is marked complete by the technical gate:

- Login/logout; Inbox and badge updates; report a problem/request; assignment.
- Task lifecycle; blockage; resume/reassign; linked approvals; completion/photos.
- Task reports; Request reports; XLSX exports.
- Admin Users; Locations; Divisions; memberships; Management Scopes.
- Mobile final actions; bottom navigation; keyboard; zoom; safe-area behavior.

## Safe continuation

1. Read this page, [architecture](ARCHITECTURE.md) and the relevant runbook.
2. Confirm logical environment, approved base SHA, clean working tree, branch and origin. Stop on unexpected state.
3. Follow the [canonical working protocol](../AGENTS.md#efficient-working-protocol--2026-10-03) and [release/rollback](RELEASE-ROLLBACK.md). The sent prompt authorizes only its listed operations; new live writes, credentials/configuration, deployments or Client Production/Commercial access require a new explicit prompt.
4. Never use a restored snapshot with delivery workers or live object credentials enabled until isolation and access have been reviewed.
5. Preserve evidence outside chat; no dump, token, PIN, private key or live environment values in Git.

## Documentation map

[Architecture](ARCHITECTURE.md) · [Permissions](PERMISSIONS.md) · [Environments](ENVIRONMENTS.md) · [Variable inventory](ENVIRONMENT-VARIABLES.md) · [Release/rollback](RELEASE-ROLLBACK.md) · [Backup/restore](BACKUP-RESTORE.md) · [Troubleshooting](TROUBLESHOOTING.md) · [Test gate](MVP-TEST-GATE.md).

Numbered 01–10 documents are preserved historical plans/decisions, not current operational authority. [Push details](11-generic-web-push.md) and [renewable auth](12-renewable-web-auth-dormant.md) are subsystem references; deployment activation must still be verified separately.

## Three-instance Ant Design close-out — 2026-09-22

Ant Design `6.5.0` with aligned `dayjs` `1.11.23` is the preferred Web standard for new controls. `TaskDeadlinePicker` is the shared standard for compatible editable date-time controls. Standard flows retain five-minute selection; blocked-task review scheduling retains one-minute selection. Existing exact minute values, validation, browser-local-to-UTC conversion, API payloads, branding, confirmation, cancellation and clear/reset behavior remain part of the contract. Real-browser desktop/mobile acceptance remains required for popup geometry and focus-sensitive behavior.

Accepted service records:

| Instance | Accepted Web SHA | Accepted API SHA | Schema |
|---|---|---|---|
| Development/Test | `f1b5e01b7ae65628f23e2679a041120809e9b73b` | `a85c01f43653937e96d91dbc46bed63cbe2ae9fe` | v17 |
| Client Production | `b0e5f459d38f75876b7c064dbac04846d27c1d82` | `b0e5f459d38f75876b7c064dbac04846d27c1d82` | v16 |
| Report & Track Commercial | `ba567824a6209d6a3791e93757717e3c44c7d514` | `c2fbfdce8aa4caf95af0c0ec07dfcab098f9b627` | v16 |

These are dated release/deployment identities, not a claim that a later documentation commit has the same SHA. Recovery checkpoint paths, scope and archive evidence are maintained in [BACKUP-RESTORE.md](BACKUP-RESTORE.md).
