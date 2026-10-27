# PostgreSQL pre-SQL connection recovery — local implementation, 2026-10-27

## Scope and safety boundary

Local only; not deployed. No hosted calls, schema changes, credentials, environment configuration, Web/PWA or worker implementation changes. Existing unknown-outcome protections and ReleaseState are unchanged.

The original failure source in Supavisor/SCRAM remains unconfirmed. The addressed application defect is treating a failed pool checkout as an uncertain application SQL statement. Pool.connect now completes before client.query is called, for individual statements and transaction acquisition.

## Recovery policy

- Normal PostgreSQL pool checkout timeout: 2,000 ms per acquisition, including waiting for a free connection. Bootstrap/operator timeout remains 10,000 ms.
- At most three acquisition attempts, separated by 100 ms and 250 ms. The checkout budget is approximately 6.35 seconds at most, excluding SQL execution and event-loop scheduling delays. No new SQL execution timeout is introduced.
- Only explicit transient acquisition codes qualify: 08001, 08006, 08P01, 57P01/2/3, ECONNRESET, ECONNREFUSED, EPIPE, ETIMEDOUT, EAI_AGAIN. Other errors, including invalid authentication, server rejection 08004, unknown classification and 08007, are returned without retry.
- A native pool timeout with no qualifying code is returned without retry. A future request can acquire a connection again.
- No retry after controlled drain starts, including during backoff. Already accepted continuations keep the existing ReleaseState admission semantics.
- No instruction or transaction callback is replayed. Connection errors after query invocation retain the previous conservative unknown-outcome classification. COMMIT/ROLLBACK protections remain intact.
- Failed checked-out clients are discarded exactly once; normal successful clients return to the pool. Client and idle-pool asynchronous error events have handlers. Logs contain fixed categories/stages and attempt counts, never raw errors, SQL, values or connection URLs.
- Readiness checks the database and schema again after a pre-SQL outage. An existing unresolved/draining release remains closed. No reset or automatic restart is introduced.
- Existing Push uncertainty is preserved: a successful external send followed by a failed receipt write must not be converted into another send. Attachment protections are unchanged.

## Verification and remaining gate

Final local result: 204 tests PASS, 7 PostgreSQL tests SKIPPED (8 suites passed, 2 skipped). API TypeScript no-emit check and Nest build PASS. The system pnpm launcher was incomplete; the already installed TypeScript, Nest and Vitest entry points were run directly, without installing dependencies.

Source branch: work/database-pre-sql-recovery, parent e5c6a784235a4c4e87155435dfa793bd688af629.

Focused regressions cover pre-SQL failure/recovery, exact SQL count, bounded retries/backoff, authentication failure, readiness recovery, drain during retry, post-submission failure, COMMIT uncertainty, failed ROLLBACK, connection disposal, existing transaction concurrency, Push uncertainty and attachment shutdown.

Real PostgreSQL tests are provided in database-connection-recovery.postgres.spec.ts, guarded by the existing local-only harness (allowRemote:false). They verify a real insert is not duplicated and a truly committed write stays protected after an injected lost acknowledgement. Existing release-safety PostgreSQL tests also cover the built process signal/drain path.

Real PostgreSQL integration and the real PostgreSQL process SIGTERM test are NOT RUN in this environment: no allowed local test database was configured, and the installed PostgreSQL 17 distribution lacks share/postgres.bki, preventing creation of an isolated cluster. Do not replace this gate with hosted database testing. Mocked drain tests are not proof of the actual process signal test.

Before release: complete the disposable local PostgreSQL tests, then obtain separate exact-target deployment authorization. No UX/Inbox suite rerun is required by this change.

## Risk and rollback

Risk: medium, shared DB access. A 2-second checkout limit may expose saturation sooner; it does not cancel or replay a submitted SQL statement. Monitor checkout availability and readiness in a separately authorized DevTest release.

Rollback: revert the local remediation commit or use the previously verified API binary after separate release authorization. No database rollback/migration is involved. The previous code can again latch on acquisition errors. Reverting code never reconciles uncertain writes or external deliveries; retain their IDs and investigate explicitly.

Pre-existing dirty documentation is excluded from this commit. This document records local behavior only and does not update ChatGPT Project Sources or certify any hosted SHA.
