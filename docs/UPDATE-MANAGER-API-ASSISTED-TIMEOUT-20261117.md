# Commercial API assisted timeout and retained uncertainty — 2026-11-17

**Later local source:** the [native automatic successor](UPDATE-MANAGER-NATIVE-AUTOMATION-20261117.md) retains this diagnosis and legacy timing correction but removes the assisted step from the new dashboard. Installing a ten-minute command is not a prerequisite for its automatic flow. The old operation remains UNKNOWN; a narrow append-only UNKNOWN_SUPERSEDED mechanism is now implemented/tested locally but requires a verified distinct native e24 generation and separate real-journal approval. No such recovery, push or Desktop installation has occurred. The no-effect closure discussed below is still unproven and must not be manufactured.

**LOCAL FIX IMPLEMENTED / TESTED; COMMERCIAL RETRY BLOCKED.** Installed Update Manager remains `a452f9a3c6c4acac207b64a1a1e1efbf91dc2b5c`. No publication, Desktop replacement, real-journal write, signal, service stop/restart, Remove, deployment or rollback was performed by this follow-up. The earlier [17:08 setup readiness](COMMERCIAL-API-USER-SETUP-20261117.md) is historical and no longer authorizes another attempt.

## Actual operation and independent read-only evidence

Operation `f63ec923-6ac8-4047-b802-e3a8341ab87b` belongs to exact Commercial API `e24a1e8c81245eeaf079917c59baa5cb4422b29b` → `70ec476ccbc87f20f92b3692dec3d8181b0bf664`. All times below are **Europe/Bucharest, 17 November 2026**.

| Evidence | Observed fact |
| --- | --- |
| Approval/attempt creation | 17:18:04.428 |
| Durable SIGNAL claim | 17:18:15.578 |
| Original start/command expiry | 17:20:04.428; matches the owner's displayed expiry |
| Approved overall deadline | 18:48:04.428; separate from the command deadline |
| Current API journal status | STOPPED; attempt RECONCILIATION_REQUIRED |
| Existing stages | One SIGNAL, outcome UNKNOWN; no REMOVE or DISPATCH |
| API reconciliation success events | None |
| Real journal integrity | Core v5/API v1, quick_check ok, zero foreign-key violations; three original VERIFIED_SUCCESS Web operations retained |

The real file was opened with SQLite `readOnly:true`, using SELECT and inspection PRAGMAs only. Its SHA-256 remained `62461dee053de31b6cf64e464053c816015f20da5caff8b159a8fdcc50ac729e` across diagnosis. No store constructor/migration or coordinator mutation was invoked against it. Safe operation/provider evidence is retained outside Git in the restricted installer evidence directory as `COMMERCIAL-API-ATTEMPT-f63ec923-READONLY.json`; it contains no token, cookie, connection string or command packet.

At **17:29:37**, independently authenticated Railway reads confirmed the same baseline deployment `7b8d1ebb-a997-4ddb-9983-0dc8c510c8e8`, original replica ID `577f833c-65c7-4f18-9019-3d8f7a451985` RUNNING, deployment SUCCESS and deploymentStopped=false. There was one active API generation at e24a1e8, no candidate deployment, unchanged Commercial Web, stable environment and matching saved configuration. canRollback/canRedeploy were true. Direct and proxied readiness passed.

The bounded, nontruncated log read returned two rows in the observation interval, both at 17:19:22 with exact Commercial deployment/replica tags. No correlated `release_operator_signal`, `release_drain`, startup or shutdown proof was found. The existing drain parser returned signalMarkers=0, status/processExit UNVERIFIED, pending/unresolved null and no observed contradiction/relaunch. These are **not** zero pending/unresolved or proof that SIGTERM did not occur. Replica identity and current readiness do not establish OS-process continuity; the baseline journal did not capture a PID/start-time for this assisted path. There is no independently verified post-app.close or exit-code evidence.

## Confirmed causes and remaining uncertainty

1. **Confirmed timing defect:** the old journal sets startBy to approval + 120 seconds, and the old native adapter computes command expiry as the minimum of now + 120 seconds, startBy and the overall deadline. Thus preflight/provider time consumes the operator's two-minute allowance; the real claim left about 109 seconds before the displayed 17:20:04 cutoff. Increasing only UI text would not fix this.
2. **Confirmed reason for the retained block:** SIGNAL was durably claimed before external execution and was never confirmed. The coordinator records UNKNOWN/STOPPED and prevents replay. After restart there is no confirmed dispatch receipt to postcheck, so reconciliation returns API_NO_CONFIRMED_DISPATCH_RECEIPT and read-only diagnosis. This is the necessary safety behavior, not permission to try again.
3. **Confirmed presentation defect:** the UI did not render returned structured reconciliation details, and its generic long-message summarizer could hide appended explanations. The operator saw the same stop text without learning that there was no deployment receipt to verify. The fix renders bounded, allowlisted diagnostic messages separately.

The timeout is consistent with the cutoff and retained state. **The exact original external effect remains unproven:** the available evidence cannot distinguish a command never executed, an expired/guard-rejected command, or an effect whose acknowledgement/log evidence was lost. The terminal failure category was not durably stored and the manager restart lost its in-memory result. No unsupported conclusion that SIGTERM was absent or the original process never stopped is made.

## Local ten-minute correction and all related limits

- The command now receives a fixed **600,000 ms from issue**, after provider identity inspection. Issued-at and expires-at are carried together; the UI validates their exact ten-minute interval, retains one packet/deadline and displays the actual countdown. It disables copying at expiry; no polling refresh can extend or replace the packet.
- The existing **two-minute start authorization** remains: the coordinator must start the one-use handoff before startBy, and the adapter checks this again before issue. It no longer truncates execution of a packet already issued. Existing old-operation claims cannot be replayed under the new code.
- A command is never silently shortened to fit an expiring session or recovery/window authorization. The controller checks the actual local-session deadline before prepare/confirm/install; the coordinator checks again before SIGNAL. At least **12 minutes** must remain for the assisted path. Immediately before issue, the native adapter requires the full ten minutes plus its 60-second drain allowance to fit both the session and overall deadline.
- The existing **15-minute local session**, **30-second review**, **90-minute maximum operation window**, recovery-receipt expiry, and postcheck limits are not extended automatically. Insufficient time blocks before approval where possible, with a clear reopen-manager message. A disconnect/session expiry after an irreversible stage still preserves uncertainty. The ten-minute command budget is not a promise that a slow full installation will finish before the local session expires; confirmed dispatch can subsequently be checked read-only under a fresh session.
- The existing packet retains exact project/environment/service/deployment/replica/SHA, configuration fingerprint, process executable/cwd/argv, age/start-tick checks, fsynced exclusive replay fence and expiry checks before its single SIGTERM. No new SSH/WSS, retry, process reset or automatic rollback is introduced. COMPLETE/0/0 plus actual EXITED, no relaunch, intentional retirement and one dispatch remain mandatory.
- Reconciliation now exposes safe marker/drain/process observations and distinguishes an unconfirmed signal from absent dispatch proof. It never turns missing evidence into PASS, never closes a stopped operation and never emits a second signal/Remove/dispatch. Web update selection and execution are preserved. No SQLite schema/version change is needed for this correction; issuedAt is in-memory protocol metadata, not a real-journal migration.

## Verification and security review

Two focused reproductions failed against the earlier behavior: approximately two-minute packet validity instead of ten, and missing visible signal-uncertainty explanation. Final distinct evidence totals **250 PASS**:

| Scope | Cases | Result |
| --- | --- | --- |
| Native pilot runtime/session/restart/reconciliation | 34 | PASS |
| Synthetic procfs command, including 09:59.999 execution and refusal at 10:00 | 14 | PASS |
| Real local headless Chrome flow with simulated provider/temporary SQLite | 12 | PASS |
| Coordinator, native TLS/dispatch boundary, Railway-log parser, update availability, dashboard and shared Web regressions | 190 across six suites | PASS |
| API/Update Manager TypeScript typecheck | final source including tests | PASS |
| Existing Nest build | affected source | PASS |

Only affected cases were repeated after changes. Intermediate browser assertions were corrected for their test-only polling deadline and existing UI capitalization; final affected cases passed. Filtered runs intentionally skip unselected tests and are not counted as additional PASS. Previously accepted application/PostgreSQL suites and checkpoint export were not repeated. Railway, procfs, signal and dispatch tests are simulations; none is real Railway lifecycle proof. The package-manager shim was unavailable in the default environment, so the installed local Vitest/TypeScript/Nest entrypoints were used directly, without installing dependencies or starting the application.

Review covers the actual diff, focused scope, no hosted write path in diagnosis, no credential/raw-provider-error exposure, no authority from UI/provider uncertainty, and no duplicate dispatch or expired-command reuse. The runtime source stays isolated on `codex/fix-api-assisted-10min-20261117`; the installed source, DPAPI vault and real journal remain unchanged.

## Administrative recovery proposal — not implemented or authorized

**There is currently no audited administrative close-and-retry mechanism for this STOPPED API attempt.** The existing journal intentionally preserves the unique candidate scope and stage claims; editing a status alone would neither provide evidence nor safely admit a new attempt.

Before proposing a no-effect closure, obtain authenticated evidence of the exact old OS process's continuity/start time before 17:18:04, its operation-specific replay-fence state and current readiness, correlated with complete available provider history and no downstream stage. Neither an absent deployment nor absent log markers suffice. Such an inspection must remain read-only; this follow-up does not ask the owner to run commands or navigate Railway. The available programmatic observations do not supply that process/fence evidence, so the blocker is retained.

If adequate proof is obtained, separately review/authorize a narrow audited closure: append an immutable, evidence-bound administrative disposition and explicit operator acceptance; retain the original attempt, UNKNOWN SIGNAL and all claims; and create a separately identified successor linked to the closed attempt, never reusing its packet/approval. The implementation must reject missing/contradictory evidence, any downstream claim, concurrent/repeated closure and duplicate successor dispatch, with temporary-SQLite tests and reader/rollback compatibility. It must not use DELETE, reset SQLite, repurpose VERIFIED_SUCCESS, silently rewrite a claim or automatically retry. This is a proposal, not a claim that a usable closure feature exists.

If the effect remains uncertain, do not close the attempt as no-effect. Keep STOPPED/RECONCILIATION_REQUIRED until a separately authorized recovery plan establishes safe process/data state. The timeout fix alone cannot authorize another operation.

## Remaining authorizations, estimate and rollback

1. Publish the exact reviewed new manager commit on an untracked dedicated branch and install it side by side through the existing protected Desktop procedure, **only after separate authorization**. Preserve the current journal and DPAPI files. Estimate: **10–15 minutes** after approval, barring source/installation drift.
2. Resolve the process/effect evidence gap above; elapsed time cannot be guaranteed while authenticated process/fence observation is unavailable. Only then separately authorize the reviewed administrative recovery mechanism and its exact real-journal action. Allow roughly **30–60 minutes** for implementation/tests/review of such a narrow mechanism if no new data/process issue is discovered; it is not included or bypassed here.
3. The owner personally starts a fresh Commercial operation only after recovery, fresh preflight and valid recovery acceptance. Reuse the existing v20 checkpoint and accepted release tests. Normal installation remains **10–20 minutes**, with up to ten minutes for its assisted step. No new backup is justified by this manager-only correction; later drift or receipt expiry must still block.

Local code rollback is a reviewed revert/return to a452, not a journal restore. A future Desktop rollback retains the **current** core-v5/API-v1 journal and DPAPI state; a452 still blocks this unresolved attempt and reintroduces its two-minute behavior. There is no hosted code/schema change to roll back from this work. Commercial API/Web remain e24a1e8/1b91a58; the API candidate, schema LEGACY v20, TLS verify-full/CA, Push, business data and all other instances were not modified. Existing accepted recovery limits, including FULL RESTORE unproven and no confirmed independent checkpoint copy, remain in force.
