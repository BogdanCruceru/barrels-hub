# Client v18 / Slice C release preparation and accepted close-out

IMPLEMENTED / DEPLOYED / PRODUCT OWNER MANUALLY ACCEPTED. Accepted Client Production application SHA: `c1ac7aa100aa8e67ae652fdf8326316dbb03bf1c`, schema v18. This 2026-10-04 documentation-only close-out records completed promotion evidence and Product Owner acceptance; it performs no live access, push or deployment. Current permanent records: [state](PROJECT-CURRENT-STATE.md), [recovery](BACKUP-RESTORE.md), [rollback](RELEASE-ROLLBACK.md). The preparation/gate history below remains retained evidence, not a current undeployed limitation.

Client base: `4ba0fc5d41673add646230453ac140f4113c85ff`.
Accepted Development/Test application: `00a2621e17685834ab10763fd79abf13d43159b6`.

Gate repair adds only the exact accepted IdentityService CLEAN demo-seeding guard and its regression test, plus repairs the historical/initialization fixtures listed below. Client demo-disabled startup and all session/authentication/authorization policies remain unchanged. The original 65-file candidate is preserved; the two IdentityService files increase the inventory to 67. No migration implementation changes were needed for this repair.

## Patch strategy

Selective file-level application patch after history/range-diff and patch-equivalence inspection; no wholesale merge or blind divergent-commit cherry-pick. Historical v1–v16 SQL remains unchanged. v17 LEGACY provenance and additive v18 support the accepted clarification, correction and follow-up workflows. Shared deadline feedback is included. The database classifier/baseline/profile/guard modules and guarded initializer CLI are retained only as dependency-complete accepted database implementation and validation support. No CLEAN initializer, managed-provider profile or First Administrator bootstrap is executed or activated for Client.

## Reviewed release-candidate inventory (67 files)

- Modified: `apps/api/src/attachments/attachments-v9.postgres.spec.ts`
- Modified: `apps/api/src/attachments/attachments.repository.ts`
- Modified: `apps/api/src/auth/identity.service.spec.ts`
- Modified: `apps/api/src/auth/identity.service.ts`
- Modified: `apps/api/src/database/database-clean-start.spec.ts`
- Modified: `apps/api/src/database/database-v10.spec.ts`
- Modified: `apps/api/src/database/database-v11.spec.ts`
- Modified: `apps/api/src/database/database-v12.spec.ts`
- Modified: `apps/api/src/database/database-v13.spec.ts`
- Modified: `apps/api/src/database/database-v14.spec.ts`
- Modified: `apps/api/src/database/database-v16.spec.ts`
- Modified: `apps/api/src/database/database-v3.spec.ts`
- Modified: `apps/api/src/database/database-v7-security.spec.ts`
- Modified: `apps/api/src/database/database-v8.spec.ts`
- Modified: `apps/api/src/database/database-v9.spec.ts`
- Modified: `apps/api/src/database/database.service.spec.ts`
- Modified: `apps/api/src/database/database.service.ts`
- Modified: `apps/api/src/push/push-delivery.service.spec.ts`
- Modified: `apps/api/src/push/push-delivery.service.ts`
- Modified: `apps/api/src/push/push-delivery.types.ts`
- Modified: `apps/api/src/push/push-recipient-resolver.spec.ts`
- Modified: `apps/api/src/push/push-recipient-resolver.ts`
- Modified: `apps/api/src/work-requests/work-requests.controller.ts`
- Modified: `apps/api/src/work-requests/work-requests.management-scopes.postgres.spec.ts`
- Modified: `apps/api/src/work-requests/work-requests.module.ts`
- Modified: `apps/api/src/work-requests/work-requests.repository.ts`
- Modified: `apps/api/src/work-requests/work-requests.service.spec.ts`
- Modified: `apps/api/src/work-requests/work-requests.service.ts`
- Modified: `apps/api/test/management-scopes.fixture.ts`
- Modified: `apps/web/src/CreateRequestPage.responsible-division.mounted.spec.tsx`
- Modified: `apps/web/src/CreateRequestPage.tsx`
- Modified: `apps/web/src/RequestsPage.responsible-division-assignment.mounted.spec.tsx`
- Modified: `apps/web/src/RequestsPage.spec.ts`
- Modified: `apps/web/src/RequestsPage.tsx`
- Modified: `apps/web/src/TaskApprovalsPanel.mounted.spec.tsx`
- Modified: `apps/web/src/TaskApprovalsPanel.tsx`
- Modified: `apps/web/src/TaskDeadlinePicker.tsx`
- Modified: `apps/web/src/TasksPage.mounted.spec.tsx`
- Modified: `apps/web/src/TasksPage.responsible-division.mounted.spec.tsx`
- Modified: `apps/web/src/TasksPage.task-access.http.mounted.spec.tsx`
- Modified: `apps/web/src/TasksPage.tsx`
- Modified: `apps/web/src/api.ts`
- Modified: `apps/web/src/push-payload.spec.ts`
- Modified: `apps/web/src/push-payload.ts`
- Modified: `packages/contracts/src/index.ts`
- Added: `apps/api/src/database/clean-baseline-v16.json`
- Added: `apps/api/src/database/clean-target.ts`
- Added: `apps/api/src/database/database-initialization.spec.ts`
- Added: `apps/api/src/database/database-initialization.ts`
- Added: `apps/api/src/database/database-v18.spec.ts`
- Added: `apps/api/src/database/first-administrator-guard.ts`
- Added: `apps/api/src/database/initialization-v17.contracts.json`
- Added: `apps/api/src/database/initialize-clean.ts`
- Added: `apps/api/src/database/managed-clean-profile.ts`
- Added: `apps/api/src/database/schema-contract.ts`
- Added: `apps/api/src/database/schema-v18.ts`
- Added: `apps/api/src/work-requests/task-operational-events.repository.ts`
- Added: `apps/api/src/work-requests/work-requests.blocked-clarification.postgres.spec.ts`
- Added: `apps/api/src/work-requests/work-requests.follow-up.spec.ts`
- Added: `apps/api/src/work-requests/work-requests.resolution-correction.spec.ts`
- Added: `apps/api/test/historical-v16-database.ts`
- Added: `apps/web/src/FollowUp.mounted.spec.tsx`
- Added: `apps/web/src/RequestsPage.deadline.mounted.spec.tsx`
- Added: `apps/web/src/ResolutionCorrection.mounted.spec.tsx`
- Added: `apps/web/src/ResolvedTaskReview.tsx`
- Added: `apps/web/src/TaskFollowUpForm.tsx`
- Added: `docs/CLIENT-V18-RELEASE-PREPARATION.md` (this temporary release note).

## Intentionally preserved Client files and behavior

Client AGENTS and permanent docs (including backup/release/renewable-authentication evidence); deployment files, environment configuration and domains; branding assets/index/PWA/styles; App/AppShell/Home/Login/Admin/AuthProvider and renewable-session/same-origin routing; identity authentication/session/authorization and organization authorization/persisted Locations; reporting APIs/services/XLSX columns and order. Client notification title/icons and attachment contracts remain intact. The sole IdentityService production difference is the accepted fail-closed guard against demo seeding on CLEAN-origin targets; it neither activates CLEAN nor changes LEGACY eligibility or credentials.

## Intentionally excluded Development/Test changes

Development/Test close-out documentation, Report & Track branding/report filenames, CLEAN setup guidance and Home/Login/Admin UI, First Administrator auth/bootstrap implementation, its unrelated managed-bootstrap test suite and disposable restore-drill script. The initially omitted identity CLEAN demo guard was restored during the explicitly authorized blocked-gate repair: dormant CLEAN support must not allow demo-user writes. Create Request uses only its approved deadline-validation patch, not unrelated CLEAN/session UI changes. No environment/package/lock/deployment configuration changes.

## Historical local candidate verification gates

No live database, Storage, Railway or Commercial access was performed by the local candidate verification phase. The immutable fresh checkpoint is `C:\Backups\BarrelHub\Client-Production\pre-upgrade-v16-20261003-211529`; all 38 artifact SHA-256 checks passed after validation. Subsequent explicitly authorized Client promotion and manual acceptance are recorded separately below.

- Isolated provider-compatible PostgreSQL 17.6 restore: PASS, exact original v16 counts and all 17 original table fingerprints using the checkpoint's UTC double-MD5 algorithm.
- Candidate normal DatabaseService startup: PASS, v16 → v17 → v18, LEGACY provenance, original ledger rows/timestamps preserved, exactly one v17/v18 marker, verified v18 constraints/indexes/RLS and denied anon/authenticated access.
- Post-migration parity: PASS. Users 8, Locations 15, Requests 23, Tasks 22, attachment metadata 17; all original row fingerprints match (projecting away the newly added nullable Task predecessor column), sequences unchanged, 38 foreign keys checked and zero orphans/current-pointer orphans. No feature writes were made to the real-data clone.
- Isolation/cleanup: network-none PostgreSQL and Node namespaces, no published ports/live credentials/Storage/workers; owned containers and tmpfs data removed. Synthetic feature tests used a separate empty network-none cluster, never the Client clone.
- Rehearsal ownership: application startup used the archived application object owner `postgres` and a `postgres`-owned disposable database. The restore coordinator `supabase_admin` is not interchangeable: its inherited non-owner grants caused a fail-closed v17 verification during an earlier harness attempt. No migration SQL, provider defaults or ACL verification was weakened. Verify runtime role/database ownership as part of any separately authorized live promotion gate.
- Focused API/authorization/session/Location/B/C/attachment/Push/reporting/XLSX regressions: 82 suites PASS, 2167 tests PASS; two optional external HEIC-image fixture tests skipped because fixtures were unavailable. No selected external PostgreSQL suite was omitted in this run.
- Independent Slice B/C PGlite regressions: 3 suites / 94 tests PASS.
- Web regressions: 63 suites / 1017 tests PASS. Focused mounted deadline/B/C checks: 6 suites / 205 tests PASS in each of Europe/Bucharest and UTC.
- Contracts/API/Web typechecks and builds: PASS. Existing Vite config/chunk-size/deprecation warnings remain non-blocking; no configuration change was made.
- The imported attachment migration test had a stale v17 ledger expectation; its sole assertion was corrected to v18, then the entire selected API set passed with bounded concurrency. An initial high-concurrency PGlite reporting timeout did not recur in the full bounded rerun.

### Original expanded regression failure and repair

The original expanded historical database/initialization run ended with 103 suites: 98 passed / 5 failed; 2604 tests passed / 15 failed / 2 optional HEIC tests skipped. A first, unmodified five-suite reproduction confirmed exactly 15 failures / 120 passes. Original failure evidence is retained; it was not treated as a green release gate.

The failing suites were `database-clean-start.spec.ts`, `database-initialization.spec.ts`, `database-v10.spec.ts`, `database-v14.spec.ts`, and the unchanged `test/postgres-test-harness.spec.ts`. Each failure is classified once below. A = product defect, B = approved-version expectation drift, C = test fixture/assertion defect, D = missing isolated test target. No failure was classified E without proof.

| # | Exact failing case (engine/parameter distinguishes each instance) | Class | Evidence and repair |
| --- | --- | --- | --- |
| 1 | Harness: blocks concurrent same-root and distinct-root bootstraps in one database namespace | D | Required `BH103_ROLE_BOOTSTRAP_POSTGRES_URL` missing; supply a separate fresh local marked cluster, not the migration cluster. No harness source or safety check changed. |
| 2 | Clean-start: initializes and restarts with canonical v12 catalog data and no v13 memberships | B | Expected 1..17, actual truthful LEGACY 1..18; assert 1..18 plus LEGACY provenance. |
| 3 | Initialization PGlite: rejects an already-created empty application schema without provenance | C | v16 artifact lacks `task_operational_events`; current zero-row helper queried it before reaching rejection checks. Verify frozen baseline tables and complete unchanged schema contract instead. |
| 4 | Initialization PostgreSQL: same unmarked empty-schema case | C | Same missing v18 table; same boundary repair, rejection protections preserved. |
| 5 | Initialization PGlite: rejects clean history missing the actually executed v17 | C | Expected [16,18], actual unordered [18,16]; add `ORDER BY version`, retain deliberate malformed-history rejection. |
| 6 | Initialization PostgreSQL: same missing-v17 case | C | Same unordered assertion; no ledger expectations or runtime rules relaxed. |
| 7 | Initialization PGlite: rejects demo mode in initializer, ordinary restart and IdentityService | A | IdentityService resolved and seeded users instead of rejecting CLEAN demo mode. Restore exact accepted pre-write guard. |
| 8 | Initialization PostgreSQL: same demo-mode case | A | Same omitted guard; test now also reaches initializer/restart checks and verifies zero users. |
| 9 | Initialization PostgreSQL: removes Supabase service_role default grants on new v17 metadata (table) without changing existing objects or defaults | C | Full restart appended v18 Task column/constraints/indexes during a v17-only exact contract comparison; isolate actual v17 verification, then execute real v18 startup and verify provenance/history. |
| 10 | Initialization PostgreSQL: same default-grant case (function) | C | Same boundary defect and repair; exact metadata ACL/default contract retained. |
| 11 | Initialization PostgreSQL: same default-grant case (both) | C | Same boundary defect and repair; no privilege checks weakened. |
| 12 | v10: does not backfill an existing task and preserves the v10 marker exactly once | C | Current repository requires absent `predecessor_task_id`; finish real LEGACY v17/v18 startup after historical assertions, retain v10 timestamp and null backfill checks. |
| 13 | v14: upgrades v13 without backfill or changing any existing task field | C | Same current-repository/historical-schema mismatch; preserve exact v14 assertions, then real upgrade and unchanged row projection. |
| 14 | v14: restarts without reapplying v14 and preserves the relationship | C | Same missing predecessor column before repository update/read; execute real startup before those calls, preserving v14 marker/relationship assertions. |
| 15 | PostgreSQL v14: upgrades v13 concurrently, preserves data, enforces integrity, and restarts | C | Same mismatch after historical concurrency/integrity proof; execute real upgrade before repository read and recheck original v14 marker. |

Repaired five-suite run: **5 suites / 135 tests PASS**, zero skips, including real role-bootstrap concurrency. Dedicated migration and role targets used separate tmpfs clusters in a network-none namespace with no published ports, fresh roles and ownership-checked cleanup.

Added IdentityService unit regressions prove LEGACY demo seeding remains allowed in explicitly classified test mode and CLEAN seeding fails before any write. Existing demo-disabled no-query regression remains intact. No failing test was removed, skipped or weakened, and no synthetic historical ledger rows were inserted to satisfy current repository reads.

Final expanded gate: **103 suites PASS / 2621 tests PASS / 2 optional HEIC fixture skips**, zero failures. Every external PostgreSQL test target was explicitly supplied, including the dedicated role cluster. This run includes directly affected Client IdentityService, renewable-session, HTTP authentication, management-scope/authorization, Slice B/C1/C2, attachment, Push, organization and reporting regressions. The two skips are the pre-existing optional external HEIC-image fixtures, not database or feature tests.

API typecheck and build: **PASS**. Web/contracts source bytes were unchanged from the preceding candidate; their earlier typecheck/build and Web/TZ results above are retained, not presented as rerun results.

Migration retest required: **YES**, conservatively because the restored IdentityService guard controls persistent demo-seeding writes. Repeat provider-compatible isolated real Client v16→v18 migration: **PASS**, now also executing candidate production-mode/demo-disabled IdentityService startup. All original table/count fingerprints, historical ledger timestamps, sequences, 38 foreign keys and zero-orphan checks remain unchanged; LEGACY schema v18 has exactly one v17/v18 marker. Exact old Client database startup/read and full old API startup/read compatibility rechecks also PASS. All owned containers/tmpfs data removed. Protected checkpoint final SHA-256 verification: **38 artifacts PASS**. No live database, Storage or infrastructure was accessed.

### Old Client source on migrated v18

PASS for exact source `4ba0fc5d41673add646230453ac140f4113c85ff`: database startup/read checks plus exact archived API source build and full Nest startup with synthetic renewable-session configuration, all workers disabled, loopback health HTTP 200, Request/Task reads, and attachment schema readiness. Startup preserved every original business fingerprint and the full migration ledger.

This establishes startup/read compatibility on the migrated pre-upgrade dataset, not exhaustive post-follow-up operational rollback certification or permission to roll production back. Schema must not be downgraded; any actual rollback still needs separate target-specific approval and recovery review. Memory-mode follow-up mutation remains unsupported with 503; persistent PGlite/PostgreSQL feature paths were tested.

### Review status

Original selective patch review found 59 accepted application blobs and six narrow custom patches/notes. Gate repair preserves that candidate while making eight explicitly reviewed file changes: two IdentityService files, three historical/clean-start specs, the initialization spec, the historical fixture and this note. No original candidate file was removed. IdentityService production source now exactly matches the accepted application; its only difference from Client base is the four-line fail-closed CLEAN seeding dependency.

Final Client preservation and focused secret scan: **PASS**, 67 candidate files scanned; eight unchanged reserved `db.example.test` fixture literals reviewed, no secrets found. Client branding/session/routing/configuration, endpoint authorization, organization data semantics, reporting columns/order and permanent documentation are unchanged. Structural comparison verifies **46 historical v1–v16 migration declarations/methods unchanged**; v17/v18 production migration modules are unchanged from the previously rehearsed candidate. No downgrade, ledger rewrite or Client CLEAN activation. `git diff --check`: **PASS**.

Historical gate-repair snapshot, before final review/local commit: branch `release/owners-v18-slice-c`, HEAD/base `4ba0fc5d41673add646230453ac140f4113c85ff`; 67 candidate files were unstaged/uncommitted. Gate status was **READY FOR FINAL RELEASE-CANDIDATE REVIEW**, not production deployment authorization. That repair task performed no staging, commit, push or deployment.

The Product Owner subsequently authorized final review and one local release-candidate commit, using `release: prepare client v18 slice c update`. That commit was `c1ac7aa100aa8e67ae652fdf8326316dbb03bf1c`, direct parent `4ba0fc5d41673add646230453ac140f4113c85ff`. The local commit alone did not authorize production access; a later separate promotion authorization covered normal push/automatic deployment and normal API startup migration. No schema downgrade or universally safe code-only rollback is claimed; the fresh protected pre-upgrade checkpoint remains the recovery boundary.

At candidate preparation, only this release-preparation note was added and permanent Client documentation was preserved. The present dedicated documentation close-out updates the affected permanent records without changing application code or `owners-release`.

## Completed Client promotion and manual acceptance

Normal fast-forward/push to `owners-release` and automatic Web/API deployment completed at the accepted SHA. API `16108e58-187c-4cad-816e-dccf7af71953` and Web `13dbe738-54c6-4b19-9083-647d3ca64da7`: SUCCESS. Normal startup v16→v17→v18 passed with LEGACY provenance, preserved historical ledger/timestamps and business fingerprints/counts, valid v18 security/constraints/indexes and zero orphans. Health/root/current JS HTTP 200; persistent PostgreSQL; Client branding/auth/routing preserved. Product Owner confirmed all required manual tests PASS; full checklist and selector investigation are in [current state](PROJECT-CURRENT-STATE.md).

Independent encrypted archive test **Everything is Ok**, 38/38 source checksums, mounted local↔Drive size/SHA-256 match, isolated DB rehearsal and preserved Object Storage recovery evidence are recorded in [backup/restore](BACKUP-RESTORE.md). This checkpoint is pre-upgrade v16; restore can discard newer production writes. Old-code startup/read on v18 was demonstrated, not exhaustive old-code write compatibility. Recovery requires a separate explicit decision; no automatic rollback or schema downgrade.

Documentation close-out is authorized locally only. No push/deployment of this documentation commit is authorized; Project Sources refresh remains pending.
