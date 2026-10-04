# Database and object backup / isolated restore

**RESTORE ONLY TO A NEW ISOLATED/DISPOSABLE ENVIRONMENT.** Never restore over the live Development/Test DB or Client Production as the normal procedure. A live overwrite/cutover needs a separate authorization, maintenance plan, validated backup copy and recovery owner.

This guide distinguishes the application PostgreSQL database from image/object storage. It does not certify provider backup configuration or replace a managed-provider recovery plan.

## Client pre-upgrade v16 recovery boundary — 2026-10-03

**VERIFIED PRE-UPGRADE RECOVERY CHECKPOINT — RESTORE-TESTED; accepted release is now v18.** Recorded on 2026-10-04 from completed recovery/promotion evidence, not newly rechecked by this documentation task. This checkpoint supersedes the older dated Client checkpoints below as the recovery boundary for the accepted v18 + Slice C release; older backups remain preserved.

- Source branch/baseline: `owners-release` / `4ba0fc5d41673add646230453ac140f4113c85ff`, schema v16.
- Complete checkpoint: `C:\Backups\BarrelHub\Client-Production\pre-upgrade-v16-20261003-211529`.
- AES-256/header-encrypted archive: `C:\Backups\BarrelHub\Client-Production\client-pre-upgrade-v16-20261003-211529.7z`; size **13,216,945 bytes**.
- SHA-256: `a79bb17d2d63597a9dd43bab636c0ef1d54b9d49d28654db7a4c37bec99ac5c5`.
- Independent direct 7-Zip integrity test: **PASS**, exit 0, Product Owner confirmed **Everything is Ok**. Password entry was private and interactive; no password value is recorded.
- Source checkpoint artifact checksums: **38/38 PASS**; checkpoint contents preserved.
- Locally mounted Drive copy: `G:\My Drive\Barrels Hub\Barrels Hub Backups\Last recovery\client-pre-upgrade-v16-20261003-211529.7z`; independently read size and SHA-256 match the local archive exactly: **PASS**. This verifies the mounted copy, not independent cloud server-side synchronization or a Drive restore drill.
- Isolated provider-compatible DB restore, parity and v16→v18 rehearsal: **PASS**. Original counts: 8 users, 15 Locations, 23 Requests, 22 Tasks, 17 attachment metadata rows; original ledger/timestamps, sequences/integrity preserved; zero new orphans. Isolated resources were cleaned afterwards.
- Object Storage recovery backup/evidence remains included and preserved; **0 missing required objects**. DB backup alone does not recover attachment bytes. ACL/security evidence passed; no recovery artifact or previous backup was modified by this documentation close-out.

Accepted production application: `c1ac7aa100aa8e67ae652fdf8326316dbb03bf1c`, schema v18, implemented/deployed/manually accepted. The checkpoint remains **pre-upgrade v16**, not a fresh post-acceptance backup. Restoration could discard newer production writes; database/Object Storage recovery requires a separate explicit recovery decision and isolation/cutover review. Schema downgrade is not normal rollback. Old Client code startup/read compatibility on migrated v18 was tested, but old-code write compatibility is not exhaustively certified. See [release/rollback](RELEASE-ROLLBACK.md#accepted-client-v18--slice-c-release-and-rollback-boundary).

## Policy and custody

Frequency: **TO BE DECIDED**
Retention: **TO BE DECIDED**

The Product Owner/operations owner must choose acceptable data loss (RPO), restoration time (RTO), backup frequency, retention, responsible operator, alerting and periodic drill schedule. Consider transaction rate, object changes, legal obligations and cost; there is no invented seven-day/monthly business policy here.

Store timestamped backups outside the repository and outside AI chat attachments, with restricted filesystem/access permissions, encryption at rest/in transit, a separately recoverable encryption key and an independent protected copy. Treat even DB-only dumps as sensitive: user hashes, sessions, subscription endpoints and business data may be included. Record environment identity, source SHA/schema, timestamps, tool/server versions, checksum, scope and operator; never record credentials. A checksum detects accidental modification, not trusted provenance.

## Authorized database backup (not executed against live data in Slice 3)

Run PostgreSQL client tools from a trusted operator machine, in a separate short-lived PowerShell session. Confirm the exact logical environment and approved host/database before connecting. For a managed PostgreSQL provider use its currently supported direct/session connection and certificate guidance; do not guess a pooled transaction endpoint or disable TLS verification to make a dump work. Match tooling to the source server version: an older pg_dump cannot dump a newer server; restoring backward to an older major version is not a supported assumption.

Use a protected libpq passfile (`PGPASSFILE`) prepared outside Git, or protected input into process-only `PGPASSWORD`. Configure the **names** `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, `PGSSLMODE` and, when necessary, `PGSSLROOTCERT` using authorized operator configuration. Do not paste a credential-bearing URL into shell history. Inspect/remove unintended `PGSERVICE`, `PGOPTIONS` or other libpq routing overrides in that isolated session before proceeding. Never print the environment.

Example after target/authorization and protected destination are checked; angle-bracket placeholders must be supplied privately, not committed:

```powershell
# Operator session only; target settings are provisioned securely beforehand.
foreach ($name in 'PGHOST','PGPORT','PGDATABASE','PGUSER') {
  if (-not [Environment]::GetEnvironmentVariable($name,'Process')) { throw "Missing $name" }
}
$backupDirectory = (Resolve-Path -LiteralPath (Read-Host 'Existing protected backup directory OUTSIDE repository')).Path
$repoDirectory = 'C:\Dev\barrels-hub'
if ($backupDirectory -eq $repoDirectory -or $backupDirectory.StartsWith($repoDirectory + '\',[StringComparison]::OrdinalIgnoreCase)) {
  throw 'Backups must be outside Git'
}
$stamp = [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssZ')
$dump = Join-Path $backupDirectory "barrel-hub-$stamp.dump"
if (Test-Path -LiteralPath $dump) { throw 'Do not overwrite an existing backup' }
$protectedPassword = Read-Host 'Authorized DB password (not logged)' -AsSecureString
try {
  $env:PGPASSWORD = [System.Net.NetworkCredential]::new('', $protectedPassword).Password
  pg_dump --version
  pg_dump --no-password --format=custom --file=$dump
  if ($LASTEXITCODE -ne 0) { throw 'Backup failed: preserve diagnostic evidence; do not mark usable' }
  if ((Get-Item -LiteralPath $dump).Length -le 0) { throw 'Empty backup' }
  pg_restore --list $dump | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Archive catalog validation failed' }
  Get-FileHash -Algorithm SHA256 -LiteralPath $dump
} finally {
  Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
  $protectedPassword.Dispose()
}
```

If using a protected passfile instead, omit the password prompt/set and retain `--no-password` so missing credentials fail instead of blocking unattended work. Compression in custom format is **not encryption**. Do not redirect binary pg_dump output through Windows PowerShell text pipelines; use `--file`.

Expected result: exit zero, nonempty archive, readable table-of-contents and recorded checksum; inspect warnings securely. A failed/partial dump is not usable evidence. `pg_dump` covers one database, not cluster roles/tablespaces and not object bytes. Record required roles/extensions/ownership separately without dumping passwords. Managed-provider schemas and dependencies may need a provider-specific restore plan; do not silently exclude failed objects and call it a complete backup.

**A backup is not proven merely because a dump file exists.** Table-of-contents/checksum checks are preliminary; periodic isolated restore and application-aware validation are required. Live managed backups/PITR, retention and plan availability must be verified separately with authorization. Public references: [pg_dump](https://www.postgresql.org/docs/17/app-pgdump.html), [pg_restore](https://www.postgresql.org/docs/17/app-pgrestore.html), [Supabase backup scope](https://supabase.com/docs/guides/platform/backups).

## Attachment/object backup is separate

**DATABASE BACKUP DOES NOT EQUAL ATTACHMENT/OBJECT-STORAGE BACKUP.**

The actual adapter is [SupabaseObjectStorageAdapter](../apps/api/src/attachments/supabase-object-storage.adapter.ts), using the S3-compatible API with explicit credentials and private bucket `barrels-hub-attachments`. It is not a local filesystem store or Supabase Auth integration.

DB `attachments` records target/request/task/uploader IDs, staging and normalized keys, content hash, dimensions, sizes, status and processing state. Binary content lives in `quarantine/<UUID>/raw` and `objects/<UUID>/attempt-N/image.jpg|png`, not in pg_dump. Processing can create normalized objects and cleanup can delete staging objects asynchronously.

There is **no repository-native automated object backup/restore mechanism**. Object recovery is an open operational gap; the synthetic DB drill does not close it. A future separately authorized provider/S3 backup must:

1. Verify project, private bucket and backup destination; use protected credentials, never signed URLs from chats.
2. Define a DB/object consistency window: coordinate writes/processing/cleanup, or use a provider-supported snapshot/versioning strategy with a reconciliation manifest. A DB transaction snapshot does not freeze S3 objects.
3. Copy all required object bytes, keys, metadata and bucket/privacy configuration into protected independent storage. Do not use destructive mirror/delete options as the default.
4. Validate manifest counts, sizes and representative cryptographic hashes against DB `object_key`/`sha256`; account for in-flight and intentionally removed staging objects. Do not treat S3 ETag as universally equivalent to SHA-256.
5. Restore to a **separate private bucket/project**, retain key correspondence and validate representative authorized download/processing behavior in isolation before cutover.

Copying only Supabase `storage` database metadata does not recover binary objects. Never point a restored test API at live bucket credentials: its cleanup worker could affect real objects. No Development/Test or Client Production object operations were executed for this slice.

## Restore preflight and procedure

Before any archive is used, record/check:

- trusted backup identity, source environment/date/SHA/schema, checksum, retained untouched copy;
- target host, database, logical environment and **positive disposable/isolation proof**;
- target is new and empty, sufficient free disk, compatible server/client versions/extensions;
- role/ownership and ACL mapping, protected credentials, TLS where applicable;
- no live API traffic, outbound delivery, subscriptions, object credentials or external worker side effects;
- restore operator and explicit authorization. A dump may contain executable SQL; restore only trusted archives in isolation.

The default reproducible path in this repository is the synthetic helper below: it creates a new source and a distinct empty target and accepts **no external URL or archive arguments**. For an authorized real backup, an operator must separately provision an isolated target and review all dependencies/role mappings before using the general command shape:

```text
pg_restore --no-password --dbname=<NEW_ISOLATED_TARGET_DB> --no-owner --exit-on-error --single-transaction <VERIFIED_ARCHIVE>
```

This is a template, not a runnable live command. Set host/port/user using a separate target-only protected operator session, never the backup source session. Do not use `--clean` or `--create` for the default restore; do not allow archive database names to choose a live target. The target must already be empty and verified. `--no-owner` assigns objects to the restore operator; review that owner and retained ACLs. Do **not** add `--no-acl` merely to hide missing-role errors. The drill prepares only disposable `anon`/`authenticated` NOLOGIN roles; real provider roles require a separate reviewed plan.

After restore, before starting the API, validate ledger, representative data, canonical relationships, sequences, constraints, RLS/ACL and no orphan/duplicate anomalies. Keep outbound effects off. A restored session table can contain old valid sessions; a restored outbox can contain pending notifications. Resolve session/access and job replay policy separately before any activation. Code startup can apply migrations, so validate code/schema compatibility before connecting an API to a recovery target.

## Executed synthetic drill — 2026-09-06

Implementation: [scripts/disposable-restore-drill.cjs](../scripts/disposable-restore-drill.cjs).

From repository root, with dependencies already installed and the local PostgreSQL image available:

```powershell
pnpm --filter @barrels/contracts build
if ($LASTEXITCODE -ne 0) { throw 'Contracts build failed' }
pnpm --filter @barrels/api build
if ($LASTEXITCODE -ne 0) { throw 'API build failed' }
node scripts/disposable-restore-drill.cjs --help
node --test scripts/disposable-restore-drill.spec.cjs
if ($LASTEXITCODE -ne 0) { throw 'Helper safety regressions failed' }
node scripts/disposable-restore-drill.cjs --check-local-docker
if ($LASTEXITCODE -ne 0) { throw 'Local Docker preflight failed' }
node scripts/disposable-restore-drill.cjs --run-synthetic
if ($LASTEXITCODE -ne 0) { throw 'Restore drill failed' }
```

The helper resolves the effective Docker context (including `DOCKER_CONTEXT`) and rejects `DOCKER_HOST` override. Windows pipe parsing requires server `.`; a remote `npipe:` server is not local. Unix support requires a hostless real filesystem socket; TCP/HTTP/SSH are rejected. Context-discovery warnings fail closed. Every engine subprocess, including cleanup, is pinned to the validated `--host` with a captured environment stripped of context/host/TLS overrides. Later active-context changes cannot redirect it. `--check-local-docker` performs metadata-only preflight without creating resources.

Before containers or dumps, the helper verifies the real Git root and canonical temporary parent/directory are outside it, including reparse resolution and case-insensitive Windows containment. Similar-prefix sibling directories are not mistaken for children. It revalidates the exact owned directory identity before dumping/copying and cleanup; no caller-supplied archive path is accepted. Keep the temporary parent private to the operator.

It checks the local `postgres:17-alpine` image rather than pulling automatically. It creates names `bh-s3-source-<run>`/`bh-s3-target-<run>`, labels ownership, publishes only random loopback ports and uses ephemeral storage. Each database starts empty and the cluster marker is checked. Source schema is built through real `DatabaseService.onModuleInit()`, not copied DDL, not full AppModule/HTTP/workers. The source/target roots are `bh103_restore_source_test` / `bh103_restore_target_test`.

Source and target share the same readiness gate: `pg_isready` on **container TCP loopback `127.0.0.1:5432`**, followed by `psql -X --no-password` / `SELECT 1` for the exact database and `postgres` user. The gate excludes the image's temporary socket-only init server. Polling has a 30-second total deadline, 200 ms interval and per-child timeout capped by the remaining budget (at most 5 seconds); no arbitrary stabilization sleep is used. Only recognized startup/no-response conditions are retried. Bad credentials, missing database, invalid arguments, Docker failures and SQL errors fail immediately. Marker checks, empty-schema checks and role creation execute once outside the retry loop, also over explicit TCP. Error reports retain PostgreSQL FATAL/startup/shutdown categories and the last timeout cause without echoing raw credentials or arbitrary SQL.

Initial Slice 3 run (before the targeted safety fixes): observed server **PostgreSQL 17.11**. Backup: custom pg_dump archive, **70,582 bytes**, nonzero and catalog-readable, SHA-256 `36fea5f340c941d68a10f13abb1ef51e1082b610bf30c48e4d252613a176df22`. This is historical evidence, not validation of the modified helper or a retained recovery artifact; archive removed after validation. Future runs generate different UUIDs/timestamps/checksums.

| Representative item | Source | Restored |
|---|---:|---:|
| schema_migrations | 16, versions 1–16 | identical |
| locations | 4 | 4 |
| divisions / location_divisions | 1 / 1 | 1 / 1 |
| users | 2 synthetic `example.invalid` identities, non-login hashes | 2 |
| memberships / management scopes | 1 / 1 | 1 / 1 |
| work_requests | 3 | 3 |
| tasks | 2 | 2 |
| audit_events / outbox_events | 2 / 2 | 2 / 2 |

Three location rows come from the real v12 canonical seed, plus one synthetic location; none is copied from a live DB. Requests include an independent parent Request, rejected linked approval and approved successor; child Task references the successor as both source and fulfillment approval. The synthetic worker is assigned, with a matching membership and a manager scope. Remaining application tables are empty, including attachments, sessions, subscriptions and delivery rows.

Validation PASS: row counts and deterministic row fingerprints for **all 17 public application tables**, complete ledger, source/target constraints, no unvalidated constraints, representative task/assignee/mapping and linked parent/fulfillment relationships, zero checked orphans, both code sequence states, RLS flags, zero policies, effective ACLs/default privileges and no direct client-role table/column grants. Explicit owner ACL and PostgreSQL's equivalent default `NULL` ACL are compared semantically, not as different strings.

Limits: this is not exhaustive business-invariant/E2E proof, provider/PITR recovery, a realistic large-data RTO measurement, cross-version upgrade testing, or object recovery. No HTTP request or notification was sent. No real backup was downloaded.

Cleanup PASS: pools closed, owned container IDs/labels verified, both containers stopped/removed, exact temporary directory and dump removed. On failure the helper attempts the same cleanup and exits nonzero. The primary failure remains the original error; simultaneous cleanup failures are reported separately in an aggregate retaining the primary cause. Subprocess diagnostics include stage/action/exit/signal and allowlisted stdout/stderr error categories, not raw arguments, SQL, credential-bearing URLs or environment values. If cleanup is incomplete, inspect containers with label key `barrels.restore-drill`, verify run ID/name manually, then stop/remove **only those IDs**; never use global prune or delete a workspace. The helper intentionally preserves no live restore capability.

### Targeted safety-fix revalidation — 2026-09-06

Helper safety regressions: **33/33 PASS**; syntax/help PASS. Metadata-only locality preflight accepted the actual `desktop-linux` endpoint `npipe:////./pipe/dockerDesktopLinuxEngine`.

The **one** authorized real revalidation attempt failed during **provision target**, before source migrations, synthetic seeding or pg_dump. Diagnostic: executable `docker`, action `exec psql`, exit **2**. No allowlisted stderr category matched; arbitrary raw output was suppressed. The exact server-side cause is **not established**, and no successful restore is claimed for this modified helper. Primary failure remained visible; cleanup succeeded. Independent read-only checks found zero restore-drill containers and zero owned dump directories remaining. No archive was produced or retained. No second attempt or full application suite was run.

That attempt was **BLOCKED** and was not retried in that step. The historical successful run above did not satisfy the complete post-fix proof. The separately authorized investigation and single post-correction drill follow.

### Targeted diagnostic and readiness correction — 2026-09-06

One diagnostic pair used the unchanged provisioning function with in-memory subprocess observation. Both source and target provisioned successfully in that reproduction; both remained running with restart count zero. Startup logs and the actual image entrypoint confirmed the socket-only temporary init server, its fast shutdown, and then the final TCP server. Source and target have identical image/user/readiness/SQL paths; only generated container/database names differ. No wrong credentials or argument/asymmetry defect was observed.

The **helper readiness defect is established**: socket `pg_isready` could accept the temporary init server and did not prove the specified database/user connection. A deterministic execution of the actual old provisioning function against that documented lifecycle reached SQL during temporary-server shutdown and failed with simulated psql exit 2. This is a reproducible race mechanism, not evidence of a production application defect or a random Docker crash. The original failed run's raw stderr is unavailable, so its exact PostgreSQL message cannot be reconstructed and was not reproduced by the diagnostic pair. The race is the probable explanation, not an invented captured error. References: [official PostgreSQL image entrypoint](https://github.com/docker-library/postgres/blob/master/docker-entrypoint.sh), [pg_isready semantics](https://www.postgresql.org/docs/17/app-pg-isready.html).

The shared TCP + exact-connection gate described above corrects that defect. Focused regressions: **47/47 PASS** (original 33 safety cases plus 14 readiness/diagnostic cases). They cover actual source/target provisioning, exclusion of temporary socket acceptance, bounded timeout with preserved cause, exact DB/user validation, safe FATAL/shutdown categories, non-retryable Docker/authentication/SQL failures and exactly-once provisioning SQL. No full API/Web suites were run.

After the correction, **one complete drill PASS**: PostgreSQL **17.11**, real `DatabaseService` migrations to **v16**, synthetic dataset and counts as listed above, distinct fresh target, custom pg_dump archive **70,588 bytes**, readable catalog, SHA-256 `38ccefc6d1dcc95ac2e954e1c67f42d8150e6cdc60079c74a44055725d4c0085`, successful pg_restore, all **17** table counts/fingerprints equal, relationships/orphans, sequences, RLS/ACL/default privileges and audit/outbox checks PASS. Cleanup PASS; independent read-only verification found **0** remaining restore-drill containers and **0** dump directories. Archive removed; no backup retained. No live system, HTTP endpoint or outbound worker was used.

## Actual backup status

| Category | Status |
|---|---|
| Disposable synthetic DB restore drill | Post-readiness-correction complete drill PASS; historical failed attempt retained above |
| Real Development/Test DB backup | NOT EXECUTED |
| Real Development/Test object backup | NOT EXECUTED |
| Client Production backup | DO NOT ACCESS / NOT EXECUTED in this 2026-09-06 Slice 3 record; see the later Client Owners checkpoint below |

Do not summarize these results as “backup complete”.

## Client Owners recovery checkpoint — 2026-09-17

The table above is historical Slice 3 evidence. It does not describe the later, separately authorized Client Owners recovery work. The preferred Client Owners checkpoint at that historical release was `C:\Backups\BarrelHub\Client-Production\barrels-hub-client-prod-20260917-190445`. The Owners branch is `owners-release`; its verified application/recovery source baseline for this checkpoint is `22db005dddadb6e1671404295ae065f1dfe13e43`, schema v16. Later docs-only commits may advance branch HEAD without changing this baseline or deployed application code. Its status is **VERIFIED LOCAL RECOVERY CHECKPOINT — RESTORE-TESTED**.

- Tracked source archive, Git bundle and PostgreSQL recovery archive: verified.
- Isolated database restore and application-aware verification: PASS.
- Object Storage backup: included. Attachment-to-Storage mapping: PASS; missing required objects: 0; application-owned orphans: 0; Storage size/checksum verification: PASS.
- Checksum coverage, ACL security and secret scan: PASS. Previous backups remain preserved.

The associated local encrypted archive is `client-owners-recovery-20260917-190445.7z`. Its AES-encrypted 7z local test passed with 7-Zip reporting **Everything is Ok**. Google Drive encrypted-copy synchronization was confirmed by the Product Owner; off-site byte-level/hash identity was not independently reverified.

That checkpoint superseded earlier Client recovery records at the time; it is now historical evidence retained alongside the newer pre-upgrade boundary above. It does not alter the historical Slice 3 evidence, authorize further Client Production action, or claim that Google Drive itself was restore-tested.

## Historical Client Production checkpoint — 2026-09-22

**VERIFIED LOCAL RECOVERY CHECKPOINT — HISTORICAL ACCEPTED RELEASE / RESTORE-TESTED.** The checkpoint at that release was `C:\Backups\BarrelHub\Client-Production\barrels-hub-client-prod-20260922-082236`, for branch `owners-release` and accepted Web/API SHA `b0e5f459d38f75876b7c064dbac04846d27c1d82`, schema v16. The newer pre-upgrade recovery boundary is recorded above.

| Item | Evidence |
|---|---|
| Database | PostgreSQL custom dump; isolated network-disabled restore PASS; v16 |
| Object Storage | 1 attachment row; 1 required object; consistency PASS; 1 retained unreferenced placeholder object remains explicitly preserved |
| Checksums | Checksum manifest present; archive and manifest evidence retained outside Git |
| Encrypted archive | `client-owners-recovery-20260922-082236.7z`; Product Owner-reported 7-Zip **Everything is Ok** |
| Drive copy | Same filename in `G:\My Drive\Barrels Hub\Barrels Hub Backups\Last recovery`; local/Drive SHA-256 `3C32A151EE69C88E0398ABAAF8E14F932105D65BBE8CC11A870029131F24F014` |

The hash was read from both copies during this documentation close-out. It does not claim independent server-side Drive restore testing. No password, secret, customer record or connection value is recorded. Older checkpoints remain preserved.
