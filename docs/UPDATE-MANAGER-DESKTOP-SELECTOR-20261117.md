# Update Manager Desktop delivery and available-update selector — 2026-11-17

**Later authorized setup:** installed `a452f9a3c6c4acac207b64a1a1e1efbf91dc2b5c` is now configured for a personally initiated Commercial API operation. See the [configuration, journal-preservation and real read-only preflight record](COMMERCIAL-API-USER-SETUP-20261117.md). The disabled/unapproved statements below describe the earlier Desktop-delivery boundary; they are not the current activation state. No candidate installation occurred.

This follow-up starts from local API-pilot commit `56c7ac37cb60022c56a4b75ebb567f11a9b1ba99` on `codex/update-manager-native-commercial-pilot-20261117`. The Product Owner separately authorized publication of the finalized manager on a safe dedicated branch and side-by-side Desktop installation after verification. **API execution and the real API journal extension remain disabled.** No Railway settings, application service, database, backup checkpoint or API candidate are changed by Desktop delivery.

The exact published/installed SHA and post-launch result belong to the protected local `DESKTOP-INSTALL-RECEIPT.json` under `%LOCALAPPDATA%\BarrelHub\UpdateManager\InstallBackups\20261117-140504Z-native-ux-faabb4a7`, together with the actual shortcut/source identity. A missing/incomplete receipt is not installation PASS. Earlier installed-`10a08d9` sections are historical checkpoints; do not infer the current installed version from them. The prior `C:\Dev\barrels-hub-update-manager-10a08d9` source and launcher are preserved.

## Selector behavior

- The catalog and backend release policies are unchanged. Discovery applies to all three fixed instances and Web/API scopes actually supported for each. It adds no new API profile or candidate.
- A choice is hidden only if the existing read-only journal validator confirms a successful terminal receipt and a fresh authenticated Railway observation matches its exact target, service, active deployment ID and full SHA with SUCCESS. Deployment history alone, a matching SHA on another deployment, or a confirmation on another instance is insufficient. If a later deployment may contain the same patch but exact binding is absent, keep it for verification rather than infer ancestry/semantic equivalence.
- API success additionally uses the existing complete-operation/three-confirmed-steps/event validator. Missing/corrupt journal, unresolved work, expired/untrusted provider observation, failed/pending deployment or unknown source never becomes completion. Existing pending/reconciliation blocks remain in force.
- Development/Test's mutable approved candidate ref is resolved through its existing trusted GitHub collector. Static named Web/API candidates retain their exact approved SHAs. Discovery is read-only and does not record an approval or dispatch.
- Only the new opt-in journal projection includes confirmed receipt summaries; default pending-reader responses and SQLite schema remain unchanged. No terminal history is removed or rewritten.
- Instance changes clear the previous selection. A verified installation refreshes the choices while retaining its visible success result. When the verified configured catalog is exhausted, display **Toate actualizările sunt la zi**. Unknown discovery never produces this message or hides candidates; reselecting the instance refreshes observations.

## Validation and source boundaries

Focused verification: 16 new provider/journal cases using temporary SQLite; 9 local Chrome API/UI cases; 94 existing shared Web dashboard cases; 8 existing journal cases; 10 existing local-server cases. **137 distinct affected cases PASS**, with final typecheck/Nest build PASS and security/data/UX review. The earlier 231-case pilot evidence and unchanged application 240+17 evidence are reused; counts overlap and must not be added as independent test totals. Simulators do not certify the real Railway lifecycle. An existing 2.5-second browser-fixture expiry was extended to 5 seconds to allow reload/choice observation before asserting the intermediate waiting state; its 30-second test budget, expiry gate and single-dispatch assertions remain.

The unchanged graphical launcher's five focused checks also passed in the normal Windows host, including real local Chrome authentication and confirmation remaining pending until the operator acts. Running GUI/junction checks in the restricted process initially failed at Windows access boundaries; rerunning those same checks in the authorized host passed without disabling browser isolation, TLS or journal guards.

No API BEGIN/TLS/startup/Push, application Web, authorization contract, dependency, migration, schema, native execution sequence or hosted configuration change is included. The support from 56c7ac3 remains bounded by [the native pilot runbook](UPDATE-MANAGER-NATIVE-COMMERCIAL-PILOT-20261117.md).

## Publication and Desktop protection

At **16:09 Europe/Bucharest**, an authenticated read-only Railway observation confirmed all six exact active services/SHA bindings, zero repo triggers and no replacement deployment. The three described environments had no staged changes; none follows the dedicated manager branch. The only workflow in this source is manual-only. Reconfirm the relevant branch/source/trigger state immediately before publishing; do not merge into any active application branch or create a release deployment.

Before installation, the old shortcut pointed to exact installed `10a08d9820cc4d35de95bd66e088f2c0eb71c50f`; no graphical-manager process was running. The protected non-overwriting local directory above contains seven matching copies: journal, five existing Windows/DPAPI credential files and shortcut, with access limited to the current Windows operator, SYSTEM and Administrators. The real journal has no WAL/SHM/rollback sidecars, user_version 5, integrity OK, three VERIFIED_SUCCESS operations, zero unresolved operations and zero API-extension tables. Both old/new readers passed without byte changes.

Install by creating a separate worktree at the exact published SHA, reusing validated dependencies only after lockfile/contracts comparison, building that source and changing only the Desktop shortcut to the existing graphical launcher. Preserve the prior source because it may supply the validated dependency junctions. Keep process/user/machine API opt-in absent. Verify the actual shortcut launch, normal Railway connection, all three instance choices, current selector filtering, Commercial API explanation, read-only preflight blockade and unchanged real journal after launch. Do not click journal preparation or installation.

The existing viewer session may rotate normally through the audited serialized refresh mechanism; that is not loss of the Windows-protected session. **Never restore a copied old refresh credential** after rotation. Local rollback restores the prior shortcut/source and retains the current journal and current DPAPI files. No journal downgrade, cleanup, session reset or credential replacement is part of rollback. After any future API claim, retain its fences and use a compatible manager; never recover software by restoring an earlier journal.

## Commercial preparation, not applied

The API candidate remains published `70ec476ccbc87f20f92b3692dec3d8181b0bf664`; baseline remains `e24a1e8c81245eeaf079917c59baa5cb4422b29b`, and Web remains `1b91a58c6ec763222b8a13518cacca103efb5445`.

| API field | Before, saved/old deployment | Proposed next deployment |
| --- | --- | --- |
| startCommand | `pnpm --filter @barrels/api start` | `node apps/api/dist/main.js` |
| healthcheckPath | null/unset | `/api/v1/health/ready` |
| healthcheckTimeout | null/unset | 300 |
| drainingSeconds | null/unset | 60 |
| overlapSeconds | null/unset | 0 |

These are proposed values only. Save through the existing staged-configuration mechanism with `skipDeploys:true` only after separate exact-target authorization; retain prior values and verify no deployment/configuration drift. They do not change the already active pnpm process. Restart policy, TLS/CA, v20 verification, Push, Web and application variables remain unchanged. No config writer is activated by this Desktop release.

Reuse checkpoint `commercial-v20-20261117-102546Z-retry-67d35a24`, LEGACY v20, 40/40 PASS and empty Storage; do not export/reverify it without a new reason/authorization. Two decisions remain explicit and separate:

1. **Recovery-profile acceptance:** accept the exact Commercial code-only release/checkpoint and review/expiry. FULL RESTORE, Vault, ownership/roles/ACL/RLS, restored authentication and Storage restoration remain untested; later writes are uncovered; independent custody/disk encryption remain unconfirmed. Restricted access, credential protection, matching archive and no known conflicting external duty remain mandatory. Finalize/pin the existing protected receipt only after acceptance. No 7z/Drive requirement or transferred Client exception applies.
2. **Maintenance/release authorization:** approve this exact API-only baseline → candidate, users-notified/window-open confirmation and one assisted Console signal followed by independently verified COMPLETE/0/0, actual EXITED/no relaunch, one intentional removal, one exact native deployment and authenticated/worker/readiness checks. No automatic retry or rollback. This is not approved by Desktop installation or by recovery acceptance.

Separate authorization is also still needed for the five hosted settings and local journal/opt-in activation. After these decisions, preparation is normally **15–30 minutes**, installation/verification **10–20 minutes**, with approximately **5–15 minutes downtime**. Reserve a **60-minute maintenance window** within the existing 90-minute cap. Unknown shutdown/dispatch or failed verification stops the sequence and can extend downtime until separately authorized diagnosis/recovery. Compatible e24 code rollback requires safely retiring the failed generation and does not undo PostgreSQL/Push/Storage effects.
