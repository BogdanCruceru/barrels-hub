# Instance registry

This is a safe deployment registry and reusable template. No live infrastructure was inspected at its initial creation on 2026-09-09; the later Development/Test Slice 1 verification on that date is recorded below. `UNVERIFIED` means current evidence is unavailable; it does not mean a check passed, failed or that a resource exists.

The [source observation](AI-PROJECT-CONTEXT.md) records a verified Git source SHA separately. Do not copy it into a deployed-SHA field without checking deployment evidence. Intended brand profile labels below describe the [approved design](BRANDING.md), not an implemented/current selector.

## Existing and planned instances

| Field | Development/Test | Existing Client Production | Report & Track Commercial | Future customer Production |
|---|---|---|---|---|
| Instance | Development/Test | Existing client | Commercial Clean, planned | Template only; no customer/resource asserted |
| Purpose | Functional validation and stabilization | Existing client's operational work | Configure and present the product with prospective customers | Independent customer operations |
| Brand profile | `barrel-hub` baseline intent; deployed presentation UNVERIFIED | `barrel-hub` intent; preserve legacy; deployed presentation UNVERIFIED | `report-track` intended; implementation/provisioning UNVERIFIED | `report-track` intended unless separately approved; UNVERIFIED |
| Environment classification | DEVELOPMENT/TEST | EXISTING CLIENT PRODUCTION | COMMERCIAL PRESENTATION, planned | CUSTOMER PRODUCTION, planned |
| Git SHA — last successful verified Web / API (2026-09-09) | `f9d77c13d20234c61d93fb89b4f45bc32ab4c924` / `e84673bbacf6998c1be4251917e6925ff59a46ac` | UNVERIFIED / UNVERIFIED | UNVERIFIED / UNVERIFIED | UNVERIFIED / UNVERIFIED |
| Schema version — live database | v16; one v16 row, zero v17 rows (Product Owner verification after the Slice 2 crashes, 2026-09-10) | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Deployment verification date | 2026-09-09, checks completed at 14:37 UTC | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Database isolation status | UNVERIFIED | UNVERIFIED | UNVERIFIED; separate database required | UNVERIFIED; separate database required |
| Storage isolation status | UNVERIFIED | UNVERIFIED | UNVERIFIED; separate Object Storage required | UNVERIFIED; separate Object Storage required |
| Notes | Slice 1 PASS is historical. Slice 2 attempt FAILED/CRASHED; rollback recovery independently verified by the Product Owner. Slice 2 remains NOT deployed; see incident and follow-up below. Provider name `production` is not Client Production; see environment guide | Protected target; dedicated update workflow and fresh verification required | No provisioned resource or working clean bootstrap is claimed | Create a distinct evidence-backed record per future customer |

Historically documented public/provider identities are in [ENVIRONMENTS.md](ENVIRONMENTS.md). Only the Development/Test targets identified in the dated verification below were revalidated here. Future instances have no invented service IDs, endpoints or credentials.

## Development/Test Slice 1 close-out

**Verification date: 2026-09-09; read-only checks completed at 14:37 UTC.** Scope: Development/Test only. Railway project `talented-wisdom` (`a7e9f609-19e0-43c6-bb00-0f2b0f3e6941`), environment `d1e67287-4880-47c7-aae5-f98f48141298`, has the provider label `production`; it is not Existing Client Production. No Client Production access or verification was performed.

### Verified source, deployment and schema

| Check | Dated evidence |
|---|---|
| Shared source | After `git fetch origin`, local and origin `feature/task-deadline` both equalled `e84673bbacf6998c1be4251917e6925ff59a46ac`; working tree CLEAN before close-out documentation edits |
| Promoted implementation | Slice 1 commit `49cc84edcd0027404477ffedad0d29d7dfe06868`, followed by backup-procedure documentation commit `e84673bbacf6998c1be4251917e6925ff59a46ac` |
| API deployment | Railway `@barrels/api`, deployment `b756e30d-2f17-4e57-8537-37c20d5279e6`: SUCCESS at `e84673bbacf6998c1be4251917e6925ff59a46ac` |
| API startup | Reviewed 125 runtime log entries in the 2026-09-09 14:09–14:15 UTC startup window. PostgreSQL connected and schema v16 ready at 14:11:45 UTC; Nest application successfully started. No important startup errors observed in that window |
| Web active deployment | Railway `@barrels/web`, deployment `926b6448-2225-4fc6-af10-7554ffddd84e`: SUCCESS at `f9d77c13d20234c61d93fb89b4f45bc32ab4c924` |
| Web for Slice 1 promotion | `e84673bbacf6998c1be4251917e6925ff59a46ac`, deployment record `c170c5d7-240f-4a3b-ac36-f6973c4e22ed`: SKIPPED. Verified watch path `/apps/web/**`; the promoted changes contain no `apps/web/` files. The existing successful Web deployment remains active |
| Live schema ledger | Authorized read-only query on Development/Test Supabase project `ogjorcenpvkrknjvarve`: `MAX(schema_migrations.version) = 16`; count of version 16 rows = **1** |

The schema query inspected only those two ledger values; no data or schema was modified. This evidence does not constitute a new database/Storage isolation audit. No manual deployment, redeployment or configuration change was performed during close-out.

### Accepted automated and manual evidence

Previously accepted automated evidence for Slice 1: focused tests, contracts build, API typecheck and API build **PASS**. Two full API runs each passed **98 files and 2,409 tests**, with **2 expected HEIC skips** per run. These suites were not rerun for the close-out Markdown changes.

**Product Owner manual acceptance, 2026-09-09 — PASS:**

- Created active persisted Location **Test Slice 1 / TS1** through Administration.
- Before granting user access, TS1 did not appear in the operational Request creation Location selector; existing authorized legacy Locations continued to appear. Creating a Location did not automatically grant operational access.
- After explicit authorized setup, TS1 became operationally visible and successfully participated in the Request/Task flow.
- A real Development/Test task displayed Location **TS1 — Test Slice 1**, Responsible Division **Sala de mese**, Responsible **Staff Barrels Pub**, and Status **Așteaptă preluarea**.

These are Product Owner observations, not additional manual tests performed during this documentation close-out. **Slice 1: persisted operational Location catalog — Development/Test PASS.** This acceptance does not establish Commercial Clean zero-location initialization or first-Administrator bootstrap; the [remaining implementation gaps](REPORT-TRACK-COMMERCIAL-CLEAN.md#current-implementation-gaps) still apply.

### Retained backup checkpoint

The accepted pre-promotion checkpoint is `C:\Backups\BarrelHub\Development-Test\Database\20260909-155703\`, containing `barrels-hub-devtest-db-20260909-155703.dump` and `backup-verification.txt`, outside Git. Archive status: **VERIFIED READABLE / NOT RESTORE-TESTED**. The [dated backup evidence](BACKUP-RESTORE.md#actual-backup-status--evidence-recorded-2026-09-09) records the checksum, catalog reconciliation and ACL verification. This is retained pre-flight evidence, not a new archive verification or restore test during close-out; object Storage backup remains separate.

## Development/Test pre-v17 recovery evidence

**Verified 2026-09-09 — PRE-V17 recovery evidence only.** The new Development/Test checkpoint is `C:\Backups\BarrelHub\Development-Test\Database\20260909-195222\`, containing `barrels-hub-devtest-db-20260909-195222.dump` and the non-secret `backup-verification.txt`. Status: **VERIFIED READABLE / RESTORE-TESTED**. See the [checkpoint details and checksum](BACKUP-RESTORE.md#pre-v17-developmenttest-recovery-checkpoint).

The full restore to a new owned disposable PostgreSQL **17.6** target exited **0**. Its ledger was **v16**, with exactly **one v16 row** and **zero v17 rows**; data, structure, constraints, indexes and sequences were verified. Disposable resources were removed, and archive/manifest ACLs were restricted to the operator, SYSTEM and Administrators. The earlier Slice 1 backup remains separate historical evidence.

This record does not advance the deployed Web/API SHAs or certify v17 deployment, Slice 2 Development/Test PASS or Commercial Clean deployment. Client Production remains unverified by this checkpoint. Object Storage recovery is separate and unchanged; runtime/schema verification after promotion must be recorded independently.

## Development/Test Slice 2 runtime failure and rollback

**2026-09-10 — Product Owner supplied runtime/database evidence; rollback initiated, runtime recovery not yet verified.**

| Check | Evidence / decision |
|---|---|
| Attempted Development/Test source | `2598470f2a12e9fdefe45d3bf1f086aac0e1e557`, including Slice 2 implementation `5da1919fb19c75ddb5f6e6377bcb3e4e7b07e02d` |
| API runtime | **FAILED / CRASHED**, in a crash/restart loop; `InitializationError: initialization_metadata_schema_invalid` |
| Reported stack | `verifyMetadataSchema`, `classifySchema`, `applyV17`, `DatabaseService.runSchemaMigrationV17`, `DatabaseService.transaction`, `DatabaseService.withInitializationLock` |
| Independent read-only database verification after crashes | `MAX(schema_migrations.version) = 16`; v16 rows = **1**; v17 rows = **0**; total ledger rows = **16**. V17 did **not** commit |
| Development/Test Supabase | Product Owner reports **ACTIVE_HEALTHY** |
| Authorized recovery | Reviewed history-preserving revert of Slice 2 application/test/helper changes, restoring exact content from `789fabf59f9effbd819123a09e398779e5d4e51f`; preserve the pre-v17 recovery checkpoint above |
| Recovery boundary | No database restore, ledger/metadata edit, manual migration, CLEAN initializer, Storage change or manual Railway action. No Client Production access or new claim about its state |
| Commercial Clean | **NOT deployed/verified**; clean initialization removed from restored source |

The failure record above was captured before recovery verification. **Subsequent Product Owner verification, 2026-09-10:** recovery accepted; API SUCCESS; Web SUCCESS with its rollback push skipped; database v16 with one v16 row, zero v17 rows and 16 total ledger rows. Representative counts remained 9 users, 4 Locations, 45 Requests and 34 Tasks, with active TS1. No data loss was reported. Recovered shared source is `02f4e19b0fbee2f196a86907ff9ae4897c042ab7`; this statement does not substitute a source SHA for separately verified service deployment metadata.

**Slice 2 remains NOT deployed/accepted.** The [isolated compatibility investigation](SLICE-2-V17-COMPATIBILITY.md) records the subsequently reproduced default-grant defect and local fix; no new promotion or live v17 execution occurred. Commercial Clean remains NOT deployed/verified.

## Copyable record

| Field | Value |
|---|---|
| Instance | UNVERIFIED |
| Purpose | UNVERIFIED |
| Brand profile — intended / observed | UNVERIFIED / UNVERIFIED |
| Environment classification | UNVERIFIED |
| Git SHA — deployed Web / API | UNVERIFIED / UNVERIFIED |
| Schema version — live database | UNVERIFIED |
| Deployment verification date — include timezone | UNVERIFIED |
| Database isolation status — evidence/date | UNVERIFIED |
| Storage isolation status — evidence/date | UNVERIFIED |
| Notes — safe resource identifiers, domain and evidence reference | UNVERIFIED |

Populate only from target-specific authorized verification. Record Web/API SHAs separately because services may deploy or skip independently. Use the actual verification time, not a commit/document date. Keep dated release evidence when superseding an entry; do not rewrite historical records as if freshly checked.

Keep this registry free of secret values, passwords, connection strings, API keys, authentication material, signed URLs and storage credentials. Record only non-secret identifiers and safe evidence references; secrets belong in the protected per-instance configuration system. Follow [instance isolation](INSTANCE-AND-BRANDING-ARCHITECTURE.md), [release/rollback](RELEASE-ROLLBACK.md) and [backup/restore](BACKUP-RESTORE.md).
