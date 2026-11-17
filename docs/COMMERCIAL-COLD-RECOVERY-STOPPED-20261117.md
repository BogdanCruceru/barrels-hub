# Commercial cold baseline recovery — BLOCKED after one Stop, 2026-11-17

**Commercial API remains intentionally stopped. No replacement was dispatched. Update Manager is NOT READY for the owner's candidate update.** The Product Owner separately authorized one cold old-baseline Stop, one e24 replacement only after definitive exit verification, and audited supersession only after all new-generation checks. The stop/uncertainty boundary was reached; downstream actions were not executed.

## Exact target and execution

- Installed/published manager remains `466676ab9d81005725d34e32256f84e79e3a3581`; no implementation, Desktop replacement or additional push occurred.
- Commercial project `e46cb947-e96d-4fbe-8812-cefb98b64425`, environment `05f0f479-ad4a-4594-a747-465f008784bb`, API service `bd5c00ad-aaef-4c6f-b81b-9842d07dcd1d`.
- Baseline source `e24a1e8c81245eeaf079917c59baa5cb4422b29b`; original deployment `7b8d1ebb-a997-4ddb-9983-0dc8c510c8e8`, replica `577f833c-65c7-4f18-9019-3d8f7a451985`.
- Candidate `70ec476ccbc87f20f92b3692dec3d8181b0bf664` was not authorized or installed by this recovery.
- Before Stop, authenticated current identity, single RUNNING replica, no staged/queued deployment, saved direct-Node/readiness/300/60/0 settings, strict original-variable/configuration hash, direct/proxy readiness and recoverable e24 artifact passed. G1 itself retained its old pnpm/no-drain manifest.
- Existing checkpoint/profile checks passed without creating another backup. Verified TLS/read-only inspection confirmed LEGACY v20, zero uncertain/outbox/active/prepared work, zero Storage and unused task/delivery/notification/attachment workload. One user, three locations and three Push subscriptions were retained. Recovery acceptance was still valid until 23:59:59 Europe/Bucharest on 17 November; FULL RESTORE remains NOT_TESTED.

At **20:10:26 Europe/Bucharest**, a distinct fsynced recovery Stop claim was recorded before one authenticated `deploymentStop(id: exactG1)` request. Railway returned `deploymentStop: true`. This did not reclaim or rerun the original operation's direct SIGNAL. No SIGTERM/kill command, Remove, restart, rollback, configuration mutation or PostgreSQL write was performed.

The subsequent bounded read-only verification did not meet the documented EXITED/empty-active-list gate and stopped with `DEFINITIVE_EXIT_UNCONFIRMED`. It did not retry Stop and did not dispatch e24 or 70ec476.

## Concrete observed mismatch

The independent read-only projection at **20:13:34 Europe/Bucharest** returned:

| Field | Actual Railway result |
| --- | --- |
| Old deployment ID / SHA | original G1 / e24a1e8 |
| Old deployment status | `SUCCESS` |
| Old deploymentStopped | `true` |
| Original replica status | **`STOPPED`**, not `EXITED` |
| API activeDeployments | retains the same stopped G1 entry; no other generation |
| Queued/staged work | none; environment stable |
| Old canRollback / canRedeploy | true / true |
| Web | original f72bc053 deployment / 1b91a58 SHA / SUCCESS |

The installed verifier assumes `EXITED` and an empty activeDeployments list after intentional Stop. The real provider instead preserves a stopped deployment reference and reports replica `STOPPED`. This is an observed provider/verifier mismatch, **not proof that STOPPED can be silently substituted for OS-process exit**. No unreviewed gate change was made during execution.

Read-only log projection at 20:15:37 returned no correlated signal marker, no complete-drain proof, no detected relaunch and no contradiction. Process exit and readiness remained UNVERIFIED under the current collectors. There is no numeric exit-code/app.close proof. **Graceful shutdown PASS is not claimed.** Missing evidence is not a finding that the original SIGTERM had no effect.

## Preserved uncertainty and isolation

Original attempt `f63ec923-6ac8-4047-b802-e3a8341ab87b` remains STOPPED / RECONCILIATION_REQUIRED with exactly one SIGNAL=UNKNOWN and no REMOVE/DISPATCH. No supersession table or receipt was added. Real SQLite SHA-256 remains `62461dee053de31b6cf64e464053c816015f20da5caff8b159a8fdcc50ac729e`; no rows/status/history were edited or deleted.

Protected engineering evidence, restricted to the existing Windows operator/SYSTEM/Administrators, is under `%LOCALAPPDATA%\BarrelHub\UpdateManager\CommercialApi-70ec476\Recovery-20261117-e24-cold`: PREFLIGHT.json, STOP-CLAIM.json, STOP-RESPONSE.json, EXIT-ERROR.json, READONLY-STOP-DIAGNOSTIC.json and STOP-LOG-PROJECTION.json. They contain safe metadata only; no credentials or raw provider logs. There is no dispatch claim.

Read-only checks of Development/Test and Client Production confirmed unchanged deployment IDs, one running replica per service, no pending work and online state. No mutation was sent to either project. Commercial Web code/deployment was unchanged; its application cannot be accepted as functional while its API is stopped. Authentication and post-start PostgreSQL/Push checks were not reached. No backup export, test-suite rerun, schema/data edit or SSH/WSS work occurred.

## Minimum next step

Keep the Stop consumed and preserve the stopped state. Before any continuation, validate the official/native meaning of replica STOPPED plus deploymentStopped=true and the retained active-deployment reference. A focused correction of the existing termination/active-generation verifier, with negative cases for RUNNING/relaunch/unknown states, would then need its normal local review/test/publication/installation authorization. Do not merely rename STOPPED to EXITED or discard all active entries.

Only after definitive old termination can be verified under a reviewed rule may a separately authorized continuation perform the still-unused **single e24 baseline dispatch**, verify the new native generation, then append UNKNOWN_SUPERSEDED through the existing mechanism. Do not repeat Stop or the original SIGNAL. The owner retains control of the later 70ec476 update.

No automatic rollback was attempted: starting an old artifact while termination is unverified would violate the same no-overlap boundary. The original e24 artifact remains recoverable at the observed provider check, but that availability is not permission to restart it. Existing checkpoint/Vault/ownership/auth/Storage/snapshot-age limitations remain unchanged. The previous 20–35-minute completion estimate no longer applies until the terminal-state mismatch is resolved.
