# Commercial API: initial setup for a personal Update Manager operation

**Superseded after the first personal attempt:** [the current blocker and local ten-minute correction](UPDATE-MANAGER-API-ASSISTED-TIMEOUT-20261117.md) retain operation f63ec923-6ac8-4047-b802-e3a8341ab87b with UNKNOWN SIGNAL and no dispatch. The READY/zero-operation statements below describe the earlier 17:08 setup snapshot only. Do not start another update; the real journal remains unchanged by diagnosis and the new manager is not installed.

**2026-11-17 — READY FOR USER-INITIATED API UPDATE at the observed preflight. The API candidate has NOT been installed.** This record supersedes earlier configuration/activation/recovery-pending statements for this exact release; their dated evidence remains history. Readiness expires and must be collected again by the manager when the Product Owner starts the operation.

## Scope and authority

The Product Owner authorized the five Commercial API lifecycle settings, preservation and extension of the real local journal, local execution opt-in, and preflight. The Product Owner will personally initiate and confirm the update. Work was explicitly prohibited from SIGTERM, Remove and candidate installation. Commercial is unused, has no active users and may be unavailable temporarily; no separate notification or scheduled-window request is required for this setup. The existing bounded execution deadline and safety confirmations still apply.

| Item | Verified binding |
| --- | --- |
| Installed Update Manager | `a452f9a3c6c4acac207b64a1a1e1efbf91dc2b5c` |
| Commercial project | `e46cb947-e96d-4fbe-8812-cefb98b64425` |
| Environment | `05f0f479-ad4a-4594-a747-465f008784bb` |
| API service | `bd5c00ad-aaef-4c6f-b81b-9842d07dcd1d` |
| Active API deployment | `7b8d1ebb-a997-4ddb-9983-0dc8c510c8e8` |
| Active API replica | `577f833c-65c7-4f18-9019-3d8f7a451985` |
| API baseline | `e24a1e8c81245eeaf079917c59baa5cb4422b29b` |
| Eligible API candidate | `70ec476ccbc87f20f92b3692dec3d8181b0bf664` |
| Preserved Web deployment | `f72bc053-5d42-47b0-8aeb-bfb9dd6dc6dd` |
| Preserved Web SHA | `1b91a58c6ec763222b8a13518cacca103efb5445` |

## Five saved settings: no bootstrap deployment

One authorized Railway service-config save targeted only this API/environment. Its documented save-only behavior was verified with a fresh native provider read at **16:53:03 Europe/Bucharest**. Exactly these fields changed; staged changes were empty:

| Setting | Before | Saved for next deployment |
| --- | --- | --- |
| startCommand | `pnpm --filter @barrels/api start` | `node apps/api/dist/main.js` |
| healthcheckPath | null | `/api/v1/health/ready` |
| healthcheckTimeout | null | 300 seconds |
| drainingSeconds | null | 60 seconds |
| overlapSeconds | null | 0 seconds |

No additional configuration deployment was needed or performed. The active deployment/replica/SHA and its original effective pnpm manifest stayed unchanged. Application/generated variables, TLS/CA, startup LEGACY v20, Push configuration, restart policy, build settings and Web stayed unchanged. The existing native-pilot comparator explicitly admits these five saved differences while retaining the old manifest. Therefore no baseline-identifier or installed-source update was needed. The saved shutdown budget does **not** retroactively change the old process or prove its future exit.

## Local journal, launcher and credentials

With the old manager closed, a coherent, checksum-verified copy of the real SQLite journal was protected locally. The existing `apiOnly().enable('ENABLE_API_JOURNAL_V1')` mechanism extended the same journal transactionally. The core remains version 5, with API extension version 1 and four API tables. Integrity is `ok`, foreign-key violations are zero, and the complete original schema/row-history digest is unchanged. All three original Web operations remain present; API operation count is zero. Both the earlier 10a08d9 reader and installed a452 reader passed. No operation history was rewritten and no pending claim was created.

The existing Desktop shortcut now delegates through a restricted local VBS configuration wrapper to the **unchanged a452 graphical launcher**. Only its child-process environment receives `UPDATE_MANAGER_COMMERCIAL_API_LIVE=1` and the exact accepted recovery receipt path/SHA-256. No Windows-wide environment, credential scope or hosted secret was changed. Existing DPAPI credentials remain in place; normal authenticated viewer refresh is not replaced by copied tokens. The real source remains `C:\Dev\barrels-hub-update-manager-a452f9a`; this documentation commit is not another installed manager version.

The protected installer directory retains the previous shortcut and current pre-extension journal copy, activation report, configuration before/after and read-only preflight evidence. The API journal copy is a local-state safety measure, not another business-data checkpoint. Launching the configured manager creates no API release attempt. The reopened window displayed **Railway conectat**. Native control automation could read the page but could not operate the selector; no installation button was pressed.

## Recovery acceptance and limits

The Product Owner explicitly accepted the exact e24a1e8 → 70ec476 profile and confirmed no known incompatible legal/contractual duty. The existing restricted Commercial checkpoint `commercial-v20-20261117-102546Z-retry-67d35a24` is reused: PostgreSQL LEGACY v20, 40/40 checksums and empty Storage evidence remain the accepted checkpoint results. No export, restore, Storage copy or large test suite was repeated.

A separate, hashed acceptance addendum beside the archive pins the exact release, checkpoint, reviewed access/credential protection and seven accepted limits. Its collector validation passed. Its expiry is **17 November 2026, 23:59:59 Europe/Bucharest**; this bounds local evidence validity and does not schedule maintenance. After expiry, the manager must block until an appropriately reviewed receipt is configured; it must not extend acceptance automatically.

**FULL RESTORE PASS is not demonstrated.** Vault, ownership/roles, restored authentication and Storage restoration remain uncertified. Post-snapshot writes are not covered. There is no confirmed independent copy or confirmed disk encryption; loss/compromise of the single restricted local copy remains accepted risk. No 7z or Google Drive requirement was introduced. Known external obligations, failed confidentiality/access controls, mismatched files or uncertain operations are not waived. Code rollback cannot reverse PostgreSQL writes or Push deliveries.

## Actual read-only preflight result

At **17:08:15 Europe/Bucharest**, the installed runtime and existing coordinator returned `LIVE / REVIEW_REQUIRED / API_EXPLICIT_CONFIRMATION_REQUIRED` with no stops. Source, compatibility, identity, configuration, rollback, recovery, schema, workers and operator checks all passed. SSH remains `UNKNOWN` and is unused by the explicitly selected assisted-Console path; no SSH check was relaxed or made PASS.

The preflight includes direct/proxied readiness, verified-TLS/read-only LEGACY v20 inspection, no uncertain/outbox business work or open/prepared transactions, empty Storage, exact source/configuration/rollback and unchanged Web. It creates only an in-memory review, not an approval/attempt. The real journal hash was unchanged across preflight, with zero API operations. **Confirm and execute were never called; SIGNAL=0, REMOVE=0, DISPATCH=0.** Ordinary application authentication, actual graceful shutdown and new-worker checks remain execution/postdeployment gates, not preflight PASS claims.

Existing application and manager test/build/review evidence was reused because no runtime source changed. No application test suite was rerun. Documentation validation covers only the new local record and directly affected current-state references.

## Personal operation from the UI

1. Open **Update Manager Browser** from Desktop. If the local session expired, reopen the shortcut normally; current DPAPI credentials/journal are retained.
2. Select **Report & Track Commercial** → **Corecție API BEGIN și loguri sigure**.
3. Before confirming, have the authenticated Railway Console ready for this Commercial project/environment/API. Press **Verifică și instalează**, review the exact e24a1e8 → 70ec476 target and recovery limits, and personally confirm. The existing generic text mentions a maintenance window/users; for this explicitly unused instance, notification is not applicable and the personal start permits downtime now, within the existing technical deadline. No fictitious notification or separate scheduling approval is inferred.
4. When the manager requests its single assisted Console step, copy the complete operation-bound command and run it **once** in that exact API Console. Do not repeat it after a disconnect, delay or unknown result.
5. The manager, not Work, then requires correlated drain `COMPLETE`, pending=0, unresolved=0, actual old replica `EXITED`, no relaunch, verified intentional retirement and a single candidate dispatch. It checks actual candidate manifest, readiness, ordinary authentication, schema/workers and unchanged Web before durable `VERIFIED_SUCCESS`.

This is still the first real Commercial lifecycle operation: simulation evidence and today's preflight do not establish successful retirement/deployment. Any drift, stale evidence/session, uncertain SQL/Push work, incomplete drain, old relaunch, unknown Remove/dispatch or failed postcheck means STOP and preserved reconciliation state. Do not repeat installation, signal, Remove or dispatch. There is no automatic restart/retry/rollback.

## Reversal and boundaries

Before any API operation, disable the local opt-in by closing only the manager and restoring the protected a452 shortcut/launching the unchanged standard a452 launcher, retaining the **current** SQLite/DPAPI state. Do not restore the old journal after extension or subsequent claims; both reader compatibility and history preservation were verified. Saved Railway settings can be reverted to the recorded before-values only under separate exact authorization; no such rollback was performed.

The baseline artifact was recoverable at the actual preflight. Any later API rollback requires fresh identity/configuration/data-impact evidence and separate approval, reusing the controlled no-overlap sequence; it cannot be automatic. No PostgreSQL schema migration or data rollback is part of this patch. Development/Test, Client Production, Commercial Web, business data and hosted secrets were not modified by setup. No source push, service restart, signal, Remove or deployment occurred.
