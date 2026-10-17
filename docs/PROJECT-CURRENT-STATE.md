# Barrel Hub — operational current state

As-built reference updated on 2026-10-17 for the Development/Test BLOCK authorization security release on v18. Deployment and safe smoke checks passed. The Product Owner manually verified authenticated login and the Task list, and confirmed the BLOCK UI action is visible. Full manual functional acceptance is DEFERRED until the complete MVP is implemented. Earlier accepted Slice C and stabilization evidence remains historical. Actual repository and verified infrastructure state override stale documentation. This is an operational map, not a product roadmap or a claim that every business flow has passed manual acceptance.

## Checkpoint identity

| Item | State |
|---|---|
| Normal Windows repository | `C:\Dev\barrels-hub` |
| Development branch | `feature/task-deadline` |
| Stable checkpoint at the **beginning** of Slice 3 | `b8f26d564b61ac2a1d0dae150ec8afc49cb0a1c4` |
| Historical Slice 3 branch | `codex/mvp-stabilization-backup-docs` |
| Slice 3 historical checkpoint | `8c7bd327ca9e4148142325e1cc46c2c7af8cb7a8` — completed, reviewed, committed and promoted |
| Slice 4 historical checkpoint | `08493c4518f819e7cc790a67f67b0aa2f6530c52` — completed, reviewed, committed and promoted |
| Final technical gate candidate / historical gated SHA | `36119baf2c0777bcdad96d84a027e4ce3046f30c` — complete local gate executed on this exact candidate |
| Current phase | Slice 1 BLOCK authorization security fix deployed; Product Owner login/Task-list checks PASS and BLOCK action visible. Full manual functional acceptance DEFERRED until complete MVP implementation. Earlier v18 + Slice B and Slice C acceptance preserved |
| Application schema | Development/Test v18; accepted max ledger version 18, one v17 row and one v18 row |
| Verified Development/Test source release | `c967a34ccf9f3d6b51b0c36ab9bd5bf98cf9c2e4`, pushed from `00c8b383a155cec53b12f74572d5964dad96ef5a` as one fast-forward commit |
| Verified deployed Web / API | Web `00a2621e17685834ab10763fd79abf13d43159b6` unchanged; API `c967a34ccf9f3d6b51b0c36ab9bd5bf98cf9c2e4`; startup reports v18, no new migration |

The SHAs above are historical checkpoints, not evergreen “latest SHA” claims. Authoritative current repository state comes from Git: `git rev-parse HEAD`, `git rev-parse origin/feature/task-deadline`, `git status --short`, and `git rev-list --left-right --count HEAD...origin/feature/task-deadline`. Verify deployment source SHAs separately. Record each resulting promotion SHA in its release record; this document does not predict its own future commit SHA.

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
