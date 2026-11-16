# Commercial BEGIN and safe diagnostics — local candidate, 2026-11-16

**IMPLEMENTED / TESTED LOCALLY. Not installed or approved for hosted execution.**

- Baseline: `e24a1e8c81245eeaf079917c59baa5cb4422b29b`.
- Reference patch: `56494d3889360f4795ccc93d04aaf73e93e412e5`.
- Isolated integration branch: `codex/commercial-begin-safe-logs-20261116`.
- This is a temporary integration of the shared patch, not a permanent customer-specific fork. Its new commit must be selected and authorized explicitly; do not substitute the complete reference tree for this candidate.

## Defect and narrow runtime change

Previously, failed `BEGIN` reached the same catch as callback/COMMIT failure. The code then attempted `ROLLBACK` on the failed connection and could falsely mark `database_rollback_unknown`, closing the process-local ReleaseState gate despite no business callback having run.

The transaction boundary now separates `begin`, `callback` and `commit`. Unconfirmed BEGIN discards the client exactly once, propagates the original error and executes neither callback nor ROLLBACK. This includes an empty transaction actually begun in PostgreSQL with its acknowledgement lost. No BEGIN, statement, callback, COMMIT or ROLLBACK is replayed. Existing bounded connection-acquisition recovery is unchanged. An independently unresolved release is never reopened.

After callback execution begins, existing conservative COMMIT/ROLLBACK and standalone-statement uncertainty protections remain active. Safe logs identify the database phase/error code, first unresolved category and attachment `recover_stale` versus `process_next`. Diagnostic values are allowlisted; no raw error messages, SQL, parameters, personal data, credentials or connection URLs are logged. Logging does not decide transaction outcome.

Runtime changes are limited to:

- `apps/api/src/database/database.service.ts`
- `apps/api/src/release/release-state.ts`
- `apps/api/src/attachments/attachment-processing.worker.ts`

All added/removed runtime lines match the reference patch. The complete reference tree is deliberately not promoted: it lacks baseline Commercial TLS/startup/Push behavior.

## Commercial protections retained

The baseline TLS helper, CA/hostname verification, rejection of TLS URL conflicts and unsafe process configuration are unchanged. `COMMERCIAL_STARTUP_MODE=verify-legacy-v20` still validates LEGACY v20 and its structural contract inside `BEGIN READ ONLY`/`ROLLBACK`, without migration, seeding or attachment initialization. `API_SCHEMA_POLICY` still defaults to verify.

Push retains its existing configuration and `deferInitialScan`/`startAfterListen` sequence. Commercial's initial scan starts only after listen; other modes retain their existing immediate scan. Worker scheduling, backoff, shutdown and uncertain-delivery behavior are unchanged. The patch introduces no cross-process exclusion, automatic restart, ReleaseState reset or deployment executor.

Web, branding, contracts, dependencies/lockfile, authentication/permissions, schema/migration artifacts, operator tools and Update Manager are unchanged. Application schema remains LEGACY v20; v20 is not a PostgreSQL engine major version.

## Local verification

The accepted 315-test evidence for the reference correction and its Development/Test/Client validation is reused, not declared to certify this different integration or added to the count below. Focused verification was necessary because this candidate combines the correction with the Commercial baseline. No full-repository suite was run.

| Check on this combination | Result |
| --- | --- |
| Focused regressions, 9 files | 240/240 PASS, zero skipped |
| Connection recovery on real disposable PostgreSQL | 8/8 PASS |
| Release safety/readiness and built-process shutdown on real PostgreSQL | 5/5 PASS |
| Commercial TLS/v20 suite | 4/4 PASS: one real TLS/PostgreSQL integration case and three startup guards |
| Total current candidate tests | 257/257 PASS, zero skipped |
| Contracts build, API TypeScript no-emit and Nest production build | PASS |
| Baseline negative control | Three selected failed-BEGIN variants fail as expected on unmodified e24a1e8; 18 other tests excluded by the name filter |

The TLS integration case additionally exercises five transaction scenarios after real verified-TLS Commercial startup: failure before BEGIN execution, real BEGIN with lost acknowledgement, callback write plus confirmed rollback, real COMMIT with lost acknowledgement, and real ROLLBACK with lost acknowledgement. It checks exact SQL/callback counts, single client disposal, persisted synthetic row counts, readiness and COMPLETE/INCOMPLETE gates. These five scenarios are assertions within one test, not five extra tests.

TLS tests accept the trusted CA/matching hostname and reject unrelated CA, wrong hostname, unsupported TLS and unsafe configuration. Startup tests retain the ledger/administrator, permit only SELECT/BEGIN READ ONLY/ROLLBACK during startup, keep Push idle until after listen and prevent worker bootstrap after schema verification failure. Push regressions retain the uncertain-send/receipt protections.

Environment: task-owned PostgreSQL 17.11, tmpfs data, internal Docker network, no published ports/volume, `bh103.disposable_cluster=on` and existing `PostgresTestHarness` with `allowRemote:false`. Node 22.23.3/pg 8.23.0/Vitest 4.1.10 use cached image dependencies; current source is mounted read-only and compiled inside the disposable runner. Ambient connection/credential variables are removed. OpenSSL is reused offline from the cached PostgreSQL image; no dependency installation or download. No real data, DB URL, external Push or Storage is used. Lost-acknowledgement faults are injected after actual execution; they are not a reproduction of Railway/Supabase failure.

The PGlite attachment-service fixture explicitly opts into schema apply in its temporary directory; the baseline's existing atomic Task/cycle cleanup is retained. This is test setup, not a production startup/configuration change.

## Limits, rollback and later release gates

This local result is not Commercial deployment readiness, hosted CI evidence, full recovery certification or root-cause proof for an infrastructure outage. Real PostgreSQL/transport failures and genuinely uncertain operations can still close readiness intentionally. Existing Push-cycle errors observed in earlier read-only analysis have not been attributed to BEGIN by this work.

Before any hosted action, separately approve the exact new commit and Commercial target. Reconfirm actual API/Web versions, configuration/TLS, LEGACY v20, deployment triggers/queue and old-image availability. Establish a Commercial-specific verified checkpoint and accepted recovery limits; neither Client nor iPhone Web exceptions transfer. Full Vault/ownership/authentication/Storage recovery is not certified here. Update Manager API eligibility is not implemented by this patch.

The proposed controlled Railway procedure still requires the actual Commercial process identity (do not copy Client PID/start-command assumptions), accepted-operation drain COMPLETE/pending=0/unresolved=0, app.close completion and actual process exit, followed by intentional old-deployment removal and one separately authorized API dispatch. Missing exit evidence, respawn, uncertain operation or dispatch means STOP, not retry or automatic rollback. No hosted process was signalled or inspected in this local implementation.

Local rollback preserves the isolated commit and baseline: leave this candidate unselected, or create a reviewed revert if needed; do not reset/discard other work. A future API rollback may use the retained e24a1e8 image on unchanged v20 only after artifact/config compatibility is reverified and recovery is separately authorized. Code rollback does not reverse writes or Push/Storage effects. No reverse migration is needed for this patch.

Repository documentation was updated locally. Project Sources were not synchronized. No push, merge, deployment, hosted restart/configuration/SQL, real backup/restore or Update Manager journal access occurred.
