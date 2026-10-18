# Development/Test v19: disposable-data release

Status: LOCAL MIGRATION ENTRYPOINT IMPLEMENTED; HOSTED RELEASE BLOCKED.

## Instance-specific Product Owner decision

Development/Test data may be lost. A full v18/Vault backup and restore is **not** a prerequisite for this specific release. Reuse the existing database with the additive v19 migration; no reset, deletion, Vault-key export or new recovery infrastructure is required or authorized. Existing backup evidence remains preserved. This is not certification of whole-Supabase recovery.

Client Production contains critical real data: no migration, configuration change, credential change or data operation is authorized there. Commercial has disposable test data but must remain unchanged. The Development/Test exception does not relax any Client Production recovery requirement or authorize a Commercial operation.

## Source and resource gates

The entrypoint is a local-only addition based on `d7b0b701e515346593ee685e11e4fc478e66c50c` on `codex/slice-2b2b-web-pwa-release-safety`. It changes no Task lifecycle, authorization, Web or schema definition. Existing immutable images at that base do **not** contain the new entrypoint. Matching rebuilt/checksummed API and Web artifacts from the reviewed local commit are required before hosted release. Do not label the new build as the unchanged base image.

Allowed Railway target: project `a7e9f609-19e0-43c6-bb00-0f2b0f3e6941` (`talented-wisdom`), environment `d1e67287-4880-47c7-aae5-f98f48141298` (provider name `production`), API `c1bb2912-88df-49d1-9d47-d8de2338050c`, Web `424378c4-f2a9-48b1-a95c-620871339aa8`. Development/Test Supabase `ogjorcenpvkrknjvarve`, private bucket `barrels-hub-attachments`, is supported by prior operator endpoint/metadata evidence. No fresh live SQL is claimed by this implementation.

BLOCKED bindings: Client Production API `c0e77764-8416-4994-8c87-d42384cc60f8` to its effective DB project and Storage project/bucket; Commercial API `bd5c00ad-aaef-4c6f-b81b-9842d07dcd1d` to its effective DB project and Storage project/bucket or verified disabled Storage. Supabase `hvpvodjhmmqklrgshwsw` is an accessible owners-named project, not proof of the Client API binding. Provider variable-name metadata cannot establish these links. Obtain only a trusted project-reference/bucket manifest from the operator; never URLs, credentials or broad screenshots. Do not repeat unsupported connector calls. Shared bindings with Development/Test are a STOP.

The CLI checks Railway IDs and the configured direct hostname/user or exact approved session-pooler hostname/project-qualified user, database `postgres` and port 5432 before connecting. These checks do not independently prove that another instance does not share that database. The isolation gate above remains mandatory.

## Rebuild candidate artifacts from the reviewed local commit — NOT EXECUTED

After the local commit is approved, run the following in PowerShell from `C:\Dev\barrels-hub`. Allow 10–25 minutes for both container builds, depending on cached layers and network access. This prepares local artifacts only: no push, registry publication, container startup or hosted operation. Confirm that HEAD equals the exact commit reported by the final review; never substitute a later commit. Docker and dependency downloads are build prerequisites, not release authorization.

```powershell
$ErrorActionPreference = 'Stop'
$releaseSha = (git rev-parse HEAD).Trim()
if ($LASTEXITCODE -ne 0 -or (git branch --show-current).Trim() -ne 'codex/slice-2b2b-web-pwa-release-safety' -or (git status --porcelain)) { throw 'Source gate failed' }
if ((git rev-parse HEAD^).Trim() -ne 'd7b0b701e515346593ee685e11e4fc478e66c50c') { throw 'Unexpected release parent' }
$authMode = Read-Host 'Existing approved Dev/Test VITE_AUTH_RENEWABLE_SESSIONS_MODE (non-secret; Enter if unset)'
if ($authMode -notin @('', 'disabled', 'pilot', 'enabled')) { throw 'Unreviewed Web auth mode' }
$bundle = Join-Path $env:TEMP ('barrels-v19-' + $releaseSha + '-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $bundle -ErrorAction Stop | Out-Null
$source = Join-Path $bundle 'source'
New-Item -ItemType Directory -Path $source -ErrorAction Stop | Out-Null
git archive --format=tar --output="$bundle/source.tar" $releaseSha
if ($LASTEXITCODE -ne 0) { throw 'Source archive failed' }
tar -xf "$bundle/source.tar" -C $source
if ($LASTEXITCODE -ne 0) { throw 'Source extraction failed' }
docker build --label "org.opencontainers.image.revision=$releaseSha" -f "$source/Dockerfile.api" -t "barrels-devtest-api:$releaseSha" $source
if ($LASTEXITCODE -ne 0) { throw 'API build failed' }
docker build --label "org.opencontainers.image.revision=$releaseSha" --build-arg VITE_API_URL=/api/v1 --build-arg VITE_BRAND_PROFILE=barrel-hub --build-arg "VITE_AUTH_RENEWABLE_SESSIONS_MODE=$authMode" -f "$source/Dockerfile.web" -t "barrels-devtest-web:$releaseSha" $source
if ($LASTEXITCODE -ne 0) { throw 'Web build failed' }
docker image save --output "$bundle/images.tar" "barrels-devtest-api:$releaseSha" "barrels-devtest-web:$releaseSha"
if ($LASTEXITCODE -ne 0) { throw 'Image export failed' }
@("SourceSHA=$releaseSha", 'VITE_API_URL=/api/v1', 'VITE_BRAND_PROFILE=barrel-hub', "VITE_AUTH_RENEWABLE_SESSIONS_MODE=$authMode") | Set-Content "$bundle/BUILD-MANIFEST.txt"
docker image inspect --format '{{.Id}} {{index .Config.Labels "org.opencontainers.image.revision"}}' "barrels-devtest-api:$releaseSha" "barrels-devtest-web:$releaseSha" | Add-Content "$bundle/BUILD-MANIFEST.txt"
if ($LASTEXITCODE -ne 0) { throw 'Image inspection failed' }
docker version --format '{{.Client.Version}} {{.Server.Version}}' | Add-Content "$bundle/BUILD-MANIFEST.txt"
if ($LASTEXITCODE -ne 0) { throw 'Docker version inspection failed' }
Get-FileHash -Algorithm SHA256 "$bundle/source.tar", "$bundle/images.tar", "$bundle/BUILD-MANIFEST.txt", "$source/pnpm-lock.yaml", "$source/apps/api/src/database/schema-v19.ts" | ForEach-Object { "$($_.Hash)  $($_.Path)" } | Set-Content "$bundle/SHA256SUMS.txt"
$bundle
```

The source archive includes the exact Dockerfiles and pinned dependency lockfile; image IDs and exported-byte checksums identify the produced candidates. Docker base tags can change, so repeated builds need not have identical image IDs: retain and promote the reviewed saved images. `/api/v1` requires the Web Caddy proxy's `API_PROXY_UPSTREAM` to resolve only to the approved Development/Test API. That runtime binding and the existing non-secret Web auth mode must be confirmed before publication. No credentials or live environment files are included by `git archive`. Retain the bundle without overwriting earlier candidates. A later authorized local image check must confirm the CLI is packaged; image builds and runtime-image verification have not been executed in this preparation pass.

## Existing one-shot command

Run **only after separate hosted migration authorization**, from an operator-controlled execution session in the approved API container while its main process stays in maintenance. Use the reviewed artifact and existing service credentials in memory. Never retrieve/print environment values, use a connection URL argument, or run the migration through normal API startup.

Provide the approved public CA certificate as a local readable file in that execution session (not a private key). Its required SHA-256 is `700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7`. Provisioning that public file in the hosted execution session is a future authorized step, not performed by local testing. `/tmp/barrels-devtest-ca.crt` below is the agreed destination to provision, not a claim that it currently exists.

```sh
cd /app
API_SCHEMA_POLICY=apply node apps/api/dist/database/migrate-devtest-v19.js \
  --execute-devtest-v19 --writers-excluded \
  --ca-file /tmp/barrels-devtest-ca.crt
```

`--writers-excluded` is an explicit operator acknowledgement, **not** a database fence or proof of provider controls. The CLI requires `API_RELEASE_MODE=maintenance`, `DATA_STORE=postgres`, the exact Railway IDs, and explicit per-process `API_SCHEMA_POLICY=apply`. Verify/absent policy rejects execution. No persistent environment change is made by the command. A separate read-only state check must precede execution; a rerun against v19 is rejected, not silently replayed.

The CLI loads no AppModule, HTTP server, configuration-file loader or delivery/attachment worker. It pins CA and hostname verification with `rejectUnauthorized=true` and rejects connection/TLS override parameters. It uses only the existing v19 function under an advisory transaction lock, validated runtime DB/server version, existing LEGACY v18 classification, DDL/security verification and one transaction. It does not rerun v1-v18 migrations, seed data, backfill cycles or dispatch notifications. Output is fixed JSON codes, never raw PostgreSQL errors or stack traces.

## Minimal hosted sequence — NOT EXECUTED

1. Close the isolation gate. Confirm the exact approved new commit/artifact, public CA, operator test account, and all controls below. Any unknown control is STOP. No full v18/Vault recovery is required for disposable Development/Test data.
2. In Development/Test only, disable autodeploy on both services and exclude queued/concurrent deployments. Read Source/Deploy/Networking settings and final deployment-resolved Dockerfile/start commands; do not infer these from repository files. Confirm restart policy, overlap and drain timeouts, and that no previous deployment can restart or be automatically restored. Resolve the empty pending-work discrepancy before proceeding.
3. Deploy the reviewed API artifact in maintenance (`API_RELEASE_MODE=maintenance`, normal schema policy `verify`). Its liveness can be healthy without DB/AppModule; business and direct API routes return 503. Verify both public API and Web-proxy mutation attempts are rejected. A Web maintenance page alone is insufficient.
4. Require all previous API deployments/replicas REMOVED, not sleeping, and no restart/rollback/queued path selecting them. Confirm old accepted requests/workers finished or were terminated with transaction outcomes inspected. Accepting test-data loss does not permit migration while old writers remain. A separately authorized, aggregate-only inspection of Dev/Test connections/active/prepared transactions is required at this live gate. Do not terminate unrelated/provider sessions. Unknown writers or incomplete drain: STOP.
5. Execute the one-shot command above while the main maintenance process remains active. Require exit 0 / PASS and separately verify LEGACY v19 ledger/security. Never run normal HTTP startup with `apply` as the migration mechanism.
6. Publish matching Web; switch API to normal with `API_SCHEMA_POLICY=verify`. Keep external mutation ingress closed and allow only operator acceptance traffic through a **verified** existing provider/network control or private operator channel until acceptance. Such a control is not currently proven; do not claim normal boot itself preserves maintenance. If unavailable, STOP for a narrowly reviewed ingress solution. Do not add a permanent service or expose an unguarded preview route. Keep Push delivery and attachment processing/cleanup disabled during migration/acceptance; their later enablement requires verified Storage binding and explicit release acceptance.
7. Smoke tests on synthetic accounts/tasks: readiness protocols `reassign-v19-uuid-v1` and `reassignment-terminal-v1`; login/session/logout; Task list/details; revoked Location access and wrong assignee denied with no writes; overdue ASSIGNED BLOCK and fulfillment restrictions; reassignment UUID retry/terminal reconciliation; ledger/RLS/ACL/cycle integrity. Test cached Web/new Web, refresh/suspended PWA/multiple tabs; incompatible reassignment must fail safely, no legacy fallback. Never clear unresolved browser operation UUIDs to force success. Check errors/outbox without dispatching real notifications.
8. Reopen external access only after acceptance. Preserve the deployment/version evidence and final non-secret settings. Re-enable automation only for the approved source after review. No Client Production/Commercial branch or service change.

Planning downtime: 20–40 minutes after preparation, not a measured SLA. No new permanent services or recovery projects. Build/runtime usage still follows the existing provider plan.

## Recovery and current control limits

Before v19 commit, confirmed rollback retains v18. After v19 commit, old Slice 1 API is not compatible: keep maintenance and recover with an approved v19-compatible artifact or separately reviewed fix. An explicitly authorized future test-data rebuild is an alternative; it is not an automatic reset or schema downgrade. Full-state Client recovery rules remain unchanged.

`COMMIT_OUTCOME_UNKNOWN` means COMMIT may have succeeded: STOP, inspect state read-only, never retry blindly. `CONNECTION_LOST_STATE_CHECK_REQUIRED` similarly needs a state check. Only `INTERRUPTED_ROLLED_BACK` / `MIGRATION_FAILED_ROLLED_BACK` report confirmed explicit rollback. Failed binding/policy/CA checks occur before connection.

Latest provider metadata: both Dev/Test services online, one replica each, branch `feature/task-deadline`; API/Web watch paths are `/apps/api/**` and `/apps/web/**`. Staged-changes reports none, while environment-status previously still listed empty patch `a136f7c2-7c9e-4001-b3b7-ef389a88abbf`; do not apply it speculatively. Effective autodeploy, restart/overlap/drain and resolved Web start command remain unverified. Serialized Web start command (`pnpm --filter @barrels/web dev`) differs from the repository Caddy setting. Provider restart/ingress guarantees are not supplied by local tests.

## Local validation evidence

The candidate passed 204 tests across eight focused/regression suites, with zero failures or skipped tests. Native PostgreSQL tests used a disposable PostgreSQL 17.11 cluster marked `bh103.disposable_cluster=on`, published only on loopback; the blockage-review suite also includes its existing PGlite fixture. Coverage includes v18-to-v19 success, wrong target/schema rejection, interrupted migration rollback, lost COMMIT acknowledgement, verify-only startup, release maintenance/drain and BLOCK/fulfillment compatibility. API typecheck and build passed using installed local tools. The disposable cluster was removed after testing. These results do not prove provider controls or hosted acceptance.

No hosted migration/deployment/service stop/configuration change is authorized by this document. Local tests and implementation are not Product Owner acceptance or promotion authorization.
