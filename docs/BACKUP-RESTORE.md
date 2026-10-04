# Database and object backup / isolated restore

**RESTORE ONLY TO A NEW ISOLATED/DISPOSABLE ENVIRONMENT.** Never restore over the live Development/Test DB or Client Production as the normal procedure. A live overwrite/cutover needs a separate authorization, maintenance plan, validated backup copy and recovery owner.

This guide distinguishes the application PostgreSQL database from image/object storage. It does not certify provider backup configuration or replace a managed-provider recovery plan.

## Policy and custody

Frequency: **TO BE DECIDED**
Retention: **TO BE DECIDED**

The Product Owner/operations owner must choose acceptable data loss (RPO), restoration time (RTO), backup frequency, retention, responsible operator, alerting and periodic drill schedule. Consider transaction rate, object changes, legal obligations and cost; there is no invented seven-day/monthly business policy here.

Store timestamped backups outside the repository and outside AI chat attachments, with restricted filesystem/access permissions, encryption at rest/in transit, a separately recoverable encryption key and an independent protected copy. Treat even DB-only dumps as sensitive: user hashes, sessions, subscription endpoints and business data may be included. Record environment identity, source SHA/schema, timestamps, tool/server versions, checksum, scope and operator; never record credentials. A checksum detects accidental modification, not trusted provenance.

## Approved Windows Development/Test database backup

This operator procedure was established during the 2026-09-09 pre-Slice-1 deployment checkpoint. It authorizes no new database access by itself. The earlier Slice 3 work used only synthetic disposable databases; its dated evidence remains below.

### Prerequisites and target verification

Use a trusted operator machine and PostgreSQL command-line tools matching the database major version. The current verified toolchain is PostgreSQL **17**, with `pg_dump` and `pg_restore` **17.11**. Check both executables with `--version` before starting; an older-major pg_dump cannot dump a newer server, and restoring backward to an older major version is not a supported assumption.

Positively verify the authorized **Development/Test** project, host, port, database and operator role before connecting. Never infer the target solely from a provider environment label such as `production`. Client Production is a separate target requiring separate authorization. Use the provider-supported direct or session endpoint; do not guess a transaction-pooler endpoint.

Use a separate short-lived operator session with explicit approved connection settings. Inspect for unintended libpq routing overrides, including `PGSERVICE`, `PGHOSTADDR` and `PGOPTIONS`, without printing the environment or secret values. Do not start the application as a backup check: startup can apply migrations and start workers.

### Interactive authentication and connection

The approved current method is **`pg_dump -W`**: the operator enters the database password directly at pg_dump's interactive prompt. The password must not appear in command arguments, source code, documentation, the backup manifest or AI conversations. Never paste `DATABASE_URL` into AI chats. Do not persist `PGPASSWORD`, create improvised credential files or retrieve/copy credentials through an alternative mechanism to bypass an unavailable interactive password.

If the operator does not know the password, **STOP**. Do not reset or rotate credentials merely to complete a backup without separate authorization.

**Actual 2026-09-09 Development/Test evidence:** the retained checkpoint used `sslmode=require` (SSL required). Neither `verify-full` nor a trusted-CA configuration was verified for this checkpoint.

**Future hardened procedure:** use `sslmode=verify-full` only after an approved trusted-CA configuration has been separately established and verified for the target. This checkpoint establishes no CA path or certificate procedure. Do not weaken an already verified TLS policy on another environment. Set a bounded connection timeout, such as `connect_timeout=10` seconds.

The following Development/Test template reflects the checkpoint's SSL-required mode; it is not an unattended command. Replace the placeholders locally with positively verified non-password target settings. The password is supplied only at the interactive prompt:

```powershell
pg_dump --version
pg_restore --version
$backupTarget = "host=<VERIFIED_DEVTEST_HOST> port=<VERIFIED_PORT> dbname=<VERIFIED_DATABASE> user=<VERIFIED_OPERATOR_ROLE> sslmode=require connect_timeout=10"
$backupArchive = '<NEW_PROTECTED_DIRECTORY>\<NEW_ARCHIVE>.dump'
if (Test-Path -LiteralPath $backupArchive) { throw 'Do not overwrite an existing backup' }
pg_dump -W -F c --dbname=$backupTarget --file=$backupArchive
if ($LASTEXITCODE -ne 0) { throw 'Backup failed: do not approve the archive' }
```

Use a **new timestamped directory** outside the repository, such as `<APPROVED_BACKUP_ROOT>\<yyyyMMdd-HHmmss>`, and a new filename. Record the timestamp's timezone. Verify the resolved destination, including any junctions/reparse points, before writing. Never overwrite an existing backup or clean old backups as part of this procedure. Protect the new directory before dumping, then verify the resulting archive ACL as described below.

`-F c` produces PostgreSQL custom format / PGDMP. Use `--file`; do not redirect binary output through a Windows PowerShell text pipeline. Compression is **not encryption**; the custody policy above still applies. A full database dump has no schema/table/data exclusions. Do not silently exclude objects after a failure and call the result a complete backup. pg_dump covers one database, not cluster globals such as roles/tablespaces and not object bytes; required roles, extensions and ownership need a separate recovery plan without recording passwords.

### Windows NTFS permissions

For the specific new backup directory, disable inherited broad permissions and grant **Full Control only** to the current operator, `NT AUTHORITY\SYSTEM` and `BUILTIN\Administrators`. Configure these three directory grants to apply to child files so a verification manifest inherits only the protected permissions.

After dumping, disable inheritance on the specific archive and retain only those three Full Control grants. Verify both directory and archive: `BUILTIN\Users`, `NT AUTHORITY\Authenticated Users` and any other unexpected principal must be absent. Inspect the actual ACL, not just the owner or a successful file read. For example, after substituting the exact paths:

```powershell
Get-Acl -LiteralPath '<NEW_PROTECTED_DIRECTORY>' | Format-List Owner,AreAccessRulesProtected,AccessToString
Get-Acl -LiteralPath '<NEW_PROTECTED_DIRECTORY>\<NEW_ARCHIVE>.dump' | Format-List Owner,AreAccessRulesProtected,AccessToString
```

Do not apply recursive ACL changes to unrelated backup roots, existing backups or other directories unless separately reviewed. A later read-only verification does not authorize changing ACLs on an already approved archive.

### Required local backup verification

Verification after the operator's dump uses the local archive and retained evidence; it needs no database connection or credentials. Check all of the following:

1. The exact archive exists outside the repository, with a non-zero, plausible size and the five-byte `PGDMP` signature.
2. `pg_restore --list <ARCHIVE>` reads the catalog and exits **0**. Inspect warnings securely; do not expose dumped row contents.
3. Expected application tables have TABLE and TABLE DATA entries, including `public.schema_migrations`. The schema-v16 application currently has 17 expected public tables; reverify the expected set against the approved source for later schemas. Count all TABLE DATA entries separately from application tables and rows. Check applicable sequences, indexes and constraints.
4. Calculate SHA-256, record it and compare it with any retained expected checksum. A mismatch requires investigation, not silently replacing the expected value.
5. Directory/archive ACLs meet the restrictions above. Record the exact path, size, versions, catalog checks and checksum in the non-secret manifest below.

Record separately any previously verified external schema version and ledger-row count. Seeing `schema_migrations` TABLE and TABLE DATA entries does **not** inspect or establish the dumped row values. Do not reconnect to the database merely to verify a local archive.

### Catalog count reconciliation

Normal `pg_restore -l` output includes comment/header lines beginning with `;`; total output lines are not a TOC-entry count. Count ordinary entries separately from comments and blank lines, and record the archive header's `TOC Entries:` value separately.

A normal listing may omit archive/session/database metadata from the ordinary entry list. **Do not declare corruption merely because normal listed entries differ from the archive-declared TOC count.** If reconciliation is required, compare entry identities using `pg_restore --list --verbose <ARCHIVE>` and account for metadata such as ENCODING, STDSTRINGS, SEARCHPATH, DATABASE, COMMENT on DATABASE, ACL on DATABASE and DATABASE PROPERTIES.

Where useful, `pg_restore --list --create <ARCHIVE>` selects database-level metadata for listing. Keep `--list` present and supply no database target: this is offline catalog inspection, not execution of a restore or database creation. Verbose/list-only inspection must account for the difference; unexplained missing entries remain a verification failure. Counts such as 682 normal entries and 689 archive/verbose entries belong only to the 2026-09-09 checkpoint and are not universal expectations for future backups.

### Backup evidence manifest and restore-test status

Store a human-readable `backup-verification.txt` beside important archives, outside Git. Record the creation/verification timestamp and timezone when known, classification, filename, size, tool versions, format, catalog reconciliation, relevant table checks, SHA-256, ACL result and restore-test status. Distinguish operator-supplied evidence from independent local checks, and external schema evidence from inspection of dumped rows. Do not invent an exact time or timezone when only a date is known.

The manifest must inherit the same restricted backup-directory permissions. Verify it exists, contains no passwords, connection strings, access keys, tokens or other secret values, and grants no access to broad principals. Do not overwrite existing evidence silently.

**BACKUP VERIFICATION is distinct from a RESTORE TEST.** A verified readable PGDMP archive is not proof that a restore has succeeded. Periodic and important isolated restore drills with application-aware validation remain separately required under the recovery policy. No restore test of the real archive was performed for the Slice 1 pre-flight. Slice 1 adds no schema/migration change: its routine functional rollback is a reviewed Git revert, relevant tests, normal promotion and API verification. Database restoration is reserved for separately reviewed recovery from a data-integrity incident.

### Failure behavior

If authentication or dumping fails, pg_restore cannot read the archive, a checksum cannot be established or does not match retained evidence, required catalog objects are missing, counts remain unexplained, or permissions are too broad, the backup is **NOT APPROVED**. Stop and remediate within explicit authorization before promotion; preserve failure evidence without exposing secrets. A failed/partial dump is not usable evidence.

Live managed backups/PITR, retention and plan availability must be verified separately with authorization. Public references: [pg_dump](https://www.postgresql.org/docs/17/app-pgdump.html), [pg_restore](https://www.postgresql.org/docs/17/app-pgrestore.html), [Supabase backup scope](https://supabase.com/docs/guides/platform/backups).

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

## Actual backup status — evidence recorded 2026-09-09

| Category | Status |
|---|---|
| Disposable synthetic DB restore drill | Post-readiness-correction complete drill PASS; historical failed attempt retained above |
| Real Development/Test DB backup | Pre-Slice-1 deployment checkpoint: VERIFIED READABLE; real archive NOT RESTORE-TESTED |
| Real Development/Test object backup | NOT EXECUTED |
| Client Production access/backup in this procedure | NOT ACCESSED / NOT EXECUTED |

Existing Client Production recovery evidence, if any, is tracked separately and must be independently verified before use.

The Product Owner created `barrels-hub-devtest-db-20260909-155703.dump` on 2026-09-09 using PostgreSQL 17.11, interactive `pg_dump -W` and `sslmode=require` (SSL required), without persisting credentials. The protected local evidence is `C:\Backups\BarrelHub\Development-Test\Database\20260909-155703\backup-verification.txt`; the archive and manifest remain outside Git.

The archive was initially created under inherited Windows permissions broader than the approved policy, and promotion remained blocked. The Product Owner then restricted the directory/archive to Full Control for the operator, SYSTEM and Administrators, removing inheritance and broad principals. The directory/archive ACLs were independently reverified before the backup was approved.

Independent local verification passed: 526,067 bytes, PGDMP, pg_restore 17.11 listing exit 0, 51 TABLE DATA entries, all 17 expected application tables with TABLE and TABLE DATA, and restricted directory/archive ACLs. The 697 normal output lines comprise 682 ordinary entries and 15 comment/header lines; verbose listing exposes all 689 archive-declared entries, including the seven metadata entries described above. SHA-256: `B935FBA4F40A74CBE5881F368DFB35A7B6E3F3DF459FA666BF8A27876968CFD2`.

Previously verified external pre-flight schema evidence was v16 with exactly one v16 ledger row; local catalog inspection did not inspect those dumped row contents. No database connection or restore was performed during local verification. This is dated evidence for one Development/Test database checkpoint, not ongoing backup coverage, object recovery or Client Production verification. Do not summarize these results as “backup complete”.

## Report & Track commercial checkpoint — 2026-09-12

**VERIFIED LOCAL RECOVERY CHECKPOINT — NOT RESTORE-TESTED.** This record concerns Report & Track Commercial only; it does not change the historical Development/Test or Client Production evidence above.

| Item | Checkpoint evidence |
|---|---|
| Local backup root | `C:\Backups\BarrelHub\Report-Track-Commercial\report-track-commercial-20260912-151425` |
| Source branch | `commercial/simple-supabase` |
| Source SHA | `254b2862d45aa186f91c8bc67d4c22b20eab27f0` |
| Remote SHA | `254b2862d45aa186f91c8bc67d4c22b20eab27f0`; source/remote match, ahead/behind 0/0 at verification |
| Tracked source | `tracked-source-254b286.zip`: verified, all 384 tracked files; Git's Windows line-ending conversion accounted for |
| Git history | `source-history.bundle`: verified complete history of the commercial branch, preserving exact Git objects |
| Database | `report-track-commercial.dump`: verified PostgreSQL custom format / PGDMP, 280,470 bytes; pg_dump/pg_restore 17.11, server 17.6 |
| Schema | Migrations 1–16 verified; 16 ledger rows, exactly one v16 row; all 17 application tables present |
| Archive evidence | pg_restore catalog and full offline stream read PASS; 51 TABLE DATA entries; 519 declared/verbose entries reconciled with 513 ordinary entries and six metadata entries |
| Checksums | PASS for 16 checkpoint artefacts, with checksum-file/sidecar verification; retained in `SHA256SUMS.txt` and `SHA256SUMS.txt.sha256` |
| Object Storage | No backup required at this checkpoint: zero application attachments, Storage objects and buckets; recheck for every later checkpoint |
| Recovery metadata | `RECOVERY-MANIFEST.json`, `RESTORE-NOTES.md` and verification evidence retained outside Git alongside the archives |

The dump's SHA-256 is `7D3AE43B0DF7D85DAF47DDB71EDBCD8853919FE1FFC0D31734EE70827F26E9B2`. The manifest retains backup scope, ownership/ACL restoration notes and the resolved local wrapper failure; the successful verification did not overwrite or rerun the dump. Post-dump aggregate SQL observations are separate from the dump's transaction snapshot. No actual restore was performed.

**Product Owner custody confirmation:** an AES-256 encrypted 7z copy was created and tested successfully, then stored in Google Drive. The local original backup was preserved. This is Product Owner-reported evidence; the encrypted copy was not independently reinspected during this documentation task. Testing the encrypted archive establishes neither a successful database restore nor encryption of the local original.

Connection passwords, complete database connection URLs, JWT signing secrets, tokens and encryption passwords are intentionally excluded from documentation and recovery metadata; recovery requires separately stored secrets. The database dump remains sensitive application data. The local checkpoint ACLs were verified to allow only the operator, SYSTEM and Administrators.

During backup creation the working tree remained clean, with no commit, push, deployment or production mutation. The Product Owner subsequently reported [production visual acceptance PASS for the Organization and Inbox changes after this SHA](REPORT-TRACK-COMMERCIAL-CLEAN.md#commercial-checkpoint-and-visual-acceptance--2026-09-12).

Remaining non-blocking recovery work: perform a real restore test in a new isolated environment before claiming this backup is fully restore-tested, and periodically create fresh recovery checkpoints as the application evolves. This dated checkpoint does not establish an automatic backup schedule or replace future database/object verification.

## Historical Report & Track Commercial checkpoint — 2026-09-16

**VERIFIED LOCAL RECOVERY CHECKPOINT — RESTORE-TESTED.** At that date, this checkpoint superseded the 2026-09-12 checkpoint as the preferred Commercial recovery checkpoint. Both records remain preserved as historical evidence; the 2026-09-17 checkpoint below is now current.

| Item | Checkpoint evidence |
|---|---|
| Local backup root | `C:\Backups\BarrelHub\Report-Track-Commercial\report-track-commercial-20260916-192903` |
| Created | 2026-09-16 19:29:03 +03:00 |
| Production branch | `commercial/simple-supabase` |
| Production SHA | `c2fbfdce8aa4caf95af0c0ec07dfcab098f9b627` |
| Tracked source | PASS; exact-SHA archive with 384 tracked entries |
| Git history | PASS; reachable-history bundle and `git bundle verify` PASS |
| Database | PostgreSQL custom format / PGDMP, 372,205 bytes; server 17.6; PostgreSQL 17.11 tooling |
| Schema | v16; all 17 expected application tables and table-data entries present |
| Storage | Zero attachment records, relevant bucket rows and relevant object rows; `STORAGE EMPTY / NO OBJECT COPY REQUIRED` |
| Restore test | PASS in a disposable local Supabase PostgreSQL container using tmpfs and no network; aggregate counts matched with zero differences |
| Application-aware checks | PASS for work requests, tasks, users, memberships, scopes, notifications, audit, outbox, attachments, constraints and RLS-table status |
| Cleanup | PASS; disposable resources removed; no production or Client Production writes |
| Checksums | PASS for 18 permanent artifacts; `SHA256SUMS.txt` and checksum sidecar verified |
| Recovery metadata | `RECOVERY-MANIFEST.json`, `RESTORE-NOTES.md` and verification evidence retained outside Git |

The checkpoint contains no secret values and does not claim a cloud/off-site copy. The previous checkpoint remains at `C:\Backups\BarrelHub\Report-Track-Commercial\report-track-commercial-20260912-151425` and remains **VERIFIED LOCAL RECOVERY CHECKPOINT — NOT RESTORE-TESTED**.

## Historical Report & Track Commercial checkpoint — 2026-09-17

“Current/preferred” in this dated record refers to 2026-09-17; the 2026-09-22 checkpoint below is the approved pre-v18 recovery boundary.

**VERIFIED LOCAL RECOVERY CHECKPOINT — RESTORE-TESTED.** The current preferred checkpoint is `C:\Backups\BarrelHub\Report-Track-Commercial\report-track-commercial-20260917-104436`. The Commercial branch is `commercial/simple-supabase`; its verified application/recovery source baseline for this checkpoint is `c098b3f10d7c5d95ce6ac2c6b4d50d8d9750295f`, schema v16. The deployed Web SHA is `f8095d5ad816008c62d2e51b3de2b483452a12df`; the deployed API SHA is `c2fbfdce8aa4caf95af0c0ec07dfcab098f9b627`. Later docs-only commits may advance branch HEAD without changing this baseline or either deployed service SHA.

| Item | Checkpoint evidence |
|---|---|
| Source / Git | Source archive and Git bundle: PASS |
| Database | PostgreSQL dump verified; schema v16 |
| Restore / application verification | Isolated restore PASS; application-aware verification PASS; zero unexplained aggregate differences |
| Storage | Empty; no binary Object Storage backup required for this checkpoint |
| Integrity / security | Checksum and checksum-sidecar verification PASS; ACL/security evidence PASS |
| Retention | Earlier 2026-09-16 and 2026-09-12 Commercial checkpoints preserved as historical evidence |
| Encrypted off-site archive | `report-track-commercial-recovery-20260917-104436.7z`; 7zAES local test PASS, **Everything is Ok** |

Google Drive encrypted-copy synchronization was confirmed by the Product Owner; off-site byte-level/hash identity was not independently reverified. This does not claim independent Drive hash verification, Drive restore testing or provider backup/PITR certification. No password or other secret value is recorded here.

## Approved Commercial pre-v18 recovery boundary — close-out 2026-10-04

Accepted current Commercial API/Web application SHA is `4fe2a92e05db0b00d6f772ff6fcd2adc41ae39f2`, schema v18 after normal v16 → v17 → v18 PASS. Product Owner manual application acceptance and Supabase post-migration **43/43 PASS** are recorded in [release evidence](COMMERCIAL-V18-RELEASE-PREPARATION.md); this close-out performs no live access or backup operations.

The existing checkpoint below is **pre-upgrade v16**, not a backup of current v18/newer writes. Isolated restore PASS, **7/7 artifact checksums PASS**, encrypted archive/local–Drive SHA-256 match evidence preserved. Historical checkpoint attachments 0; explicit NO-STORAGE scope. Attachments/S3 remain disabled; no object backup completeness beyond that scope is claimed. Earlier checkpoints remain preserved.

Pre-upgrade `auth_refresh_tokens` variance: checkpoint 18 versus live preflight 21; accepted session-only/non-business variance, with no business-data drift identified. Exact full database parity is not claimed.

Old Commercial startup/read on a migrated v18 clone passed, not exhaustive old-code write compatibility. Schema downgrade is NOT normal rollback. DB restore requires separate explicit recovery authorization and may discard post-checkpoint session/token state and any newer writes; no zero-loss recovery guarantee. No archive password is stored here.

## Pre-upgrade checkpoint evidence — 2026-09-22

**VERIFIED LOCAL RECOVERY CHECKPOINT — ACCEPTED RELEASE / RESTORE-TESTED WITH EXPLICIT NO-STORAGE SCOPE.** The current checkpoint is `C:\Backups\BarrelHub\Report-Track-Commercial\commercial-20260922-101405`, for branch `commercial/simple-supabase`, Web SHA `ba567824a6209d6a3791e93757717e3c44c7d514`, API SHA `c2fbfdce8aa4caf95af0c0ec07dfcab098f9b627`, schema v16.

| Item | Evidence |
|---|---|
| Database | PostgreSQL custom dump; isolated network-disabled restore PASS; v16 |
| Object Storage | **NO-STORAGE scope:** attachments disabled, 0 attachment rows; storage configuration absent; provider-side objects not independently enumerable |
| Checksums | Checksum manifest present; archive and manifest evidence retained outside Git |
| Encrypted archive | `report-track-commercial-recovery-20260922-101405.7z`; Product Owner-reported 7-Zip **Everything is Ok** |
| Drive copy | Same filename in `G:\My Drive\Barrels Hub\Barrels Hub Backups\Last recovery`; local/Drive SHA-256 `9D77ABE0502B7BE0DE3561ADF9C6533E37B74FC35C48F1AEF2E6AE1F996401FB` |

The Commercial checkpoint must not be described as a verified backup of all possible provider-side Storage objects. The hash was read from both archive copies during this documentation close-out; no independent server-side Drive restore test, password or secret is recorded. Earlier Commercial checkpoints remain preserved.
