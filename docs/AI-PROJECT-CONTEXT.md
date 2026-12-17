# Project orientation: Barrel Hub and Report & Track

## Commercial C+ · 17 decembrie 2026 · exclusiv local

Product Owner a acceptat vizual interfața locală. [Identitatea PWA Commercial](COMMERCIAL-PWA-IDENTITY.md) este pregătită pentru evaluare. Excepția separată Development/Test acoperă exclusiv pictogramele și numele de instalare.

[Raportul de calificare](COMMERCIAL-CPLUS-QUALIFICATION.md) identifică sursa, limitele, diferențele față de laborator, repornirea și revenirea. C+ se activează doar în profilul Web `report-track`. Pentru Development/Test și Client Production se păstrează Barrels Hub și se verifică fiecare referință local, fără intervenții găzduite. Funcțiile de autorizare, contractele, API-ul și identitatea PWA rămân comune. Istoricul de mai jos se referă la etape anterioare. Lansarea C+ și acceptarea fizică rămân separate.

## Commercial AI v3 și PWA Share Target · candidat local · 13 decembrie 2026

Un candidat consolidat a fost calificat local peste baseline-ul Commercial. Promovarea așteaptă aprobarea SHA-ului exact. [Calificare, control financiar și revenire](COMMERCIAL-AI-V3-PWA-QUALIFICATION.md)

- Context status: MAINTAINED
- Last context review: 2026-11-19 (Commercial v20 hosted readback and isolated consolidated v21 preparation)
- Repository source of truth: YES
- ChatGPT Project Sources require refresh after relevant repository changes.

The real repository and infrastructure state override historical values recorded in documentation.

## Commercial v21 preparation, 2026-11-19

Commercial currently serves API 70ec476 and Web 1b91a58 on LEGACY v20. The local v21 integration preserves Report & Track branding, verified PostgreSQL TLS, renewable sessions and three existing Push subscriptions. The historical Commercial archive passed an isolated public-schema restore and migration. The future maintenance window requires a fresh recoverable checkpoint. [Manifest, evidence and Commercial rollback](COMMERCIAL-CONSOLIDATED-V21-PREPARATION-20261119.md)

## Historical Commercial BEGIN/safe diagnostics, 2026-11-16

`codex/commercial-begin-safe-logs-20261116` ports only the validated `56494d3` runtime correction onto baseline `e24a1e8`, preserving strict TLS/CA/hostname verification, Commercial read-only LEGACY v20 startup and Push initialization after listen. The full reference tree is not the Commercial candidate. Local focused verification: 257/257 tests, typecheck/build and security/scope review PASS; prior 315-test reference evidence is reused separately. No schema, Web, API/auth contract, dependency or hosted change. Installation needs separate authorization for the new commit and Commercial-specific recovery/maintenance gates. See [scope, exact tests, remaining gates and rollback](COMMERCIAL-BEGIN-SAFE-LOGS-20261116.md). Older hosted snapshots below retain their dated provenance and were not reverified in this local task; Project Sources refresh remains pending.

## Historical Commercial v20 TLS preparation — 2026-11-05

At that dated preparation, Commercial's API was the separate TLS-only v18 release; the v20 integration and guarded migration were local. That historical migration plan is not a step for the new no-migration BEGIN correction. The v20 startup contract retains strict TLS and read-only verification; Push begins after listen. See [historical candidate and release gates](COMMERCIAL-V20-TLS-RELEASE-20261105.md).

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

The approved commercial evolution is **Report & Track**, using one codebase with separate deployments, databases, Object Storage, secrets, domains and brand profiles. Existing Client Production keeps its legacy presentation until a reviewed, explicitly promoted change. Development/Test is separate; a provider environment named `production` does not establish its business classification. Report & Track Commercial has the dated checkpoint evidence below; future customer Production instances remain separate intended targets, not existing resources certified by these documents.

The Commercial Clean presentation target starts with one Executive/Administrator, zero active operational Locations, three inactive legacy technical Location rows, and no Divisions/mappings/memberships/scopes or operational data. The inactive seeds remain after normal v1-v16 initialization and a separate Administration deactivation step. Configure the customer's real organization together, then create the first scenario. Never populate it from a Client Production backup or enable demo users. See the [exact baseline and implementation gaps](REPORT-TRACK-COMMERCIAL-CLEAN.md).

The local Commercial integration candidate restores the Development/Test Organization view: inactive Locations remain visible and authorized administrators can reactivate them. Location creation and existing backend access rules remain unchanged. This describes the local candidate, not the deployed Commercial instance.

Commercial Clean v1 presentations are Product Owner/operator-controlled. Prospect self-service accounts, unattended trials and unrestricted public prospect access are not approved; they require a separate Product Owner decision and authentication/security review. This rule does not redesign authentication or claim implemented access controls.

## Current Commercial recovery checkpoint — 2026-09-17

The Commercial branch is `commercial/simple-supabase`. Its verified application/recovery source baseline for this checkpoint is `c098b3f10d7c5d95ce6ac2c6b4d50d8d9750295f`, schema v16. Its deployed Web SHA is `f8095d5ad816008c62d2e51b3de2b483452a12df`; its deployed API SHA is `c2fbfdce8aa4caf95af0c0ec07dfcab098f9b627`. Later docs-only commits may advance branch HEAD without changing this baseline or either deployed service SHA.

The current preferred Report & Track Commercial recovery checkpoint is `C:\Backups\BarrelHub\Report-Track-Commercial\report-track-commercial-20260917-104436`, **VERIFIED LOCAL RECOVERY CHECKPOINT — RESTORE-TESTED**. Source archive, Git bundle and PostgreSQL dump verification; isolated restore; application-aware verification; and zero unexplained aggregate differences all passed. Storage was empty, so no binary Object Storage backup was required for this checkpoint. Checksum and checksum-sidecar verification, ACL/security evidence and preservation of earlier Commercial checkpoints all passed.

The associated local encrypted archive is `report-track-commercial-recovery-20260917-104436.7z`, using 7zAES; its local 7-Zip test passed with **Everything is Ok**. Google Drive encrypted-copy synchronization was confirmed by the Product Owner; off-site byte-level/hash identity was not independently reverified. This does not claim independent Drive hash verification, Drive restore testing, or provider backup/PITR certification.

### Historical Commercial recovery checkpoint — 2026-09-16

At that date, `C:\Backups\BarrelHub\Report-Track-Commercial\report-track-commercial-20260916-192903` at `c2fbfdce8aa4caf95af0c0ec07dfcab098f9b627` was the preferred **VERIFIED LOCAL RECOVERY CHECKPOINT — RESTORE-TESTED** record. Its source archive, Git bundle, v16 PostgreSQL dump, empty Storage result, isolated restore, zero aggregate differences, application-aware verification and 18-artifact checksum evidence remain preserved as historical/fallback evidence. The 2026-09-12 checkpoint remains the earlier historical, not-restore-tested fallback.

**Production visual acceptance after `254b286`: PASS**, reported by the Product Owner for the [Organization and Inbox controls](REPORT-TRACK-COMMERCIAL-CLEAN.md#commercial-checkpoint-and-visual-acceptance--2026-09-12). Earlier dated candidate/Slice source-only and acceptance-pending records remain historical; this later evidence supersedes them only for the checks explicitly recorded.

### Historical Commercial recovery checkpoint — 2026-09-12

On `commercial/simple-supabase`, local source and remote both matched `254b2862d45aa186f91c8bc67d4c22b20eab27f0` at that checkpoint. Status: **VERIFIED LOCAL RECOVERY CHECKPOINT — NOT RESTORE-TESTED**. The [historical backup record](BACKUP-RESTORE.md#report--track-commercial-checkpoint--2026-09-12) preserves its local path, verified tracked-source archive, full branch-history bundle, PostgreSQL custom dump, migrations 1–16, 17 application tables and checksum PASS. No object backup was required at that checkpoint; credentials/secrets remain separately held. The Product Owner-reported encrypted 7z copy remains historical custody evidence and is not a database restore test.

## Simple commercial candidate

**Product Owner decision, 2026-09-11:** `commercial/simple-supabase` is a local development candidate based on `789fabf59f9effbd819123a09e398779e5d4e51f` (accepted Slice 1, schema v16). It retains the approved independent Web guidance/access-refresh and branding product updates. Original feature test/deployment records are historical evidence, not proof of this recombined candidate or a new deployed SHA.

Commercial provisioning will use a new isolated Supabase project and the ordinary PostgreSQL application path. CLEAN initialization/provenance, `DATABASE_PROVIDER_PROFILE`, `supabase-clean-v1`, managed provider fingerprinting/certification, dedicated managed application-role verification and CLEAN-only First Administrator bootstrap are abandoned for this candidate. The previous work remains preserved on `feature/supabase-real-fingerprint-complete` at `ed82d21843ac7083c2cda5ad73401748a27dc057`; it is not merged here. This is a development branch, not a permanent customer-specific code fork.

The existing v1-v16 startup/migrations remain unchanged. Three legacy Location seeds and their startup checks remain; inactive seed rows pass subsequent startup verification. The [first-Executive operator command](FIRST-EXECUTIVE-OPERATOR.md) now creates the single initial account through existing identity/audit services on an already initialized empty v16 database, without migrations, seed changes or a public endpoint. At the 2026-09-11 source checkpoint, it was locally validated and awaiting review/hosted execution; the later commercial checkpoint above records the observed installation state. After provisioning, the operator logs in and deactivates BP/RN/CP using existing Administration. No cloud resources, live SQL, push or deployment are authorized by this source work. Existing instance isolation, backend authorization, operator-controlled presentation and separate customer Production rules remain in force.

## Slice 1: operational Location catalog

**Implemented in Slice 1:** PostgreSQL/PGlite operational Location existence and listing use persisted organization data through the existing repository. New active Locations created in Administration can participate in Request creation, assignment/assignee lookup and scoped filters/reports when the actor has explicit legitimate location access and satisfies the applicable backend policy. Creating a Location grants no access automatically; empty access returns zero operational Locations. Inactive/nonexistent Locations are rejected for new work where required, while historical read/replay policies remain unchanged. See the [runtime architecture](ARCHITECTURE.md#organization-and-work).

**Historical pre-provisioning follow-up:** review and separately authorized target execution of the first-Executive command, manual seed deactivation, and hosted acceptance of the integrated product were pending at the 2026-09-11 source checkpoint. The 2026-09-12 commercial record above supplies later installation and scoped visual evidence. Slice 1 leaves database initialization unchanged; the later operator command preserves that behavior. See the [remaining implementation gaps](REPORT-TRACK-COMMERCIAL-CLEAN.md#current-implementation-gaps).

Slice 1 source and tests were verified on **2026-09-09** on `feature/report-track-location-catalog`, based on `3ad6fc168acde1015954ec8829cc8aac94d097ad`. Development/Test promotion to `e84673bbacf6998c1be4251917e6925ff59a46ac`, successful API deployment and Product Owner manual acceptance are now recorded in the [dated Slice 1 close-out](INSTANCE-REGISTRY.md#developmenttest-slice-1-close-out). Web deployment was skipped for that promotion; the existing Web remains successful. This is not Client Production or Commercial Clean deployment evidence.

## Slice 4: Commercial Clean Start UX

**2026-09-10 — IMPLEMENTED / LOCAL TESTS PASS; NOT PROMOTED.** The isolated `feature/report-track-clean-start-ux` branch starts at approved shared source `db0c4049b4a9bc5d2f05b0e203c0527d226741b7`. [Slice 4](SLICE-4-CLEAN-START-UX.md) adds one Executive Home card after a confirmed empty Administration Location catalog, contextual organization/user guidance and a compact Create Request view after confirmed empty authorized Location options. Failed reads are unknown, never empty. Guidance derives from persisted responses, without a wizard, new route, progress flags or CLEAN/LEGACY frontend flag.

The [R1–R3 corrections](SLICE-4-CLEAN-START-UX.md#r1r3-freshness-corrections) reject superseded catalog/editor responses and derive empty guidance only from the latest successful current-context load. Create Request retains the same user's draft Location through transient revalidation failure while submission remains blocked; retry preserves an authorized choice or requires explicit reselection if access was removed. A different principal cannot inherit that Location draft. The original reviewed implementation commit remains preserved; these are local corrections, not runtime acceptance.

The subsequent [Organization recovery correction](SLICE-4-CLEAN-START-UX.md#organization-conflict-recovery-correction) checks a mutation's captured session/read-generation eligibility before starting conflict recovery. Obsolete callbacks cannot supersede newer pending or successful reads, apply loading/error state or finalize newer work. Current recovery still reloads, with an actionable retry on failure. This fix is local to Organization; shared guard, Users and Create Request production code are unchanged.

After an explicit own-Location access save, the Administrator can choose **Reîncarcă accesul**. The existing authentication restoration verifies the principal with the server; no local access grant is inferred. A transient reload failure preserves the confirmed save and last verified session view with retry. Invalid sessions use existing authentication handling. Membership and Management Scope remain separate, backend authorization is unchanged, and server-authorized personal/history records remain visible under existing policies.

After the Organization recovery correction, Web typecheck/build and two full Web runs passed (61 files, 1006 tests each), including nine new recovery cases and retained R1–R3/failed-Division-create coverage. No API, contracts, migration, environment or dependency changes were needed. The repository has no configured real-browser acceptance tooling; mounted tests and responsive CSS review do not prove browser geometry. Desktop and 320/360/390px manual acceptance remain pending after separately authorized promotion. No live database, Client Production, Storage or hosted configuration was accessed or changed; this source work is not Development/Test runtime PASS or Commercial provisioning evidence.

## Slice 5: product branding profiles

**2026-09-10 — IMPLEMENTED LOCALLY / PRODUCT OWNER REVIEW PENDING.** From shared base `88552330359abff6e9785b836dc1538d8d35461f`, [Slice 5](SLICE-5-BRANDING-PROFILES.md) adds `barrel-hub` and `report-track` presentation profiles. Web build-time `VITE_BRAND_PROFILE` and API startup `BRAND_PROFILE` are non-secret exact selectors. Missing preserves Barrel Hub; explicitly invalid values fail. API consumption is limited to XLSX filename prefixes and rejects invalid configuration before normal database/worker startup hooks.

Barrel Hub retains its naming variants, artwork, warm palette and layout. Report & Track has the approved logo, separately generated icons, limited navy/blue/green tokens, a compact authenticated header using a transparent PNG derived locally from the supplied original beside the signed-in user's name, and unchanged light Login/recovery artwork. HTML, PWA and Web-worker push use the same selected Web profile. Existing Home/workflows/navigation, auth, authorization, contracts, technical identifiers and database/Storage behavior remain unchanged; no migration or new dependency.

Development/Test remains the Barrel Hub baseline by default. During the original Slice 5 source work, no live variables, Railway, Client Production, database or Storage were accessed or changed; no push/deployment occurred, and Commercial Report & Track was not yet deployed. The later commercial checkpoint above records scoped hosted acceptance. Local tests and source are distinct from hosted/manual acceptance, especially installed-PWA updates and exact mobile geometry. The [instance registry](INSTANCE-REGISTRY.md) retains separately verified deployed SHAs.

## Verified source observation and historical differences

Repository inspection on **2026-09-09**, after fetching origin, verified the Development/Test source `origin/feature/task-deadline` at **`f9d77c13d20234c61d93fb89b4f45bc32ab4c924`**. This is the original documentation source observation, not an evergreen latest SHA or a live deployed SHA. No live infrastructure was inspected during that original documentation task; later verified Development/Test source and deployment evidence is recorded separately in the [instance registry](INSTANCE-REGISTRY.md#developmenttest-slice-6a-close-out). Other instances require separate evidence.

The earlier Client release audit used `codex/client-v16-20260908` at `17037fa9161b728ee3050a0c23a81d00cb7e1459`. Its file tree matched the Development/Test source, but its commit history was different. It was not selected as this documentation base.

Historical records remain intact:

- [PROJECT-CURRENT-STATE.md](PROJECT-CURRENT-STATE.md) records an earlier technical gate with manual sign-off and a real Development/Test backup pending. Its branch/phase labels and test counts are dated evidence.
- A later closeout on `origin/docs/manual-testing-stabilization-closeout`, commit `c139cf9f3f94a8280bbf80198b9637190ba056f4`, records manual stabilization closed and a completed Development/Test database backup for the application checkpoint above. That documentation commit is not an application release. Its file is not present on this source line; inspect it without switching branches with `git show c139cf9f3f94a8280bbf80198b9637190ba056f4:docs/manual-testing-stabilization-closeout-2026-09-07.md`.
- That later backup evidence does not establish a binary Storage backup, a restore test of the real archive, or current backup coverage. Do not erase earlier dated evidence or treat any of it as current Production verification.
- [ARCHITECTURE.md](ARCHITECTURE.md) describes the database-backed operational catalog alongside unchanged legacy v12 seed/startup requirements. The simple commercial candidate uses the bounded first-Executive operator command followed by manual seed deactivation; it excludes CLEAN initialization and provider fingerprinting.
- The older [permission matrix](PERMISSIONS.md) and numbered planning documents need current endpoint code and the later executive-first rules alongside them. They do not authorize broad manager access or new functionality.

## Safe development and deployment

Verify the approved source, branch, SHA, tracking state and working tree before implementation. Verify the logical target, actual deployed service SHAs, schema, configuration and isolation before any separately authorized deployment. Never infer Client Production state from a source branch, historical record or another instance. Important infrastructure-dependent actions require safely verified current evidence; documentation-only work does not require a live connection.

Follow the [canonical efficient working protocol](../AGENTS.md#efficient-working-protocol--2026-10-03): an approved feature proceeds autonomously through analysis, implementation, tests, review, documentation and a local commit after successful verification, unless the task explicitly limits editing or committing. Batch low-risk local work within scope; stop for unresolved product decisions, unapproved schema changes and material risks. Group compatible features into releases and reuse valid source-linked evidence instead of repeating unaffected checks. Push, merge, deployment, hosted migrations and infrastructure changes need separate exact-target authorization; current hosted safety gates still apply. Client Production's critical data remain the priority, and Commercial remains separately scoped. The protocol also governs estimates, time budgets and concise reporting. Review automatic deployment triggers before pushing. Keep Client Production promotion separate from Commercial infrastructure work. Deployed historical APIs and explicit migration-mode startup can run migrations; starting an API against a live database is not a read-only inspection. The local Slice 2B.2A candidate defaults to schema verification and requires a separate explicit migration choice; see [release startup policy](ENVIRONMENT-VARIABLES.md#local-slice-2b2a-release-safety-candidate-not-hosted). All existing security, backup and rollback/recovery rules remain in force; destructive work requires impact inspection, backup and rollback/recovery planning. Never expose secrets.

### Development/Test first

All new features, bug fixes, stabilization work and behavioral changes must be implemented and validated in Development/Test first, even when the issue was discovered in Client Production or another customer instance.

Client Production and customer instances must not be used as experimentation or first-validation environments. Investigation of a production incident may use read-only evidence from that production instance, but the fix itself must be developed and tested in Development/Test first.

After Development/Test acceptance, the exact approved change may be promoted separately to Commercial and/or Client Production only through an explicitly authorized, verified and rollback-capable promotion.

An emergency production hotfix may bypass the normal sequence only when explicitly authorized because waiting for the normal Development/Test cycle creates a greater operational or data-safety risk. The hotfix must still be reproduced, tested and reconciled back into Development/Test immediately afterward.

Follow analysis → plan → isolated branch → implementation → focused tests → full relevant tests → review → commit → later controlled deployment. Review automatic deployment triggers before pushing. Keep Client Production promotion separate from Commercial infrastructure work. API startup runs migrations; running it against a live database is not a read-only inspection. Destructive work requires impact inspection, backup and rollback/recovery planning. Never expose secrets.

## Proven path first

Before designing a workflow, script, provisioning method, deployment procedure, recovery process, database operation or operational workaround, determine whether the same or a substantially similar task has already succeeded in this project. **Reuse the proven working path by default.** Use this priority order:

1. Known working project path.
2. Smallest safe adaptation of that path.
3. New procedure.
4. New architecture.

Do not replace a proven workflow because another method is technically possible, appears more elegant or is easier to invent from scratch. Before deviating, explicitly state the concrete blocker, why deviation is necessary, additional risk, additional complexity, expected additional time and rollback/fallback. **Without a concrete blocker, do not deviate.**

If a supposedly simple operation encounters more than 1–2 unexpected tooling, environment or mechanical problems, **STOP** trying variants and reassess. Re-check previous project runbooks, repository history, existing deployment configuration, actual infrastructure and the prior successful operating procedure within the authorized scope. Reuse the established path unless a demonstrated blocker requires deviation.

Debug through **SYMPTOM → EVIDENCE → ROOT CAUSE → SMALLEST FIX → VERIFY**. A failed first attempt alone does not justify changing the workflow or architecture.

Before important operations, verify the actual repository, branch, HEAD, working tree, deployment state, database state and relevant configuration for the authorized target. Real code and infrastructure override stale documentation or old AI conversation context. Confirm a proven path against current real project state before reuse; never copy stale procedures blindly. Documentation-only work does not require live infrastructure access.

### Manual-operation simplicity

Do not ask the Product Owner to manually reproduce infrastructure behavior when an existing project tool, deployment platform, script or proven workflow already performs the operation safely. Prefer existing project automation over long manual terminal procedures. If a proposed manual procedure is more complicated than the previously successful project procedure, **STOP and justify the deviation before continuing**.

When an operation has already succeeded through the project's deployment/infrastructure workflow, reuse it; do not invent a parallel local/manual workflow without a concrete blocker.

## Time / cost control gate

Apply this gate together with **Proven path first**. **For every technical operation or user action requested from the Product Owner, communicate an estimated duration before the step starts**, even when the operation is small. Use a simple range such as **1–2 minutes**, **5–10 minutes** or **15–30 minutes**. When several steps form one workflow, also give an estimated total duration when useful. If the estimate changes materially while working, state the revised estimate and why.

Apply this gate together with **Proven path first**. Before recommending or starting work likely to exceed approximately 20–30 minutes, establish and communicate to the Product Owner:

1. The exact problem.
2. Why it needs to be solved now.
3. The expected benefit.
4. The risk if deferred.
5. The estimated duration.
6. The maximum time budget.
7. Concrete success criteria.
8. The stopping condition.
9. A simpler fallback.

Explain whether the expected benefit justifies the time/cost before starting. At the time budget or stopping condition, or after approximately 1–2 meaningful unsuccessful analysis/fix/review cycles, **STOP and reassess**. Do not continue open-ended investigation loops or move from mechanism to mechanism without resolving the concrete blocker and reconsidering the proven path or simpler fallback.

Engineering priorities remain data protection → security → correctness → rollback → stability → simplicity. Security work must remain proportional to actual product risk and commercial value. **Time and cost are explicit engineering constraints; a technically possible investigation is not automatically justified.** These operating rules do not waive safety requirements, unresolved blocking findings or separate target-specific authorization for database, infrastructure, push or deployment actions.

For short steps, the minimum required time communication is the **estimated duration**. For longer, risky or multi-stage work, include the full control gate above. Do not hide uncertainty: estimates are planning ranges, not guarantees.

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
