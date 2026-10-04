# Barrel Hub — operational current state

Client Production close-out recorded on 2026-10-04 from the completed 2026-10-03 promotion/diagnostic evidence and explicit Product Owner manual acceptance. No production/provider access or deployment was performed by this documentation task. Actual repository and verified infrastructure state override historical documentation.

## Current accepted Client Production — v18 + Slice C

- Domain: `https://hub.foodstation.ro`; release branch: `owners-release`.
- Accepted application SHA: `c1ac7aa100aa8e67ae652fdf8326316dbb03bf1c`; previous production/source checkpoint SHA: `4ba0fc5d41673add646230453ac140f4113c85ff`.
- API deployment `16108e58-187c-4cad-816e-dccf7af71953` and Web deployment `13dbe738-54c6-4b19-9083-647d3ca64da7`: SUCCESS at the exact accepted application SHA. API health, Web root and current JavaScript asset: HTTP 200; persistent PostgreSQL connected; Nest startup successful; no important errors in inspected build/startup/runtime logs.
- Normal API startup upgraded v16 → v17 → v18. LEGACY provenance, exactly one v17/v18 ledger entry, historical v1–v16 rows/timestamps preserved, v18 predecessor/events/constraints/indexes/security/RLS verified. No manual migration, ledger manipulation, schema downgrade or configuration change.
- Immediate pre/post-release counts and business fingerprints matched: 8 users, 15 Locations, 23 Requests, 22 Tasks, 17 attachments; 38 foreign keys checked and zero relationship/current-pointer orphans. These are deployment-time snapshots, not immutable future live counts.
- Client Barrels Hub branding, renewable authentication, same-origin `/api/v1` routing and domain preserved. No CLEAN initializer, provider profile or First Administrator bootstrap activation.
- Slice B clarification and C1 resolution correction are implemented, deployed and manually accepted. Correction uses the same Task, preserves description/resolution evidence and appends durable `RESOLUTION_CORRECTION` history with existing review authority/self-review restrictions. BLOCKED continuation preserves a future deadline exactly; an expired deadline requires an explicit future replacement, never an automatic extension.
- C2 follow-up is implemented, deployed and manually accepted: accept a RESOLVED predecessor and atomically create a new linked Task, operational event, audit/outbox and canonical Request `payload.assignedTaskId` pointer move. One direct child per predecessor; strictly linear chain; Request remains open/operational. Independent PROBLEM_REPORT only; approval-driven fulfillment excluded. Executive with Location access or exact active Division Manager Location + Division scope only; Location/Department Managers gain no follow-up creation rights.
- Shared `ResolvedTaskReview` supplies Inbox and Task detail. Correction is the same Task report row; follow-up is a new Task row; Request remains one Request row; report columns/order unchanged. Follow-up capability GET is read-only/minimal and does not broaden Request read permission; POST remains authoritative. Memory/nonpersistent follow-up mutation remains unsupported with 503.

### Product Owner manual acceptance — PASS

The Product Owner explicitly confirmed all required manual tests PASS: login/session stability; Location selector according to account authorization; BLOCKED clarification and expired-deadline replacement; RESOLVED close/correction; Inbox/Task consistency; follow-up; refresh/persistence/no unintended duplication; reports/filtering; XLSX export; photo/attachment upload, refresh and retrieval. This is Product Owner acceptance, not browser tests rerun by this documentation task.

### Location / Division investigation — no bug or data loss

The read-only Client investigation found 15 active Locations. The Administrator-labelled EXECUTIVE_MANAGER account had persisted access to exactly Barrels Pub, Barrels Corner and Pescaria Nava. `/locations` correctly follows active catalog plus `users.location_ids`, including for Executive; Divisions correctly follow active Location↔Division mappings. At each of those three Locations, the selectable active Divisions were BUCATARIE, OP HORECA and TEHNIC. Other active Divisions belong to other Location mappings; inactive Divisions remain excluded. No permission/configuration change was performed. These are dated investigation facts, not permanent assignments promised for all accounts.

### Recovery and documentation boundary

The verified pre-upgrade v16 checkpoint is `C:\Backups\BarrelHub\Client-Production\pre-upgrade-v16-20261003-211529`; encrypted archive, integrity/hash, isolated restore and Object Storage evidence are recorded in [BACKUP-RESTORE.md](BACKUP-RESTORE.md#client-pre-upgrade-v16-recovery-boundary--2026-10-03). It is the pre-upgrade recovery boundary, not a post-acceptance v18 backup. Restore could discard newer production writes and requires a separate explicit decision; see [rollback](RELEASE-ROLLBACK.md#accepted-client-v18--slice-c-release-and-rollback-boundary).

This close-out is a local documentation-only commit on a dedicated branch. It does not advance `owners-release`, push or deploy. Project Sources refresh remains pending from the reviewed Client documentation after this commit.

## Historical MVP / Development-Test checkpoint identity — 2026-09-06

| Item | State |
|---|---|
| Normal Windows repository | `C:\Dev\barrels-hub` |
| Development branch | `feature/task-deadline` |
| Stable checkpoint at the **beginning** of Slice 3 | `b8f26d564b61ac2a1d0dae150ec8afc49cb0a1c4` |
| Historical Slice 3 branch | `codex/mvp-stabilization-backup-docs` |
| Slice 3 historical checkpoint | `8c7bd327ca9e4148142325e1cc46c2c7af8cb7a8` — completed, reviewed, committed and promoted |
| Slice 4 historical checkpoint | `08493c4518f819e7cc790a67f67b0aa2f6530c52` — completed, reviewed, committed and promoted |
| Final technical gate candidate / historical gated SHA | `36119baf2c0777bcdad96d84a027e4ce3046f30c` — complete local gate executed on this exact candidate |
| Historical phase | Slice 5 COMPLETE — MVP TECHNICAL GATE PASS; operational sign-off pending at that checkpoint |
| Historical application schema | v16, ledger `public.schema_migrations` |

The SHAs above are historical checkpoints, not evergreen “latest SHA” claims. Authoritative current repository state comes from Git: `git rev-parse HEAD`, `git rev-parse origin/feature/task-deadline`, `git status --short`, and `git rev-list --left-right --count HEAD...origin/feature/task-deadline`. Verify deployment source SHAs separately. Record each resulting promotion SHA in its release record; this document does not predict its own future commit SHA.

## What is implemented

React/PWA Web, modular NestJS API, shared Zod/TypeScript contracts; persistent users and JWT authentication; optional renewable sessions; Admin Users, Locations, Divisions, mappings, memberships and Management Scopes; scoped Task visibility and writes; scoped independent Work Requests; linked approvals, decisions, supersession and fulfillment completion gates; image attachments; generic Web Push with PostgreSQL outbox; Task and Request preview/XLSX reporting; audit and idempotency/concurrency protection.

Membership is assignment eligibility, not management authority. Roles, current user location access and active Management Scopes have distinct purposes. See [permissions](PERMISSIONS.md), not the original role matrix, for current behavior. API authorization is not replaced by hidden Web controls.

Completed stabilization includes Task lifecycle and assignment/responsible divisions, Task and Work Request authorization, Inbox/push security, Admin User mutation + audit transaction safety, Docker context hardening, Slice 2 deterministic PostgreSQL test isolation, Slice 3 operational documentation/synthetic restore proof, Slice 4 targeted AppShell UX stabilization, and the Slice 5 final technical gate. Technical completion does not imply Product Owner acceptance or completed real backups.

## Environments and known deployment evidence

- Local: PGlite by default; PostgreSQL for disposable technical proof. Memory mode is nonpersistent and not a production substitute.
- Development/Test: Railway `talented-wisdom`, environment **named `production`**, services `@barrels/api` and `@barrels/web`. This label is **not Client Production**.
- Client Production: separate, protected `https://hub.foodstation.ro`; DO NOT TOUCH without separate explicit Client Production authorization. A later, separately authorized Client Owners session-stability validation is recorded below; this documentation commit is not a deployment.

User-supplied verified evidence at the Slice 3 base: API deployment SUCCESS, build/startup PASS, PostgreSQL connected, schema v16 ready. Web SKIPPED for that SHA because no relevant Web runtime source changed. This work does not independently revalidate deployment or live variables. See [environment registry](ENVIRONMENTS.md).

### Client Owners session-stability closeout — 2026-09-17

User-supplied production evidence for `https://hub.foodstation.ro` confirms **CLIENT OWNERS SESSION STABILITY — PASS** after the Web build API base was corrected from a separate public Railway API domain to `/api/v1`, while the instance-specific internal proxy remained in place. Renewable Web/API modes stayed enabled. Following the 15-minute access-token expiry, same-host refresh returned HTTP 200, `/me` succeeded immediately afterward, authenticated Tasks/Inbox/notification requests continued successfully, and later refreshes also returned HTTP 200.

Client schema remained v16; no database migration was required. The detailed configuration names, secret-handling rule and rollback order are recorded in [renewable Web authentication](12-renewable-web-auth-dormant.md#client-owners--incident-și-validare-production-2026-09-17). This is accepted user-supplied production evidence, not a live infrastructure check performed by this documentation edit.

### Client Owners persisted Location catalog and recovery checkpoint — 2026-09-17

The Client Owners branch is `owners-release`. Its verified application/recovery source baseline for this checkpoint is `22db005dddadb6e1671404295ae065f1dfe13e43`, schema v16. Later docs-only commits may advance branch HEAD without changing this baseline or deployed application code. The operational Location catalog uses persisted Locations; the location-catalog production fix was promoted and manually accepted in Production. Authorization remains explicit: `users.location_ids` controls operational Location visibility/access; creating a Location does not grant access automatically; `EXECUTIVE_MANAGER` does not receive global operational Location access automatically; memberships and Management Scopes do not replace `users.location_ids`; and inactive or nonexistent Locations remain rejected for new operational work where required.

The preferred checkpoint at that historical release was `C:\Backups\BarrelHub\Client-Production\barrels-hub-client-prod-20260917-190445`, **VERIFIED LOCAL RECOVERY CHECKPOINT — RESTORE-TESTED**. Source archive, Git bundle and PostgreSQL recovery archive verification; isolated restore; and application-aware verification all passed. Object Storage is included: attachment-to-Storage mapping passed, required-object and application-owned-orphan counts were both zero, and Storage size/checksum verification passed. Checksum coverage, ACL security and secret scan passed; previous backups remain preserved.

The associated AES-encrypted archive `client-owners-recovery-20260917-190445.7z` passed its local 7-Zip test with **Everything is Ok**. Google Drive encrypted-copy synchronization was confirmed by the Product Owner; off-site byte-level/hash identity was not independently reverified for that historical archive. This records historical recovery evidence only: it neither independently verifies that Drive hash nor claims that Google Drive itself was restore-tested.

### Accepted final Railway verification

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

## Remaining stabilization and recovery status

- Slice 3: COMPLETE. Operational documentation and **synthetic disposable** database restore drill PASS: PostgreSQL 17.11, schema v16 → v16, real pg_dump / pg_restore, all 17 table counts/fingerprints matched, relationships/orphans, sequences, RLS/ACL and audit/outbox PASS; cleanup PASS. **SYNTHETIC RESTORE PROOF != REAL DEVELOPMENT/TEST BACKUP.** See [backup/restore and drill evidence](BACKUP-RESTORE.md).
- Slice 4: COMPLETE. AppShell badge polling stabilized with per-endpoint and cross-context single-flight, no polling-only serialized request storm, stale success/error isolation, semantic role/location context normalization, transient-error state preservation, recovery, and StrictMode/unmount safety. Focused Escape/focus improvement completed; bottom navigation investigated, with no demonstrated code change required.
- Slice 5: **COMPLETE — MVP TECHNICAL GATE PASS**. Complete local gate and subsequent independent ChatGPT Railway verification PASS; final technical evidence is recorded above against the historical gated SHA.
- OPERATIONAL SIGN-OFF PENDING: real Development/Test DB backup **NOT EXECUTED**; real Development/Test object/attachment backup **NOT EXECUTED**; Product Owner manual sign-off **PENDING**. The later, separately authorized Client Owners recovery checkpoint is recorded above; it does not authorize further Client Production access.
- Backup frequency, retention, RPO/RTO and object-backup automation remain explicit operational decisions, not completed capabilities.

## Final technical verdict and classification

**MVP TECHNICAL GATE PASS — DEVELOPMENT/TEST READY AS MVP STABLE CANDIDATE**

- **TECHNICALLY DONE: YES.**
- **OPERATIONAL SIGN-OFF PENDING: YES.** Real Development/Test DB backup **NOT EXECUTED**; real attachment/object backup **NOT EXECUTED**; Product Owner manual validation **PENDING**. The separately authorized Client Owners recovery checkpoint above records the current Client recovery status only.
- **Client Production (`https://hub.foodstation.ro`):** protected and separately authorized. The 2026-09-17 Client Owners session-stability record above documents a later production validation; this documentation commit performed no deployment. Development/Test technical completion does **not** by itself authorize a Client Production release.

Demonstrated non-blocking **POST-MVP** technical debt: main Web bundle code splitting; Vite future config-loader compatibility warning; PWA `inlineDynamicImports` deprecation. Caddyfile formatting cleanup is not added as a finding because it was not observed in the final local gate. No security or data-correctness defect is deferred under this classification.

## Historical MVP Product Owner manual checklist

**HISTORICAL MVP PRODUCT OWNER SIGN-OFF — PENDING at that checkpoint.** This earlier checklist is not the status of the accepted Client v18 release recorded above. The technical gate alone did not mark these checks complete:

- Login/logout; Inbox and badge updates; report a problem/request; assignment.
- Task lifecycle; blockage; resume/reassign; linked approvals; completion/photos.
- Task reports; Request reports; XLSX exports.
- Admin Users; Locations; Divisions; memberships; Management Scopes.
- Mobile final actions; bottom navigation; keyboard; zoom; safe-area behavior.

## Safe continuation

1. Read this page, [architecture](ARCHITECTURE.md) and the relevant runbook.
2. Confirm logical environment, approved base SHA, clean working tree, branch and origin. Stop on unexpected state.
3. Follow [release/rollback](RELEASE-ROLLBACK.md); obtain separate approval for live writes, credentials, deployments or Client Production.
4. Never use a restored snapshot with delivery workers or live object credentials enabled until isolation and access have been reviewed.
5. Preserve evidence outside chat; no dump, token, PIN, private key or live environment values in Git.

## Documentation map

[Architecture](ARCHITECTURE.md) · [Permissions](PERMISSIONS.md) · [Environments](ENVIRONMENTS.md) · [Variable inventory](ENVIRONMENT-VARIABLES.md) · [Release/rollback](RELEASE-ROLLBACK.md) · [Backup/restore](BACKUP-RESTORE.md) · [Troubleshooting](TROUBLESHOOTING.md) · [Test gate](MVP-TEST-GATE.md).

Numbered 01–10 documents are preserved historical plans/decisions, not current operational authority. [Push details](11-generic-web-push.md) and [renewable auth](12-renewable-web-auth-dormant.md) are subsystem references; deployment activation must still be verified separately.

## Client Ant Design close-out — 2026-09-22

Ant Design `6.5.0` with `dayjs` `1.11.23` is the preferred Web standard for new controls. The shared `TaskDeadlinePicker` is the standard for compatible editable date-time fields; standard flows use `minuteStep=5`, while exact-minute flows such as blocked-task review scheduling explicitly use `minuteStep=1`. Existing non-grid minutes, browser-local-to-UTC conversion, validation, payloads, confirmation/cancellation, clear/reset behavior, Client branding and PWA behavior remain preserved. Real-browser desktop/mobile acceptance remains required for popup geometry and focus-sensitive behavior.

Historical Client Production accepted release: branch `owners-release`, Web/API SHA `b0e5f459d38f75876b7c064dbac04846d27c1d82`, schema v16. Its recovery checkpoint was `C:\Backups\BarrelHub\Client-Production\barrels-hub-client-prod-20260922-082236`; detailed database, Storage and archive evidence is in [BACKUP-RESTORE.md](BACKUP-RESTORE.md). This historical record is separate from Development/Test and Commercial; the current accepted Client release is v18 above.
