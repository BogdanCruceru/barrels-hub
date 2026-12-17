# Project orientation: Barrel Hub and Report & Track

## Development/Test · 17 decembrie 2026 · propunere locală

[Barrels DEV](DEVTEST-PWA-IDENTITY.md) diferențiază doar instalarea PWA printr-o selecție Web explicită. API verificat la `2e0a47da8849cd07a2f1415a9368b4d47400aebf`, Web la `c9927d79e4215616d2983e845c68196ecde9c445`. Istoricul de mai jos precedă această verificare. Nicio modificare găzduită.

## AI v3 Intelligent Database Assistant · Development/Test · 13 decembrie 2026

Development/Test rulează API AI v3 la `1aa016ed43401859e01aa61916932ee7407931ea` și Web la `c9927d79e4215616d2983e845c68196ecde9c445`. Activarea generală este verificată tehnic pe deploymentul API `c5146c2d-569e-4b88-90dd-7fdb24bbd559`. Întrebările libere și consultarea dinamică sunt disponibile în limitele de autorizare ale fiecărui cont activ. Fallback-ul funcțional este AI v2.2. Web păstrează Unified Chat și PWA Share Target v1. Registrul este la revizia 1 cu șase etape și cu plafoane de 5 USD/zi și 20 USD/lună UTC. Procedura separă instalarea tehnică de activarea prelucrării datelor reale. [Starea instalării și activării](AI-ASSISTANT-V3-DEVTEST-GENERAL-AVAILABILITY.md) · [Calificarea GPT și recuperarea](AI-ASSISTANT-V3-DEVTEST-RELEASE.md)

Baseline-ul AI v2.2 a fost acceptat cu 59/59 verificări fizice. Development/Test are 33/33, Commercial 12/12 și Client Production 14/14 în limitele Rule 14. Închiderea documentară a fost aprobată în PR #21, cu commitul documentar `fb38d5bb2f53199c22e17f4267506cc5068a6731`.

## AI v2.2 Client Production protected release · 13 December 2026

Client Production runs consolidated AI v2.2 at `74ae849eee68e1a1eb57ec143ea40371fa6209f5` on API and Web. AI is ON with common caps of 5 USD/day and 50 USD/month UTC. The three private extensions, protected checkpoint and exact AI v1 fallback were verified. Product Owner confirmed the retention, processing authority and user notice. Technical verification complied with Rule 14. The Product Owner later confirmed all 14 physical checks under the same rule. [Client release and evidence](AI-ASSISTANT-V22-CLIENT-PRODUCTION-RELEASE.md)

## AI v2.2 Commercial consolidated release · 13 December 2026

Commercial runs consolidated AI v2.2 at `af43899aeb066eb1ed80b80a25079cea1309e5db` on API and Web. AI is ON. The three private extensions are installed alongside LEGACY v24 and financial revision 1. The pre-release archive was independently downloaded and restored. The previous AI v1 pair was verified on the extended schema. The Product Owner accepted all 12 physical checks, split 6/6 Android and 6/6 iPhone. The cumulative total with Development/Test is 45/45. [Commercial release, verification and rollback](AI-ASSISTANT-V22-COMMERCIAL-RELEASE.md)

## AI v2.2 Development/Test Web release · 13 December 2026

The Development/Test AI v2.2 rollout installed the approved compact chat at Web SHA `e3026fb4c227f96cbee99d0c6764ea8c8cd5d24c` against its existing AI v2.1 API. Hosted technical verification passed. The Product Owner accepted all 16 physical AI v2.2 checks (8 Android and 8 iPhone), bringing cumulative AI v2.1 and AI v2.2 acceptance to 33/33. The next Share Target v1 Web release retained this chat at `ef2600ea9b32bb5b6f8315ee70763953b6873b42`. [Share Target release and acceptance status](PWA-SHARE-TARGET.md) · [AI v2.2 release, evidence and Web rollback](AI-ASSISTANT-V22-DEVTEST-WEB-RELEASE.md) · [Design and local verification](AI-ASSISTANT-V22-LOCAL.md)

## AI v2.1 Development/Test release · 13 December 2026

The Product Owner accepted the Development/Test AI v2.1 baseline on physical devices with 17/17 checks passed. Its Web deployment remains the AI v2.2 fallback. [Release, evidence and rollback](AI-ASSISTANT-V21-DEVTEST-RELEASE.md) · [Local candidate and observations](AI-ASSISTANT-V21-LOCAL.md)

## Local Release B · 30 November 2026

The isolated v23 candidate adds participant-only general communications, private photos and original PDF downloads. [Release B architecture, local acceptance and recovery](RELEASE-B-INFORMARI-v23.md).

## Local automatic PWA update candidate · 26 November 2026

The separate Web candidate starts from the approved Development/Test v22 source `8267ea4d7d505472776fb83e1d50564a22656ed8`. It coordinates service worker activation across windows and acknowledges the running Web build after navigation. [Client compatibility, validation and Web rollback](PWA-AUTOMATIC-UPDATES.md).

## Local Task conversation photos · 25 November 2026

The local A/B/C candidate adds private conversation photos on schema v22. Development/Test is at Slice 0. [Schema and permissions](TASK-CONVERSATION-PHOTOS-V22.md) · [Consolidated local release and Development/Test recovery plan](DEVTEST-CONSOLIDATED-V22.md).

## Task UX — local Slice B, 2026-11-24

The local Web/API candidate combines authorized Task history and conversation on LEGACY v21. The previous Slice A Web is accepted locally. Development/Test stays on Slice 0 through the consolidated review. See [scope and recovery](PROJECT-CURRENT-STATE.md#unified-task-conversation--local-slice-b-2026-11-24) and [read and write permissions](PERMISSIONS.md#task-timeline-and-correction--local-slice-b).

## Task UX — local Slice A, 2026-11-24

The Web candidate reuses the authorized photo gallery for a zoomable viewer and simplifies Task resolution review. Slice 0 is the Development/Test baseline. See the [candidate scope, validation limits and rollback](PROJECT-CURRENT-STATE.md#task-detail-and-photo-viewer--local-slice-a-2026-11-24).

## Local Task UX — conversation-based resolution correction, 2026-11-19

The isolated `codex/task-correction-conversation` Web candidate keeps the application base `79c01fb178a66479c2ca0e54821401a21ba9aefc` and the prior Push-release documentation-only closeout. Managers can open chat from Inbox or Task review, explicitly select their own persisted post-resolution message, preview the official reason and confirm the existing `REOPEN` action with the reviewed version and idempotency key. API, authorization policy, LEGACY v21, Push, attachments and follow-up contracts are unchanged. The new Web correction requires existing conversation access. See [local validation and limits](TASK-RESOLUTION-CORRECTION-CHAT-20261119.md) and [Web-only release gate](RELEASE-ROLLBACK.md#conversation-based-resolution-correction--local-web-candidate). No publication, deployment or new hosted verification; the latest verified hosted evidence below is retained.

## Task Push Android — Development/Test, 2026-11-19

Development/Test API and Web run `79c01fb178a66479c2ca0e54821401a21ba9aefc` on LEGACY v21, with existing Push, Inbox, conversation and photographs enabled. Task takeover, start and chat now use personal Web Push; local Inbox conversation sound is removed. The hosted synthetic and physical Android tests passed: the Product Owner received all three alerts with system sound in background and correct navigation. See [exact deployments and acceptance](TASK-PUSH-ANDROID-DEVTEST-20261119.md), [delivery architecture](11-generic-web-push.md#task-push-android--developmenttest-2026-11-19) and [release/rollback order](RELEASE-ROLLBACK.md#task-push-android--developmenttest).

## Development/Test Task UX v21.3 — 2026-11-18

At this historical checkpoint, Development/Test API and Web ran `971121565b1d546c59e9eea0352837c4ce8284d7` on LEGACY v21. The hosted test verified the division menu and saved selection, Inbox filtering and order, authorized progress notices, conversation and read receipts. Physical-device acceptance for that UX checkpoint was pending. The subsequent API-only configuration deployment `88c4c4e1-0144-4208-a7bc-6e8edc166ccc` enabled photographs using the existing private bucket. Hosted request, progress and resolution uploads and access checks passed; the setting is retained in the latest release above. See [verified activation and recovery](TASK-UX-V21-3-DEVTEST-20261118.md#attachment-activation--developmenttest-2026-11-18).

- Context status: MAINTAINED
- Last context review: 2026-11-19 (local Web correction candidate; retained Task Push Android Development/Test release and physical acceptance; no new hosted verification)
- Repository source of truth: YES
- ChatGPT Project Sources require refresh after relevant repository changes.

The real repository and infrastructure state override historical values recorded in documentation.

## Task detail and conversation — local v21 candidate

The [Task detail specification](05-ui-spec.md#task-detail-and-conversation--v21-candidate) covers the compact Work UI. Task conversation adds one PostgreSQL table and reuses Inbox read state. [Endpoint authority](PERMISSIONS.md#task-conversation--v21-candidate) and the [Dev/Test release and recovery gate](RELEASE-ROLLBACK.md#task-conversation--devtest-v20-to-v21) apply. The candidate requires v21 at startup. Hosted state is tracked separately in the instance registry.

## Local BEGIN correction — 2026-11-15

`codex/fix-begin-phase-safe-logs`, from immutable base `b11f5ff60486771beafc87734e4f55bef94d020d`, separates unconfirmed PostgreSQL BEGIN from transactional callback execution. Before the callback starts, BEGIN failure discards the client without false `database_rollback_unknown`; genuine statement/COMMIT/ROLLBACK uncertainty remains fenced. Safe fixed-category/phase/code diagnostics identify the first unresolved marker and attachment `recover_stale` versus `process_next`. Schema v20, API/auth contracts and worker processing/retry behavior are unchanged. See [implementation, tests and rollback](DATABASE-PRE-SQL-RECOVERY-20261027.md#begin-phase-correction--local-only-2026-11-15). This is a local candidate for separately approved Development/Test validation; no hosted access/change, push, deployment or restart occurred. The initial November incident trigger remains unconfirmed. Older hosted records below retain their dated provenance; Project Sources refresh is pending.

## Local UX-2 handoff — 2026-10-22

Local UX-2 on `work/ux-2-compaction` extends the verified clean UX-1 base `9b60a235e36b0c8fc40ce46cf1252c63917f1b35`; experimental Push `825d823` is excluded. Task detail hides (without unmounting) list filters, keeps instructions and eligible ACK on the captured mobile first screen; Task/Workload cards are denser, Inbox actions preced persistent information, and desktop navigation no longer overlays content. All backend contracts and lifecycle/access conditions remain unchanged. 277 relevant Web regressions + 10 real Chromium tests PASS, typecheck/build PASS, 40 comparative synthetic PNGs. Details and limits: [UX-2 UI specification](05-ui-spec.md#ux-2--compactare-și-prioritizare-locală-2026-10-22). No push/deployment, hosted reads/writes, migration or physical-phone acceptance. Existing dated hosted evidence below remains unchanged.

## Current Development/Test handoff — 2026-10-20

**Local UX candidate:** `codex/ux-workflow-simplification` from `d90387f` simplifies Task/Request summaries and details, Inbox context and Workload presentation without changing business rules or backend access. Experimental Push history is preserved separately. See [local scope and validation limits](05-ui-spec.md#simplificare-ux-implementată-local--2026-10-20). This UI work does not change or reverify hosted state.

**Current Inbox-only activation:** approved API `b5510fba` now runs deployment `52f00183-9146-46f0-b18c-86d3e4b70800`, normal/verify on LEGACY v20, with `TASK_ASSIGNMENT_NOTIFICATIONS_ENABLED=true`. Push delivery and attachment processing/cleanup remain false; Edge Rules active, autodeploy disabled, Web unchanged at `133f41d`. Assignment, five-minute reminder, ACK suppression and Inbox persistence passed controlled hosted checks. Final checks also passed BLOCK at 211.512 seconds with zero reminders after 342.663 seconds, reassignment to a different existing synthetic assignee, and backend list exclusion after temporary Location revocation. The synthetic account's original access/membership sets were restored and verified; no permanent privilege change. Inbox reminder acceptance is complete for this scope; overall Slice 3–5 and physical-device Push acceptance remain separate. No other-instance changes. See [current acceptance evidence and disable procedure](DEVTEST-V19-RELEASE.md#final-inbox-acceptance-checks--2026-10-20). Earlier unconfirmed/disabled-generation snapshots below are historical.

**Latest hotfix deployed:** Development/Test API now runs `b5510fba5ccca9dcc7120486a7cd9a0a7330ee34` from `codex/fix-justification-inbox-routing`; Web remains at `133f41d` without redeployment. The justification Inbox routing blocker is resolved: authenticated GET 200 and refresh without error; direct/proxied readiness 200, missing/invalid authentication 401. Schema remains LEGACY v20, normal/verify, no migration. Authenticated hosted request-detail GET and the denied-account test remain unexecuted; overall acceptance is still partial. Reminder generation/Push/attachments stay disabled; Edge Rules active, autodeploy disabled, other instances unchanged. See [current hotfix execution evidence](DEVTEST-V19-RELEASE.md#routing-hotfix-deployed--2026-10-20). The 133f41d blocker snapshot below is historical and superseded for API/Inbox status only.

**Latest hosted source: `133f41de7082653f0f92e4d535b0959ba25fc0c8`**, API/Web from `codex/devtest-workload-reminders-release`, superseding the eec13557 handoff below. Schema remains LEGACY v20, normal/verify, without migration. Workload smoke and health/readiness passed, but release acceptance is BLOCKED / partial: the justification Inbox GET is shadowed by generic `requests/:id` and returns 500. The same route ordering exists in the preceding source; no unapproved correction or rollback was made. Reminder generation, Push and attachments remain explicitly disabled; Edge Rules remain active and autodeploy disabled. No general reopening or other-instance changes. See [current execution evidence](DEVTEST-V19-RELEASE.md#workload-release-execution--2026-10-20). Historical local-candidate/non-deployed and eec13557 statements below retain their original provenance.

**v20 deployed, partial acceptance; not fully accepted.** Railway `talented-wisdom` / provider environment `production` is logical Development/Test. API and Web use approved application SHA `eec13557b18b2f0b055099a633d81e29453c4cf9` from `codex/devtest-v20-release`; Supabase `ogjorcenpvkrknjvarve` is LEGACY v20. The one-shot migration, scoped integrity and RLS/ACL gates passed; temporary Pre-Deploy and timeout were removed. API is normal with schema policy verify. API/Web autodeploy remain disabled; temporary operator-only Edge Rules remain active. Push delivery and attachment API/processing/cleanup remain disabled by process overrides. General reopening, worker enablement and promotion are not authorized.

V20 direct/proxied readiness and existing-session refresh passed smoke checks. Slice 3–5 are implemented and deployed, but authenticated manual request/response, targeted Inbox persistence/navigation, ANALYZED/multiple clarification rounds, retries/concurrency, revoked-access and changed-cycle acceptance remain NOT EXECUTED / BLOCKED, not PASS. Product Owner defers these tests and resumes separately scoped development. Earlier v19 reassignment/PWA evidence is retained separately; BLOCK/fulfillment/revoked-access acceptance remains incomplete. See the [canonical v20 evidence and exact deferred tests](DEVTEST-V19-RELEASE.md#deployed-v20-state-and-development-handoff--2026-10-20) and [current state](PROJECT-CURRENT-STATE.md).

Development/Test test data are disposable; full v18/Vault recovery was waived for this release, without authorizing a reset or certifying full recovery. Client Production contains critical data and remains protected; Commercial remains untouched. Cross-instance isolation is Product Owner-supplied verification, not inferred from environment names. The historical v18/local-candidate sections below preserve earlier evidence and do not override this current state. Project Sources refresh is still required after documentation closeout.

This is the master orientation for humans, Codex and ChatGPT. Permanent engineering rules live in [AGENTS.md](../AGENTS.md). Approved future architecture below is a product decision, not a claim that its implementation or infrastructure already exists.

**Local development, 2026-10-19:** Report & Track Slice 3 on `codex/slice-3-manual-justification` adds explicitly manual unacknowledged-assignment request/create/respond/read on existing v19 persistence, with canonical transactional authorization and audit-linked immutable responses. No schema change, automatic deadline threshold, notification/job or managerial decision workflow. The locally reviewed candidate is committed under Product Owner authorization; the slice is now deployed in the combined eec13557 / v20 release with authenticated acceptance deferred and worker/access restrictions retained. See [current local scope](PROJECT-CURRENT-STATE.md#report--track-slice-3--local-manual-justification-candidate-2026-10-19) and [permissions](PERMISSIONS.md#report--track-slice-3--manual-justification-local-candidate).

## Product and workflow

**Local Workload / assignment reminders, 2026-10-20:** `codex/workload-assignment-reminders` adds recipient-scoped persistent TASK_ASSIGNED and TASK_UNACKNOWLEDGED_REMINDER events per native assignment cycle, and read-authorized managerial attention only. The five-minute clock uses `assigned_at`, never completion `due_at`; ACK, BLOCKED, ended/legacy-undated cycles and lost access suppress reminder creation/dispatch. Existing Inbox/outbox/Push worker and tables are reused without a migration or new hosted service. `TASK_ASSIGNMENT_NOTIFICATIONS_ENABLED` defaults off and requires separate hosted activation authorization; Push delivery remains separately disabled. This local candidate is not deployed. See [behavior and safety](ARCHITECTURE.md#local-workload-and-assignment-reminders--2026-10-20) and [authorization](PERMISSIONS.md#workload-and-assignment-notifications--local-candidate).

**Local Slice 5, 2026-10-19:** `codex/slice-5-justification-review` adds additive v20 review history, managerial ANALYZED/CLARIFICATION_REQUESTED and assignee clarification replies, preserving the original response and all rounds. ANALYZED is not acceptance; clarification is not rejection. Existing Task write authority, current cycle and Location access gate writes; persistent Inbox targets the relevant participant. No Push, deadlines, sanctions or escalation. The combined Slice 3–5 release is now deployed at eec13557 / LEGACY v20, with partial acceptance. The one-shot v20 migration passed and its temporary Pre-Deploy command/timeout were removed; do not rerun it. The old CLI remains v19-only. Current runtime requires v20 in verify mode. See the [single release runbook](DEVTEST-V19-RELEASE.md#combined-slice-35--v20-release-preparation--local-only-2026-10-19) and [current evidence](PROJECT-CURRENT-STATE.md#report--track-slice-5--local-managerial-review-2026-10-19).

**Local Slice 4, 2026-10-19:** `codex/slice-4-justification-inbox` extends the committed Slice 3 foundation with persistent, recipient-scoped in-app request/reply notifications in the existing table, with no schema change. The first requesting manager is recorded for new events; legacy requests are not backfilled. Current authorization protects Inbox and read receipts, and the general manager feed excludes personal events. This locally reviewed/committed slice is now deployed in the combined v20 release, with authenticated acceptance deferred; Push/jobs and hosted restrictions are unchanged. See [current candidate and evidence](PROJECT-CURRENT-STATE.md#report--track-slice-4--local-persistent-justification-notifications-2026-10-19).

Barrel Hub is an existing operational workflow application for organizations with physical locations and operational teams. Extend the working application; do not rebuild it from scratch. The Product Owner is not a programmer: explain outcomes, risks and decisions in plain language.

Core workflow: problem/request → assignment → responsible person and deadline → explicit takeover → execution → blockage and follow-up when necessary → evidence → completion → management verification → closure.

Requests include problem reports, approval requests and suggestions. Tasks carry execution, deadlines, responsibility, blockage and evidence. Linked approvals can require fulfillment Tasks and affect completion gates. Resolution, management verification and administrative closure are distinct; administrative closure does not prove successful fulfillment. Inbox/notifications and scoped reports/exports support follow-up.

## Roles and authorization

- Executive/Administrator: the existing code role is `EXECUTIVE_MANAGER`, not a separate Administrator role. It administers users and organization catalogs and has operational/reporting authority only where the applicable backend policy grants it.
- Location Manager: management authority uses an active location-wide Management Scope.
- Division Manager: management authority uses an active exact Location + Division scope where the endpoint permits it.
- Staff/executors and functional roles: work eligibility and actions depend on current identity, location access, assignment, memberships and endpoint rules. Functional roles are not Division identities.
- Membership = work/assignment eligibility. Management Scope = management authority. Neither replaces roles or `users.location_ids`; empty location access never means global access.

Backend authorization is mandatory. Task read, Task writes, Request management, approvals, assignment and reporting have separate policies. New Task approvals use server-owned Executive-first routing; stored legacy Division-authority approvals keep their explicit rules. See [permissions](PERMISSIONS.md) and the current [Task](../apps/api/src/authorization/task-read.policy.ts), [Request](../apps/api/src/authorization/independent-request.policy.ts) and [approval](../apps/api/src/work-requests/linked-approvals.service.ts) implementations.

## Codebase and instances

The monorepo contains [React/TypeScript Web](../apps/web/package.json), [NestJS/TypeScript API](../apps/api/package.json) and [shared contracts](../packages/contracts/src/index.ts). Deployment uses Railway; application persistence uses PostgreSQL and attachments use separate Object Storage. PGlite/memory development modes are not proof of hosted PostgreSQL behavior.

The approved commercial evolution is **Report & Track**, using one codebase with separate deployments, databases, Object Storage, secrets, domains and brand profiles. Existing Client Production keeps its legacy presentation until a reviewed, explicitly promoted change. Development/Test is separate; a provider environment named `production` does not establish its business classification. Report & Track Commercial and future customer Production instances are separate intended targets, not existing resources certified by these documents.

The Commercial Clean presentation instance starts with one Executive/Administrator and no organization or operational data. Configure the organization with the prospective customer, then create the first scenario. Never populate it from a Client Production backup or a fake demo organization. See the [exact baseline and implementation gaps](REPORT-TRACK-COMMERCIAL-CLEAN.md).

Commercial Clean v1 presentations are Product Owner/operator-controlled. Prospect self-service accounts, unattended trials and unrestricted public prospect access are not approved; they require a separate Product Owner decision and authentication/security review. This rule does not redesign authentication or claim implemented access controls.

## Slice 1: operational Location catalog

**Implemented in Slice 1:** PostgreSQL/PGlite operational Location existence and listing use persisted organization data through the existing repository. New active Locations created in Administration can participate in Request creation, assignment/assignee lookup and scoped filters/reports when the actor has explicit legitimate location access and satisfies the applicable backend policy. Creating a Location grants no access automatically; empty access returns zero operational Locations. Inactive/nonexistent Locations are rejected for new work where required, while historical read/replay policies remain unchanged. See the [runtime architecture](ARCHITECTURE.md#organization-and-work).

**Still pending:** commercial infrastructure provisioning/execution and hosted visual acceptance of the explicit Report & Track profile on that isolated target. Slice 5 branding is implemented and Development/Test PASS for the intended missing-selector Barrel Hub compatibility path. Slice 4 clean-start UX is implemented with Development/Test acceptance recorded below. The separate zero-location database initializer is implemented in Slice 2 and first-Administrator bootstrap is implemented in Slice 3; no real CLEAN Administrator was provisioned. Development/Test passed its LEGACY v16-to-v17 upgrade and later Slice 3 startup, not a CLEAN installation or bootstrap. Historical v12 seeds and legacy ID/code verification intentionally remain unchanged; Commercial Clean is not fully implemented. See the [remaining implementation gaps](REPORT-TRACK-COMMERCIAL-CLEAN.md#current-implementation-gaps).

Slice 1 source and tests were verified on **2026-09-09** on `feature/report-track-location-catalog`, based on `3ad6fc168acde1015954ec8829cc8aac94d097ad`. Development/Test promotion to `e84673bbacf6998c1be4251917e6925ff59a46ac`, successful API deployment and Product Owner manual acceptance are now recorded in the [dated Slice 1 close-out](INSTANCE-REGISTRY.md#developmenttest-slice-1-close-out). Web deployment was skipped for that promotion; the existing Web remains successful. This is not Client Production or Commercial Clean deployment evidence.

## Slice 2: clean database initialization

**2026-09-10 — IMPLEMENTED / DEVELOPMENT/TEST PASS:** corrected application `9735757244aa9aa32faab0f6330cac08f6401785` was promoted to shared `feature/task-deadline`. The Product Owner independently verified API SUCCESS and schema v17 ready, Web deployment SKIPPED with existing Web SUCCESS, LEGACY provenance, exactly one v17 row and unchanged v1–v16 ledger versions/timestamps. Metadata table/function ACLs are owner-only, with no `service_role` access. Representative counts remained 9 users, 4 Locations, 45 Requests and 34 Tasks; TS1 remains active, with no reported data loss. The pre-v17 **VERIFIED READABLE / RESTORE-TESTED** checkpoint remains retained. See the [dated Slice 2 close-out](INSTANCE-REGISTRY.md#developmenttest-slice-2-close-out) for the fingerprints, receipt fields and source/deployed-SHA distinction. A later documentation commit is not a new deployed application SHA.

**Historical first attempt and rollback, 2026-09-10:** the Development/Test Slice 2 API failed with `InitializationError: initialization_metadata_schema_invalid`. Product Owner verification found schema v16, one v16 row and no committed v17 row. Shared application source was restored to pre-Slice-2 `789fabf59f9effbd819123a09e398779e5d4e51f`; the Product Owner subsequently verified recovery and representative data preservation. Clean initialization was absent from that recovered source before the corrected promotion. See the [runtime failure and rollback](INSTANCE-REGISTRY.md#developmenttest-slice-2-runtime-failure-and-rollback).

**Historical fix preparation, 2026-09-10:** on `fix/report-track-v17-supabase-compat` from recovered source `02f4e19b0fbee2f196a86907ff9ae4897c042ab7`, the original failure was reproduced on disposable PostgreSQL 17.6. Managed public-schema defaults retained `service_role` access to the new metadata table/function. The fix revokes that access only on those new objects and retains the strict owner-only contract, with safe invariant diagnostics. See the [compatibility investigation](SLICE-2-V17-COMPATIBILITY.md) for read-only evidence, regressions, rollback proof and the managed-target decision; its corrected deployment subsequently passed as recorded above.

**Implemented database foundation:** a dedicated one-shot initializer creates an empty PostgreSQL/PGlite application schema from immutable baseline `report-track-clean-v16-v1`, with persisted `CLEAN_BASELINE` provenance and additive v17 metadata. It creates zero users, including zero Administrators. CLEAN execution was tested on disposable targets; no managed Commercial Supabase CLEAN execution or Commercial Clean deployment is claimed. Slice 3 supplies the separate first-Executive bootstrap in source; real provisioning remains separately authorized.

Legacy databases retain their real v1–v16 ledger rows and append v17 once. Clean databases record baseline coverage 16 separately and only the actually executed v17 ledger row. Normal startup classifies and verifies origin before historical SQL; it never converts an existing database to clean based on an environment flag. Clean startup skips historical seeds and rejects demo user seeding. Unknown/malformed history or provenance fails closed. Attachment readiness uses the shared effective-schema capability while preserving its structural checks and backend authorization.

Initialization requires verified target binding and exclusive provisioning. It rejects existing/ambiguous targets; it does not clean, adopt or delete existing data. Zero operational/audit/session/outbox/subscription counts are initialization postconditions, not permanent restart requirements after onboarding. See the [operator entrypoint and limitations](ARCHITECTURE.md#clean-initialization-entrypoint), [commercial status](REPORT-TRACK-COMMERCIAL-CLEAN.md#implemented-slice-2-clean-database-foundation) and [rollback boundaries](RELEASE-ROLLBACK.md#slice-2-initialization-and-v17-rollback).

The original Slice 2 implementation review is dated **2026-09-09**, on `feature/report-track-clean-initialization` from `789fabf59f9effbd819123a09e398779e5d4e51f`. That review is historical source/test evidence, not a deployed application SHA. No Development/Test live database, Client Production, Storage or hosted infrastructure was accessed or changed during that original implementation. The [instance registry](INSTANCE-REGISTRY.md) retains the later separately verified runtime evidence; Client Production remains unverified by this close-out.

## Slice 3: first Administrator bootstrap

**2026-09-10 — IMPLEMENTED / DEVELOPMENT/TEST PASS.** Implementation `5862d7dec85d6e678f9ba37aaf450f7e9f935636` was promoted to shared `feature/task-deadline`. The Product Owner independently verified API SUCCESS, PostgreSQL connected, schema v17 ready and successful Nest startup. Read-only database verification confirmed LEGACY origin, schema 17, one v17 row and 17 ledger rows; representative counts remained users 9, Locations 4, Requests 45 and Tasks 34. No migration or bootstrap occurred, no Administrator was created, and `user.first_administrator_bootstrapped` audit count was zero. Web skipped the Slice 3 commit; its existing deployment remains SUCCESS. See the [dated close-out](INSTANCE-REGISTRY.md#developmenttest-slice-3-close-out). A later documentation commit advances shared source, not the deployed application SHA.

A dedicated [one-shot operator CLI](SLICE-3-FIRST-ADMINISTRATOR.md) requires an explicitly bound, already initialized CLEAN v17 target and matching receipt. It creates exactly one active `EXECUTIVE_MANAGER` with `location_ids=[]` and one technical audit event in a guarded transaction. All other application data remains empty; no Location, Division, Membership or Management Scope is fabricated. LEGACY, dirty, duplicate or malformed targets fail closed. The CLI has no HTTP endpoint and cannot call startup migrations or CLEAN initialization. Real execution requires exclusive provisioning: exclude all ordinary writers and application startup on the target during bootstrap.

The existing **4-digit numeric PIN is the Product Owner-approved final authentication model**, including Administrators. PIN/confirmation are interactive and non-echoing; no default PIN, argument, environment setting or credential file is supplied by bootstrap. Existing scrypt, timing-safe verification, five-failure/ten-minute lockout and session protections remain unchanged. There is no credential-hardening follow-up requirement from this slice.

Executive Administration works with zero Locations; normal user create/update still requires valid Location access, and empty access never grants global operational/reporting scope. The [test gate](MVP-TEST-GATE.md#report-and-track-slice-3-first-administrator-gate) covers PostgreSQL 17.6, PGlite and two full API runs. Successful CLEAN bootstrap is proven on disposable targets only; Development/Test is intentionally not a valid bootstrap target, and its CLI was not executed. After successful bootstrap commit, account/audit recovery is separate from code rollback; uncertain commit acknowledgement requires read-only verification, not automatic retry. At the Slice 3 close-out, Commercial Clean infrastructure, managed/customer Administrator provisioning and branding remained pending; later Slice 4/5 implementation and acceptance are recorded below. Client Production was not accessed or changed by this promotion/close-out.

## Slice 4: Commercial Clean Start UX

**2026-09-10 — IMPLEMENTED / DEVELOPMENT/TEST PASS.** Final application `ebccb796ec3f26186ed15fb620f5fb404cd9f0df` was promoted to shared `feature/task-deadline` from approved base `db0c4049b4a9bc5d2f05b0e203c0527d226741b7`, preserving all three implementation/correction commits. Product Owner verification records Web SUCCESS, API SKIPPED and an unchanged LEGACY schema v17 database. See the [dated Slice 4 close-out](INSTANCE-REGISTRY.md#developmenttest-slice-4-close-out). A later documentation commit advances shared source, not the deployed Web application SHA.

[Slice 4](SLICE-4-CLEAN-START-UX.md) adds one Executive Home card after a confirmed empty Administration Location catalog, contextual organization/user guidance and a compact Create Request view after confirmed empty authorized Location options. Failed reads are unknown, never empty. Guidance derives from persisted responses, without a wizard, new route, progress flags or CLEAN/LEGACY frontend flag.

The [R1–R3 corrections](SLICE-4-CLEAN-START-UX.md#r1r3-freshness-corrections) reject superseded catalog/editor responses and derive empty guidance only from the latest successful current-context load. Create Request retains the same user's draft Location through transient revalidation failure while submission remains blocked; retry preserves an authorized choice or requires explicit reselection if access was removed. A different principal cannot inherit that Location draft. The original reviewed implementation commit remains preserved; automated freshness evidence is distinct from the supplied hosted observations.

The subsequent [Organization recovery correction](SLICE-4-CLEAN-START-UX.md#organization-conflict-recovery-correction) checks a mutation's captured session/read-generation eligibility before starting conflict recovery. Obsolete callbacks cannot supersede newer pending or successful reads, apply loading/error state or finalize newer work. Current recovery still reloads, with an actionable retry on failure. This fix is local to Organization; shared guard, Users and Create Request production code are unchanged.

After an explicit own-Location access save, the Administrator can choose **Reîncarcă accesul**. The existing authentication restoration verifies the principal with the server; no local access grant is inferred. A transient reload failure preserves the confirmed save and last verified session view with retry. Invalid sessions use existing authentication handling. Membership and Management Scope remain separate, backend authorization is unchanged, and server-authorized personal/history records remain visible under existing policies.

Accepted automated evidence remains PASS: Organization/freshness 2 files / 38 tests, broader regressions 14 files / 240 tests, Web typecheck/build and two full Web runs of 61 files / 1006 tests each. R1/R2/R3/P2 and failed-mutation coverage are preserved; tests were not rerun for this documentation-only close-out. No API, contracts, migration, environment or dependency changes were needed.

Product Owner hosted desktop acceptance PASS: an `EXECUTIVE_MANAGER` saw normal Home, **Locațiile tale: 4**, usable navigation and no obvious layout regression; **Configurează organizația** correctly remained absent on the populated instance. **Real-device mobile visual/interaction acceptance PASS on the tested physical phone.** Exact 320/360/390 browser widths were not separately certified and no exhaustive device matrix was performed. This is not a Slice 4 closure blocker: the Product Owner accepted the real-device result alongside responsive code/test coverage. CLEAN-specific empty states remain supported by automated production-component tests, not manual execution on the populated LEGACY target or altered business data. No live system was accessed during that Slice 4 documentation task; Commercial Clean deployment, managed CLEAN Administrator/customer provisioning and Report & Track branding remained pending at that checkpoint. Slice 5 branding acceptance is recorded below. Client Production was not accessed or changed.

## Slice 5: product branding profiles

**2026-09-10 — IMPLEMENTED / DEVELOPMENT/TEST PASS.** From shared base `88552330359abff6e9785b836dc1538d8d35461f`, original [Slice 5](SLICE-5-BRANDING-PROFILES.md) commit `1b60d78e9f291c7c15fe5178f8124a617539d889` and export correction `bc9b126a1c20cff522aff1a37d2918fe67fd17a7` were promoted to shared `feature/task-deadline`. Product Owner supplied runtime evidence records Web and API **SUCCESS** at the final application SHA `bc9b126a1c20cff522aff1a37d2918fe67fd17a7`. Both selectors were **NOT SET**, proving the real missing-selector fallback to `barrel-hub` on both services; API startup passed. Product Owner visual acceptance confirms the existing logo, OPERATIONS HUB, colors and layout, with no accidental Report & Track branding. Development/Test remains LEGACY schema 17 with unchanged representative data; no migration, bootstrap or environment value change occurred. See the [dated close-out](INSTANCE-REGISTRY.md#developmenttest-slice-5-close-out). A later documentation commit advances shared source, not the deployed Web/API application SHA.

Canonical profiles remain exactly `barrel-hub` and `report-track`. Web build-time `VITE_BRAND_PROFILE` and API startup `BRAND_PROFILE` are non-secret selectors. Missing preserves Barrel Hub; explicitly invalid values fail. API consumption is limited to XLSX filename prefixes and rejects invalid configuration before normal database/worker startup hooks. Future isolated Report & Track provisioning must explicitly set both `VITE_BRAND_PROFILE=report-track` and `BRAND_PROFILE=report-track`, reviewed together. No selector chooses data, infrastructure, permissions or a customer.

Barrel Hub retains its naming variants, artwork, warm palette and layout. Report & Track has the approved logo, separately generated icons, limited navy/blue/green tokens, a compact text header and light Login/recovery treatment. HTML, PWA and Web-worker push use the same selected Web profile. Existing Home/workflows/navigation, auth, authorization, contracts, technical identifiers and database/Storage behavior remain unchanged; no migration or new dependency.

The API emits filenames for its own profile; Web preserves safe matching-profile names and replaces recognized opposite-profile names with its active-profile fallback after existing sanitization. Download bytes and prior unknown non-brand filename handling remain unchanged. Original and correction test evidence, including the final 48-case synthetic export verification, is preserved in the [test gate](MVP-TEST-GATE.md#report-and-track-slice-5-branding-gate); application suites were not rerun for documentation close-out.

The explicit `report-track` Web production build and API filename behavior passed locally. Hosted Report & Track is **NOT yet deployed**; its visual acceptance, including mobile/browser and installed-PWA checks, belongs to the later isolated Commercial infrastructure/provisioning stage. This is not a Slice 5 Development/Test failure: this promotion intentionally proved legacy/default compatibility. No Client Production access or upgrade is claimed; no live system was accessed during this documentation close-out.

## Slice 6A.2: candidate managed CLEAN compatibility

**2026-09-10 — IMPLEMENTED / DEVELOPMENT/TEST LEGACY COMPATIBILITY AND HOSTED RUNTIME PASS / CANDIDATE MANAGED PROFILE.** Application commit `f4531224ce9e8fb4cfda5cebc94b0bb10086fb62`, developed from shared source `e60607fb57958e12820be764a8e506b306e975d4` on `feature/managed-supabase-clean`, was promoted to shared `feature/task-deadline`. It adds the explicit `supabase-clean-v1` policy and dedicated PostgreSQL LOGIN model for initialization, bootstrap and runtime. Non-secret `DATABASE_PROVIDER_PROFILE` and binding `providerProfile` must explicitly agree for managed mode; neither selects a database, customer, brand, Storage, authorization or tenant. No auto-detection, provider mutation, new numbered migration, receipt column or frozen-baseline change is introduced.

The former standalone-only provider-footprint limitation now has a disposable-tested candidate managed path. **F1 shadowing protection and F2 effective privilege/role-graph protection PASS; the second security diff review passed with no required corrections.** Canonical object privileges, unknown LOGIN/NOLOGIN roles, transitive memberships and startup drift are checked alongside explicit ACLs. The trusted provider administrator list remains unchanged; the Product Owner approved narrow handling of exact built-in engine capabilities. Provider roles/defaults are refused when unsafe, never automatically repaired. Accepted disposable security/regression tests, API typecheck/build and both full API runs remain PASS; they were not rerun for this documentation close-out.

Product Owner supplied independent runtime evidence records API deployment `13ef39b9-00d4-4afa-a89f-6be2bb2f76fe` **SUCCESS** at the application SHA above, PostgreSQL connected, schema v17 ready and successful Nest startup. `DATABASE_PROVIDER_PROFILE` was **NOT SET**, so the hosted path was existing LEGACY startup; no managed policy was selected. Web skipped this application commit and remained active/unchanged. Independent read-only database verification found LEGACY origin, schema 17, 17 ledger rows, one v17 row, users 9, Locations 4, Requests 45, Tasks 34 and zero First Administrator bootstrap audits: no database regression, migration, bootstrap or representative data change. See the [dated Slice 6A close-out](INSTANCE-REGISTRY.md#developmenttest-slice-6a-close-out). A later documentation commit advances shared source, not the deployed API application SHA.

The [managed CLEAN guide](MANAGED-SUPABASE-CLEAN.md) retains the mandatory real-project gate: separately authorized new project creation → read-only fingerprint → compare with `supabase-clean-v1` → STOP on mismatch → dedicated application-role provisioning approval → read-only application-role verification → explicit CLEAN initialization authorization. The Report & Track Commercial Supabase project is **NOT YET CREATED / NOT YET INITIALIZED**. This Development/Test acceptance is **NOT REAL SUPABASE CERTIFIED**; Commercial provisioning and hosted acceptance remain separate. No live SQL, environment changes, manual deployment, Owners or Client Production access occurred during this documentation close-out.

## Development/Test v18 and Slice B close-out — 2026-10-03

**V18 + SLICE B CLOSED — PRODUCT OWNER MANUAL ACCEPTANCE PASS (historical release checkpoint).** Accepted deployed Web at that checkpoint was `01fe53e54cf706687eb549b9bb70f5e6119ee014`; API was `897facb74e97da3f90d2636bc006d3f987a1ba57`. Later Web-only deadline-feedback fixes correctly skipped API. Accepted live schema was v18 with one v17 row and one v18 row; v18 objects/RLS were verified read-only during promotion. That documentation close-out connected to no database and performed no migration. The [canonical release record](INSTANCE-REGISTRY.md#developmenttest-v18-and-slice-b-close-out) separates application/deployed SHAs from later documentation commits and records Slice B, past-deadline UX and representative TaskDeadlinePicker manual PASS. The subsequent Slice C close-out below supersedes current runtime interpretation; no Client Production or Commercial verification is claimed.

The accepted [pre-v18 database-only checkpoint](BACKUP-RESTORE.md#developmenttest-pre-v18-database-only-checkpoint) is `C:\Backups\BarrelHub\Development-Test\pre-v18-20261002-121523`: protected archive, catalog and provider-compatible isolated restore PASS. It restores v17, not current v18 data. Object Storage binaries are excluded; it is not complete application/attachment recovery. Earlier dated checkpoints remain preserved.

### Slice C Development/Test close-out — 2026-10-03

**SLICE C CLOSED — IMPLEMENTED / DEPLOYED / PRODUCT OWNER MANUAL ACCEPTANCE PASS, Development/Test only.** C1 and C2 are accepted at Web/API application `00a2621e17685834ab10763fd79abf13d43159b6`, schema v18, with no additional migration or manual DB mutation. The earlier v18/Slice B record above remains historical; the [Slice C release record](INSTANCE-REGISTRY.md#developmenttest-slice-c-close-out) is the accepted application checkpoint. A later docs-only HEAD is not a deployed application SHA.

C1 correction uses existing REOPEN instruction/authority, keeps the same Task and preserves description/evidence with durable `RESOLUTION_CORRECTION` history. Inbox and Task detail share the same resolved review actions. Accepted BLOCKED clarification preserves a future deadline exactly and requires an explicit future replacement for an expired deadline, with no automatic extension.

C2 accepts the resolved predecessor and creates a new linked Task atomically for independent `PROBLEM_REPORT` only. The chain is strictly linear, with at most one direct child; Request `assignedTaskId` remains the sole current operational pointer and the Request remains open/operational. Executive Location access or active exact Division Manager scope is required; Location/Department Managers retain close/correction, not follow-up creation. The shared Web form uses a minimal read-only capability endpoint without broadening Request read access. Reporting keeps correction on the same Task row, follow-up on a new Task row and one Request row, with unchanged columns/order. Non-transactional memory follow-up mutation remains unsupported (503); PostgreSQL/PGlite transactions are supported. See [implemented Slice C behavior](TASK-FOLLOWUP-PERSISTENCE-V18.md). Project Sources refresh remains pending after this documentation commit; no Client Production or Commercial promotion is implied.

## Historical Development/Test recovery checkpoint — 2026-09-17

The following records the preferred checkpoint at that date, not today's preferred pre-v18 database checkpoint.

The Development/Test branch is `feature/task-deadline`. Its verified application/recovery source baseline for this checkpoint is `a85c01f43653937e96d91dbc46bed63cbe2ae9fe`, schema v17. The deployed API SHA is `a85c01f43653937e96d91dbc46bed63cbe2ae9fe`; the deployed Web SHA is `bc9b126a1c20cff522aff1a37d2918fe67fd17a7`. Later docs-only commits may advance branch HEAD without changing this baseline or either deployed service SHA.

The preferred Development/Test checkpoint at that date was `C:\Backups\BarrelHub\Development-Test\devtest-20260917-110700`, **VERIFIED DEVELOPMENT CHECKPOINT — DB RESTORE-TESTED / OBJECT STORAGE INTENTIONALLY EXCLUDED**. Tracked source archive, Git bundle and database dump verification passed; the migration ledger through v17, isolated database restore, application-aware verification and `schema_initialization` v17 verification all passed. Checksum coverage and checksum sidecar, ACL security after removal of the unresolved root-only SID, secret scan and preservation of prior backups all passed. Migration 17 is the `schema_initialization` provenance metadata with immutability and PostgreSQL security controls, implemented in `apps/api/src/database/database-initialization.ts`.

Development/Test contains 17 attachment metadata rows and 17 observed Storage objects. Their binaries were intentionally excluded as disposable test data with Product Owner acceptance. This checkpoint restores the documented source and database scope, but does not restore those 17 attachment binaries and must not be described as full Object Storage recovery.

The associated local encrypted archive is `development-test-recovery-20260917-110700.7z`, using 7zAES; its local 7-Zip test passed with **Everything is Ok**. Google Drive encrypted-copy synchronization was confirmed by the Product Owner; off-site byte-level/hash identity was not independently reverified. This does not claim independent Drive hash verification, Drive restore testing or binary Storage inclusion.

## Verified source observation and historical differences

Repository inspection on **2026-09-09**, after fetching origin, verified the Development/Test source `origin/feature/task-deadline` at **`f9d77c13d20234c61d93fb89b4f45bc32ab4c924`**. This is the original documentation source observation, not an evergreen latest SHA or a live deployed SHA. No live infrastructure was inspected during that original documentation task; later verified Development/Test source and deployment evidence is recorded separately in the [instance registry](INSTANCE-REGISTRY.md#developmenttest-slice-6a-close-out). Other instances require separate evidence.

The earlier Client release audit used `codex/client-v16-20260908` at `17037fa9161b728ee3050a0c23a81d00cb7e1459`. Its file tree matched the Development/Test source, but its commit history was different. It was not selected as this documentation base.

Historical records remain intact:

- [PROJECT-CURRENT-STATE.md](PROJECT-CURRENT-STATE.md) records an earlier technical gate with manual sign-off and a real Development/Test backup pending. Its branch/phase labels and test counts are dated evidence.
- A later closeout on `origin/docs/manual-testing-stabilization-closeout`, commit `c139cf9f3f94a8280bbf80198b9637190ba056f4`, records manual stabilization closed and a completed Development/Test database backup for the application checkpoint above. That documentation commit is not an application release. Its file is not present on this source line; inspect it without switching branches with `git show c139cf9f3f94a8280bbf80198b9637190ba056f4:docs/manual-testing-stabilization-closeout-2026-09-07.md`.
- That later backup evidence does not establish a binary Storage backup, a restore test of the real archive, or current backup coverage. Do not erase earlier dated evidence or treat any of it as current Production verification.
- [ARCHITECTURE.md](ARCHITECTURE.md) describes the implemented v17 foundation, verified Development/Test LEGACY upgrade and separate CLEAN provisioning boundary, while retaining the original Slice 2 design/test history. Slice 3 adds the first-Administrator CLI and passed Development/Test ordinary-startup verification without bootstrap. Slice 4 clean-start UX is implemented and Development/Test accepted within the recorded desktop/real-phone and automated-test scope; Slice 5 branding is implemented and Development/Test accepted for missing-selector Barrel Hub compatibility. Explicit Report & Track hosted visual acceptance and real Commercial provisioning remain pending on the future isolated target.
- The older [permission matrix](PERMISSIONS.md) and numbered planning documents need current endpoint code and the later executive-first rules alongside them. They do not authorize broad manager access or new functionality.

## Safe development and deployment

Verify the approved source, branch, SHA, tracking state and working tree before implementation. Verify the logical target, actual deployed service SHAs, schema, configuration and isolation before any separately authorized deployment. Never infer Client Production state from a source branch, historical record or another instance. Important infrastructure-dependent actions require safely verified current evidence; documentation-only work does not require a live connection.

Follow the [canonical efficient working protocol](../AGENTS.md#efficient-working-protocol--2026-10-03): an approved feature proceeds autonomously through analysis, implementation, tests, review, documentation and a local commit after successful verification, unless the task explicitly limits editing or committing. Batch low-risk local work within scope; stop for unresolved product decisions, unapproved schema changes and material risks. Group compatible features into releases and reuse valid source-linked evidence instead of repeating unaffected checks. Push, merge, deployment, hosted migrations and infrastructure changes need separate exact-target authorization; current hosted safety gates still apply. Client Production's critical data remain the priority, and Commercial remains separately scoped. The protocol also governs estimates, time budgets and concise reporting. Review automatic deployment triggers before pushing. Keep Client Production promotion separate from Commercial infrastructure work. Deployed historical APIs and explicit migration-mode startup can run migrations; starting an API against a live database is not a read-only inspection. The local Slice 2B.2A candidate defaults to schema verification and requires a separate explicit migration choice; see [release startup policy](ENVIRONMENT-VARIABLES.md#local-slice-2b2a-release-safety-candidate-not-hosted). All existing security, backup and rollback/recovery rules remain in force; destructive work requires impact inspection, backup and rollback/recovery planning. Never expose secrets.

### Development/Test first

All new features, bug fixes, stabilization work and behavioral changes must be implemented and validated in Development/Test first, even when the issue was discovered in Client Production or another customer instance.

Client Production and customer instances must not be used as experimentation or first-validation environments. Investigation of a production incident may use read-only evidence from that production instance, but the fix itself must be developed and tested in Development/Test first.

After Development/Test acceptance, the exact approved change may be promoted separately to Commercial and/or Client Production only through an explicitly authorized, verified and rollback-capable promotion.

An emergency production hotfix may bypass the normal sequence only when explicitly authorized because waiting for the normal Development/Test cycle creates a greater operational or data-safety risk. The hotfix must still be reproduced, tested and reconciled back into Development/Test immediately afterward.

## Context maintenance and freshness

1. Repository documentation is a maintained snapshot, not a substitute for real-state verification. Keep verified implemented behavior distinct from approved future behavior.
2. When a verified material change affects product rules, architecture, authorization, database/schema, infrastructure, environments, deployment strategy, branding, Commercial Clean, backup/recovery or instance topology, update the relevant repository documentation as part of the same controlled workflow.
3. Before an important task is considered complete, explicitly report either **DOCUMENTATION UPDATE REQUIRED** or **DOCUMENTATION IMPACT: NONE**, with a short justification. Do not knowingly leave permanent repository documentation stale.
4. If implementation removes a documented limitation, update or remove the obsolete current-state statement after verification. Preserve dated historical records as history.
5. ChatGPT Project Sources are snapshots/copies of repository documents. Repository documentation remains the source of truth for those copies; real verified repository/infrastructure state remains authoritative.
6. After a committed material change to a document mirrored in ChatGPT Project Sources, remind the Product Owner to refresh that Project Source.

## ChatGPT Project Source Sync

Currently mirrored documents:

- [docs/AI-PROJECT-CONTEXT.md](AI-PROJECT-CONTEXT.md)
- [docs/INSTANCE-AND-BRANDING-ARCHITECTURE.md](INSTANCE-AND-BRANDING-ARCHITECTURE.md)
- [docs/REPORT-TRACK-COMMERCIAL-CLEAN.md](REPORT-TRACK-COMMERCIAL-CLEAN.md)

When any of these documents changes materially and the change is committed or promoted to the shared Development/Test source, remind the Product Owner to refresh the corresponding ChatGPT Project Source from the repository version. Refreshing the Project Source is a separate manual action; do not assume automatic synchronization.

## Detailed documentation

| Topic | Reference |
|---|---|
| Approved isolation and instance strategy | [Instance and branding architecture](INSTANCE-AND-BRANDING-ARCHITECTURE.md) |
| Commercial baseline and onboarding | [Report & Track Commercial Clean](REPORT-TRACK-COMMERCIAL-CLEAN.md) |
| Candidate managed PostgreSQL role/profile and future fingerprint gate | [Managed Supabase CLEAN](MANAGED-SUPABASE-CLEAN.md) |
| Product profiles and approved visual integration | [Branding](BRANDING.md) |
| Deployment evidence and unknowns | [Instance registry](INSTANCE-REGISTRY.md) |
| Environment terminology | [Environments](ENVIRONMENTS.md) |
| Existing implementation and permissions | [Architecture](ARCHITECTURE.md), [permissions](PERMISSIONS.md) |
| Configuration names and operational checks | [Environment variables](ENVIRONMENT-VARIABLES.md), [troubleshooting](TROUBLESHOOTING.md) |
| Release, recovery and validation | [Release/rollback](RELEASE-ROLLBACK.md), [backup/restore](BACKUP-RESTORE.md), [test gate](MVP-TEST-GATE.md) |

## Ant Design Web standard and three-instance close-out — 2026-09-22

Ant Design `6.5.0` is the preferred Web UI library for new controls and reusable interface elements. The shared `TaskDeadlinePicker` is the standard for compatible editable date-time fields. The documented implementation uses `dayjs` `1.11.23`, preserves each existing brand profile, browser-local-to-UTC conversion, validation, authorization, payloads, explicit OK/cancel behavior and clear/reset semantics, and does not prescribe a whole-UI conversion or a new UI library. Standard flows use `minuteStep=5`; blocked-task review scheduling uses `minuteStep=1` to preserve all-minute precision. Existing non-grid minutes are preserved exactly.

The accepted releases below are separate service/deployment records; a documentation commit must not be confused with a deployed Web or API SHA:

| Logical instance | Branch | Accepted Web SHA | Accepted API SHA | Schema | Acceptance |
|---|---|---|---|---|---|
| Development/Test | `feature/task-deadline` | `f1b5e01b7ae65628f23e2679a041120809e9b73b` | `a85c01f43653937e96d91dbc46bed63cbe2ae9fe` | v17 | Product Owner accepted desktop/phone picker behavior |
| Client Production | `owners-release` | `b0e5f459d38f75876b7c064dbac04846d27c1d82` | `b0e5f459d38f75876b7c064dbac04846d27c1d82` | v16 | Product Owner accepted Client UI |
| Report & Track Commercial | `commercial/simple-supabase` | `ba567824a6209d6a3791e93757717e3c44c7d514` | `c2fbfdce8aa4caf95af0c0ec07dfcab098f9b627` | v16 | Product Owner accepted Commercial UI |

The three dated 2026-09-22 recovery checkpoints and archive/hash evidence remain recorded in [BACKUP-RESTORE.md](BACKUP-RESTORE.md); the later pre-v18 database-only checkpoint is separate and does not include Storage binaries. The wrong-target `C:\Backups\BarrelHub\Development-Test\devtest-20260922-101405` remains preserved but is explicitly excluded from the Development/Test recovery set. The 2026-09-22 archive SHA-256 values were recorded where the local archive and its Drive copy were read and compared; no password, secret, customer data or independent Drive restore claim is recorded.

### Browser acceptance remains operational coverage

Automated tests cover the picker state and business behavior. Real-browser acceptance remains required for popup geometry, focus, Escape cancellation and desktop/mobile layout. Repeat it using the isolated local preview procedure documented in the relevant dated release notes; do not treat jsdom Escape limitations as a product behavior change.
