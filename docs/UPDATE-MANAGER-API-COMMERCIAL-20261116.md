# Update Manager API maintenance — local Commercial candidate

Status: **local implementation; Commercial installation BLOCKED pending the gates below**. No publication, Desktop installation/activation, hosted signal, deployment, configuration change, backup or real-journal change is part of this work. This document supersedes older statements that API execution is entirely absent, for this profile only; it does not certify native Railway execution.

## Exact scope and provenance

| Item | Bound value |
| --- | --- |
| Application candidate | `70ec476ccbc87f20f92b3692dec3d8181b0bf664` |
| Commercial API baseline | `e24a1e8c81245eeaf079917c59baa5cb4422b29b` |
| Unchanged Commercial Web | `1b91a58c6ec763222b8a13518cacca103efb5445` |
| Candidate source ref, not published by this work | `refs/heads/candidate/commercial-api-begin-70ec476` |
| API profile | `commercial-api-begin-70ec476` / `COMMERCIAL_API_CODE_ONLY_CHECKPOINT_V1` |
| Schema | LEGACY v20; no migration, ledger edit or schema downgrade |

The Update Manager implementation is a separate local branch based on `1889322ec6edaaf66e3d11d35aac6214572232d2`. **Never deploy that branch as the application candidate.** The exact application diff is pinned as fifteen paths: three runtime files, six tests and six documents. The authenticated GitHub reader must establish the exact candidate/ref, baseline ancestry and that complete inventory. TLS/startup/Push tests are evidence for the application candidate, not for an arbitrary later SHA.

Reuse the accepted Commercial evidence of **240 regressions and 17 isolated PostgreSQL/TLS tests**, plus typecheck/build and reference-patch evidence. Those suites were not rerun for Update Manager. The API profile explicitly represents that evidence reuse; it does **not** claim a GitHub Actions API compatibility artifact exists. Existing Web CI evidence is not reclassified as API evidence. Separately authorize publication and acceptance of this exact evidence/profile before the first release; any relevant source drift stops eligibility.

## Reused architecture and boundaries

- Existing immutable instance registry, authenticated GitHub collector and fixed Railway HTTPS/TLS/project-token boundary identify the target. Browser requests cannot supply service IDs, SHAs, commands, database URLs or file paths.
- Existing browser authentication, local peer/Origin/fetch-metadata/CSRF gates, Commercial DPAPI project credential and masked application sign-in are retained. Public health/readiness and authenticated `/me` remain separate checks. No credential values enter SQLite, browser reports or logs.
- API operations extend the **same** `DevtestApprovalStore` SQLite connection, approvals and attempts. Web journal v5 stays unchanged; an explicit API extension v1 adds operations, steps and events. Reading/constructing does not migrate an existing journal. The extension is never enabled by installing code alone.
- The same per-instance pending guard prevents a Commercial Web installation while a Commercial API operation is unresolved. Only a strict, cross-checked completed API operation releases that guard. Existing supported Web profiles and exact-SHA dispatch remain intact.
- One coordinator handles preparation, explicit maintenance/recovery acceptance, execution and result verification. The fixed native transport and a sealed simulator implement the same interface. Simulator results are visibly labelled and cannot supply native proof.

The implementation factors API stages for reuse but admits **only this exact Commercial profile**. Client Production, Development/Test and other API versions remain unsupported. There is no new orchestrator, service, general command executor, automatic rollback or manual Railway fallback in this flow.

## Future installation prerequisites

All of these require separate authorization or current evidence; local tests do not satisfy them:

1. Publish the exact application candidate/ref and the separately reviewed Update Manager version. Recheck deployment triggers before any push. Install the approved Update Manager version on Desktop separately.
2. Provision the existing registered operator SSH identity and an already verified host-key file, through server-side configuration only. No key creation/registration, trust-on-first-use or host-key acceptance is automatic. Native SSH targets the Railway deployment-instance UUID as described in [Railway SSH documentation](https://docs.railway.com/cli/ssh).
3. Explicitly enable future execution and journal extension. The future launcher reads `UPDATE_MANAGER_COMMERCIAL_API_LIVE=1`; absent that opt-in, execution stays blocked. Server-side file inputs are `UPDATE_MANAGER_API_SSH_IDENTITY`, `UPDATE_MANAGER_API_KNOWN_HOSTS`, `UPDATE_MANAGER_API_RECOVERY_RECEIPT` and `UPDATE_MANAGER_API_RECOVERY_SHA256`. None was configured by this local work.
4. Authorize the first **read-only native preflight** on Commercial. Verify its actual SSH/procfs/log permissions, Railway snapshot/instance fields, exact source, configuration, schema/TLS and rollback evidence. The prior Client procedure used an operator Console; it does not prove this new native SSH transport works on Commercial. Any unavailable/redacted/contradictory field remains UNKNOWN, not PASS.
5. Supply a current, Commercial-specific reviewed checkpoint/receipt under the revised [recovery policy](BACKUP-RESTORE.md#approved-code-only-local-checkpoint-profile--2026-11-16). No Commercial checkpoint or risk exception is inherited from Client or iPhone. Creating a checkpoint needs separate authorization.
6. Obtain the exact Commercial release authorization and an explicit users-notified/window-open confirmation. The UI binds that acceptance to the reviewed baseline/configuration/checkpoint, a short-lived challenge, a start deadline and a window of at most 90 minutes (also bounded by the receipt expiry).

## Maintenance sequence and STOP conditions

1. **Fresh preflight:** exact project/environment/API/Web and one running baseline instance; no staged configuration, deployment queue or repo deployment triggers. Compare current API configuration with its deployment snapshot. Require compatible prior artifact availability, unchanged Web, strict PostgreSQL `verify-full` with valid CA, Commercial `verify-legacy-v20`, read-only schema verification, no pre-deploy migration, existing Push flags/order and disabled attachments/demo mode. Preserve `ON_FAILURE`; do not change restart policy or rely on a setting applying retroactively.
2. **Inspect accepted work:** on the identified instance, a fixed inspection script reads procfs and runs bounded `BEGIN READ ONLY` schema/aggregate queries using the existing TLS and Commercial v20 helpers. It never boots another application or worker. Pending reassignment operations, processing Push deliveries or attachment processing/upload work block preflight. Zero database counters alone never proves safe shutdown: in-memory accepted work and uncertain results are checked by ReleaseState during drain.
3. **Persist before effect:** record the operation and the unique SIGNAL claim durably. A nonserializable, single-use permit binds the exact operation/baseline and deadline. After rechecking the actual Node executable, PID, start ticks, command, Railway identity and window, emit one nonce marker into that process's stdout and send **one direct SIGTERM**. No wrapper signal, second signal or provider shutdown timer is used to obtain grace time.
4. **Drain and exit:** the existing application signal handler closes admission and worker scheduling, waits for accepted operations and performs application close. Observe identity-bound logs after the nonce: exactly one marker, `COMPLETE`, `pending=0`, `unresolved=0`, no timeout/crash/contradiction/new startup, and the original instance naturally `EXITED` **before** provider removal. Wait is bounded; failure means STOP, not forced termination. This is composite closure evidence, **not an independently captured post-`app.close()` event or numeric exit code**. Missing exit cannot be replaced by COMPLETE alone.
5. **Intentionally retire old deployment:** reobserve drain/identity/configuration and no replacement. Persist REMOVE, call `deploymentRemove(id: oldDeploymentId)` once, then require exact old deployment `REMOVED`, `deploymentStopped=true`, original instance `EXITED`, no active API deployment and prior artifact still available. A lost response, restart/relaunch, extra replica or uncertain provider state stops the operation. No successor is dispatched beforehand.
6. **Dispatch once:** after fresh source/recovery/configuration/old-removal checks, persist DISPATCH and invoke `serviceInstanceDeployV2` with only the fixed API service, environment and full candidate SHA. Preserve the returned deployment ID. Lost/invalid response is an unresolved dispatch; never redispatch to discover whether it happened.
7. **Verify:** same candidate generation settles to SUCCESS with one running instance; old deployment stays removed/exited; current configuration/Web match the baseline. Verify direct and Web-proxied `/health/ready`, ordinary authenticated `/me`, new startup/error logs and SSH read-only schema/TLS/work counters/worker flags. Readiness is not authentication. Workload checks are observational; no task transitions, physical Push deliveries or Storage processing are executed. Record VERIFIED_SUCCESS only after all checks pass.

Direct SIGTERM lets the **already active** process use its existing application drain budget; it avoids assuming a Railway draining setting changes that process. Forced termination is never accepted as graceful closure. The native path fails closed if actual Commercial permissions or observable lifecycle do not provide these proofs. A nonzero/uncertain exit or relaunch under ON_FAILURE is STOP even if an endpoint briefly becomes healthy.

## Durability, restart and reconciliation

Every irreversible stage has a unique durable `(attempt_id, kind)` record before transport. SQLite transactions plus an opaque one-use permit prevent a second dispatch through concurrent clicks, a copied HTTP payload or a consumed permit. Credential/session invalidation cancels approval and is rechecked after awaited provider identity work; an expired remote signal deadline is rejected before its marker/signal.

On restart, read-only journal loading restores unresolved API operations and disables another installation. It restores **no approval and performs no automatic continuation**. Explicit **Verifică rezultatul** reobserves a known dispatch receipt and may append one verified-success event when all checks pass, including after the mutation window expired. Without a confirmed deployment receipt, it only diagnoses the existing operation and keeps it unresolved; it never guesses a receipt from the latest deployment, resends a signal/remove/deploy or clears the fence. An unavailable journal read also blocks another Commercial installation. Partial maintenance recovery needs diagnosis and separately scoped authorization, not another install click.

## Commercial recovery receipt

The server-side pinned receipt lives outside Git, beside protected checkpoint files. It binds version 1, policy/profile, target, public database project reference, exact baseline/candidate, LEGACY_V20, checkpoint/review/expiry times, restricted-access and credential-protection review, and absence of a known external-duty conflict. It lists exactly one PostgreSQL archive and all in-scope Storage files with relative paths and SHA-256 values. A PostgreSQL catalog and actual file hashes are checked locally. `NO_STORAGE` requires both checkpoint and current object counts zero; otherwise recorded file coverage and metadata correspondence at the checkpoint are mandatory.

Custody/ACL/metadata consistency statements are **operator-reviewed evidence**, not automatic security or full restore certification. Missing independent custody or unverified disk encryption requires explicit `LOCAL_COPY_LOSS_OR_COMPROMISE` acceptance for this exact release. The profile also explicitly records unverified Vault, ownership/roles/ACL/RLS, authentication after restore, complete restore, Storage restore and writes after snapshot. Snapshot age and PostgreSQL/Storage timing must be reviewed; no provider-wide atomic snapshot or zero-loss disaster recovery is claimed. The archive/catalog/checksums do not establish FULL RESTORE PASS. No archive, credentials, receipt or backup bytes are committed or uploaded by Update Manager.

## Local validation and evidence limits

Focused suites use sealed provider simulations, mocked native HTTP/SSH boundaries, a VM with synthetic procfs and temporary SQLite journals. Coverage includes all missing preflight gates, normal API flow, incomplete drain, signal error/lost acknowledgement, old-process relaunch, uncertain remove/dispatch, manager restart, explicit read-only reconciliation, no duplicate dispatch, Web coexistence, TLS/read-only guards, session/CSRF boundaries and browser recovery after reload. Real headless Chrome exercises the local UI. These are **not real Railway lifecycle tests** or proof of an actual Commercial release.

Final local validation: **448 distinct cases across 16 Update Manager suites, zero failures/skips**: the complete focused run passed 447/447; final changes passed targeted UI runs of 102/102 (including one added case) and coordinator/native-boundary runs of 40/40. Also **5/5 graphical-launcher tests; final API TypeScript check and Nest build PASS**. Coverage includes 89 API-specific cases and directly relevant Web/authentication/journal/browser regressions. Existing application regression evidence is reused; no live business workflows or actual database/Storage backup/restore were executed. A read-only global Railway schema inspection confirmed GraphQL field/argument names, not instance availability or shutdown semantics.

## Rollback and residual risk

- Before hosted execution, local code can be replaced by its reviewed parent or reverted. This does not authorize installing another Desktop version.
- Once API journal records exist, preserve the complete journal and history. Never restore an older journal, delete steps or rerun an operation to roll back the software; doing so could remove duplicate-dispatch fences. Older managers may block on unfamiliar API records and require a reviewed compatible version.
- If the new API fails, STOP with the current receipt/evidence. Diagnose data/Push/Storage uncertainty first. A separately authorized API recovery may use the previously verified `e24a1e8...` artifact and compatible configuration on unchanged v20, after ensuring the failed candidate's processes/workers have safely stopped. No automatic retry, redeploy, rollback, SQL replay or data restore is provided.
- API rollback can restore older configuration and reintroduces the BEGIN defect. It cannot undo committed PostgreSQL writes, external Push delivery or Storage effects. Compatible schema does not prove full data recovery. Unclear results remain blocked.

The first real release still depends on native transport/provider evidence, compatible installed software and a separately accepted Commercial recovery basis. **Local IMPLEMENTED/TESTED does not mean Commercial READY.**
