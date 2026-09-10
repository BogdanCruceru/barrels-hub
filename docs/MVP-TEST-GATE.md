# Reproducible MVP technical gate

Run from `C:\Dev\barrels-hub` with the repository-pinned pnpm version (`packageManager`), compatible Node (Docker uses Node 22), installed lockfile dependencies, and local Docker. Commands below are **future gate instructions**, not full suites executed in Slice 3. No live database, object storage, push credentials or production `.env` belongs in the test process.

Baseline evidence: [current state](PROJECT-CURRENT-STATE.md). A green run with skipped PostgreSQL groups is not the accepted full gate. Record SHA, tool versions, environment setup, exact commands, counts/skips and exit codes. Do not fix unrelated baseline debt silently or retry until a failure disappears.

## Fresh disposable PostgreSQL setup

Use a separate PowerShell process with no live API/DB/provider credentials. Never use `DATABASE_URL` or compose's persistent developer DB as a test target. [PostgresTestHarness](../apps/api/test/postgres-test-harness.ts) requires test-named roots; cluster role bootstrap also requires the explicit marker. Its generated child DB cleanup is not permission to reuse a live cluster.

Each full API run needs **two new containers**: a shared test root and a separate fresh role-bootstrap cluster. The [cross-root regression](../apps/api/test/postgres-test-harness.spec.ts) deliberately races role creation across distinct DB roots in one cluster. It cannot be faithfully reproduced by pointing the role variable at the shared migration cluster or reusing a previous role-bootstrap cluster.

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
```

Before setting URLs, check both containers. Use explicit TCP loopback, not the image's temporary initialization Unix socket. `pg_isready` is only server readiness; `SELECT 1` must also succeed with the exact DB/user. If still starting, repeat these readiness commands only within a 30-second budget; do not start tests until both succeed. Authentication, missing DB, Docker execution or SQL errors are not permission for generic retries. If startup fails, stop and clean owned resources. The restore helper implements its own bounded version of this gate.

```powershell
docker --host $dockerEndpoint exec $gateMain pg_isready -h 127.0.0.1 -p 5432 -U postgres -d bh103_gate_test -t 1
if ($LASTEXITCODE -ne 0) { throw 'Main not ready' }
docker --host $dockerEndpoint exec $gateMain psql -X --no-password -h 127.0.0.1 -p 5432 -U postgres -d bh103_gate_test -v ON_ERROR_STOP=1 -Atc 'SELECT 1'
if ($LASTEXITCODE -ne 0) { throw 'Main database connection failed' }
docker --host $dockerEndpoint exec $gateRoles pg_isready -h 127.0.0.1 -p 5432 -U postgres -d bh103_roles_test -t 1
if ($LASTEXITCODE -ne 0) { throw 'Role cluster not ready' }
docker --host $dockerEndpoint exec $gateRoles psql -X --no-password -h 127.0.0.1 -p 5432 -U postgres -d bh103_roles_test -v ON_ERROR_STOP=1 -Atc 'SELECT 1'
if ($LASTEXITCODE -ne 0) { throw 'Role database connection failed' }
foreach ($gateId in @($gateMain,$gateRoles)) {
  $gateInfo = (docker --host $dockerEndpoint inspect $gateId | ConvertFrom-Json)[0]
  if ($LASTEXITCODE -ne 0 -or $gateInfo.Config.Labels.'barrels.test-gate' -ne $gateRun) { throw 'Ownership mismatch' }
  $gateBinding = $gateInfo.NetworkSettings.Ports.'5432/tcp'[0]
  if ($gateBinding.HostIp -ne '127.0.0.1' -or $gateBinding.HostPort -notmatch '^\d+$') { throw 'Not a local isolated binding' }
  if ($gateId -eq $gateMain) { $mainPort = $gateBinding.HostPort } else { $rolesPort = $gateBinding.HostPort }
}
$mainRoot = "postgresql://postgres@127.0.0.1:${mainPort}/bh103_gate_test"
$roleRoot = "postgresql://postgres@127.0.0.1:${rolesPort}/bh103_roles_test"
$gateVariables = @(
  'BH103_POSTGRES_URL','BH103_V9_POSTGRES_URL','BH103_CLEAN_START_POSTGRES_URL',
  'BH103_V12_POSTGRES_URL','BH103_V13_POSTGRES_URL','BH103_V14_POSTGRES_URL',
  'BH103_V15_POSTGRES_URL','BH103_V16_POSTGRES_URL','BH103_ADMIN_ATOMIC_POSTGRES_URL',
  'BH103_LINKED_APPROVALS_POSTGRES_URL','BH103_REQUEST_REPORT_POSTGRES_URL',
  'BH103_TASK_READ_POSTGRES_URL','BH104_REQUEST_AUTH_POSTGRES_URL'
)
foreach ($gateName in $gateVariables) { [Environment]::SetEnvironmentVariable($gateName,$mainRoot,'Process') }
$env:BH103_ROLE_BOOTSTRAP_POSTGRES_URL = $roleRoot
Remove-Item Env:BH103_V11_ALLOW_REMOTE_POSTGRES_TEST -ErrorAction SilentlyContinue
```

The URLs above are synthesized credential-free loopback targets, not copied environment values. Do not print an inherited environment. Child DBs/roles are created by the harness; never weaken role or target checks to make tests run.

## Full API — two fresh runs

```powershell
pnpm --filter @barrels/api test --maxWorkers=2
if ($LASTEXITCODE -ne 0) { throw 'API gate failed; preserve failure and clean disposable resources' }
```

Run 1 → record results → cleanup below → provision **new main and role containers/ports** → run the same command for Run 2 → record results → cleanup again. Do not run the role-bootstrap focused test first and then reuse that cluster for a full run. At the Slice 2 base both runs were 2122 passed / 0 failed / 2 external-fixture skips. A changed future test count requires explanation, not matching a stale number by skipping tests.

Always clean after success **or failure**, while the owning `$gateRun` and returned IDs are retained. If interrupted, inspect the exact run label and names first; never use global Docker prune.

```powershell
foreach ($gateId in @($gateMain,$gateRoles)) {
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

## Web and type/build gate

### Report and Track Slice 4 clean-start gate

Historical source evidence retained for the independent Web improvements. The simple commercial candidate requires fresh focused/type/build checks; this section does not claim those checks have run or authorize repeated full suites.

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

**2026-09-10 — ORIGINAL LOCAL IMPLEMENTATION VALIDATION; hosted acceptance pending.** Original commit `1b60d78e9f291c7c15fe5178f8124a617539d889`, branch `feature/report-track-branding`, parent/shared source `88552330359abff6e9785b836dc1538d8d35461f`. Node 22.23.2, pnpm 11.16.0, installed lockfile dependencies. The [Slice 5 guide](SLICE-5-BRANDING-PROFILES.md) records selectors, assets, contrast and acceptance boundaries. The subsequent export correction has separate evidence below.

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

Asset dimensions/hashes and unchanged legacy bytes were checked; regular/maskable icons were visually inspected. DOM/CSS checks do not certify exact browser geometry. Hosted/manual acceptance remains required at 320/360/390 and desktop, including Login/recovery, header/navigation, primary actions and fresh/update installed-PWA identity. No browser automation dependency, push or deployment was introduced.

### Selected-profile export filename correction

**2026-09-10 — LOCAL CORRECTION PASS; Product Owner review pending.** The original commit above is preserved. Only Web `api.ts` production code changes: after existing report-specific parsing/sanitization, a recognized opposite-brand prefix uses the active Web profile's existing safe fallback. Matching safe filenames are preserved. Unknown non-brand names retain the prior Task acceptance / strict Request fallback behavior. No download/Blob bytes, API code, selectors, auth, shared request helpers, Slice 4 logic, assets, styles, PWA or push behavior changes. Selector mismatch remains a promotion configuration error; browser export names no longer expose the recognized opposite-product prefix.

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

## Two unchanged HEIC skips

[Sharp adapter tests](../apps/api/src/attachments/sharp-image-processor.adapter.spec.ts) conditionally skip two external-fixture cases unless **both** `BH103_HEIC_SAMPLE_PATH` and `BH103_IPHONE_HEIC_PATH` exist. One decodes/normalizes the expected 1440×960 sample; the other reads the expected 5712×4284 iPhone fixture and rejects it above 20 MP. They need the matching approved fixtures and HEIC-capable Sharp/libvips, not arbitrary private photos. Do not download personal media or fabricate fixture success. These two known skips are not failures; extra DB/security skips invalidate the full gate.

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
