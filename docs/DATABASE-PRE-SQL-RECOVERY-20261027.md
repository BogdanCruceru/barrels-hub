# PostgreSQL pre-SQL connection recovery — local implementation, 2026-10-27

## Commercial BEGIN phase correction — local, 2026-11-16

The validated reference `56494d3` is narrowly integrated onto Commercial baseline `e24a1e8`, preserving TLS/CA verification, read-only LEGACY v20 startup and Push after-listen ordering. Unconfirmed BEGIN before callback execution discards the empty transaction connection and propagates the error without ROLLBACK or a false unknown-rollback marker. Real statement/COMMIT/ROLLBACK uncertainty after business work remains fenced; no SQL/callback/COMMIT retry or automatic gate reset is added. Diagnostics use fixed categories/phases and safe error codes, never raw payloads. See [runtime scope, 257 current local tests, reference-evidence reuse and rollback](COMMERCIAL-BEGIN-SAFE-LOGS-20261116.md). This section supersedes only the generic post-submission statement below for the pre-callback BEGIN boundary; the October evidence remains historical. No hosted installation is asserted.

## Scope and safety boundary

Implementation initially local; now deployed API-only in Development/Test at 18818b663c69b187ca6bb013e3864070c2f9423a, deployment a98b263b-e808-4cfc-9494-cfa118e37630. See [verified release](EAUTHPROTOCOL-DEVTEST-API-RELEASE-20261027.md). The implementation/testing scope below is historical evidence; hosted validation and its limits are recorded separately. No hosted calls, schema changes, credentials, environment configuration, Web/PWA or worker implementation changes. Existing unknown-outcome protections and ReleaseState are unchanged.

The original failure source in Supavisor/SCRAM remains unconfirmed. The addressed application defect is treating a failed pool checkout as an uncertain application SQL statement. Pool.connect now completes before client.query is called, for individual statements and transaction acquisition.

## Recovery policy

- Normal PostgreSQL pool checkout timeout: 2,000 ms per acquisition, including waiting for a free connection. Bootstrap/operator timeout remains 10,000 ms.
- At most three acquisition attempts, separated by 100 ms and 250 ms. The checkout budget is approximately 6.35 seconds at most, excluding SQL execution and event-loop scheduling delays. No new SQL execution timeout is introduced.
- Only explicit transient acquisition codes qualify: 08001, 08006, 08P01, 57P01/2/3, ECONNRESET, ECONNREFUSED, EPIPE, ETIMEDOUT, EAI_AGAIN. Other errors, including invalid authentication, server rejection 08004, unknown classification and 08007, are returned without retry.
- A native pool timeout with no qualifying code is returned without retry. A future request can acquire a connection again.
- No retry after controlled drain starts, including during backoff. Already accepted continuations keep the existing ReleaseState admission semantics.
- No instruction or transaction callback is replayed. Connection errors after business SQL invocation retain the previous conservative unknown-outcome classification; the local BEGIN correction above excludes only unconfirmed BEGIN before callback execution. COMMIT/ROLLBACK protections remain intact.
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
