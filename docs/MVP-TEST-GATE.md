# Reproducible MVP technical gate

Run from `C:\Dev\barrels-hub` with the repository-pinned pnpm version (`packageManager`), compatible Node (Docker uses Node 22), installed lockfile dependencies, and local Docker. Commands below are **gate instructions**; completed runs are recorded separately in the dated evidence below. No live database, object storage, push credentials or production `.env` belongs in the test process.

Baseline evidence: [current state](PROJECT-CURRENT-STATE.md). A green run with skipped PostgreSQL groups is not the accepted full gate. Record SHA, tool versions, environment setup, exact commands, counts/skips and exit codes. Do not fix unrelated baseline debt silently or retry until a failure disappears.

## Fresh disposable PostgreSQL setup

Use a separate PowerShell process with no live API/DB/provider credentials. Never use `DATABASE_URL` or compose's persistent developer DB as a test target. [PostgresTestHarness](../apps/api/test/postgres-test-harness.ts) requires test-named roots; cluster role bootstrap also requires the explicit marker. Its generated child DB cleanup is not permission to reuse a live cluster.

Each full API run needs **three new containers**: a shared test root, a separate fresh role-bootstrap cluster, and a separate managed-policy fixture cluster. The [cross-root regression](../apps/api/test/postgres-test-harness.spec.ts) deliberately races role creation across distinct DB roots in one cluster. It cannot be faithfully reproduced by pointing the role variable at the shared migration cluster or reusing a previous role-bootstrap cluster. The [managed candidate tests](../apps/api/src/database/managed-clean-profile.spec.ts) need their own PostgreSQL 17 superuser fixture root to create synthetic provider/app roles and test elevated-attribute rejection without altering the shared test roles. Application operations use the generated unprivileged LOGIN role. All three clusters require the disposable marker; none may be live.

Provision once per full run (and anew for Run 2). This creates only disposable local resources, publishes trust-authenticated PostgreSQL on loopback, and has no password to store. Never apply trust authentication to live/remote services.

The helper resolves the effective context (including `DOCKER_CONTEXT`), rejects `DOCKER_HOST`, and parses the endpoint before any container is created. `npipe:` alone is not local proof: its server must be exactly `.`; alternate local Docker Desktop pipe names are allowed. Unix endpoints must be hostless filesystem sockets. TCP/HTTP/SSH and remote named pipes fail closed. Metadata warnings also fail closed rather than accepting a fallback context. The commands below pin the validated host; remove routing/TLS overrides **only in this separate operator process**, and retain the same endpoint through cleanup. Do not change it mid-run.

```powershell
$dockerEndpoint = node scripts/disposable-restore-drill.cjs --check-local-docker
if ($LASTEXITCODE -ne 0 -or -not $dockerEndpoint) { throw 'Verified local Docker endpoint required' }
foreach ($routingName in 'DOCKER_CONTEXT','DOCKER_HOST','DOCKER_TLS','DOCKER_TLS_VERIFY','DOCKER_CERT_PATH') {
  Remove-Item "Env:$routingName" -ErrorAction SilentlyContinue
}
docker --host $dockerEndpoint image inspect postgres:17-alpine | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Provision the approved image separately first' }
$gateRun = [guid]::NewGuid().ToString('N')
$gateMain = docker --host $dockerEndpoint run -d --name "bh-gate-main-$gateRun" --label "barrels.test-gate=$gateRun" -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=bh103_gate_test -p 127.0.0.1::5432 --tmpfs /var/lib/postgresql/data postgres:17-alpine postgres -c bh103.disposable_cluster=on
if ($LASTEXITCODE -ne 0 -or $gateMain -notmatch '^[a-f0-9]{64}$') { throw 'Main container creation failed' }
$gateRoles = docker --host $dockerEndpoint run -d --name "bh-gate-roles-$gateRun" --label "barrels.test-gate=$gateRun" -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=bh103_roles_test -p 127.0.0.1::5432 --tmpfs /var/lib/postgresql/data postgres:17-alpine postgres -c bh103.disposable_cluster=on
if ($LASTEXITCODE -ne 0 -or $gateRoles -notmatch '^[a-f0-9]{64}$') { throw 'Role container creation failed; clean owned main container below' }
$gateManaged = docker --host $dockerEndpoint run -d --name "bh-gate-managed-$gateRun" --label "barrels.test-gate=$gateRun" -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=bh103_managed_test -p 127.0.0.1::5432 --tmpfs /var/lib/postgresql/data postgres:17-alpine postgres -c bh103.disposable_cluster=on
if ($LASTEXITCODE -ne 0 -or $gateManaged -notmatch '^[a-f0-9]{64}$') { throw 'Managed fixture creation failed; clean owned containers below' }
```

Before setting URLs, check all three containers. Use explicit TCP loopback, not the image's temporary initialization Unix socket. `pg_isready` is only server readiness; `SELECT 1` must also succeed with the exact DB/user. If still starting, repeat these readiness commands only within a 30-second budget; do not start tests until all succeed. Authentication, missing DB, Docker execution or SQL errors are not permission for generic retries. If startup fails, stop and clean owned resources. The restore helper implements its own bounded version of this gate.

```powershell
docker --host $dockerEndpoint exec $gateMain pg_isready -h 127.0.0.1 -p 5432 -U postgres -d bh103_gate_test -t 1
if ($LASTEXITCODE -ne 0) { throw 'Main not ready' }
docker --host $dockerEndpoint exec $gateMain psql -X --no-password -h 127.0.0.1 -p 5432 -U postgres -d bh103_gate_test -v ON_ERROR_STOP=1 -Atc 'SELECT 1'
if ($LASTEXITCODE -ne 0) { throw 'Main database connection failed' }
docker --host $dockerEndpoint exec $gateRoles pg_isready -h 127.0.0.1 -p 5432 -U postgres -d bh103_roles_test -t 1
if ($LASTEXITCODE -ne 0) { throw 'Role cluster not ready' }
docker --host $dockerEndpoint exec $gateRoles psql -X --no-password -h 127.0.0.1 -p 5432 -U postgres -d bh103_roles_test -v ON_ERROR_STOP=1 -Atc 'SELECT 1'
if ($LASTEXITCODE -ne 0) { throw 'Role database connection failed' }
docker --host $dockerEndpoint exec $gateManaged pg_isready -h 127.0.0.1 -p 5432 -U postgres -d bh103_managed_test -t 1
if ($LASTEXITCODE -ne 0) { throw 'Managed fixture not ready' }
docker --host $dockerEndpoint exec $gateManaged psql -X --no-password -h 127.0.0.1 -p 5432 -U postgres -d bh103_managed_test -v ON_ERROR_STOP=1 -Atc 'SELECT 1'
if ($LASTEXITCODE -ne 0) { throw 'Managed fixture connection failed' }
foreach ($gateId in @($gateMain,$gateRoles,$gateManaged)) {
  $gateInfo = (docker --host $dockerEndpoint inspect $gateId | ConvertFrom-Json)[0]
  if ($LASTEXITCODE -ne 0 -or $gateInfo.Config.Labels.'barrels.test-gate' -ne $gateRun) { throw 'Ownership mismatch' }
  $gateBinding = $gateInfo.NetworkSettings.Ports.'5432/tcp'[0]
  if ($gateBinding.HostIp -ne '127.0.0.1' -or $gateBinding.HostPort -notmatch '^\d+$') { throw 'Not a local isolated binding' }
  if ($gateId -eq $gateMain) { $mainPort = $gateBinding.HostPort }
  elseif ($gateId -eq $gateRoles) { $rolesPort = $gateBinding.HostPort }
  else { $managedPort = $gateBinding.HostPort }
}
$mainRoot = "postgresql://postgres@127.0.0.1:${mainPort}/bh103_gate_test"
$roleRoot = "postgresql://postgres@127.0.0.1:${rolesPort}/bh103_roles_test"
$managedRoot = "postgresql://postgres@127.0.0.1:${managedPort}/bh103_managed_test"
$gateVariables = @(
  'BH103_POSTGRES_URL','BH103_V9_POSTGRES_URL','BH103_CLEAN_START_POSTGRES_URL',
  'BH103_V12_POSTGRES_URL','BH103_V13_POSTGRES_URL','BH103_V14_POSTGRES_URL',
  'BH103_V15_POSTGRES_URL','BH103_V16_POSTGRES_URL','BH103_ADMIN_ATOMIC_POSTGRES_URL',
  'BH103_LINKED_APPROVALS_POSTGRES_URL','BH103_REQUEST_REPORT_POSTGRES_URL',
  'BH103_TASK_READ_POSTGRES_URL','BH104_REQUEST_AUTH_POSTGRES_URL'
)
foreach ($gateName in $gateVariables) { [Environment]::SetEnvironmentVariable($gateName,$mainRoot,'Process') }
$env:BH103_ROLE_BOOTSTRAP_POSTGRES_URL = $roleRoot
$env:BH103_MANAGED_CLEAN_POSTGRES_URL = $managedRoot
Remove-Item Env:BH103_V11_ALLOW_REMOTE_POSTGRES_TEST -ErrorAction SilentlyContinue
```

The URLs above are synthesized credential-free loopback targets, not copied environment values. Do not print an inherited environment. Child DBs/roles are created by the harness; never weaken role or target checks to make tests run.

## Full API — two fresh runs

```powershell
pnpm --filter @barrels/api test --maxWorkers=2
if ($LASTEXITCODE -ne 0) { throw 'API gate failed; preserve failure and clean disposable resources' }
```

Run 1 → record results → cleanup below → provision **new main, role and managed containers/ports** → run the same command for Run 2 → record results → cleanup again. Do not run the role-bootstrap focused test first and then reuse that cluster for a full run. Missing managed URL skips its PostgreSQL cases and invalidates the full gate. Earlier technical-gate evidence recorded 2122 passed / 0 failed / 2 external-fixture skips; that is historical, not a required current test count. Explain additions rather than matching a stale number by skipping tests.

Always clean after success **or failure**, while the owning `$gateRun` and returned IDs are retained. If interrupted, inspect the exact run label and names first; never use global Docker prune.

```powershell
foreach ($gateId in @($gateMain,$gateRoles,$gateManaged)) {
  if (-not $gateId) { continue }
  if ($gateId -notmatch '^[a-f0-9]{64}$') { throw 'Invalid owned container ID; inspect manually' }
  $gateInfo = (docker --host $dockerEndpoint inspect $gateId | ConvertFrom-Json)[0]
  if ($LASTEXITCODE -ne 0 -or $gateInfo.Config.Labels.'barrels.test-gate' -ne $gateRun) { throw 'Do not remove an unverified container' }
  docker --host $dockerEndpoint stop $gateId
  if ($LASTEXITCODE -ne 0) { throw 'Stop failed; inspect owned container' }
  docker --host $dockerEndpoint rm $gateId
  if ($LASTEXITCODE -ne 0) { throw 'Cleanup failed' }
}
foreach ($gateName in $gateVariables) { [Environment]::SetEnvironmentVariable($gateName,$null,'Process') }
Remove-Item Env:BH103_ROLE_BOOTSTRAP_POSTGRES_URL -ErrorAction SilentlyContinue
Remove-Item Env:BH103_MANAGED_CLEAN_POSTGRES_URL -ErrorAction SilentlyContinue
```

## Focused API checks

Use the same disposable setup where PostgreSQL groups are selected, with a fresh dedicated role cluster whenever selecting the harness spec. These are exact Vitest file/directory selectors relative to `apps/api`; choose relevant groups, not every command after every documentation edit.

```powershell
# Harness and schema security; do not reuse its role cluster for another invocation.
pnpm --filter @barrels/api test test/postgres-test-harness.spec.ts src/database/database-v15.spec.ts src/database/database-v16.spec.ts --maxWorkers=2

# Slice 2 five-suite regression group; alternate order is a separate invocation.
pnpm --filter @barrels/api test src/auth/session.postgres.spec.ts src/attachments/attachments-v9.postgres.spec.ts src/work-requests/work-requests.task-management.postgres.spec.ts src/attachments/attachment-processing.postgres.spec.ts src/database/database-v16.spec.ts --maxWorkers=2
pnpm --filter @barrels/api test src/auth/session.postgres.spec.ts src/attachments/attachments-v9.postgres.spec.ts src/work-requests/work-requests.task-management.postgres.spec.ts src/attachments/attachment-processing.postgres.spec.ts src/database/database-v16.spec.ts --maxWorkers=1 --sequence.shuffle.files --sequence.seed=1703

# Authorization, BOLA, assignments, management scopes, linked decisions/gates/races.
pnpm --filter @barrels/api test src/authorization src/admin-user-management-scopes src/work-requests src/attachments/attachments-v9.postgres.spec.ts src/admin-users/admin-users.atomicity.spec.ts --maxWorkers=2

# Task + Request reporting, HTTP authorization/binary response, XLSX sanitization/limits.
pnpm --filter @barrels/api test src/reporting --maxWorkers=2
```

Check each exit code before continuing, preserve failed assertions, inspect skipped groups. API `test` already builds contracts before `vitest run`; it does not run a live HTTP deployment. Real HTTP regression tests boot isolated test applications. Reporting tests are not permission to export operational data.

## Report & Track Slice 2 initialization gate

**Corrected Slice 2: IMPLEMENTED / DEVELOPMENT/TEST PASS, 2026-09-10.** The [compatibility investigation](SLICE-2-V17-COMPATIBILITY.md#validation-and-promotion-boundary) records accepted tests for `9735757244aa9aa32faab0f6330cac08f6401785`: 78 focused passes, two full runs of 99 files / 2,487 passes / 2 expected HEIC skips, 47 helper safety passes and successful typecheck/builds. The Product Owner's subsequent [runtime close-out](INSTANCE-REGISTRY.md#developmenttest-slice-2-close-out) verifies the LEGACY v17 upgrade. Application suites were not rerun for documentation-only close-out changes.

**Historical gate for `5da1919`:** the first Slice 2 deployment was rolled back on 2026-09-10 after failed startup; see the preserved [failure/rollback record](INSTANCE-REGISTRY.md#developmenttest-slice-2-runtime-failure-and-rollback). The original tests and counts below remain historical evidence. Their earlier success did not establish managed-provider deployment compatibility; the corrected implementation adds the provider-grant regression coverage linked above.

Use the same disposable PostgreSQL routing above, including `BH103_CLEAN_START_POSTGRES_URL`; never substitute a live target. [Initializer tests](https://github.com/BogdanCruceru/barrels-hub/blob/5da1919fb19c75ddb5f6e6377bcb3e4e7b07e02d/apps/api/src/database/database-initialization.spec.ts) cover both PostgreSQL and PGlite, truthful ledgers, schema/security/default-privilege parity, zero rows, restart after onboarding, legacy upgrade/data preservation, malformed history/provenance, target binding, demo rejection, phase failures, competing initializers/startup and uncertain commit acknowledgement. The one-shot entrypoint is exercised without AppModule/workers. Memory is rejected as clean initialization evidence.

```powershell
pnpm --filter @barrels/api test src/database src/auth/identity.service.spec.ts src/attachments/attachments-v9.postgres.spec.ts --maxWorkers=2
```

Historical version-specific fixtures use [HistoricalV16DatabaseService](https://github.com/BogdanCruceru/barrels-hub/blob/5da1919fb19c75ddb5f6e6377bcb3e4e7b07e02d/apps/api/test/historical-v16-database.ts) to execute the unchanged migration chain at its original boundary; partial-history tests and legacy ID/code assertions remain intact. Current ordinary startup and v16→v17 upgrade are separately tested using the real DatabaseService, including three canonical legacy Locations, renamed/deactivated rows, added Locations/business data and unchanged 1–16 ledger timestamps.

The frozen baseline is verified against independently executed historical migrations, not regenerated during tests or startup. Compare shared schema plus explicit engine security differences, including default privileges. Do not update the pinned checksum merely to accept drift. Run the two fresh full API gates, API typecheck/build and restore-helper checks for this database initialization change; record only the two documented HEIC skips. This source/test gate does not authorize live initialization, account bootstrap or deployment.

### Slice 2 validation evidence — 2026-09-09

Validated the uncommitted implementation on `feature/report-track-clean-initialization`, based on `789fabf59f9effbd819123a09e398779e5d4e51f`; this is not a test claim for the unchanged base or a deployed SHA. Toolchain: Node **22.23.2**, pnpm **11.16.0**, TypeScript **6.0.3**, Vitest **4.1.10**, PGlite **0.5.4**, disposable PostgreSQL **17.11**.

| Check | Final result |
|---|---|
| `pnpm --filter @barrels/api test src/database/database-initialization.spec.ts --maxWorkers=1` | **66 passed, 0 failed, 0 skipped**, both engines enabled; exit 0 |
| Full API Run 1, `pnpm --filter @barrels/api test --maxWorkers=2` | **99 files; 2475 passed, 0 failed, 2 HEIC skips**; 385.03 s; exit 0 |
| Full API Run 2, same command and unchanged implementation | **99 files; 2475 passed, 0 failed, 2 HEIC skips**; 396.75 s; exit 0 |
| API typecheck / build; contracts build through the API scripts | **PASS**, exit 0 |
| `node --test scripts/disposable-restore-drill.spec.cjs`; helper syntax / initializer help | **47 safety tests passed**; syntax/help PASS; exit 0 |
| Final synthetic v17 backup/restore drill | **PASS**, 18 table counts/fingerprints and checked schema/security/sequence relationships matched; [scope and evidence](BACKUP-RESTORE.md#slice-2-synthetic-v17-restore-evidence--2026-09-09) |

Each final full run used a new main container and a separate new role-bootstrap container, pinned to the verified local Docker endpoint, credential-free loopback test URLs and the explicit disposable-cluster marker. Owned containers and temporary test data were cleaned. The 66 new initialization tests explain this slice's test-count increase; no legacy assertions were removed. An earlier focused run exposed a new PGlite test fixture using a single-statement query for multi-statement DDL; it was corrected to use the engine executor. Review also added default-privilege parity and UUID-case retry coverage before both final full runs. Web code was unchanged; Web tests/build and live health/deployment were not run for this slice.

## Report and Track Slice 3 first Administrator gate

**2026-09-10 — IMPLEMENTED / DEVELOPMENT/TEST PASS.** The source/test evidence below was collected on `feature/report-track-first-admin-bootstrap` from `9056f474a8ba2389390d0b21006b82d5bd3bb743`, then committed as `5862d7dec85d6e678f9ba37aaf450f7e9f935636` and promoted. No real account or live database write occurred during implementation/testing. The [technical guide](SLICE-3-FIRST-ADMINISTRATOR.md) retains the operator CLI design and live-target boundaries.

**Subsequent Product Owner runtime verification:** API SUCCESS; PostgreSQL connected; schema v17 ready; Nest startup PASS. Development/Test remained LEGACY, with one v17 row, 17 ledger rows and unchanged counts (users 9, Locations 4, Requests 45, Tasks 34). No migration, bootstrap or Administrator creation occurred; `user.first_administrator_bootstrapped` count was zero. Web skipped the Slice 3 commit; its existing deployment remains SUCCESS. See the [dated registry evidence](INSTANCE-REGISTRY.md#developmenttest-slice-3-close-out). This verifies normal LEGACY startup, not CLEAN bootstrap: the CLI was not executed on Development/Test, which is intentionally not a valid target. Successful CLEAN bootstrap remains proven on disposable PostgreSQL 17.6 / PGlite targets. Application suites were not rerun for this documentation-only close-out.

Toolchain: Node **22.23.2**, pnpm **11.16.0**, TypeScript **6.0.3**, Vitest **4.1.10**, PGlite **0.5.4**, disposable PostgreSQL **17.6**. Each final full run used a new main cluster and a separate new role-bootstrap cluster, loopback-only publication, the disposable-cluster marker and a non-superuser/BYPASSRLS `postgres` role. The local PostgreSQL image was initialized into fresh temporary storage; no live database or credentials were copied. Owned containers and temporary PGlite databases were cleaned.

| Check | Result |
|---|---|
| Focused bootstrap unit/integration | 146 passed with PostgreSQL/PGlite enabled, followed by 1 independently selected real connection-loss regression; all 147 are included in each final full run |
| Focused identity, authorization, organization and normal user-provisioning regressions | 428 passed across 12 files before the final isolation/connection-loss refinements; final behavior also covered by both full runs below |
| Final full API run 1 | **101 files; 2634 passed, 0 failed, 2 known HEIC skips**; 457.87 s; exit 0 |
| Final full API run 2, unchanged implementation | **101 files; 2634 passed, 0 failed, 2 known HEIC skips**; 449.65 s; exit 0 |
| API typecheck / API build / contracts build | PASS, exit 0 |
| Built CLI import/help and source comparison | AppModule not loaded; historical SQL and existing methods unchanged except the narrow connection-helper extension; normal authentication/provisioning/contracts unchanged |

The two new bootstrap suites add 147 tests to the previous 2487-pass baseline. They cover canonical non-echoing PIN input and cancellation, all zero-data categories, provenance/LEGACY rejection, exact records, backend onboarding, random salted hashing/login/lockout, different-username concurrency, inherited repeatable-read defaults, ordinary writer contention, lock timeout, real checked-out connection loss, phase rollback, uncertain acknowledgement and restart. The connection-loss-only invocation intentionally excluded unrelated tests by name; the only skips in either full gate are the two documented HEIC fixtures.

Early validation corrected disposable Docker bridge authentication and a test database-prefix mismatch. Review added explicit read-committed isolation and safe checked-out PostgreSQL error handling before both final full runs. The complete implementation was unchanged between those runs. Web, historical migrations, v17 baseline/classification, dependencies and runtime configuration files were unchanged; Web tests and live-runtime checks were not performed during implementation/testing. The later Product Owner runtime verification is recorded separately above.

```powershell
# With the approved disposable PostgreSQL routing above; never substitute live targets.
pnpm --filter @barrels/api test src/auth/first-administrator.spec.ts src/auth/first-administrator.integration.spec.ts --maxWorkers=2
pnpm --filter @barrels/api typecheck
pnpm --filter @barrels/api build
pnpm --filter @barrels/api test --maxWorkers=2
# Clean resources, provision new main/role clusters, then repeat the full API command.
```

## Web and type/build gate

### Report and Track Slice 4 clean-start gate

Historical source evidence retained for the independent Web improvements. The simple commercial candidate requires fresh focused/type/build checks; this section does not claim those checks have run or authorize repeated full suites.

### TaskDeadlinePicker browser-only cancellation coverage

The compact Ant Design `TaskDeadlinePicker` retains automated jsdom coverage for five-minute increments, explicit confirmation, exact payload parts, parent-value synchronization, non-grid existing minutes and clear/reset semantics. The normal jsdom suite does **not** claim automated Escape-cancellation coverage: the current synthetic jsdom keyboard interaction does not trigger rc-picker's `onOpenChange(false)`, so it cannot reliably verify the unconfirmed-close lifecycle. Production code is not changed to accommodate that test-environment limitation.

The Product Owner manually verified the real component in isolated local Chrome on **2026-09-21** using the temporary preview at `http://127.0.0.1:5174/task-deadline-picker-preview.html`. The exact scenario was:

1. Start the dedicated preview from `C:\Dev\barrels-hub-antd-poc\apps\web` with `pnpm.cmd exec vite --config .\vite.task-deadline-preview.config.ts`.
2. Verify the initial synthetic deadline `03.09.2030 17:00`.
3. Select `04.09.2030 18:25` and confirm with OK.
4. Verify the confirmation count is exactly `1`.
5. Reopen the picker, select temporary `17:35` without confirmation and press Escape.
6. Verify the popup closes, the visible value returns to `04.09.2030 18:25`, the committed parent fields remain `04.09.2030`, `18`, `25`, and reopening starts from `18:25`.
7. Clear the picker and verify empty date/hour with minute `00`.

The Product Owner reported **PASS** for every step above. This is browser-manual evidence, not automated Vitest evidence. It must be repeated in the isolated preview until an approved real-browser test capability exists. Do not label the jsdom test as Escape coverage or add a mock/workaround; automate this scenario later only if suitable browser testing capability is introduced.

### Shared date-time picker expansion

The shared compact Ant Design picker is used for compatible user-editable deadline
flows: direct problem-report assignment, blocked-task resume, ordinary task
reassignment, resume-plan decisions, approval fulfillment and blocked-task
review scheduling. These flows retain browser-local date/time conversion,
future-deadline validation, explicit confirmation, clear/reset to empty
date/hour plus minute `00`, and exact existing stored minutes.

New selections in the standard deadline flows remain `00, 05, …, 55`.

The blocked-task review scheduler also uses the shared picker with its
precision-preserving one-minute mode. It supports all 60 minute values,
including arbitrary stored review times, without changing its browser-local
conversion, future validation or scheduling payload. Other new deadline
selections remain on the standard five-minute grid.

### Report and Track Slice 4 clean-start gate

**2026-09-10 — IMPLEMENTED / DEVELOPMENT/TEST PASS:** Product Owner verification records Web SUCCESS at `ebccb796ec3f26186ed15fb620f5fb404cd9f0df`, API SKIPPED and unchanged LEGACY schema v17. Hosted desktop regression passed: normal Executive Home, **Locațiile tale: 4**, no inappropriate setup card, usable navigation and no obvious layout regression. Real-device mobile visual/interaction acceptance passed on the tested physical phone. Exact 320/360/390 widths were not separately certified and no exhaustive device matrix was performed; the Product Owner accepted this limitation for Slice 4 closure alongside responsive code/test coverage. CLEAN-specific empty-state acceptance remains automated production-component evidence, not manual execution on a modified LEGACY target. See the [acceptance scope](SLICE-4-CLEAN-START-UX.md#hosted-acceptance-and-limits) and [instance record](INSTANCE-REGISTRY.md#developmenttest-slice-4-close-out). Accepted automated evidence below was not rerun for documentation-only close-out; R1/R2/R3/P2 remain PASS.

**2026-09-10 local gate after Organization recovery correction:** `feature/report-track-clean-start-ux`, approved shared base `db0c4049b4a9bc5d2f05b0e203c0527d226741b7`; original Slice 4 commit `e20edf7e76b8481c0c2e82730f941b8d7f3eb715` and R1–R3 commit `bc9b92b7f5e35b2cfab2ed48a344be490a22366c` are preserved. New recovery regressions: 1 file / 9 selected tests PASS. Organization, R2/R3 freshness and failed-Division-create run: 2 files / 38 tests PASS. Administration, Create Request and auth/session regressions: 14 files / 240 tests PASS. Full Web runs after the recovery correction: **61 files / 1006 tests PASS, twice**. Normal Web typecheck and production/PWA build PASS. No full API suite rerun: API and contracts source were unchanged; the normal Web typecheck ran its existing contracts build step. Earlier 60-file / 982-test and 61-file / 997-test runs predate this recovery correction and do not prove its cases.

[Route-level clean-start tests](../apps/web/src/clean-start.mounted.spec.tsx) exercise real App, pages and AuthProvider with synthetic HTTP fixtures, including legacy/renewable access reload, failed reads, no automatic grants, role denial and zero-scope Request creation. Organization and auth suites additionally cover failed saves/associations and a late reload after logout/new login. Existing history/access regressions pass in the full suite.

[Freshness regressions](../apps/web/src/clean-start-freshness.mounted.spec.tsx) mount production Users/Create Request components with synthetic HTTP data and controlled auth-context changes, retaining the real request guard. They verify failed re-read != current empty, old editor/session/selection rejection, same-user draft preservation, blocked unverified submissions, explicit reselection after access removal and no draft carryover to another principal. [Organization regressions](../apps/web/src/AdminOrganizationPage.mounted.spec.tsx) cover delayed old empty/error responses, latest failure/retry and failed Division creation. See the [correction rules](SLICE-4-CLEAN-START-UX.md#r1r3-freshness-corrections).

The nine new Organization cases additionally prove that obsolete conflict recovery cannot supersede newer reads, even within the same session. They cover newer pending/successful reads, token/principal changes, unmount, current recovery success/failure and late completion/finalization after an accepted recovery is superseded. Eight reproduced failures before the fix. Run them with `pnpm --filter @barrels/web test src/AdminOrganizationPage.mounted.spec.tsx -t "conflict recovery eligibility"`; the production component and shared guard remain real. See the [local eligibility model](SLICE-4-CLEAN-START-UX.md#organization-conflict-recovery-correction).

Reproduce with `pnpm --filter @barrels/web typecheck`, `pnpm --filter @barrels/web build` and two separate `pnpm --filter @barrels/web test` runs. Use `pnpm.cmd` in Windows PowerShell where required. Existing Vite configuration/chunk/deprecation notices and jsdom document-navigation notices are not physical-browser acceptance evidence. No repository real-browser acceptance tooling is configured; no dependency was added. Complete the [desktop/mobile checklist](SLICE-4-CLEAN-START-UX.md#manual-acceptance-after-authorized-promotion) after separately authorized promotion. Never manufacture a clean state by modifying live Development/Test organization data.

```powershell
pnpm --filter @barrels/contracts typecheck
pnpm --filter @barrels/contracts build
pnpm --filter @barrels/api typecheck
pnpm --filter @barrels/api build
pnpm --filter @barrels/web test
pnpm --filter @barrels/web typecheck
pnpm --filter @barrels/web build
git diff --check
```

Run individually and require exit zero for each. Root `pnpm test` expands to recursive package tests, including API; do not substitute it for the isolated two-run procedure. Root `pnpm typecheck`/`pnpm build` are recursive equivalents for all packages. Contracts' test script is informational, not an extra test suite. Do not run `pnpm format` during a verification-only step: it writes files.

Focused reporting Web example: `pnpm --filter @barrels/web test src/AdminReportsPage.mounted.spec.tsx src/AdminRequestReportsPage.mounted.spec.tsx src/api.reporting.spec.ts src/api.request-reporting.spec.ts`. Use current filenames and real API-path tests when reviewing access refresh/stale-response behavior.

## Report and Track Slice 5 branding gate

**2026-09-10 — IMPLEMENTED / DEVELOPMENT/TEST PASS.** Product Owner supplied evidence records Web and API SUCCESS at final application `bc9b126a1c20cff522aff1a37d2918fe67fd17a7`, both selectors absent, real `barrel-hub` fallback PASS, successful API startup and unchanged LEGACY schema v17/representative data. Manual hosted visual acceptance confirms unchanged legacy logo, OPERATIONS HUB, colors and layout, without accidental Report & Track branding. No migration, bootstrap or environment value change occurred. See the [dated instance evidence](INSTANCE-REGISTRY.md#developmenttest-slice-5-close-out). Explicit Report & Track local evidence is PASS; hosted visual acceptance belongs to later isolated Commercial provisioning and is not a Development/Test failure. No application suites were rerun for this documentation-only close-out.

**Original local implementation evidence, 2026-09-10:** commit `1b60d78e9f291c7c15fe5178f8124a617539d889`, branch `feature/report-track-branding`, parent/shared source `88552330359abff6e9785b836dc1538d8d35461f`. Node 22.23.2, pnpm 11.16.0, installed lockfile dependencies. The [Slice 5 guide](SLICE-5-BRANDING-PROFILES.md) records selectors, assets, contrast and acceptance boundaries. The subsequent export correction has separate evidence below.

| Check | Result |
|---|---|
| Focused Web branding / manifest / push / export checks | PASS: 6 files / 94 tests |
| Focused API profile and XLSX checks | PASS: 3 files / 33 tests |
| Web typecheck | PASS |
| API typecheck / build | PASS / PASS |
| Final full Web run 1 | PASS: 63 files / 1,046 tests, 0 skipped; 41.46 seconds |
| Final full Web run 2 | PASS: 63 files / 1,046 tests, 0 skipped; 39.65 seconds |
| Full API run 1 | PASS: 102 files / 2,645 passed / 2 unchanged HEIC skips; 482.05 seconds |
| Full API run 2 | PASS: 102 files / 2,645 passed / 2 unchanged HEIC skips; 473.19 seconds |

The final Web runs include Slice 4 clean-start/freshness/Organization recovery, auth, navigation and reporting regressions. New tests exercise actual production components and filename wrappers, profile resolution, default legacy colors, scoped CSS and token contrast. The real API AppModule rejects invalid `BRAND_PROFILE` during provider construction; the database startup spy remains uncalled. Attachment/push workers start in later lifecycle hooks, which are not reached. Valid profile tests inject both XLSX services and verify selected filenames and valid ZIP signatures; existing workbook-content and authorization suites remain unchanged.

Each full API run uses two fresh owned local PostgreSQL containers, with separate role-bootstrap roots, loopback-only randomized ports, disposable-cluster markers and no live credentials, following the procedure above. The pre-existing `postgres:17-alpine` image ID is `sha256:18cfe3ef5e6815560c98237d6216d1e5119702fb0f3894c8785dd58b8bbe5d73`. Local PGlite fixtures are also exercised. Owned containers are removed after each run; no live database, provider, Storage or Client Production is a test target.

Commands, executed separately with exit checks:

```powershell
pnpm --filter @barrels/web test src/branding.spec.tsx src/branding-styles.spec.ts src/pwa.spec.ts src/push-payload.spec.ts src/api.reporting.spec.ts src/api.request-reporting.spec.ts
pnpm --filter @barrels/api test src/reporting/report-branding.spec.ts src/reporting/reporting-xlsx.service.spec.ts src/reporting/request-reporting-xlsx.spec.ts --maxWorkers=2
pnpm --filter @barrels/web typecheck
pnpm --filter @barrels/api typecheck
pnpm --filter @barrels/api build
pnpm --filter @barrels/web test
pnpm --filter @barrels/api test --maxWorkers=2
```

Final Web production matrix runs `pnpm --filter @barrels/web build` in isolated processes with `VITE_BRAND_PROFILE` absent, `barrel-hub`, `report-track`, then an invalid value. All three valid builds exit 0; the invalid value exits 1 with the safe configuration error. Absence means removing the process variable, not setting an empty string. Built HTML root/title/favicon/Apple metadata, manifest structure/names, icon paths and compiled-worker task/Request notifications are checked for each valid build. The compiled worker is executed in an isolated Node VM, not merely searched for strings. Precache checks exclude inactive artwork: 14 entries for each profile (legacy 1,069.74 KiB; Report & Track 2,346.57 KiB). The heavier Report & Track cache retains the approved unchanged master.

Non-blocking build warnings remain: Vite's future native config-loader import-extension warning, application chunk size above 500 kB, and the PWA tool's deprecated `inlineDynamicImports` option. No dependency or unrelated bundling changes were made. Initial new-test harness issues (filesystem URL resolution, missing DOM stub and typed query fixtures) were corrected before the passing final gates; an accidentally empty selector in the build harness correctly failed and was corrected to genuine absence. Temporary API gate script errors were corrected before container creation; no product/test failure was bypassed.

Asset dimensions/hashes and unchanged legacy bytes were checked; regular/maskable icons were visually inspected. DOM/CSS checks do not certify exact browser geometry. The later isolated Report & Track hosted acceptance must cover 320/360/390 and desktop, including Login/recovery, header/navigation, primary actions and fresh/update installed-PWA identity. Those checks are not claimed by the accepted Development/Test default-profile visual observations above. The original local validation introduced no browser automation dependency or hosted deployment.

### Selected-profile export filename correction

**2026-09-10 — CORRECTION REVIEW PASS; promoted and included in DEVELOPMENT/TEST PASS.** Correction commit `bc9b126a1c20cff522aff1a37d2918fe67fd17a7` preserves the original commit above. Only Web `api.ts` production code changes: after existing report-specific parsing/sanitization, a recognized opposite-brand prefix uses the active Web profile's existing safe fallback. Matching safe filenames are preserved. Unknown non-brand names retain the prior Task acceptance / strict Request fallback behavior. No download/Blob bytes, API code, selectors, auth, shared request helpers, Slice 4 logic, assets, styles, PWA or push behavior changes. Selector mismatch remains a promotion configuration error; browser export names no longer expose the recognized opposite-product prefix.

[Production-handler regressions](../apps/web/src/branding.spec.tsx) exercise all eight Task/Request matching/mismatched profile combinations and compare exact response bytes, plus uppercase filename prefixes, decoding/sanitization ordering, separators, traversal-like names, controls, quotes, missing/malformed headers, unsafe extensions and unknown/near-match non-brand names. Eight new assertions failed before the fix; all pass after it.

| Check | Result |
|---|---|
| Focused branding / Task / Request download tests | PASS: 3 files / 70 tests |
| Shared Web API, both reporting pages and brand-style regressions | PASS: 4 files / 87 tests |
| Web typecheck | PASS |
| Full Web correction run 1 | PASS: 63 files / 1,072 tests, no skips; 11.96 seconds |
| Full Web correction run 2 | PASS: 63 files / 1,072 tests, no skips; 12.43 seconds |
| Web build matrix | Absent, explicit `barrel-hub`, explicit `report-track`: exit 0; invalid: expected exit 1 |

Focused commands: `pnpm --filter @barrels/web test src/branding.spec.tsx src/api.reporting.spec.ts src/api.request-reporting.spec.ts` and `pnpm --filter @barrels/web test src/api.spec.ts src/AdminReportsPage.mounted.spec.tsx src/AdminRequestReportsPage.mounted.spec.tsx src/branding-styles.spec.ts`. Then `pnpm --filter @barrels/web typecheck`, `pnpm --filter @barrels/web test` twice and `pnpm --filter @barrels/web build` for each matrix case. Full Web runs include the unchanged Slice 4 freshness/recovery and authorization regressions. No full API rerun: API source is unchanged and its accepted evidence above remains applicable.

Build selectors were supplied only to isolated child processes; no persistent/live environment configuration changed. Each valid build's HTML, manifest, icon references and compiled-worker notifications were checked. Original non-blocking Vite/PWA warnings remain unchanged; jsdom's navigation-not-implemented messages do not replace real-browser download acceptance. No push/deployment occurred; Commercial Report & Track remains undeployed.

| Fresh final pre-promotion export verification | PASS: 48 synthetic cases against production handlers; matching/opposite profiles and existing safety behavior verified, exact download bytes unchanged |

Focused commands: `pnpm --filter @barrels/web test src/branding.spec.tsx src/api.reporting.spec.ts src/api.request-reporting.spec.ts` and `pnpm --filter @barrels/web test src/api.spec.ts src/AdminReportsPage.mounted.spec.tsx src/AdminRequestReportsPage.mounted.spec.tsx src/branding-styles.spec.ts`. Then `pnpm --filter @barrels/web typecheck`, `pnpm --filter @barrels/web test` twice and `pnpm --filter @barrels/web build` for each matrix case. Full Web runs include the unchanged Slice 4 freshness/recovery and authorization regressions. No full API rerun: API source is unchanged and its accepted evidence above remains applicable.

During local validation, build selectors were supplied only to isolated child processes; no persistent/live environment configuration changed. Each valid build's HTML, manifest, icon references and compiled-worker notifications were checked. Original non-blocking Vite/PWA warnings remain unchanged; jsdom's navigation-not-implemented messages do not replace real-browser download acceptance. The final 48-case probe used synthetic responses only and ran before the approved normal push; it was not a hosted data export or a rerun during this close-out. Development/Test subsequently passed the default-profile acceptance above; Commercial Report & Track remains undeployed.

## Two unchanged HEIC skips

[Sharp adapter tests](../apps/api/src/attachments/sharp-image-processor.adapter.spec.ts) conditionally skip two external-fixture cases unless **both** `BH103_HEIC_SAMPLE_PATH` and `BH103_IPHONE_HEIC_PATH` exist. One decodes/normalizes the expected 1440×960 sample; the other reads the expected 5712×4284 iPhone fixture and rejects it above 20 MP. They need the matching approved fixtures and HEIC-capable Sharp/libvips, not arbitrary private photos. Do not download personal media or fabricate fixture success. These two known skips are not failures; extra DB/security skips invalidate the full gate.

## Slice 6A.2 managed CLEAN candidate gate

**Historical checkpoint, 2026-09-10 — LOCAL PASS / UNCOMMITTED / NOT PROMOTED at that point.** Source `e60607fb57958e12820be764a8e506b306e975d4`, branch `feature/managed-supabase-clean`. The [candidate guide](MANAGED-SUPABASE-CLEAN.md) records the policy and mandatory future real-new-Supabase read-only gate. No real Supabase certification or live SQL was performed.

These original test results predate the security findings and do not establish complete effective-access isolation. The historical F1-only checkpoint is preserved below; the [F2 correction gate](#slice-6a4b-f2-effective-privilege-correction) records the accepted final local evidence and the [Slice 6A close-out](#slice-6a-developmenttest-close-out) records subsequent review, promotion and hosted LEGACY acceptance.

Node 22.23.2, pnpm 11.16.0, TypeScript 6.0.3, Vitest 4.1.10 and existing installed dependencies. Each final full run used three new owned, labeled local Docker containers with loopback-only random ports, tmpfs data, credential-free synthetic URLs and `bh103.disposable_cluster=on`. PostgreSQL 17.11 came from existing image `sha256:18cfe3ef5e6815560c98237d6216d1e5119702fb0f3894c8785dd58b8bbe5d73`; no image pull or cloud action occurred. All owned containers were removed after each run. The managed fixture has no real provider/customer data and is not a pristine Supabase fingerprint.

| Final check | Result |
|---|---|
| Focused initialization/schema-contract, bootstrap, database/startup, transactions and managed group | PASS: 7 files / 330 tests / 0 skipped; 108.24 seconds |
| New managed profile suite, included above and in both full runs | PASS: 70 cases, including exact selector/binding behavior, A–AO coverage through this suite plus existing standalone/PGlite regressions |
| API typecheck | PASS, exit 0 |
| API build | PASS, exit 0 |
| Final full API run 1 | PASS: 103 files / 2,715 passed / 2 unchanged HEIC skips; 350.80 seconds, exit 0 |
| Final full API run 2 | PASS: 103 files / 2,715 passed / 2 unchanged HEIC skips; 329.78 seconds, exit 0 |
| Web production / contracts / dependencies / numbered migrations / frozen baseline | UNCHANGED; no full Web run |

Commands, with the isolated environment setup above and explicit exit checks:

```powershell
pnpm --filter @barrels/api test src/database/managed-clean-profile.spec.ts src/database/database-initialization.spec.ts src/auth/first-administrator.spec.ts src/auth/first-administrator.integration.spec.ts src/database/database.service.spec.ts src/database/database-clean-start.spec.ts src/database/database-transactions.spec.ts --maxWorkers=2
pnpm --filter @barrels/api typecheck
pnpm --filter @barrels/api build
pnpm --filter @barrels/api test --maxWorkers=2
# After cleanup, create three NEW owned containers and repeat the full API command.
```

The new tests prove dedicated-role initialization, owner-only effective ACLs/defaults, exact repeat and uncertain acknowledgement behavior, managed startup, malformed/missing/mismatched profile refusal, role attributes and both directions of PostgreSQL 17 membership options, unexpected schemas/owners/public objects, extension/event-trigger/provider-boundary drift, and normal LEGACY startup without ACL/default rewrites. Provider schema/object/default/membership snapshots remain equal after success and injected failure; failure after baseline/v17/before commit removes app objects/default changes. Managed bootstrap creates one Executive and audit with zero access/relationships; injected failure rolls back both. Tests also cover owner-only NULL/explicit sequence ACL equivalence, missing owner privileges, global-versus-schema defaults and public shadow functions before catalog-policy validation.

Intermediate findings were corrected before these final gates: a test dynamic import needed the repository's static-import style; the PostgreSQL `name[]` search-path result required a text projection rather than a JavaScript-array assumption. The latter caused 52 new-case failures in the initial focused run while all six existing suites passed. A preliminary full run passed 2,714 tests plus the two HEIC skips; final SQL review then qualified pre-policy catalog lookups and added the shadow-function regression. The final focused/typecheck/build and **both** full runs above include that correction. These are explained intermediate results, not hidden retries or claims that the earlier output was final.

At this historical checkpoint, review before commit remained required for every selector use, target binding, owner/ACL/default scope, provider boundary, rollback and documentation. No profile selects a database/customer/Storage/brand/authorization/tenant. No live credentials, provider mutation, backup archive access, commit, push or deployment occurred during that local test work. Real project fingerprint, role provisioning, managed backup/restore and hosted Commercial acceptance remain separately authorized gates.

## Slice 6A.4A F1 defensive correction

**Historical checkpoint, 2026-09-10 — F1 FIXED LOCALLY / F2 STILL BLOCKED / UNCOMMITTED at that point.** Same source and branch as above. Production verification queries explicitly qualify security helpers, catalog references and relevant catalog types. Managed initialization restricts the transaction-local execution context after proving public freshness, preserving frozen baseline/v17 SQL. Provider role policy and application authorization were unchanged in this F1-only correction; no F2 correction was included at that checkpoint.

All checks used disposable local PostgreSQL 17.11 with owned, labeled, loopback-only tmpfs containers. Containers were removed after each run. No cloud resources, live SQL, push or deployment occurred.

| Check | Result |
|---|---|
| Preserved pre-fix F1/F2 regressions | Both failed before production correction, confirming the review findings |
| Final F1-only selection | PASS: 10 tests; 71 other cases filtered out; 4.36 seconds, exit 0 |
| Complete managed-profile suite within relevant run | 80 passed; only the unchanged F2 regression failed; no cases skipped |
| Managed-profile, database initialization and database/startup files together | 181 passed / 1 failed / 0 skipped across 3 files; 157.08 seconds, exit 1 solely for F2 |
| PostgreSQL/PGlite initialization, LEGACY and standalone CLEAN coverage | PASS within the relevant run |
| API typecheck against final test assertions | PASS, exit 0 |
| Full API / full Web / API build | Not run for this scoped F1 correction |
| Frozen baseline / numbered migrations / Web / contracts / dependencies | No source changes |

F1 coverage includes public and permitted provider-namespace lookalikes with `pg_catalog` first, canonical database/schema privilege decisions, creator-default and catalog helpers, unchanged provider snapshots, managed initialization, normal restart and exact repeat. Two initial schema-USAGE assertions were corrected to recognize the initializer's earlier canonical permission denial; the tests also directly verify the role check. No security check was weakened. The existing F2 test remains ordinary and active, with its rejection assertion unchanged; it was neither removed nor marked as an expected failure.

This is historical defensive local regression evidence only. F2 still required its separate authorized correction at that checkpoint; the subsequent gate below records that work. The candidate remains **NOT REAL SUPABASE CERTIFIED**, with commit authorization and real managed initialization still separate gates.

## Slice 6A.4B F2 effective privilege correction

**Historical local checkpoint, 2026-09-10 — F1/F2 CORRECTED LOCALLY / UNCOMMITTED / NOT PROMOTED at that point.** Same approved source and branch as the historical checkpoints above. F2 adds pre-DDL transitive role checks and canonical effective object/namespace privilege verification. The Product Owner approved narrow accounting for exact built-in capability roles; the trusted provider administrator list was not expanded. See the [current managed policy](MANAGED-SUPABASE-CLEAN.md#effective-privileges-and-role-topology). These accepted results were preserved in the subsequent reviewed commit and promotion below.

| Final check | Result |
|---|---|
| Targeted F2 | PASS: 51 tests, 81 other cases filtered; 32.07 seconds, exit 0 |
| Targeted F1 after F2 | PASS: 11 tests, 121 other cases filtered; 5.81 seconds, exit 0 |
| Complete managed-profile suite | PASS: 132 tests, no skips; 70.89 seconds, exit 0 |
| Initialization/schema contracts, startup, First Administrator, transactions and managed regression group | PASS: 7 files / 392 tests / no skips; 173.01 seconds, exit 0 |
| API typecheck / build | Both PASS, exit 0 |
| Full API run 1 | PASS: 103 files / 2,777 passed / 2 unchanged HEIC skips; 536.83 seconds, exit 0 |
| Full API run 2 | PASS: 103 files / 2,777 passed / 2 unchanged HEIC skips; 489.06 seconds, exit 0 |
| Frozen baseline / receipt contract / numbered migrations | Byte-identical checkout artifacts; 48 numbered SQL/security definitions and migration methods unchanged |
| Web / shared contracts / dependencies | No source changes; no Web suite run |
| Static review | PASS: diff/whitespace, conflicts, secrets, 210 relative links, expected 19-file scope, canonical helpers and SQL parameterization |

Each database gate used fresh owned, labeled, loopback-only disposable PostgreSQL 17.11 containers with synthetic data. Both full runs used three containers each; all were removed after completion. All PostgreSQL security/database groups ran; the only full-suite skips were the two previously documented external HEIC fixture cases. No live database, cloud resource, real-provider configuration, backup artifact, commit, staging, push or deployment action occurred.

F2 coverage includes direct/transitive predefined-role rejection before DDL; PG17 INHERIT-only, SET-only, ADMIN-only and dormant memberships; unknown LOGIN and NOLOGIN identities; application-owner chains; all eight table/metadata privileges; column grants and table-derived access; sequence and function access; unsafe public CREATE; safe monitoring and approved administrators; and retained owner-only explicit ACLs for built-in capability roles. Independent object-phase tests prove canonical detection with no non-owner relation ACL, including implicit sequence and function cases. Startup, repeat and First Administrator all refuse later unsafe access; refused bootstrap retains zero users and zero audit rows. Successful managed initialization/bootstrap/restart, standalone CLEAN and absent-selector LEGACY remain covered.

Provider snapshots now include role attributes as well as memberships, schemas, objects and defaults. They remain unchanged after safe and refused verifier execution. F1's original and public/provider-namespace regressions remain passing; the added effective-helper lookalike case also passes.

Intermediate evidence is retained accurately: the initial pre-DDL group passed 12 cases. The first complete F2 selection passed 47 and failed four fixture setups because PostgreSQL rejects ordinary LOGIN changes to reserved built-in roles. Those tests were corrected to assert PostgreSQL's refusal and unchanged catalog state, without changing production policy. The final F2 selection above passed all 51 cases. The original F2 regression remains an ordinary passing test; it was not removed, skipped or marked as an expected failure.

This defensive disposable-test evidence supported the second security diff review, which subsequently passed with no required corrections. It remains **NOT REAL SUPABASE CERTIFIED**. The new-project read-only fingerprint, separate provisioning authorization and hosted Commercial acceptance gates remain mandatory. Historical Slice 2 evidence is unchanged.

## Slice 6A Development/Test close-out

**Recorded 2026-09-10 — IMPLEMENTED / DISPOSABLE SECURITY AND REGRESSION PASS / DEVELOPMENT/TEST LEGACY COMPATIBILITY AND HOSTED RUNTIME PASS.** The second security review passed with no required corrections. The exact reviewed 19-file implementation was committed as `f4531224ce9e8fb4cfda5cebc94b0bb10086fb62` and fast-forwarded from `e60607fb57958e12820be764a8e506b306e975d4` to shared `feature/task-deadline` by normal push. The accepted F1 11, F2 51, managed 132, broader 392, two full API runs of 103 files / 2,777 PASS / two known HEIC skips, API typecheck and build evidence above remains unchanged. Tests were not rerun for this documentation-only close-out.

| Independent Product Owner supplied verification | Result |
|---|---|
| API deployment | `13ef39b9-00d4-4afa-a89f-6be2bb2f76fe`, application SHA `f4531224ce9e8fb4cfda5cebc94b0bb10086fb62`, **SUCCESS** |
| API runtime | PostgreSQL connected, schema v17 ready, Nest successfully started |
| Provider selector / hosted path | `DATABASE_PROVIDER_PROFILE` **NOT SET**; existing LEGACY startup **PASS**, managed policy not selected |
| Web | Deployment for this application commit **SKIPPED**; existing Web active/unchanged |
| Independent read-only database check | LEGACY, schema 17, ledger rows 17, v17 rows 1; users 9, Locations 4, Requests 45, Tasks 34; First Administrator bootstrap audits 0 |
| Database acceptance | **NO DATABASE REGRESSION / NO MIGRATION / NO BOOTSTRAP / NO REPRESENTATIVE DATA CHANGE** |

See the [dated instance record](INSTANCE-REGISTRY.md#developmenttest-slice-6a-close-out) for source/deployed-SHA separation. The later docs-only commit is expected to be skipped by API and Web, not to become a deployed application SHA. These expected skips are not fresh runtime observations. No live database, environment change, manual Railway action, Owners or Client Production access occurred during this documentation work.

The candidate remains **NOT REAL SUPABASE CERTIFIED**. The Commercial Report & Track Supabase project is **NOT YET CREATED / NOT YET INITIALIZED**; the [real new-project gate](MANAGED-SUPABASE-CLEAN.md#future-real-project-read-only-gate) remains mandatory before any managed CLEAN write. Hosted LEGACY acceptance does not exercise or certify real managed CLEAN initialization.

## Docker packaging and exclusion gate

From root, with approved local Docker and no live credentials:

```powershell
# Retain the validated $dockerEndpoint and isolated process from preflight above.
docker --host $dockerEndpoint build -f Dockerfile.api -t barrels-api:gate .
docker --host $dockerEndpoint build -f Dockerfile.web -t barrels-web:gate .
```

Require exit zero separately. These create local images only, never a deployment. A hosted Web build additionally needs reviewed public build-time URL/auth-mode configuration; a successful default build does not verify routing on Railway.

Review [.dockerignore](../.dockerignore) before any build: excludes local environment files, credentials, dumps, data, generated output and private keys while retaining distributable templates. For a sentinel exclusion check use a **new scratch context outside the repo** containing a copy of `.dockerignore`, synthetic sentinel files under excluded paths (`.env`, `data/`, `backups/`, `.aws/`, a `*.key`), and a harmless allowed source marker plus `.env.example`/`.env.template`. Use a scratch Dockerfile with `FROM scratch` and `COPY . /context`; export its local build result and verify excluded sentinels absent and allowed markers/templates present. Never copy real secrets as probes; never alter repository Dockerfiles or introduce sentinels into live application folders. Clean only that owned scratch directory/image. The prior Slice 1 sentinel proof is accepted history, not a check rerun here.

## Slice 3 validation boundary

Docs/path/secret review + `git diff --check`; helper syntax/help + [real synthetic restore drill](BACKUP-RESTORE.md#executed-synthetic-drill--2026-09-06). Contracts/API builds were used only to execute the actual migration path. Full API/Web gates, Docker application builds, live health and functional E2E were **not rerun** for documentation. Restore drill resources are independent of the test-gate containers above.

Targeted helper regressions: `node --test scripts/disposable-restore-drill.spec.cjs`. These use built-in Node facilities, simulated subprocess failures and empty temporary directories only; no database dump, live connection or application suite. Run them plus syntax/help before the single synthetic drill when changing its safety guards.
