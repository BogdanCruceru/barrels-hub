# Barrel Hub — Manual Testing & Stabilization Close-out

Date: **2026-09-07**

Status: **CLOSED**

The Product Owner has closed the Development/Test Manual Testing & Stabilization phase. This dated record captures the approved application checkpoint, stabilization history, final verification, database backup and handoff. It updates the phase status recorded in earlier operational documents; their dated evidence remains historical.

This is documentation only. The tests, deployment/startup checks and backup below are accepted completed evidence, not new executions during this documentation task. No source code, database, Supabase or Railway configuration is changed by this close-out.

## Stable application checkpoint

| Item | Verified state at close-out |
|---|---|
| Repository | `C:\Dev\barrels-hub` |
| Stable Development/Test application branch | `feature/task-deadline` |
| Stable Development/Test application SHA | `f9d77c13d20234c61d93fb89b4f45bc32ab4c924` |
| Local / origin application branch | Exact SHA match |
| Ahead / behind | `0/0` |
| Application working tree before documentation branching | CLEAN |
| Documentation branch | `docs/manual-testing-stabilization-closeout` |

The documentation branch starts directly from the stable application SHA. Its documentation commit is **not a new application release checkpoint** and is not promoted into the application branch. The approved application checkpoint remains **`f9d77c13d20234c61d93fb89b4f45bc32ab4c924`**. The documentation commit's own identity is recorded by Git on its separate branch.

## Development/Test infrastructure

| Item | Non-secret identifier |
|---|---|
| Railway project | `talented-wisdom` |
| Railway project ID | `a7e9f609-19e0-43c6-bb00-0f2b0f3e6941` |
| Railway environment ID | `d1e67287-4880-47c7-aae5-f98f48141298` |
| Railway internal environment name | `production` |
| Web service | `@barrels/web` — `424378c4-f2a9-48b1-a95c-620871339aa8` |
| API service | `@barrels/api` — `c1bb2912-88df-49d1-9d47-d8de2338050c` |
| Development/Test Supabase project ref | `ogjorcenpvkrknjvarve` |

Railway's internal name `production` belongs to this authorized **Development/Test** project/environment. It does not identify Client Production. The local operations context is outside Git at `C:\Temp\barrels-hub-railway-devtest`; the source repository was not linked.

## Final Railway verification

Accepted exact-SHA deployment evidence for application **`f9d77c13d20234c61d93fb89b4f45bc32ab4c924`**:

| Service | Deployment ID | Status |
|---|---|---|
| Web | `926b6448-2225-4fc6-af10-7554ffddd84e` | SUCCESS |
| API | `addd3ca9-c62a-4613-b1c9-927408a43d95` | SUCCESS |

API startup was confirmed: **PostgreSQL connected; schema v16 ready; Nest application successfully started**. Web healthcheck: **PASS**. Deployment IDs/statuses and source SHA were observed in the prior read-only Railway context verification; startup/healthcheck conclusions are the approved final evidence supplied for close-out. No deployment or infrastructure recheck is performed by this documentation task.

## Database state

| Item | Verified result |
|---|---|
| Environment | Development/Test |
| Supabase project ref | `ogjorcenpvkrknjvarve` |
| Schema ledger | `public.schema_migrations` |
| Maximum schema version | **16** |
| PostgreSQL server | **17.6** |
| Migration pending as part of close-out | **None** |

The final backup precheck used a read-only transaction. Final backup verification performed no database, schema or data modification. This is an observed Development/Test state, not an assertion about Client Production.

## Final database backup

Directory:

```text
C:\Backups\BarrelHub\Development-Test\Database\barrels-hub-devtest-db-20260907-200950
```

File: `barrels-hub-devtest-v16-20260907-200950.backup`

Manifest in the same directory: `BACKUP-MANIFEST.json`

Completed: `2026-09-07T20:10:09.2261194Z` (directory timestamp is UTC).

| Check | Result |
|---|---|
| Scope | Full Development/Test database; no schema/table/data exclusions |
| Format | PostgreSQL custom / **PGDMP** signature verified |
| Size | **522,113 bytes / 509.88 KiB** |
| pg_dump | **17.11**, exit **0** |
| pg_restore | **17.11**; `--list` **PASS** |
| Catalog entries | **682** |
| Barrel Hub application tables | **17 / 17**, with TABLE and TABLE DATA entries |
| `schema_migrations` | Present |
| Related objects verified against source catalog | **2 sequences, 33 indexes, 63 constraints** |
| Catalog corruption/read errors | None detected |
| Restore performed | **No** |

SHA256:

```text
191B67CDBD479E5EB5878A9AFC6415DDD0EEED5B44A0E97EE4ABB5E7D1BBF506
```

The current real public application table set was checked before dumping: `attachments`, `audit_events`, `auth_refresh_tokens`, `auth_session_families`, `divisions`, `location_divisions`, `locations`, `manager_notifications`, `outbox_events`, `push_deliveries`, `push_subscriptions`, `schema_migrations`, `tasks`, `user_location_divisions`, `user_management_scopes`, `users`, and `work_requests`. Supabase/system tables are not counted as Barrel Hub application tables. Both `task_code_seq` and `work_request_code_seq`, including their sequence-state catalog entries, were verified.

The archive was not altered after its checksum was generated. The previous backup was preserved. The new directory has restricted local filesystem access and is outside Git. Connection credentials were handled only in temporary processes, with verified TLS certificate/hostname checks; no connection credential file was created. Temporary helpers and containers were removed.

Verification proves the reported archive signature, readable catalog and checksum; it is **not a restore test**. No restore was performed. Supabase Storage remained untouched, and no binary Storage backup was attempted. Database metadata does not substitute for Storage object bytes. General recovery guidance remains in [BACKUP-RESTORE.md](BACKUP-RESTORE.md).

## Automated test evidence

Latest approved evidence from the Task filter catalog fix, retained without rerunning tests for this documentation task:

| Gate | Files | Passed | Failed | Skipped |
|---|---:|---:|---:|---:|
| Focused Web | 4 | 182 | 0 | 0 |
| Full Web | 59 | 956 | 0 | 0 |
| Focused API | 5 | 238 | 0 | 0 |
| Full API | 96 | 2,399 | 0 | 2 |

The two API skips are the expected external HEIC fixture skips. The new database-backed catalog authorization cases executed successfully; they were not skipped in the approved gate.

| Build / static gate | Result |
|---|---|
| Contracts typecheck / build | PASS / PASS |
| API typecheck / build | PASS / PASS |
| Web typecheck / build | PASS / PASS |
| Application working/staged Git diff checks | PASS |

## Manual testing and stabilization summary

The phase is CLOSED by Product Owner instruction. The following implementation summary is grounded in repository commits after the prior MVP technical close-out (`572ec0c`), with current code and mounted/API tests supporting the behavior. Commit references are historical evidence, not alternative release checkpoints.

| Area | Stabilized behavior and repository evidence |
|---|---|
| Admin users and access provisioning | Atomic profile/access provisioning (`3223419`); user locations validated against the dynamic catalog (`dc54a10`); simplified integrated membership and management-scope controls (`2e48008`, `23a9c94`). |
| Historical access | Preserve unchanged historical location/membership/scope relationships during unrelated edits while validating new grants (`7cc6442`); preservation does not bypass authorization or reactivate invalid grants. |
| Location/Division administration | Admin organization and user-access presentation cleanup (`bc4e5dd`), on the existing dynamic location/Division/mapping model; no hardcoded production catalog introduced. |
| Reporting UX and exports | Clear Apply/Reset behavior, separate draft/applied filters, exports from the applied filter snapshot, historical options and valid empty results (`bc4e5dd`). Task/Request report navigation, labels and result presentation aligned (`fc5e204`), preserving existing scoped preview/XLSX reporting. |
| Request/Task consistency | Shared Request labels and consistent linked Task/approval presentation across request lists and reports (`fc5e204`); responsible-Division and approval UI refinements (`fad277e`). |
| Task approval UX and takeover | Explicit takeover precedes new approval requests; request form/actions refined (`fad277e`, `f2e93ac`). Submit wording is `Solicită aprobare`; hide only an empty pre-takeover approvals section, preserving real historical approvals and error/retry state (`f932b30`). |
| Executive-first approval flow | New Task approval lineages use server-owned Executive-first routing; decision, fulfillment selection, backend checks and existing history remain consistent (`f2e93ac`). |
| Specialized approval fulfillment | Canonical fulfillment Tasks receive specialized execution presentation and actions; Executive decision UX supports optional fulfillment, while applicable blockage and completion gates remain enforced (`4a0f9f0`). |
| Blocking/completion behavior | Mounted/API regression coverage retains explicit takeover, blockage/resume handling, current approval obligations and fulfillment verification gates across normal/specialized Task flows (`fad277e`, `f2e93ac`, `4a0f9f0`). |
| Task filters and URL state | Local search, Location/Division multi-select, assignee, status, Bucharest-calendar deadline, canonical Task type and sorting; chips, reset, AND/OR behavior, URL persistence and `taskId` preservation (`9c36a84`). |
| Zero-Task catalog options | Dynamic active authorized catalog plus historical values from authorized Tasks; zero-Task Location/Division choices remain available and selectable without broad catalog exposure. Shared Task-read policy is behaviorally unchanged (`f9d77c1`). |
| Mobile behavior | Responsive report rows/cards, contained result scrolling and fixed-navigation clearance (`bc4e5dd`, `fc5e204`); wrapping filter controls, touch targets, visible focus and narrow-width layout rules (`9c36a84`). These are supported implementations/regressions, not a claim of exhaustive device certification. |
| Focus, drafts and reconciliation | Mounted regressions preserve focused controls/drafts across background updates and an authorized opened Task outside filters. Existing 15-second/focus/visibility refresh, MARK_SEEN and authoritative access cleanup remain intact (`9c36a84`, `f9d77c1`); catalog failure/retry and stale-response handling are independent of Task-list authorization. |

Relevant current evidence includes [Task filter predicates/tests](../apps/web/src/task-filters.spec.ts), [mounted Tasks](../apps/web/src/TasksPage.mounted.spec.tsx), [mounted Task approvals](../apps/web/src/TaskApprovalsPanel.mounted.spec.tsx), [Task catalog authorization tests](../apps/api/src/work-requests/task-filter-options.postgres.spec.ts), and [historical Admin access tests](../apps/api/src/admin-users/admin-user-access.historical.postgres.spec.ts). No new manual browser/device test or automated suite was performed for this documentation commit.

## Product and security rules for future updates

- **Membership = work/assignment eligibility. Management Scope = management authority. Membership != management authority.** Own membership can supply a legitimate Task filter option without granting management or broader Task visibility.
- Location Manager authority uses an active **location-wide Management Scope**. Division Manager authority uses the exact **Location + Division**, subject to current active identity, location access, role and endpoint policy.
- Executive authority follows the applicable backend policy; do not manufacture Management Scopes for Executives or assume an unlimited bypass of historical Division-authority rules.
- Functional role **`ACCOUNTING` is independent from Division `FINANCE`**. This distinction is explicitly covered by the Admin access tests.
- UI button hiding alone is not authorization. Backend/database authorization remains authoritative; Task read, Task writes, reporting and assignment eligibility retain separate policy boundaries.
- Approval fulfillment identity uses the canonical **`fulfillmentApprovalId`** relation. Never infer fulfillment from Task titles or descriptions.
- New Task approval routing is intentionally Executive-first. Stored historical approval authority is retained, not silently re-resolved into a new routing model.

The [permission guide](PERMISSIONS.md) provides background; current [Task-read policy](../apps/api/src/authorization/task-read.policy.ts) and [linked-approval policy](../apps/api/src/work-requests/linked-approvals.policy.ts) govern actual behavior at the approved application SHA.

## Known limitations and deferred items

- Task filtering remains local over the full authorized Task response; filter choices add an authorized organization catalog, not broader Task fetching.
- Approval/history-based, attachment-based, reporter/source-type and reassignment-history **Task filters** are deferred. Existing Request-report capabilities do not imply these Task-list filters exist.
- Historical blockage filtering requires richer aggregation/history support; current status filtering is not a historical blockage query.
- Automatic future approval routing to a Division Manager is not implemented. The current Executive-first model remains intentional; readable legacy Division-authority history is not future automatic routing.
- Memory-only mode has no authoritative dynamic organization catalog. The catalog endpoint reports unavailability; the Web retains authorized Task-derived options and offers retry.
- This final backup covers the database only. Binary Storage recovery and a real-backup restore test are not established by this artifact; the earlier disposable synthetic restore drill is separate evidence.

These are intentional scope/recovery limits, not invented functionality or new close-out blockers.

## Client Production status

**Client Production was NOT accessed or modified during the final Development/Test backup and close-out.** No assumption may be made later that Client Production still matches any previously recorded SHA, schema or configuration.

Before any Client Production update, the dedicated **Client Production Updates** workflow must verify the real current Production state again. This document neither authorizes a Production change nor replaces that workflow.

## Handoff — Client Production Updates

This section only supplies the approved Development/Test source checkpoint. It is **not a replacement** for the existing instructions in the dedicated Client Production Updates chat/workflow.

| Handoff item | Approved value |
|---|---|
| Source application SHA | **`f9d77c13d20234c61d93fb89b4f45bc32ab4c924`** |
| Source branch | `feature/task-deadline` |
| Development/Test DB schema | **16** |
| Final Development/Test backup | `barrels-hub-devtest-v16-20260907-200950.backup` |
| Backup SHA256 | `191B67CDBD479E5EB5878A9AFC6415DDD0EEED5B44A0E97EE4ABB5E7D1BBF506` |
| Source Web Railway verification | **SUCCESS**, exact approved application SHA |
| Source API Railway verification | **SUCCESS**, exact approved application SHA |

**Client Production must be inspected before promotion.** Do not assume its SHA, schema version, environment variables, database state, branch state or deployment state. The dedicated Production workflow remains authoritative for the actual promotion procedure. The separate documentation commit must not be substituted for the approved source application SHA.
