# Commercial v18 + Slice C release preparation — 2026-10-04

## Status and identity

**COMMERCIAL v18 + SLICE C — DEPLOYED AND PRODUCT OWNER MANUALLY ACCEPTED, 2026-10-04.** Historical preparation/rehearsal evidence below remains intact. This documentation close-out uses supplied acceptance evidence without live access or production changes.

## Accepted Commercial release — 2026-10-04

- Production branch: `commercial/simple-supabase`; accepted API/Web application SHA `4fe2a92e05db0b00d6f772ff6fcd2adc41ae39f2`.
- API deployment `5244ab84-6f7c-4f06-9a70-31794d048d66`: SUCCESS at that SHA; health HTTP 200, persistent PostgreSQL, schema v18 ready.
- Web deployment `4b01df3d-fcb1-49d7-89e5-7b02b785f487`: SUCCESS at that SHA; root/current JS HTTP 200. No important startup/runtime errors observed in the accepted checks.
- Normal application migration **v16 → v17 → v18 PASS**, v17 LEGACY provenance PASS. No manual migration or ledger manipulation.
- Report & Track branding, renewable authentication and public API routing preserved. Attachments, S3/Object Storage and demo users remain disabled. No configuration or permission changes in this close-out.

### Manual database acceptance

Product Owner supplied Commercial Supabase SQL Editor verification: **OVERALL 43/43 checks PASS**. This is manual post-migration evidence, not a query performed during documentation work.

- Migration count/max 18, exactly one v17 and one v18; historical v1–v16 timestamps unchanged.
- `schema_initialization` present with one LEGACY receipt and NULL baseline fields; `task_operational_events` present; nullable UUID `tasks.predecessor_task_id` with no default correct.
- Required v18 constraints present/validated; indexes present/ready/valid with expected uniqueness; RLS/security PASS for both new tables.
- Zero unvalidated public foreign keys; all eight checked orphan counts zero.
- Verification-time counts: users 1, Locations 3, Requests 0, Tasks 0, attachments 0, operational events 0. These are dated aggregates, not permanent empty-data requirements.

### Product Owner manual acceptance

**PASS:** the Product Owner manually tested the deployed Commercial application and confirmed it is fully functional. Relevant smoke verification covered login/session, navigation, Create Request UI, Inbox, Tasks, Reports, Admin and Report & Track branding; no important runtime/UI issue observed. No additional populated workflow test cases are inferred beyond the supplied acceptance.

Attachments were not expected/tested as an enabled capability because Commercial intentionally keeps attachments disabled.

### Accepted recovery / rollback boundary

Approved checkpoint: `C:\Backups\BarrelHub\Report-Track-Commercial\commercial-20260922-101405`, schema v16; isolated restore PASS; artifact checksums **7/7 PASS**. Encrypted recovery archive and verified local/Drive hash match preserved; explicit **NO-STORAGE scope**, historical attachments 0. Earlier backups preserved. No archive password or credentials are recorded.

Accepted pre-upgrade session-only variance: `auth_refresh_tokens` checkpoint 18 versus live preflight 21. No business-data drift identified; exact full database parity is not claimed. Refresh-token/session variance was accepted as non-business data.

Old Commercial code startup/read compatibility on the migrated v18 clone passed; old-code write compatibility is **not exhaustively certified** and code-only rollback is not universally guaranteed. Schema downgrade is **not** normal rollback. DB restore requires separate explicit authorization and may discard post-checkpoint session/token state and any newer writes. The checkpoint is the pre-upgrade recovery boundary, not a zero-loss guarantee.

Documentation close-out is local on `docs/commercial-v18-closeout`; Project Sources refresh remains pending. No push or deployment is authorized by this documentation task.

## Historical preparation identity

- Release branch: `release/commercial-v18-slice-c`.
- Exact base: `6de80ea18438a826304327d2ca77bbb2e3e64283` (`origin/commercial/simple-supabase`, verified before preparation).
- Candidate / subsequently accepted application SHA: `4fe2a92e05db0b00d6f772ff6fcd2adc41ae39f2`.
- Accepted functional reference: Development/Test application `00a2621e17685834ab10763fd79abf13d43159b6`; documentation close-out `00c8b383a155cec53b12f74572d5964dad96ef5a`.
- Independently accepted equivalent Client application reference: `c1ac7aa100aa8e67ae652fdf8326316dbb03bf1c`. Used as implementation/test evidence only, not as a source of Client data, credentials or configuration.
- At preparation time Production remained v16; preparation alone did not certify hosted/manual v18 acceptance. The later accepted release above supersedes that status.

## Selective port and Commercial preservation

No wholesale merge. API/contracts dependencies were selected from the accepted equivalent implementation; the affected Web workflow files were selected from the accepted shared Development/Test implementation. All 66 selected files match those references after accounting for the retained Commercial operator connection method. One Commercial operator test file was adapted, and this evidence document was added: **68 files total**.

Included functionality:

- Normal LEGACY startup migration v16 → v17 → v18; durable provenance, predecessor linkage, operational events, constraints/indexes and PostgreSQL security.
- Slice B BLOCKED clarification on the same Task. CONTINUE keeps the same assignee and an existing future deadline exactly; an expired deadline requires an explicit future replacement. No automatic extension. REASSIGN retains existing eligibility/scope rules.
- C1 correction through existing REOPEN semantics: same Task, original description/resolution evidence preserved, durable RESOLUTION_CORRECTION event, history readable through Task read permission rather than clarification-write permission.
- Shared RESOLVED review actions in Inbox and Task detail; BLOCKED clarification controls do not appear for RESOLVED.
- C2 accepts the resolved predecessor and creates a new linked Task atomically with event, Request pointer, audit, notification read-state and outbox. The Request remains operational/open.
- Strict linear chain with at most one direct child. `work_requests.payload.assignedTaskId` remains the sole canonical current operational pointer.
- Follow-up is restricted to independent PROBLEM_REPORT Tasks, excluding linked approval/fulfillment paths. Executive with Location access and exact active Location + Division Manager scope only; Location/Department Managers gain no follow-up creation authority.
- Minimal GET follow-up-options response: `canCreateFollowUp` and `responsibleDivisions { divisionId, code, name }`. Uses a read-only snapshot, does not broaden Request read permission, and POST remains the final authority.
- Stable idempotency, changed-payload conflicts, one-child concurrency, rollback and authoritative backend future-deadline validation.
- Consistent inline past-deadline feedback using the existing TaskDeadlinePicker and local-time → UTC semantics.
- Reporting: correction retains the same Task row; follow-up adds a separate Task row; the Request remains one row. Report columns/order unchanged.

Preserved Commercial files/behavior include Report & Track branding/assets/transparent header, responsive Inbox CSS, active-only Organization, setup/access-refresh UX, renewable sessions, public VITE_API_URL operational routing, brand-aware XLSX, existing authorization, and the ordinary Supabase PostgreSQL application path. No Client same-origin replacement was copied. Configuration/package manifests, branding assets, styles, administration, authentication/session implementations and reporting implementations were not replaced.

The Commercial `connectExistingPostgres()` hook is retained unchanged: operator-only connection, no startup migration or seeding. The existing first-Executive command remains deliberately v16-only; a regression proves it refuses v18 with `schema_v16_required` and no data/ledger writes. This release does not certify or extend that provisioning command to v18.

Shared startup classification requires the accepted schema-contract/guard dependencies. Their presence does **not** activate CLEAN initialization, managed-provider profiles, First Administrator provisioning or demo seeding on Commercial. No bootstrap HTTP module/endpoint, new package command, provider profile or environment value was activated. The accepted CLEAN-origin demo-seeding guard is fail-closed protection; ordinary LEGACY startup with DEMO_USERS_ENABLED=false is unchanged.

Attachments remain disabled. No S3/Object Storage activation. Follow-up mutation requires transactional persistence; memory/non-persistent mode returns 503. PGlite supports the tested persistent transaction path.

## Recovery boundary

Approved checkpoint, never modified:

`C:\Backups\BarrelHub\Report-Track-Commercial\commercial-20260922-101405`

Its seven manifest artifact checksums were verified before and after rehearsal: **7/7 PASS**. It is schema v16 and restore-tested, with zero attachments and explicit NO-STORAGE scope. Previously verified encrypted archive and local/Drive hash-match evidence remain the approved recovery evidence; this task did not decrypt/recreate archives or access Drive/provider Storage.

Product Owner supplied manual preflight evidence establishes live v16 versions 1–16, no v17/v18 objects, one user, three Locations, and no Divisions, mappings, Requests, Tasks, attachments or manager notifications. The known authentication variance remains explicit: checkpoint auth_refresh_tokens=18 versus manual live preflight=21. Exact live/checkpoint parity is **not** claimed. No live database comparison/access was performed during candidate preparation.

Restoration requires a separate explicit recovery decision and can discard newer authentication/session or business writes. Schema downgrade is not normal rollback and is not authorized. This checkpoint remains the approved pre-upgrade recovery boundary, not a claim of zero-loss restoration.

## Isolated real-checkpoint rehearsal

PASS using an existing local provider-compatible PostgreSQL 17.6 image. Checkpoint directory mounted read-only; restored clone data held in disposable tmpfs. Clone had no external network or published ports. No live credentials were used. Normal application DatabaseService startup performed v17/v18; no manually executed migration SQL or ledger manipulation.

| Existing public application table | Before | After |
|---|---:|---:|
| attachments | 0 | 0 |
| audit_events | 13 | 13 |
| auth_refresh_tokens | 18 | 18 |
| auth_session_families | 2 | 2 |
| divisions | 0 | 0 |
| location_divisions | 0 | 0 |
| locations | 3 | 3 |
| manager_notifications | 0 | 0 |
| outbox_events | 1 | 1 |
| push_deliveries | 0 | 0 |
| push_subscriptions | 2 | 2 |
| schema_migrations | 16 | 18 |
| tasks | 0 | 0 |
| user_location_divisions | 0 | 0 |
| user_management_scopes | 0 | 0 |
| users | 1 | 1 |
| work_requests | 0 | 0 |

- v17 exactly once; v18 exactly once; ledger 1–18, max=18.
- Historical v1–v16 ledger/timestamps preserved, including microsecond precision through row-JSON SHA-256 comparison.
- All 17 original tables compared using deterministic full-row aggregate fingerprints; ledger comparison limited to historical versions 1–16, with expected additions verified separately.
- Historical ledger fingerprint: `fa5c4313707aca6fa3e66774febfbf3e36028dac2ab1ed5c5642e944cee00953`.
- Both public sequences unchanged; metadata/current-state fingerprint `0045af9e5007d69a78c388fd32256a27ba683b199d054a852dd933f9bfb65016`.
- Zero foreign-key orphans before/after, including added relations.
- schema_initialization: one LEGACY receipt, null CLEAN baseline fields, RLS enabled.
- predecessor_task_id exists; task_operational_events exists with zero initial rows; expected constraints/unique child index/idempotency index/security verifier PASS. No event-table policies; PUBLIC/anon/authenticated privileges restricted.
- Second normal startup: identical ledger/receipt/data/sequence fingerprints; no duplicate migration.
- Full candidate API startup and HTTP health 200, persistent=true/storage=postgres; existing catalog/Request/Task reads PASS with unchanged public data fingerprint.
- Temporary PostgreSQL test clusters and checkpoint clone are removed after verification; no checkpoint data is copied into a live/customer/demo database.

## Pre-upgrade code on migrated v18 clone

The exact pre-upgrade Commercial code at the base SHA built and started against the migrated isolated clone. API health HTTP 200 and persistent PostgreSQL; Location catalog, Request and Task repository reads succeeded with unchanged full public-data fingerprint. The checkpoint has no Requests/Tasks and three inactive Locations, so these reads establish compatibility for that real checkpoint, not every possible operational record shape.

**This is startup/read compatibility only, not exhaustive old-code write-path certification. Code-only rollback is not universally guaranteed.** Database/Storage recovery requires separate authorization; no schema downgrade was rehearsed or authorized.

## Test/build evidence

All executed locally with synthetic disposable databases or the isolated Commercial checkpoint clone.

- Full API: **105 suites PASS; 2,663 tests PASS; two optional existing HEIC-fixture skips only**. All external PostgreSQL fixtures supplied; no PostgreSQL suites omitted. Separate disposable PostgreSQL clusters used for ordinary tests and cross-root role-coordination tests.
- PostgreSQL coverage includes normal migrations, constraints/RLS/security, repositories/service, scope/capability/read permission, denied roles, clarification, correction, follow-up, atomic rollback, retry/conflict/concurrency, reporting and audit/outbox/notifications.
- Focused PGlite/memory: **6 suites / 253 tests PASS**, including follow-up, correction, clarification, work-request service, v18 and Identity/CLEAN guard. Unsupported non-persistent follow-up remains 503.
- Commercial first-Executive regression after test-only connection cleanup: **31 tests PASS**.
- Full Web: **67 suites / 1,147 tests PASS**, including mounted workflow/history/follow-up/deadlines, setup/access refresh, attachment-disabled behavior, reporting/XLSX, renewable auth and both branding profiles.
- Initial full Web run incorrectly forced Report & Track globally and failed four default-brand assertions. No application fix was needed: normal test setup passed, and existing dedicated branding tests explicitly cover both profiles. Report & Track production-profile build passed separately.
- Timezone-sensitive mounted/picker tests: **6 suites / 270 tests PASS in Europe/Bucharest** and **6 suites / 270 tests PASS in UTC**.
- API typecheck/build PASS; Web typecheck/build PASS; contracts typecheck/build PASS.
- Contracts test command completed with its existing `contracts-no-tests-yet` placeholder. No standalone contracts test suite exists; affected schemas/payloads are covered by API/Web tests. This is not a claim of standalone contract-test cases.
- Existing non-blocking build/test warnings: future Vite native-config-loader import guidance, bundle-size warning, deprecated inlineDynamicImports option, and jsdom document-navigation limitations. No compilation/test failure remains.

## Security and final review

Complete selected-file inventory/reference comparison and semantic review PASS. Historical v1–v16 migration source unchanged. Commercial protected implementation/configuration files remain unchanged outside the explicit inventory. No permission broadening beyond the accepted scoped functionality; self-review restrictions retained. No generalized descendant workflow or duplicate Request pointer.

Focused secret scan: existing/synthetic test fixtures only; no live password/token/credential, backup dump/archive, recovery row contents or local recovery data is included. Git diff/staged checks must pass before the local commit.

**DOCUMENTATION UPDATE REQUIRED — FULFILLED:** accepted release evidence and affected permanent documentation now record the Commercial close-out. Historical tests are retained; Project Sources refresh remains pending after the documentation commit.

Historical preparation scope: no production/provider/configuration changes; no push/deployment authorized by that task. Promotion and manual acceptance occurred later under separate authorization. This close-out makes only local documentation changes.

## Complete candidate inventory

- `apps/api/src/attachments/attachments-v9.postgres.spec.ts`
- `apps/api/src/attachments/attachments.repository.ts`
- `apps/api/src/auth/identity.service.spec.ts`
- `apps/api/src/auth/identity.service.ts`
- `apps/api/src/database/clean-baseline-v16.json`
- `apps/api/src/database/clean-target.ts`
- `apps/api/src/database/database-clean-start.spec.ts`
- `apps/api/src/database/database-initialization.spec.ts`
- `apps/api/src/database/database-initialization.ts`
- `apps/api/src/database/database-v10.spec.ts`
- `apps/api/src/database/database-v11.spec.ts`
- `apps/api/src/database/database-v12.spec.ts`
- `apps/api/src/database/database-v13.spec.ts`
- `apps/api/src/database/database-v14.spec.ts`
- `apps/api/src/database/database-v16.spec.ts`
- `apps/api/src/database/database-v18.spec.ts`
- `apps/api/src/database/database-v3.spec.ts`
- `apps/api/src/database/database-v7-security.spec.ts`
- `apps/api/src/database/database-v8.spec.ts`
- `apps/api/src/database/database-v9.spec.ts`
- `apps/api/src/database/database.service.spec.ts`
- `apps/api/src/database/database.service.ts`
- `apps/api/src/database/first-administrator-guard.ts`
- `apps/api/src/database/initialization-v17.contracts.json`
- `apps/api/src/database/initialize-clean.ts`
- `apps/api/src/database/managed-clean-profile.ts`
- `apps/api/src/database/schema-contract.ts`
- `apps/api/src/database/schema-v18.ts`
- `apps/api/src/operator/create-first-executive.spec.ts`
- `apps/api/src/push/push-delivery.service.spec.ts`
- `apps/api/src/push/push-delivery.service.ts`
- `apps/api/src/push/push-delivery.types.ts`
- `apps/api/src/push/push-recipient-resolver.spec.ts`
- `apps/api/src/push/push-recipient-resolver.ts`
- `apps/api/src/work-requests/task-operational-events.repository.ts`
- `apps/api/src/work-requests/work-requests.blocked-clarification.postgres.spec.ts`
- `apps/api/src/work-requests/work-requests.controller.ts`
- `apps/api/src/work-requests/work-requests.follow-up.spec.ts`
- `apps/api/src/work-requests/work-requests.management-scopes.postgres.spec.ts`
- `apps/api/src/work-requests/work-requests.module.ts`
- `apps/api/src/work-requests/work-requests.repository.ts`
- `apps/api/src/work-requests/work-requests.resolution-correction.spec.ts`
- `apps/api/src/work-requests/work-requests.service.spec.ts`
- `apps/api/src/work-requests/work-requests.service.ts`
- `apps/api/test/historical-v16-database.ts`
- `apps/api/test/management-scopes.fixture.ts`
- `apps/web/src/CreateRequestPage.responsible-division.mounted.spec.tsx`
- `apps/web/src/CreateRequestPage.tsx`
- `apps/web/src/FollowUp.mounted.spec.tsx`
- `apps/web/src/RequestsPage.deadline.mounted.spec.tsx`
- `apps/web/src/RequestsPage.responsible-division-assignment.mounted.spec.tsx`
- `apps/web/src/RequestsPage.spec.ts`
- `apps/web/src/RequestsPage.tsx`
- `apps/web/src/ResolutionCorrection.mounted.spec.tsx`
- `apps/web/src/ResolvedTaskReview.tsx`
- `apps/web/src/TaskApprovalsPanel.mounted.spec.tsx`
- `apps/web/src/TaskApprovalsPanel.tsx`
- `apps/web/src/TaskDeadlinePicker.tsx`
- `apps/web/src/TaskFollowUpForm.tsx`
- `apps/web/src/TasksPage.mounted.spec.tsx`
- `apps/web/src/TasksPage.responsible-division.mounted.spec.tsx`
- `apps/web/src/TasksPage.task-access.http.mounted.spec.tsx`
- `apps/web/src/TasksPage.tsx`
- `apps/web/src/api.ts`
- `apps/web/src/push-payload.spec.ts`
- `apps/web/src/push-payload.ts`
- `docs/COMMERCIAL-V18-RELEASE-PREPARATION.md`
- `packages/contracts/src/index.ts`
