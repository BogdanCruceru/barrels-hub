# Commercial API native Railway pilot — local implementation, 2026-11-17

**Superseded local workflow:** the [automatic native successor](UPDATE-MANAGER-NATIVE-AUTOMATION-20261117.md) removes the routine Console command and uses a durable native Stop before verified drain/exit and dispatch. It also implements a separately confirmed, append-only recovery review for the exact historical UNKNOWN SIGNAL. Desktop remains a452f9a; the original pnpm baseline still requires separately authorized generation recovery. The assisted sequence below is preserved as history/legacy transport, not the default procedure for the new source. No new real lifecycle proof or hosted action is implied.

**First-attempt follow-up:** the [local ten-minute correction and uncertainty record](UPDATE-MANAGER-API-ASSISTED-TIMEOUT-20261117.md) now govern preparation. Installed a452f9a still has the earlier two-minute packet cutoff; the new source separates two-minute start authorization from ten-minute command execution, without extending the 15-minute session or changing SQLite. The original attempt remains STOPPED with UNKNOWN SIGNAL and no dispatch; first lifecycle success is still unproven. Do not execute the sequence below again until recovery is evidenced, audited and separately authorized.

**Later authorized initial setup:** see the [user-initiated Commercial setup record](COMMERCIAL-API-USER-SETUP-20261117.md). The installed manager is a452f9a; five saved settings, explicit recovery acceptance and compatible real-journal/opt-in activation now passed, with no deployment or change to the old process. The real preflight returned REVIEW_REQUIRED with all required checks PASS. The owner personally starts the operation; no notification/scheduled window is required for their explicitly unused Commercial instance, but the existing deadlines/drain/no-overlap/reconciliation gates remain intact. Earlier BLOCKED/10a08d9/disabled statements below describe the local implementation checkpoint. Actual retirement and deployment remain unperformed.

This is the 56c7ac3 local-pilot checkpoint. Its implementation/test evidence remains valid; subsequent [Desktop/selector delivery](UPDATE-MANAGER-DESKTOP-SELECTOR-20261117.md) supersedes publication/installed-version statements and estimates below. No Desktop installation itself authorizes hosted configuration, API execution, real API journal extension or maintenance.

**IMPLEMENTED LOCALLY / TESTED; real installation remains BLOCKED by the separate steps below.** The installed Desktop version is still `10a08d9820cc4d35de95bd66e088f2c0eb71c50f`. Nothing in this work publishes or installs the new manager, enables execution, opens the real SQLite journal or changes a hosted service. The Product Owner approved one operator-assisted Console command for the first retirement; this is a local workflow decision, not permission to signal Commercial now.

## Exact scope and reason

| Component | Bound version |
| --- | --- |
| API Commercial baseline | `e24a1e8c81245eeaf079917c59baa5cb4422b29b` |
| Published API candidate | `70ec476ccbc87f20f92b3692dec3d8181b0bf664` |
| Candidate ref | `candidate/commercial-api-begin-70ec476` |
| Preserved Commercial Web | `1b91a58c6ec763222b8a13518cacca103efb5445` |
| Database contract | PostgreSQL LEGACY v20; no migration |
| Local manager branch | `codex/update-manager-native-commercial-pilot-20261117` |
| Parent source | `0896aed59907c9e20baa5f6c3235381bd5615857`; code matches installed `10a08d9` |

One existing coordinator, approval, SQLite journal, permit mechanism and result reconciliation are retained. Only the exact Commercial API profile is eligible. Web still uses its existing policies. No application, authentication, authorization, Push algorithm, schema, dependency or migration changes are included. The earlier SSH implementation is preserved with strict trust checks; this pilot does not use it, shell tokens or WSS. The earlier [programmatic Console investigation](UPDATE-MANAGER-CONSOLE-FEASIBILITY-20261117.md) remains historical evidence, not a prerequisite to resume that research.

Railway's [teardown documentation](https://docs.railway.com/deployments/deployment-teardown) describes a replacement becoming active before retirement of the previous deployment. Its [Node signal guidance](https://docs.railway.com/deployments/troubleshooting/nodejs-sigterm-handling) explains why package managers can interfere with SIGTERM. A [readiness healthcheck](https://docs.railway.com/deployments/healthchecks) controls cutover; it is not continuous application/session or worker validation. Therefore a normal rolling replacement is insufficient to bootstrap the already active Commercial process. Availability is deliberately sacrificed: the old process must finish and be intentionally retired before one replacement is dispatched.

## Read-only evidence collected for this implementation

At **14:32:16 Europe/Bucharest, 17 November**, the existing private collector confirmed project `e46cb947-e96d-4fbe-8812-cefb98b64425`, environment `05f0f479-ad4a-4594-a747-465f008784bb`, API service `bd5c00ad-aaef-4c6f-b81b-9842d07dcd1d`, baseline deployment `7b8d1ebb-a997-4ddb-9983-0dc8c510c8e8`, one RUNNING replica `577f833c-65c7-4f18-9019-3d8f7a451985`. Web remained deployment `f72bc053-5d42-47b0-8aeb-bfb9dd6dc6dd` at the preserved SHA. Configuration/identity verification passed, staged changes and queues were empty, and canRollback/canRedeploy were true. These are timestamped observations, not permanent rollback guarantees.

Both the old effective manifest and current saved API settings had `pnpm --filter @barrels/api start`, null readiness path/timeout, null draining/overlap values and `ON_FAILURE` with 10 retries. Saving future settings cannot retroactively correct that process. No Stop, Remove, signal or configuration mutation was tested against it.

At **14:38:31**, one verified-TLS repeatable-read/read-only PostgreSQL observation, followed by ROLLBACK and connection destruction, confirmed LEGACY v20, tasks/requests/reassignments/Push deliveries/attachments/Storage objects all zero, zero other active write transactions and prepared transactions. The one user was last updated on 12 September; the only outbox row was the historical unpublished `push.cutover` marker dated 16 September. This supports reuse of the existing business-data checkpoint. It does not prove unchanged authentication/session data, in-memory drain, future quiescence or FULL RESTORE PASS. The runtime separately blocks open write transactions, including idle ones, and sessions with unobservable transaction state.

No local API/AppModule/worker was started against Commercial. Credentials remained in the existing Windows/DPAPI mechanism and backend memory. The inspection neither opened the real manager journal nor changed hosted data/configuration. These findings must be refreshed at actual execution boundaries; application suites and backup exports were not repeated.

## Minimum separately authorized preparation

Before installation, prepare exactly these **next-deployment API settings** through existing Railway configuration mechanisms:

| Field | Current old deployment | Required next deployment |
| --- | --- | --- |
| startCommand | `pnpm --filter @barrels/api start` | `node apps/api/dist/main.js` |
| healthcheckPath | null | `/api/v1/health/ready` |
| healthcheckTimeout | null | 300 seconds |
| drainingSeconds | null | 60 seconds |
| overlapSeconds | null | 0 seconds |

The pilot validates these fields; it **does not write configuration**. The existing configuration path already supports `environmentStageChanges` followed by `environmentPatchCommitStaged(..., skipDeploys:true)`. A later, exact-target authorized preparation can reuse it, with existing before/after history and staged-patch checks, without a new API config executor. Do not call an operation that accepts/deploys staged changes instead. Reconfirm trigger/queue state before that future mutation. If a save starts a deployment, has an uncertain result or changes another field/service, STOP; do not begin maintenance.

Application variables, generated Railway variable provenance, TLS/CA, schema/startup flags, Push flags, replica count, restart policy, build configuration and Web remain strictly checked. Only the five listed lifecycle settings may differ from the old manifest. Unknown variables/settings or real staged changes remain blocking. A new deployment must prove that the intended settings and original application variables were actually applied.

## Controlled maintenance sequence

1. **Prepare locally:** separately authorize publication/Desktop installation of the new reviewed manager, protect the idle current journal/configuration through the existing installer procedure, and retain DPAPI files. Separately approve the API journal extension and execution opt-in. No enablement is implied by this document or by launching the new UI.
2. **Accept recovery:** finalize and independently pin the existing protected Commercial receipt only after explicit acceptance of the limits below. Reuse the verified checkpoint; do not create another export merely to enable the manager.
3. **Preflight:** the fixed backend verifies GitHub exact source/compatibility, current Railway identity/configuration/staged/queue/rollback/Web, direct and proxied readiness, PostgreSQL TLS/schema, work counters, Storage and recovery. Database inspection is one bounded read-only transaction; failure, unknown statistics, pending work, unpublished business outbox work or prepared transactions blocks approval. The existing `push.cutover` control marker is not an external delivery. No automatic SQL retries occur.
4. **Prepare Console and approve:** users must be notified, no other deployer/administrator or external database writer may intervene, and the authorized maintenance window must be open. Open the authenticated Railway Console for the exact API before accepting the manager confirmation. Use a fresh local operator session; its existing lifetime is 15 minutes, independent of the maximum 90-minute maintenance window. A review expires after 30 seconds and execution must start within two minutes. A stale review needs a fresh preflight, not forced acceptance.
5. **One assisted command:** SQLite records SIGNAL before the manager exposes a single fixed packet to its approving local session. Copy/paste it once into the prepared Console, normally within 60–90 seconds. It is bounded by the operation's two-minute start deadline and maintenance expiry. It verifies all six Railway identity/SHA values, exact executable/cwd/argv, configured-environment fingerprint, unique old Node process, process age and unchanged start ticks. An exclusive private temporary fence is written and fsynced before one correlated stdout marker and one direct SIGTERM. No SQL, application bootstrap or credential is contained in that signal branch. It does not depend on provider SIGTERM forwarding through pnpm.
6. **Observe graceful closure:** SIGTERM invokes existing ReleaseState admission closure and stops new worker scheduling while awaiting accepted work. Update Manager requires exactly one provider-tagged marker bound to this operation/evidence, `release_drain` COMPLETE with pending=0 and unresolved=0, the original instance EXITED and deploymentStopped=true, without error, contradiction, extra replica or relaunch. COMPLETE alone is insufficient. The evidence is composite application-drain plus actual provider exit, **not an independently captured numeric exit code or dedicated post-app.close event**. If the package-manager parent fails/restarts, or any proof is missing, STOP. No replacement starts.
7. **Retire intentionally:** after fresh source/recovery/configuration/identity checks, persist REMOVE, invoke native `deploymentRemove(id: exactOldId)` once, and require REMOVED, deploymentStopped=true, original EXITED, no active API deployment and old artifact still recoverable. Do not infer termination from SUCCESS, lack of PENDING rows or a disappearing UI card. Unknown response/state is retained without a second Remove.
8. **Dispatch once:** recheck exact source/configuration/recovery/old removal and reread the entire operation-bound old-drain log for a late startup/contradiction, plus zero work/open or prepared transactions and unchanged Storage. Persist DISPATCH and invoke `serviceInstanceDeployV2` once for the fixed API service/environment/full candidate SHA. Keep its returned deployment ID. No Web dispatch is possible through this profile.
9. **Verify result:** require one running candidate generation, old REMOVED/EXITED, effective candidate manifest with the five planned settings and unchanged application variables, unchanged Web, direct/proxy readiness, normal authenticated `/me`, TLS/read-only LEGACY v20/work inspection, and correctly tagged schema/startup/error logs. Health 200 alone cannot produce VERIFIED_SUCCESS. No task transition, physical Push delivery or Storage processing is executed as a test. Durably record verified success only after every gate passes.

Graceful shutdown is never replaced by waiting 60 seconds and assuming termination. The future draining setting is a provider SIGTERM-to-SIGKILL budget; it does not itself prove app.close or old-process exit. The pilot waits for the old process independently before creating a successor. Existing PostgreSQL uncertain-result blocking, Push leases and ReleaseState are retained. They supplement, rather than replace, the no-overlap ordering.

## STOP, duplicate prevention and reconciliation

- Each SIGNAL/REMOVE/DISPATCH has a unique durable claim committed before its external effect, plus a backend one-use permit. Any signal error, missing marker, incomplete drain, unconfirmed transaction, timeout, old relaunch, wrong instance/configuration/source or uncertain provider response preserves the record and stops further mutation.
- The remote fence prevents a second paste while the container exists. A short deadline plus a conservative process-age guard rejects a restarted/replaced process even if a container restart removed `/tmp`. Process identity/deadline are rechecked immediately before marker and SIGTERM. Lack of required procfs/getconf/stdout permissions fails closed. Clock discipline and actual Console compatibility remain operational assumptions for the real pilot; simulators do not certify them.
- A lost manager session withdraws the displayed packet and stops further actions. A packet already copied cannot be revoked remotely; its deadline/fence/identity guards still apply. Never paste it again after uncertainty or reopen a new install to replace its claim.
- Restart restores no packet, approval or automatic continuation. Without a confirmed dispatch receipt, reconciliation only diagnoses. With one, it may reverify that same deployment and append verified success. It never signals, removes, redeploys, guesses a receipt or rolls back automatically.
- The same core SQLite v5/API extension-v1 schema is used. New records contain a versioned Console process binding and the reviewed Storage object count, so read-only reconciliation after restart does not depend on volatile memory or silently accept a new count. New Web readers understand them and same-target Web installation remains blocked until durable API success. Older Desktop versions can fail closed on that JSON shape: **never restore an earlier journal or remove a claim to downgrade**. Retain a compatible manager for recovery after any API claim.

## Recovery profile and rollback

Reuse `commercial-v20-20261117-102546Z-retry-67d35a24`: PostgreSQL LEGACY v20/catalog/full decode and **40/40 checksums PASS**, Storage/attachments zero at the snapshot. Archive hash is `31f3b6653bd6944483f50edb69f208c9f4b78ca854c178d5ed816fc57d5fd151`. Existing inventory/hashes are accepted evidence, not a new export or checksum rerun. The [revised code-only recovery policy](BACKUP-RESTORE.md#approved-code-only-local-checkpoint-profile--2026-11-16) does not mandate 7z or Drive and does not transfer Client/iPhone exceptions.

The protected receipt remains a **not-accepted draft** until the Product Owner accepts exact Commercial scope, snapshot/review/expiry and lack of a known conflicting external duty. FULL RESTORE PASS, Vault/key recovery, ownership/roles/ACL/RLS, post-restore authentication and Storage restore are not demonstrated. Writes after the snapshot are not covered. There is no confirmed independent copy or verified disk encryption; local-copy loss/compromise needs explicit acceptance without pretending custody or encryption exists. Confidentiality/restricted access, credential protection, matching archive and absence of a known legal/contractual conflict remain mandatory. Checksums prove integrity, not recovery completeness.

Before hosted effects, local software rollback is return to the preserved installed manager/source with the current journal and credentials, without automatically installing it. A reviewed Git revert is possible; never reset shared history. The separate five-field configuration preparation requires its own recorded prior values and explicit rollback authorization; no configuration rollback is executed automatically.

If the new API fails, STOP and retain the exact deployment receipt. A later separately authorized code recovery may restore the verified e24 artifact/configuration on unchanged v20 only after safely retiring the failed candidate's workers/process. Reverify canRedeploy/canRollback at that boundary. Returning to the baseline reintroduces the BEGIN defect and may restore the old pnpm/no-readiness/no-drain settings; those differences must be reviewed. Code rollback cannot reverse PostgreSQL commits, external Push deliveries or Storage effects. No SQL replay/data restore is automatic. An uncertain drain/result forbids starting either generation until diagnosed.

## Local verification and limits

Focused backend tests cover exact native serialization, planned-config allowlisting and application-variable drift, read-only/TLS inspection, missing evidence, normal ordering, partial close, signal/Remove/dispatch uncertainty, old relaunch, manager restart, expiry, remote fence/replay/PID reuse, owner/session invalidation, no repeated dispatch and shared Web journal admission. VM procfs/provider/database boundaries are synthetic; journals are temporary. Browser tests use actual local headless Chrome with network limited to the local test server. TypeScript and Nest build are checked through the existing local toolchain; no dependencies or global toolchain are changed.

The accepted application **240 regressions + 17 PostgreSQL/TLS** and earlier manager evidence are reused where unchanged. These new simulations are not Railway lifecycle PASS. No actual Console signal, native Remove/deployment, physical Push or new process verification has occurred. No application code change is needed for this pilot; the API candidate remains exactly 70ec476.

Final local evidence at the reviewed source, **17 November 2026**:

| Validation | Result |
| --- | --- |
| Eight focused API/backend suites: operator packet, legacy transport, pilot config, read-only DB inspection, native runtime, native HTTP boundary, existing coordinator and Railway observation | **130/130 PASS**; final run 15:39 |
| Local Chrome API flow, including assisted packet, rejection, confirmation and interruption/reconciliation UI | **7/7 PASS**; final run 15:39 |
| Existing shared Web dashboard/browser regressions after the final shared UI changes | **94/94 PASS**; 15:17 run; later changes are backend/test/docs only |
| Distinct relevant cases, without counting reruns | **231 PASS, zero remaining failures/skips** across ten suites |
| API TypeScript check and Nest build | **PASS** after the final code changes, using existing local TypeScript/Nest executables |
| Scope, security/data/UX diff review, secret-pattern and added local-link checks | **PASS**; no hosted action, new secret, dependency, app/schema/auth change or real journal access |

The review added durable Storage-count binding and restart reconciliation tests, plus a late-old-startup guard before dispatch. Intermediate test/typing failures were corrected before this final evidence; no failing run is relabeled PASS. The global pnpm/Corepack shim was unavailable, so the already installed workspace TypeScript, Vitest and Nest executables were invoked directly; no global repair/install occurred.

The 25-path change set comprises ten production modules under `apps/api/src/update-manager` (two new: `api-native-pilot-runtime.ts` and `api-commercial-inspection.ts`), six focused test files, the existing browser `index.html`, and eight directly affected documentation files. The coordinator/runtime factory, profile/journal serialization, process packet, Railway observation, result controller and dashboard wiring reuse existing boundaries. No file in the BEGIN implementation, Commercial Web application, dependencies, migrations, Railway configuration files, installed Desktop source or real backup/journal was changed.

## Remaining approvals and realistic duration

| Step | Required authorization/evidence | Active estimate | Commercial downtime |
| --- | --- | --- | --- |
| Publish/install reviewed manager | Safe branch/trigger preflight, exact new SHA, existing journal/DPAPI/shortcut preservation; no executor enablement implied | 15–25 min | None |
| Prepare five API lifecycle settings | Exact Commercial service, native staged commit with skipDeploys=true, prior values retained, no deployment/other configuration changes | 5–10 min | None expected; STOP if anything deploys |
| Accept recovery and local activation | Exact receipt/expiry/custody review, compatible current journal protection, separate extension/opt-in authorization; fresh preflight | 10–20 min | None |
| First real pilot | Exact API release authorization, fresh session, window/users confirmed; one assisted Console command, native retirement/dispatch and verification | 10–20 min normally | Approximately 5–15 min, depending on shutdown/build/start/authentication |

**READY FOR INSTALLATION estimate after approvals: 30–55 minutes of preparation**, with no backup/application suite repeat. Normal real installation is approximately 10–20 minutes. Reserve a **60-minute maintenance window**, within the existing 90-minute maximum, to allow diagnosis; this is not permission to retry. Uncertain shutdown, missing provider proof, authentication delay or build failure can leave Commercial unavailable beyond the normal estimate and require a separate recovery decision. No provider support/fingerprint wait, temporary Railway project, new orchestrator, service or resource is part of this path.
