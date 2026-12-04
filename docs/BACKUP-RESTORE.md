# Database and object backup / isolated restore

## Recovery Engine consolidat — calificare locală

[Planul de calificare Development/Test](DEVTEST-INTEGRATED-QUALIFICATION.md) descrie proba Drive reală cu arhivă sintetică și poarta care blochează restaurarea când există date apărute după checkpoint.

Candidatul Desktop include sursa și documentația [Phase 2.1](RECOVERY-ENGINE-PHASE2.md) de la `893ac77a117e427e50d51303a16f6915188f9a1e`. Motorul existent a trecut 31 de probe, inclusiv restaurarea într-un PostgreSQL și un Storage separate. Verificarea v22 a comparat 33 de seturi de date și zero obiecte private. Verificarea v23 a comparat 37 de seturi și cinci obiecte private, cu hash verificat pentru fiecare obiect. Proba a confirmat și rolurile, apartenențele, secvențele, structura, drepturile, caracterul privat al bucketului și reluarea după întrerupere. Arhiva criptată și recipisele sintetice sunt în afara Git.

Pentru Web pasiv verifică diff-ul integral și disponibilitatea imaginii de revenire. Pentru API sau API și Web fără migrații, folosește profilul de recuperare al release-ului și cere dovada checkpointului exact înainte de execuție. O schimbare care poate afecta date, schema ori Storage păstrează checkpointul protejat, PostgreSQL, obiectele private, configurația necesară, copia independentă și restaurarea izolată. Excepțiile istorice de recovery sunt limitate la release-urile aprobate.

Copia separată din calificarea inițială a fost locală. Adaptorul integrat rezervă ID-ul unic al arhivei criptate, îl înregistrează înainte de upload și folosește același ID pentru reconcilierea unui răspuns incert. Verifică folderul privat aprobat, ID-ul și revizia, apoi descarcă binarul printr-o cerere separată și compară dimensiunea și SHA-256. Restaurează numai din copia descărcată și verificată. Verifică amprenta configurației înainte și după etapele protejate. Proba nouă folosește Drive simulat și restaurare reală în Docker cu date sintetice. [Încărcare Google Drive](https://developers.google.com/workspace/drive/api/guides/manage-uploads) · [Descărcare Google Drive](https://developers.google.com/workspace/drive/api/guides/manage-downloads)

Pentru proba reală se păstrează destinația privată aprobată a fiecărei instanțe și [procedura de custodie Release B](https://github.com/BogdanCruceru/barrels-hub/blob/ca764dd80bc48d2efedbd8fde5af89eaaeea49b4/docs/RELEASE-ROLLBACK.md#client-writer-guard-and-checkpoint-custody). Inventarul PostgreSQL acoperă metadatele Storage, iar octeții obiectelor se capturează separat. Păstrează configurația operațională și materialul secret în locațiile private aprobate, cu verificare separată pentru roluri, Vault, rutare și identitatea exactă a instanței. [Supabase Database Backups](https://supabase.com/docs/guides/platform/backups)

Pentru prima calificare Development/Test se poate folosi sincronizarea existentă și descărcarea independentă asistată prin sesiunea Drive deja conectată. Verifică aceeași revizie cloud înainte și după descărcare. Pune copia în directorul privat, în afara discului sincronizat. Recipisa OPERATOR_ATTESTED susține calificarea asistată și rămâne în afara admisiei automate la instalare. [Procedura de citire și restaurare asistată](DEVTEST-INTEGRATED-QUALIFICATION.md#backup-și-restaurare-asistată)

Calificarea pe date reale cere autorizare pe o singură instanță, inventarul complet PostgreSQL și Storage, acoperire verificată a scriitorilor și un cut-off demonstrat pentru checkpointul protejat, dovada descărcării independente, restaurarea într-o destinație izolată și testele funcționale de restaurare. Verifică separat folderul și permisiunile Drive, acordurile de acces prin seiful existent și dimensiunea maximă reprezentativă a arhivei. Laboratorul păstrează limitele de 48 MiB pentru datele de intrare și 64 MiB pentru arhiva criptată. Fluxul local de migrații reutilizează dovada legată de manifest și poarta de scriitori. Laboratorul folosește o autoritate simulată și nu conferă eligibilitate operațională.

## Commercial v20 checkpoint — 2026-11-17

**Technical checkpoint PASS; FULL RESTORE PASS not demonstrated.** One separately approved retry produced `C:\Backups\BarrelHub\Report-Track-Commercial\commercial-v20-20261117-102546Z-retry-67d35a24\commercial-v20.dump`, **479,841 bytes**, SHA-256 `31f3b6653bd6944483f50edb69f208c9f4b78ca854c178d5ed816fc57d5fd151`. The export window was **12:28:08–12:28:38 Europe/Bucharest**, including authentication; the exact MVCC snapshot instant was not separately observed. A persistent native console passed the operator's local key test and visible-console confirmation before the one `pg_dump -W` invocation. The password remained exclusively in native console input. The same Session Pooler target/user, existing CA and TLS `verify-full` were retained, without security-policy/configuration changes.

`pg_dump`, `pg_restore --list` and full archive decode to local NUL all returned **0**. Source engine PostgreSQL **17.6**, tools **17.11**; the archive confirms LEGACY provenance and exactly migrations **1–20**. The full-database command used no schema/table/data exclusions. The catalog has 61 TABLE DATA entries and 180 ACL entries. **40/40 file hashes** match the retained manifest; `SHA256SUMS.txt` and its separate verification receipt are explicitly excluded from self-hashing. Archive/hash/catalog proofs are local integrity evidence, not a restore test.

The archive's Storage snapshot contains zero buckets, objects, multipart uploads/parts, analytics/vector buckets/indexes and zero attachment references. All seven required Storage sections are present and empty, matching the existing **12:11:27** read-only inventory reused from the earlier attempt. No hosted Storage query or binary download was repeated. The first local verifier omitted digits from table identifiers; its blocked result was preserved, then a corrected offline parser verified the present `s3_multipart...` sections without another export or repeating catalog/full-decode work. `FINAL-DATABASE-VERIFICATION-RESULT.json` and `CHECKPOINT-REPORT-20261117.md` in the protected directory are canonical.

The directory and child files are restricted to the Windows operator, SYSTEM and Administrators. Earlier backups and the failed attempt below remain intact. Archive encryption, disk encryption and independent custody are not established; no 7z/Drive requirement was imposed or copy created. The revised local-checkpoint policy still requires exact-release acceptance of local-copy loss/compromise and recovery limits. No executable acceptance receipt, API executor activation or real journal change was created by this work.

No isolated restore was performed. Vault extension catalog presence does not certify Vault/key recovery. Cluster globals/roles are outside a one-database dump; original ownership, ACL/RLS/provider dependencies, restored application authentication and Storage restoration remain unverified. Post-snapshot writes, browser-local recovery data and external Push effects are not recovered by code rollback or this archive. Do not replay outbox work or restore over live without separate authorization. Railway SSH host trust and a fresh native PostgreSQL/Push/uncertainty preflight remain separate installation gates; the successful checkpoint does not declare Commercial ready to deploy.

## Commercial v20 preflight and blocked checkpoint attempt — 2026-11-17

This section preserves the earlier authorization's failed attempt. The separately approved successful checkpoint above supersedes its former missing-v20-backup state without overwriting the original artifacts.

The separately authorized **Raluca Cursuri** Supabase connection successfully performed SELECT-only observations in explicit repeatable-read/read-only transactions. Commercial is LEGACY v20, ledger exactly 1–20, server PostgreSQL 17.6. Before the attempted export and again at **12:11:27 Europe/Bucharest**, Storage had zero buckets/objects, zero attachment rows, zero multipart uploads/parts and zero analytics/vector buckets/indexes. No binary download was required by this observed empty catalog. This is a current Storage observation, not an archive-aligned recovery certificate.

Attempt evidence is retained outside Git at `C:\Backups\BarrelHub\Report-Track-Commercial\commercial-v20-20261117-100545Z-597a376a`. The local PowerShell helper was blocked before export by its existing Restricted execution policy; that policy was not changed. One subsequent native `pg_dump -W` launch failed with exit 1, `PASSWORD_NOT_SUPPLIED`, before the operator could supply a password through a usable interactive console. The retained archive is **0 bytes and invalid**. No further export was attempted. Catalog/decode/integrity and snapshot-to-Storage checks were not run, and **no current Commercial v20 checkpoint or FULL RESTORE PASS is established**.

The attempt directory and its files have restricted operator/SYSTEM/Administrators custody; earlier backups remain unchanged. The existing CA was readable, hash-matched and valid, and `verify-full` remained mandatory. No password was retrieved, retained or substituted, and no 7z/Drive copy was requested. See the protected `CHECKPOINT-ATTEMPT-REPORT-20261117.md` for the failure and recovery limits. Continuation requires a separately authorized corrected interactive launch with the same target/TLS settings; successful archive verification and exact-release recovery acceptance are still required. Vault, original ownership/roles/ACL/RLS, restored authentication, Storage restoration and post-snapshot writes remain uncertified. Railway SSH trust is a separate unresolved gate.

## Approved code-only local-checkpoint profile — 2026-11-16

The Product Owner approved an opt-in, release-specific recovery profile for API/Web code-only changes without migration, schema change or destructive work. An encrypted 7z archive, Google Drive destination and a new independent external copy per release are not mandatory when a complete verified local checkpoint and the loss/compromise risk of that copy are explicitly accepted for the exact release. Unknown disk encryption and missing independent custody stay recorded as limits, not technical PASS. Default custody rules below remain applicable outside that scoped acceptance.

Each acceptance must bind instance/service, baseline/candidate, checkpoint identity/coverage/integrity, recovery limits and authorized operation/window. Confidentiality, restricted access, credential protection, isolation, backup preservation, integrity/provenance, rollback compatibility and uncertain-operation safeguards remain mandatory. A concrete external legal/contractual conflict blocks the release and is not waived by an internal risk decision.

This records the revised general policy, not the separate Client acceptance or an automatic Commercial waiver. The [Commercial API implementation](UPDATE-MANAGER-API-COMMERCIAL-20261116.md#commercial-recovery-receipt) requires its own reviewed, hash-pinned receipt and actual protected file/catalog checks. No new Commercial backup or recovery acceptance was established here. Checksums/catalog readability do not prove FULL RESTORE PASS, Vault/ownership/authentication/Storage recovery or coverage of post-snapshot writes.

## Approved Client iPhone Web exception — 2026-11-13

For exact candidate `2bdd69898676d6129fb0fd9cca08e9769fcc5f91` from baseline `155039f0f8dc0459cdfb87ae109901376e760b7f`, the Product Owner approved Web rollback instead of a new PostgreSQL restore per patch. The [target-specific Update Manager policy](CLIENT-IPHONE-WEB-POLICY.md) requires the complete immutable CSS/test diff, unchanged API, fresh native Web configuration/routing, no staged changes and provider-reported baseline rollback availability. This is not general Client release approval or full database/Vault/Storage recovery evidence; restore remains NOT_TESTED. Web rollback does not undo data writes and may also restore service configuration. Its execution needs separate exact-target authorization. Other Client releases retain their strict recovery gates. The local implementation and isolated tests performed no hosted operation or real journal change.

## Development/Test v20 checkpoint — 2026-11-10

The earlier authorized read-only backup produced a local PostgreSQL archive under `C:\Users\barte\AppData\Local\BarrelHub-DevTest-Checkpoint-20261110-125125-b26692c9186f450abea89d16178da68a`. Its SHA-256 was rechecked as `8278a553efbe6aa765500526c74cc96c76777f24bfadd472d96ea97704f6abad`; this confirms the file matches the previously recorded checksum, not that restoration works. No restore test was performed and no independent backup copy is established here.

On 2026-11-12 a read-only recheck confirmed the checksum and that PostgreSQL 17 `pg_restore --list` can read the archive catalog. Its receipt still records restore **NOT_TESTED**. Listing a catalog does not restore the archive, establish current backup coverage or validate Object Storage.

The operator accepted excluding the 17 disposable Development/Test Storage objects from this checkpoint. For the separately approved, static-marker-only DevTest Web-only profile, a current database backup and a restore test are not mandatory; the existing dump remains historical, restore remains **NOT_TESTED**, and the checkpoint remains partial. This exception does not apply to Client Production, Commercial, API or database-changing releases. Fresh target-bound evidence, provider-reported current and prior Web rollback availability, compatible Web configuration, post-deployment checks and separate authorization remain mandatory. See the [restricted Update Manager policy](../tools/update-manager-browser/README.md#developmenttest-web-only-preparation).

Separately, the operator approved a reusable DevTest policy for the fixed passive PWA PNG icon class described in that policy. Eligible candidates do not require a new PostgreSQL backup or isolated restore for each icon change; general backup and data-protection policy still applies. This does not extend the historical 17-object exclusion, certify a current database or Storage backup, or change **NOT_TESTED** into a successful restore. Web rollback restores neither normal application writes nor data. Behavior-changing Web and non-DevTest releases do not inherit this policy.

For a separately authorized DevTest Web recovery, first authenticate and verify the exact Development/Test project, environment, Web service, current and previously recorded deployment IDs and SHAs, API deployment identity, rollback availability and the effective configuration needed by the intended recovery. Obtain explicit approval for that exact Web recovery before using Railway's deployment rollback; never target the API. Afterwards, independently verify the Web deployment identity and SHA, API identity unchanged, public availability and authenticated application behavior. Stop and reconcile uncertain or contradictory results; do not automatically retry or restore the database. A provider rollback flag does not prove this procedure was tested or that the prior configuration is recoverable.

## Client Production v20 checkpoint and restore — 2026-11-06

The protected checkpoint is `C:\Backups\BarrelHub\Client-Production\client-prod-v20-20261105-164730`. Its PostgreSQL custom archive was verified readable and decoded; Storage contains 20/20 objects, including 19 photos whose SHA-256 matches restored application attachment hashes and one empty placeholder. Paths and sizes match the restored database metadata. The 17 earlier copies and three later dashboard downloads were taken at different times, without a global write freeze; this is a snapshot-aligned comparison, not a provider-wide atomic snapshot. Code snapshots are separately retained under `C:\Backups\BarrelHub\Code-20261105-postrelease`.

An isolated PostgreSQL 17.11 restore succeeded **excluding Supabase Vault**, after a full transaction failed and rolled back because `supabase_vault` was absent. The server had no network and is stopped. The restored ledger is LEGACY 1–20, 8 users are active, including 3 executive managers with nonempty authentication hashes; 47 foreign keys were validated, two sequences had values, and 19 available attachments had no missing Storage reference. Local NOLOGIN roles were created, ACL entries retained, and `--no-owner` reassigned ownership. Original ownership, full Supabase/Vault recovery, application startup and fresh login remain **NOT VERIFIED**. See `C:\Backups\BarrelHub\Client-Production\isolated-restore-20261106-102739\RESTORE-EVIDENCE-20261106.txt`. This is not a complete recovery certification.

For an actual recovery: identify the exact target and backup, establish an isolated empty target and provider-compatible roles, extensions and Vault, review ownership and ACL/RLS, restore without destructive defaults, validate data and files, then test authentication and application behavior with external workers and delivery disabled. A production restore requires a separately authorized target-specific procedure.


## Checkpoint coverage — 2026-11-05

The protected local directory `C:\Backups\BarrelHub\Code-20261105-postrelease` contains separate Git source snapshots for the three currently published SHAs, a manifest and SHA-256 checksums. ZIP entries were read to completion and the directory ACL limits access to the operator, SYSTEM and Administrators. These ZIPs contain committed source only, not Git history, database contents, Storage objects, secrets or uncommitted changes. They are **not full instance backups**. Existing older backups were not overwritten.

As of 2026-11-05, current PostgreSQL exports, Storage object exports and isolated restores had not been performed for any of the three instances; the 2026-11-06 Client Production evidence above supersedes that statement. Supabase's connected tools can read Development/Test and Client metadata, but do not provide a credential-safe full PostgreSQL/object export; Commercial is not accessible via that connector. At that time no PostgreSQL dump client was found on PATH and no password file was available; PostgreSQL 17 tools were later located and used interactively; do not extract credentials through rejected environment-variable access. Provider backup/PITR and coverage of external files or authentication are not established. Previous v16/v17 dated archives below do not constitute current v20 recovery points.

A future backup must cover the target's database, authentication and technical data, object bytes and references, required non-secret deployment configuration, encryption/access controls, checksums, consistency and an isolated restore appropriate to its criticality. Protect Client Production first. Never restore over live by default; code rollback and data recovery are distinct decisions.


**Current v20 recovery boundary (2026-10-20):** Development/Test is LEGACY v20 at API/Web source `eec13557b18b2f0b055099a633d81e29453c4cf9`, **deployed, partial acceptance**, not fully accepted. Migration, scoped data integrity and RLS/ACL checks passed; API normal/verify and direct/proxied readiness passed. Temporary Pre-Deploy command/timeout were removed. Authenticated Slice 3–5 acceptance is deferred and not PASS; see the [exact unfinished tests](DEVTEST-V19-RELEASE.md#deployed-v20-state-and-development-handoff--2026-10-20).

Future recovery validation must include the review journal, append-only guard, references, ownership, RLS and ACL. No new real-data backup or restore is certified by migration, local synthetic drills or this documentation closeout. Historical pre-v18 database-only checkpoints are not current full-state v20 recovery points. Recovery must use v20-compatible maintenance/verify code or a separately authorized forward fix, never a v19/v18 binary, schema downgrade or ledger edit.

## Development/Test disposable-data release decision

Product Owner accepts loss of Development/Test test data and waives full v18/Vault backup/restore as a prerequisite for this specific release. The additive migration preserved existing data; the waiver authorizes neither deletion/reset/rebuild nor Vault-key extraction or a new backup attempt. Existing artifacts/evidence remain protected. This exception does not certify whole-platform recovery, weaken backup tooling security, waive Client Production recovery requirements or authorize Commercial changes. Older gates below are historical/default requirements where no scoped waiver exists.

Edge Rules remain active; autodeploy, Push delivery and attachment API/processing/cleanup remain disabled. General access is not reopened. No backup/Vault investigation or hosted operation is performed or resumed by this handoff. Client Production and Commercial remain unchanged.

**RESTORE ONLY TO A NEW ISOLATED/DISPOSABLE ENVIRONMENT.** Never restore over the live Development/Test DB or Client Production as the normal procedure. A live overwrite/cutover needs a separate authorization, maintenance plan, validated backup copy and recovery owner.

This guide distinguishes the application PostgreSQL database from image/object storage. It does not certify provider backup configuration or replace a managed-provider recovery plan.

## Managed CLEAN ownership caveat

The implemented [Slice 6A candidate](MANAGED-SUPABASE-CLEAN.md) requires application objects/defaults to belong to the dedicated runtime LOGIN principal, while Supabase schemas and internals remain provider-owned. The runtime role may not be able to dump provider-owned contents; backup scope and a separately approved backup principal must be reviewed without elevating runtime privileges. Restore must preserve or deliberately map application owners, ACLs/defaults, role memberships, receipt and ledger. A generic `--no-owner` restore or restoring app objects as provider `postgres` does not satisfy this contract. Validate the target/role/provider fingerprint and perform an isolated restore test before relying on a managed recovery procedure. Object Storage backup remains separate. This note does not certify a real managed backup or change the historical checkpoints below.

## Policy and custody

Frequency: **TO BE DECIDED**
Retention: **TO BE DECIDED**

The Product Owner/operations owner must choose acceptable data loss (RPO), restoration time (RTO), backup frequency, retention, responsible operator, alerting and periodic drill schedule. Consider transaction rate, object changes, legal obligations and cost; there is no invented seven-day/monthly business policy here.

Store timestamped backups outside the repository and outside AI chat attachments, with restricted filesystem/access permissions, encryption at rest/in transit, a separately recoverable encryption key and an independent protected copy. Treat even DB-only dumps as sensitive: user hashes, sessions, subscription endpoints and business data may be included. Record environment identity, source SHA/schema, timestamps, tool/server versions, checksum, scope and operator; never record credentials. A checksum detects accidental modification, not trusted provenance.

## Slice 2A v19 recovery gate — local evidence

The later local Slice 2B.2B browser store is not included in PostgreSQL backups. Preserve the original browser profile/origin/API context while UNKNOWN operations exist; restoration/cutover must retain the backend's durable operation results/fences and then reconcile each original UUID under current authorization. Do not clear browser recovery data or replay notifications as part of cache/deployment recovery. SessionStorage imports and IndexedDB reservations are client coordination, not a new backup or hosted restore drill. Final guarded API/Web artifacts and their readiness protocol identifiers must be included in the separately approved recovery/startup rehearsal. Browser storage can be evicted/deleted or lost when private sessions close; its availability is not a substitute for backend operation durability or a full-state checkpoint.

The local Slice 2B.2A API candidate adds maintenance boot and verify-only default startup, not a new backup or restore. Recovery on an already restored v19 clone should explicitly verify; an incompatible snapshot must be refused rather than automatically migrated to appear healthy. Test the final artifact's `/api/v1/health/ready` in addition to liveness. Maintenance mode must load no AppModule/database/workers; normal recovery still requires isolated credentials/cwd, Push/attachments disabled and unchanged data/security fingerprints. Unknown Push sends/receipts leave a process-local failed release gate and preserved leases, not proof of failed external delivery; do not resume workers or replay queues until separately reviewed. Repeat recovery/startup validation with the exact final artifact before hosted release. Existing synthetic drills below are dated evidence and were not rerun by this foundation task.

The subsequent local Slice 2B.1 route guard introduces no schema or backup-format change and runs no new backup/restore. Existing synthetic v19 evidence remains dated Slice 2A evidence. Preserve the final approved guarded API/Web artifacts by immutable identity and repeat recovery startup/compatibility validation for those exact artifacts before hosted release. A successful old v19 build restore does not establish custody or routing safety of a later build. All real v18 checkpoint, isolated provider-compatible restore, Object Storage scope and old-writer exclusion requirements below remain open.

The 2026-10-17 Slice 2A work uses synthetic disposable PostgreSQL only. No new real Development/Test backup, hosted restore/migration or Object Storage operation occurred. The protected pre-v18 checkpoint below is historical v17 database-only evidence; it excludes subsequent writes, v18 events and Storage binaries. It is not a current full-state recovery point.

Before future hosted v19 migration: bind the exact logical Development/Test database/provider/version/owner; capture a fresh consistent v18 checkpoint including data, schema, ledger/provenance, constraints/indexes, functions/triggers, ownership, RLS, ACL/default privileges and sequences; protect archive/manifest with restricted custody and SHA-256; restore to a fresh isolated provider-compatible target. Verify all tables/counts/fingerprints, constraints/orphans, partial-NULL FK semantics, privileges, receipt and sequences. Separately inventory/verify required object bytes and DB-to-object consistency, or explicitly approve limited recovery scope. Isolate live credentials, domains and delivery workers. Define cutover, RPO/RTO and permissible write-loss before authorizing live restore.

For v19 preserve all 22 public tables, including the three new tables, current-cycle pointer, cycle/recipient composite FKs, unique indexes, assignment-context function/trigger, terminal-state checks and operation results. Verify LEGACY 1–19 or CLEAN 17/18/19 with original receipt/checksum. Restore must not generate historical cycles/requests/notifications. Structural migration and future backfill require separate target authorization; the bounded internal observation primitive is exercised only on synthetic databases here.

The updated `scripts/disposable-restore-drill.cjs --run-synthetic` dumps/restores synthetic v19, compares every public-table fingerprint, constraints/security/sequences and checked orphans, then starts the built v19-capable API on the restored clone. Environment/cwd are isolated, HTTP binds loopback, Push/attachment workers are disabled, and startup/health must leave data unchanged. Owned temporary containers/archive are removed. This is tool/build compatibility evidence, not a retained real backup or managed-provider certification. Final run evidence is in [current state](PROJECT-CURRENT-STATE.md#slice-2a-local-persistence-candidate--2026-10-17). Old Slice 1 source is not v19-compatible; retain an approved immutable recovery artifact before hosted migration.

### Reconciliation terminal-state recovery evidence

The final synthetic extension drill on 2026-10-17 restored all 22 tables with 11 Tasks, 10 cycles, one synthetic justification request and two operation records (COMPLETED and ABORTED). All table fingerprints, constraints/security/sequences matched; checked orphans were zero. The built v19 API started on the restored clone with isolated environment/cwd, loopback HTTP, Push/attachment workers disabled, persistent PostgreSQL health PASS and unchanged full snapshot afterward. Temporary archive: 100775 bytes; SHA-256 84c51867d43f4085f31b04e41105689c9ded6c19ad390146dfe82579ed2b6c51. Helper-owned containers/archive were removed. This remains synthetic local compatibility proof, not a current hosted backup or immutable recovery artifact.

Preserve terminal states, abort/completion timestamps, ownership and payload fingerprints in every v19 backup. ABORTED records are durable execution fences, not disposable UI state: never delete them as routine cleanup or allow delayed original requests to cross a restore/cutover boundary without the reviewed quiescence plan. An older local v19 variant without terminal-state columns is rejected; the separately approved hosted recovery build must match the final reviewed schema/protocol. Fresh v18 backup, provider-compatible isolated restore, object scope and exact-target authorization remain mandatory before any hosted migration.

## Development/Test pre-v18 database-only checkpoint

**Accepted 2026-10-03 — PROTECTED DATABASE-ONLY CHECKPOINT / PROVIDER-COMPATIBLE ISOLATED RESTORE PASS.** This is the accepted pre-v18 Development/Test database recovery checkpoint for the [v18 + Slice B release](INSTANCE-REGISTRY.md#developmenttest-v18-and-slice-b-close-out); it is not a post-v18 backup. Object Storage binaries are **EXCLUDED**. It is not a full backup, complete application recovery, complete attachment recovery or full hosted-provider recovery.

| Evidence | Retained value |
|---|---|
| Protected checkpoint root | `C:\Backups\BarrelHub\Development-Test\pre-v18-20261002-121523` |
| Archive | `barrels-hub-devtest-pre-v18-20261002-121523.dump` |
| Archive SHA-256 | `B49AA0919134E3F43D5D8C4941784675AFCE1D18FAD71A90BA03DFEA16DA57DA` |
| Retained restore evidence | `C:\Backups\BarrelHub\Development-Test\pre-v18-20261002-121523\provider-restore-validation-20261003-090230.md` |
| Scope / restored ledger | Database only; LEGACY v17, versions 1–17, one v17 row, zero v18 rows |
| Custody | Archive/evidence preserved; protected ACL principals SYSTEM, Administrators and operator only |

The retained archive-verification evidence establishes PGDMP/catalog PASS. The named restore report, read without alteration for this close-out, records PostgreSQL/provider fingerprint compatibility PASS on a local isolated provider-compatible PostgreSQL 17.6 target; exactly one full transactional restore PASS; source ↔ restored database parity PASS for all 18 public tables, row counts/fingerprints, sequences and v17 provenance. The source snapshot was captured after the dump, not as an exported dump-transaction snapshot; captured application fingerprints nevertheless matched exactly.

Constraints/indexes, RLS, ACL/default-privilege and ownership checks PASS. The raw default-privilege aggregate fingerprint differed; the retained report preserves that discrepancy and records canonical semantic parity instead: 70 default-privilege statements, 24 public ACL statements and 136 ownership statements matched, with no missing/extra statements. This is not a claim that the raw aggregate matched.

All 34 public foreign keys, including 8 composite keys, passed with zero real orphan violations. The corrected MATCH SIMPLE check excludes partial-NULL child keys: the earlier broad checker counted one permitted partial-NULL Task key, whereas the strict check found zero violations. Verification logic was corrected, not live data. Provider objects/fingerprint checks passed; no full Supabase platform recovery is claimed.

Disposable fingerprint/restore containers and their temporary data were cleaned by exact owned resources; archive and prior evidence remain preserved. The report's pre-promotion statements (“not pushed/deployed” and live v17) describe its validation stage, not today's separately accepted v18 release. No restore/backup/hash drill was rerun, no backup directory/ACL was modified and no live DB was connected to for this documentation task. This checkpoint excludes subsequent writes/v18 events; any live overwrite/cutover needs a new exact-target prompt and reviewed recovery plan. Earlier dated checkpoints remain preserved, with their original distinct source/Storage scopes.

## v18 restore expectation

Slice A adds `task_operational_events` and `tasks.predecessor_task_id`; Slice B persists one `BLOCKED_CLARIFICATION` event with its Task/Request/audit/outbox chain. Development/Test v18 is now accepted in the [dated release record](INSTANCE-REGISTRY.md#developmenttest-v18-and-slice-b-close-out); Client Production and Commercial are not verified by it. A v18 isolated restore must preserve the exact 19-table public set: the 18 `APPLICATION_TABLES` (`task_operational_events` included) plus `schema_initialization`. Verify the v18 ledger, predecessor/same-Request/direct-child constraints, event FK and idempotency constraints, RLS, direct client-role ACL revocations, representative predecessor/event rows, orphan checks, row counts and fingerprints. For a restored Slice B action, verify that the event, audit and one outbox record agree with the restored Task/Request lifecycle; do not replay delivery while validating recovery. Code rollback is not a database-schema downgrade.

The repository's synthetic helper is hardcoded for its intentional synthetic dataset but dynamically inventories public tables for counts and fingerprints. The local Slice 2A candidate advances current expectations to v19 / 22 tables. Dated v18 and earlier v16/v17 evidence remain historical records, not new backup claims.

On 2026-10-01, the v18 feature-source drill passed locally on disposable PostgreSQL 17.11: fresh/current and CLEAN initialization, preserved representative v17 Task with a NULL predecessor, v17-to-v18 migration, predecessor and event constraint matrix, idempotency conflict/fingerprint lookup basis, one-winner direct-child concurrency, migration rollback, dump/restore, 19-table row counts/fingerprints, RLS and ordinary-role ACL checks. The helper removed its labelled temporary containers and archive. This is not a Development/Test migration, a real-backup restore, deployment, Client Production change or Commercial change.

## Schema provenance in v17 backups

The historical Slice 2 implementation added initialization metadata; it was rolled back after the [2026-09-10 runtime failure and rollback](INSTANCE-REGISTRY.md#developmenttest-slice-2-runtime-failure-and-rollback). At that historical recovery stage Development/Test remained v16 with no committed v17 row according to Product Owner verification; the later successful v17 promotion and current v18 close-out are separate records. The following applies only to separately verified v17 backups, not the historical pre-v17 recovery checkpoint. Preserve the complete database, including `schema_initialization` TABLE/TABLE DATA, its protection function and enabled triggers, constraints, RLS/grants/default privileges, ledger and code sequences. Restore to a fresh isolated target with a reviewed role/ownership plan. Startup is not a read-only restore check.

Verify origin and effective coverage after restore. A legacy v17 database has its original 1–16 ledger rows/timestamps plus 17 and a `LEGACY` receipt. A clean-origin v17 database has only ledger row 17 and a `CLEAN_BASELINE` receipt with the pinned baseline ID/checksum/coverage 16. Do not backfill 1–16 or delete metadata to satisfy an old version check. Use the [effective schema rules](ARCHITECTURE.md#migration-and-packaging) and [rollback restrictions](RELEASE-ROLLBACK.md#slice-2-initialization-and-v17-rollback).

A populated clean-origin database remains populated after recovery. Initialization zero counts are not restore/restart requirements after onboarding. The baseline checksum verifies the reviewed schema artifact; it is not the backup archive's SHA-256 and does not attest archive custody. Archive readability, archive checksum, successful isolated restore and separate Object Storage recovery remain distinct checks. The earlier pre-Slice-1 Development/Test checkpoint (`20260909-155703`) below remains **VERIFIED READABLE / NOT RESTORE-TESTED**; none of its bytes, manifest or ACLs were changed by Slice 2.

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
3. Expected application tables have TABLE and TABLE DATA entries, including `public.schema_migrations`. Schema v16 has 17 expected public tables; v17 adds `public.schema_initialization`, for 18; v18 adds `public.task_operational_events`, for 19. Reverify the expected set and origin against the approved source for the actual backup. Count all TABLE DATA entries separately from application tables and rows. Check applicable sequences, indexes and constraints.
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

## Slice 2 synthetic v17 restore evidence — 2026-09-09

After the Slice 2 implementation passed its initializer tests and API typecheck/build, the then-current [disposable helper at `5da1919`](https://github.com/BogdanCruceru/barrels-hub/blob/5da1919fb19c75ddb5f6e6377bcb3e4e7b07e02d/scripts/disposable-restore-drill.cjs) completed a final **legacy-origin v17 synthetic drill** using PostgreSQL **17.11**. Source initialization used the real DatabaseService without AppModule/workers. A separate fresh target restored the custom-format archive successfully. All **18** public-table counts/fingerprints matched, including one LEGACY receipt and real ledger versions 1–17; constraints, RLS/grants/default privileges, sequences and checked relationships matched, with zero checked orphans.

The final temporary archive was **74,377 bytes**, SHA-256 `2e6bdaf68d18001845e269d3f49d72a3a7ab56b13d220acd6f123593f4eb7e1f`. Helper exit **0**; owned containers and the temporary archive were removed. No backup was retained. This is synthetic database-recovery evidence only, not a restore test of the retained real Development/Test archive, a clean-origin restored-runtime acceptance test, binary Storage recovery or Client Production evidence. No live database, real backup/manifest/ACL or hosted configuration was accessed or changed.

## Pre-v17 Development/Test recovery checkpoint

**Verified 2026-09-09 at 20:18:32 +03:00 (Europe/Bucharest).** This is a real Development/Test database checkpoint retained before v17 promotion. The older records above retain their historical scope and status.

| Check | Evidence |
|---|---|
| Directory | `C:\Backups\BarrelHub\Development-Test\Database\20260909-195222` |
| Archive | `barrels-hub-devtest-db-20260909-195222.dump` |
| Non-secret verification manifest | `backup-verification.txt` in the same protected directory, outside Git |
| Archive size | **528,913 bytes** |
| SHA-256 | `B1B89F5DF11780E9C6A941357E8E94651AC982F17AFCB271403F1DEB07EB79FF` |
| Status | **VERIFIED READABLE / RESTORE-TESTED** |

The Product Owner completed a full custom-format dump using PostgreSQL **17.11**, interactive `pg_dump -W` and `sslmode=require`, without credential persistence. Independent local verification confirmed PGDMP, pg_restore **17.11** catalog listing exit **0**, and all **17** expected application TABLE/TABLE DATA entries, including `public.schema_migrations`.

A fresh owned disposable PostgreSQL **17.6** target restored the full archive with exit **0** and no warnings/errors. Networking was disabled; no API, application worker or migration runner was started. The reviewed local role plan used NOLOGIN provider roles and `--no-owner`; archive grants were retained without object or ACL exclusions. The restored ledger contained exactly versions **1–16**, exactly **one v16 row**, **zero v17 rows** and no `schema_initialization` table. All **51** archived table-data counts and **four** sequence states matched the restored database; application data, structure, constraints and indexes were verified. This comparison used the local archive, not a live source query.

Disposable restore resources and temporary files were removed; only the archive and manifest were retained. Directory/archive/manifest ACLs grant Full Control only to the operator, SYSTEM and Administrators. The directory was protected before dumping; the archive then retained those three grants with inheritance disabled. Archive bytes and checksum remained unchanged, and older backups were not modified.

This is **PRE-V17 recovery evidence only**, not evidence of a v17 deployment, Slice 2 Development/Test acceptance or Commercial Clean deployment. No Client Production state was inspected or established. Object Storage backup/recovery remains separate and unchanged; this database archive does not cover object bytes. See the [registry checkpoint](INSTANCE-REGISTRY.md#developmenttest-pre-v17-recovery-evidence) and [rollback boundaries](RELEASE-ROLLBACK.md#slice-2-initialization-and-v17-rollback).

## Historical Development/Test recovery checkpoint — 2026-09-17

The following preferred-checkpoint statements record that historical date, not the later pre-v18 checkpoint above.

**VERIFIED DEVELOPMENT CHECKPOINT — DB RESTORE-TESTED / OBJECT STORAGE INTENTIONALLY EXCLUDED.** The preferred checkpoint at that date was `C:\Backups\BarrelHub\Development-Test\devtest-20260917-110700`. The Development/Test branch is `feature/task-deadline`; its verified application/recovery source baseline for this checkpoint is `a85c01f43653937e96d91dbc46bed63cbe2ae9fe`, schema v17. Deployed API `a85c01f43653937e96d91dbc46bed63cbe2ae9fe` and deployed Web `bc9b126a1c20cff522aff1a37d2918fe67fd17a7` are separate service records. Later docs-only commits may advance branch HEAD without changing this baseline or either deployed service SHA.

| Item | Checkpoint evidence |
|---|---|
| Source / Git | Tracked source archive PASS; Git bundle PASS |
| Database / migration | Database dump PASS; schema v17; migration ledger through v17; `schema_initialization` provenance metadata with immutability and PostgreSQL security controls verified PASS |
| Restore / application verification | Isolated database restore PASS; application-aware verification PASS |
| Integrity / security | Checksum coverage PASS; checksum sidecar PASS; ACL security PASS after removal of the unresolved root-only SID; secret scan PASS |
| Retention | Earlier Development/Test backups preserved as dated historical evidence |
| Encrypted off-site archive | `development-test-recovery-20260917-110700.7z`; 7zAES local test PASS, **Everything is Ok** |

Development/Test contains 17 attachment metadata rows and 17 observed Storage objects. Their binaries were intentionally excluded as disposable test data with Product Owner acceptance. This checkpoint restores the documented source and database scope, but does not restore those 17 attachment binaries and must not be described as full Object Storage recovery.

Google Drive encrypted-copy synchronization was confirmed by the Product Owner; off-site byte-level/hash identity was not independently reverified. This does not claim independent Drive SHA-256 verification, Drive restore testing, provider backup/PITR certification or binary Storage recovery.

## Historical three-instance recovery archive record — 2026-09-22

The following records were the accepted checkpoints at that date. They remain outside Git as protected historical recovery material, with their original distinct Storage scopes. The later Development/Test pre-v18 checkpoint above is database-only. Client Production and Commercial records below are not reverified or accessed by the 2026-10-03 close-out.

| Instance | Local checkpoint | Source/release identity | Database / schema | Object Storage scope | Encrypted archive | Local = Drive SHA-256 |
|---|---|---|---|---|---|---|
| Client Production | `C:\Backups\BarrelHub\Client-Production\barrels-hub-client-prod-20260922-082236` | `owners-release`, Web/API `b0e5f459d38f75876b7c064dbac04846d27c1d82` | PostgreSQL custom dump; v16; isolated restore PASS | 1 attachment row, 1 required object, 1 retained unreferenced placeholder; consistency PASS | `client-owners-recovery-20260922-082236.7z`; Product Owner-reported 7-Zip **Everything is Ok** | `3C32A151EE69C88E0398ABAAF8E14F932105D65BBE8CC11A870029131F24F014` |
| Report & Track Commercial | `C:\Backups\BarrelHub\Report-Track-Commercial\commercial-20260922-101405` | `commercial/simple-supabase`, Web `ba567824a6209d6a3791e93757717e3c44c7d514`, API `c2fbfdce8aa4caf95af0c0ec07dfcab098f9b627` | PostgreSQL custom dump; v16; isolated restore PASS | **Explicit NO-STORAGE scope:** attachments disabled, 0 attachment rows; provider-side objects not independently enumerable | `report-track-commercial-recovery-20260922-101405.7z`; Product Owner-reported 7-Zip **Everything is Ok** | `9D77ABE0502B7BE0DE3561ADF9C6533E37B74FC35C48F1AEF2E6AE1F996401FB` |
| Development/Test | `C:\Backups\BarrelHub\Development-Test\devtest-20260922-102535` | `feature/task-deadline`, Web `f1b5e01b7ae65628f23e2679a041120809e9b73b`, API `a85c01f43653937e96d91dbc46bed63cbe2ae9fe` | PostgreSQL custom dump; v17; isolated restore PASS | 17 attachment rows and 17 required objects; consistency PASS | `development-test-recovery-20260922-102535.7z`; Product Owner-reported 7-Zip **Everything is Ok** | `3681EA1567E958F0FBEAE88230EC43C27864D3E7778B62BE884C80E9D9DF84C4` |

The archive copies were found in `G:\My Drive\Barrels Hub\Barrels Hub Backups\Last recovery`; the hashes above were read and matched against the local encrypted archives during this documentation close-out. This is not an independent server-side Drive restore test. The local checkpoint directories, manifests and checksum files remain the source recovery evidence.

The directory `C:\Backups\BarrelHub\Development-Test\devtest-20260922-101405` is the wrong Railway target. It is preserved unchanged and excluded from the Development/Test checkpoint and all three current archives.
