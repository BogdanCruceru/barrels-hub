# PostgreSQL pre-SQL connection recovery — local implementation, 2026-10-27

## BEGIN phase correction — local only, 2026-11-15

Source: `codex/fix-begin-phase-safe-logs`, isolated from immutable base `b11f5ff60486771beafc87734e4f55bef94d020d`. The original working tree and its pre-existing changes were preserved. This section supersedes the older generic post-submission statement below only for an unconfirmed `BEGIN` before the callback starts. The October release evidence remains historical. This work makes no claim about current hosted versions and changes no hosted instance.

### Confirmed defect and narrow correction

Previously, `transactionUntracked()` caught a failed `BEGIN` together with callback/COMMIT failures and always attempted `ROLLBACK`. If that rollback also failed on the broken connection, it called `markUnresolved("database_rollback_unknown")` although the business callback had never run. ReleaseState then entered permanent process-local DRAINING, potentially followed by `attachment_cycle_failed_during_drain`. Two distinct unresolved categories do not prove two uncertain transactions.

The transaction now tracks `begin`, `callback` and `commit` explicitly. An unconfirmed `BEGIN` propagates the original error and discards the checked-out client exactly once, without invoking the callback or sending `ROLLBACK`. This also covers a real empty transaction whose BEGIN acknowledgement is lost: the connection is destroyed rather than reused; no business SQL has run. A subsequent independent request may acquire another connection through the existing mechanism.

| Failure boundary | Behavior |
|---|---|
| BEGIN before callback, including lost acknowledgement | Discard client; original error; no callback, rollback, replay or new unresolved category |
| Callback error, confirmed ROLLBACK | Original error; discard client; no new unresolved category |
| COMMIT error/lost acknowledgement | Preserve `database_commit_unknown`, DRAINING and existing one ROLLBACK attempt |
| Unconfirmed ROLLBACK after callback started | Preserve `database_rollback_unknown` and DRAINING |
| Uncertain individual SQL statement | Existing `database_statement_outcome_unknown` classification remains unchanged |

There is no new retry of BEGIN, SQL, callback, COMMIT or ROLLBACK, no automatic ReleaseState reset/restart, and no reopening of an independently unresolved release. Existing checkout-only retry limits and worker processing/backoff logic are unchanged. The original November 14–15 infrastructure/connection trigger remains unconfirmed; demonstrating this defect does not prove that it triggered that incident.

### Safe diagnostics

- `release_unresolved`: fixed allowlisted `category`, `first`, process `phase` at marking, and distinct category count `unresolved`. A category is logged only on its first occurrence. Use `first: true` to identify the initiating marker; a synchronous stop failure can emit a secondary log before the initiating log is written. Unknown category text is replaced with `unclassified` in logs; internal gate/deduplication behavior is unchanged.
- `database_operation_failed`: `phase` is `statement`, `begin`, `callback`, `commit` or `rollback`; `code` is an uppercase five-character SQLSTATE in a recognized PostgreSQL class, an allowlisted transport code, or `unclassified`. The helper is diagnostic only and cannot change uncertainty classification.
- `attachment_processing_cycle_failed`: `phase` separates `recover_stale` from `process_next`, using the same safe code helper. No processing/retry policy changes.

These new diagnostics contain no SQL, parameters, raw error message/name/stack, payload, user identity or connection credentials. Database/ReleaseState diagnostic failure cannot replace the transaction error or prevent gate closure. Expected database constraint failures can also produce safe coded logs; a log alone is not an unresolved outcome.

### Local verification and limits

The new failed-BEGIN regression was first run against the unmodified base DatabaseService: all three selected variants failed as expected because the old code sent `ROLLBACK` after `BEGIN` failed. Candidate validation uses synthetic data only: fresh PostgreSQL 17.11, tmpfs-only data, internal Docker network, no published ports or persistent volume, and the existing `allowRemote: false` harness with `bh103.disposable_cluster=on`. The runner connects only to loopback in that container's namespace. No real database URL, credentials or environment file is used.

The cached Linux image supplies unchanged dependency versions (Node 22.23.3, pg 8.23.0, Vitest 4.1.10). Current source is mounted read-only and API/contracts are freshly compiled inside the disposable runner; the cached application's old compiled code is not the artifact under test.

Real PostgreSQL: **13/13 PASS, zero skipped**, in `database-connection-recovery.postgres.spec.ts` and `release-safety.postgres.spec.ts`. Coverage includes actual connection termination before BEGIN; real BEGIN followed by an injected lost acknowledgement before the callback; callback write with confirmed rollback; real rollback with lost acknowledgement; autocommitted SQL and COMMIT with lost acknowledgement; exact SQL/callback counts; acquisition recovery; readiness; default verify on v20; actual built-process SIGTERM/drain and tagged-connection closure. Lost-acknowledgement faults are injected at explicit boundaries after real PostgreSQL execution, not a reproduction of a provider outage.

Final focused regressions: **302/302 PASS across 11 files, zero skipped**. They cover database recovery/transactions/service, processing and cleanup workers, attachment processing service, Push delivery, ReleaseState/maintenance, readiness and authentication dependency handling. API TypeScript no-emit check, Nest production build and contracts build **PASS**. Together with real PostgreSQL, this is **315 distinct passing tests**; the expected failing baseline control and diagnostic reruns are not added to that count.

The attachment service fixture explicitly initializes its new temporary PGlite database and deletes synthetic Task/cycle rows in one transaction for the existing deferred cyclic v19 constraints. This fixes test setup/cleanup only, without weakening constraints or changing processing behavior. Initial fixture failures and the expected failing baseline control were preserved separately from the final passing results. No required test remains unexecuted. These results establish local behavior, not hosted Development/Test acceptance or reproduction of the original provider fault.

### Compatibility, risk, rollback and remaining gate

Schema v20 is unchanged: no migration, schema/ledger change, API contract, authentication, permission, Web or configuration change. Runtime edits are limited to DatabaseService, ReleaseState and AttachmentProcessingWorker. Risk is limited but material because the shared transaction boundary changes; all uncertainty fences after business work begins remain conservative. This correction addresses false BEGIN classification, not PostgreSQL/provider availability or other genuine uncertain operations.

Local rollback is a reviewed `git revert` of this focused commit on its isolated branch, returning the changed files to base `b11f5ff60486771beafc87734e4f55bef94d020d` without rewriting history. It needs no database action and reintroduces the old false-drain risk. It never reconciles a real uncertain operation. Any future hosted rollback must use separately approved v20-compatible code and retain uncertain-operation evidence.

No hosted Development/Test validation, Client Production/Commercial change, push, merge, deployment or Railway restart is authorized or performed in this local task. Hosted validation and promotion require separate exact-target approval. No monitoring service or configuration is implemented: `/health` is liveness/configuration evidence, while availability requires fresh `/health/ready`; neither by itself proves authenticated-session success. Project Sources refresh remains pending separate publication authorization.

## Scope and safety boundary

Implementation initially local; now deployed API-only in Development/Test at 18818b663c69b187ca6bb013e3864070c2f9423a, deployment a98b263b-e808-4cfc-9494-cfa118e37630. See [verified release](EAUTHPROTOCOL-DEVTEST-API-RELEASE-20261027.md). The implementation/testing scope below is historical evidence; hosted validation and its limits are recorded separately. No hosted calls, schema changes, credentials, environment configuration, Web/PWA or worker implementation changes. Existing unknown-outcome protections and ReleaseState are unchanged.

The original failure source in Supavisor/SCRAM remains unconfirmed. The addressed application defect is treating a failed pool checkout as an uncertain application SQL statement. Pool.connect now completes before client.query is called, for individual statements and transaction acquisition.

## Recovery policy

- Normal PostgreSQL pool checkout timeout: 2,000 ms per acquisition, including waiting for a free connection. Bootstrap/operator timeout remains 10,000 ms.
- At most three acquisition attempts, separated by 100 ms and 250 ms. The checkout budget is approximately 6.35 seconds at most, excluding SQL execution and event-loop scheduling delays. No new SQL execution timeout is introduced.
- Only explicit transient acquisition codes qualify: 08001, 08006, 08P01, 57P01/2/3, ECONNRESET, ECONNREFUSED, EPIPE, ETIMEDOUT, EAI_AGAIN. Other errors, including invalid authentication, server rejection 08004, unknown classification and 08007, are returned without retry.
- A native pool timeout with no qualifying code is returned without retry. A future request can acquire a connection again.
- No retry after controlled drain starts, including during backoff. Already accepted continuations keep the existing ReleaseState admission semantics.
- No instruction or transaction callback is replayed. Connection errors after business SQL invocation retain the previous conservative unknown-outcome classification. The local 2026-11-15 correction above excludes only unconfirmed BEGIN before callback execution. COMMIT/ROLLBACK protections remain intact.
- Failed checked-out clients are discarded exactly once; normal successful clients return to the pool. Client and idle-pool asynchronous error events have handlers. Logs contain fixed categories/stages and attempt counts, never raw errors, SQL, values or connection URLs.
- Readiness checks the database and schema again after a pre-SQL outage. An existing unresolved/draining release remains closed. No reset or automatic restart is introduced.
- Existing Push uncertainty is preserved: a successful external send followed by a failed receipt write must not be converted into another send. Attachment protections are unchanged.

## Verification and remaining gate

Initial implementation result: 204 tests PASS, 7 PostgreSQL tests SKIPPED (8 suites passed, 2 skipped). API TypeScript no-emit check and Nest build PASS. The system pnpm launcher was incomplete; the already installed TypeScript, Nest and Vitest entry points were run directly, without installing dependencies.

Source branch: work/database-pre-sql-recovery, parent e5c6a784235a4c4e87155435dfa793bd688af629.

Focused regressions cover pre-SQL failure/recovery, exact SQL count, bounded retries/backoff, authentication failure, readiness recovery, drain during retry, post-submission failure, COMMIT uncertainty, failed ROLLBACK, connection disposal, existing transaction concurrency, Push uncertainty and attachment shutdown.

Real PostgreSQL tests are provided in database-connection-recovery.postgres.spec.ts, guarded by the existing local-only harness (allowRemote:false). They verify a real insert is not duplicated and a truly committed write stays protected after an injected lost acknowledgement. Existing release-safety PostgreSQL tests also cover the built process signal/drain path.

### Real PostgreSQL completion — 2026-10-27

The initial Windows blocker was confirmed: the PostgreSQL 17 installation has no share/postgres.bki (bootstrap catalog input), and no healthy local listener/service was found. The origin of the missing installation files is unknown; the installation was not modified. Docker was healthy and already cached PostgreSQL 17.11, so no download or installation was necessary.

Environment: new disposable PostgreSQL 17.11 (Debian) container, tmpfs data, internal Docker network with no external gateway, no persistent volume, and bh103.disposable_cluster=on. The test runner shared that container's network namespace and connected only to 127.0.0.1:5432. It reused the cached API image eec13557b18b2f0b055099a633d81e29453c4cf9 for Linux dependencies (Node 22.23.3, pg 8.23.0, Vitest 4.1.10); current API source/test/dist and contracts/dist were mounted read-only. The old image application source was therefore not the code under test. No hosted database connection was used.

The internal network prevented Windows loopback port publication. Attaching to the default bridge was rejected by automatic approval review and was not executed. Running the test runner inside the existing isolated namespace preserved the isolation. The first disposable container also lacked the harness marker; a second newly created container supplied the required marker without weakening the harness.

Results: all seven previously pending PostgreSQL tests PASS. A focused rerun additionally verified actual POSIX SIGTERM delivery to the built API process, exit code 0, COMPLETE drain and zero remaining tagged database sessions. The test now uses real SIGTERM on POSIX; Windows retains its existing IPC fallback. A further real TCP-refusal regression PASS verifies three checkout failures, readiness false without latching ReleaseState, recovery against real PostgreSQL, a single insert, and no reopening of a deliberately unresolved release. Total: eight distinct real PostgreSQL cases passed; the signal case was rerun after improving the test. Prior 204 tests were reused, not rerun. TypeScript no-emit check PASS after the test-only changes; application production code is unchanged from f410af7e2bf0e4c77ab3280687c626223bd2e3eb.

The protocol and lost-COMMIT-acknowledgement faults are injected at explicit boundaries while real PostgreSQL executes the operations; they do not reproduce the original Supavisor SCRAM incident. The additional ECONNREFUSED and POSIX SIGTERM are actual OS/network behavior.

The harness removed its generated databases; only postgres and barrels_test remained before teardown. Only the two containers and internal network created during this task are removed, with exact identity verification, without touching pre-existing containers or volumes. No application deployment is authorized by these results; separate exact-target release approval is still required.

## Risk and rollback

Risk: medium, shared DB access. A 2-second checkout limit may expose saturation sooner; it does not cancel or replay a submitted SQL statement. Monitor checkout availability and readiness in a separately authorized DevTest release.

Rollback: revert the local remediation commit or use the previously verified API binary after separate release authorization. No database rollback/migration is involved. The previous code can again latch on acquisition errors. Reverting code never reconciles uncertain writes or external deliveries; retain their IDs and investigate explicitly.

Pre-existing dirty documentation is excluded from this commit. This document records local behavior only and does not update ChatGPT Project Sources or certify any hosted SHA.
