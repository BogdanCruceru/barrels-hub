# Controlled release and rollback

## Approved Client iPhone Web exception — 2026-11-13

For exact candidate `2bdd69898676d6129fb0fd9cca08e9769fcc5f91` from baseline `155039f0f8dc0459cdfb87ae109901376e760b7f`, the Product Owner approved Web rollback instead of a new PostgreSQL restore per patch. The [target-specific Update Manager policy](CLIENT-IPHONE-WEB-POLICY.md) requires the complete immutable CSS/test diff, unchanged API, fresh native Web configuration/routing, no staged changes and provider-reported baseline rollback availability. This is not general Client release approval or full database/Vault/Storage recovery evidence; restore remains NOT_TESTED. Web rollback does not undo data writes and may also restore service configuration. Its execution needs separate exact-target authorization. Other Client releases retain their strict recovery gates. The local implementation and isolated tests performed no hosted operation or real journal change.

## PostgreSQL TLS shared-source candidate — local only

The shared PostgreSQL pool can opt in to `DATABASE_TLS_MODE=verify-full`; absent mode preserves existing behavior. Before any separately authorized promotion, verify each target's existing TLS policy and certificate configuration without exposing values. Do not roll back a strict-TLS instance to a build that weakens its connection security. This code change performs no migration or hosted configuration change.


The local Railway read-only adapter uses only the explicit [approved bindings](INSTANCE-REGISTRY.md#approved-update-manager-read-only-targets--2026-11-07) and fixed project/environment/service CLI reads; it neither links a project nor authorizes deployment. It returns the latest reported deployment metadata, not proof of the active artifact. The authenticated local status server and the separate Windows desktop candidate provide only approved status reads and have no deployment endpoint; desktop launch and security acceptance remain subject to the local checks documented in the [desktop guide](../tools/update-manager-offline/README.md#desktop-candidate--windows). Account identity, exact permissions, freshness and target identity remain separate checks.

## Manual Update Manager MVP

This is a manual, operator-controlled preflight and release procedure. It creates no deployment authority or scheduler. The separate local Railway adapter is read-only and has no UI connection. Apply the target-specific gates in the [instance registry](INSTANCE-REGISTRY.md), [backup and isolated restore guide](BACKUP-RESTORE.md) and, for Development/Test, the [instance runbook](DEVTEST-V19-RELEASE.md#manual-update-manager-mvp--developmenttest). Historical snapshots, waivers and prior SUCCESS results are not current evidence or approval for a new release. Client Production and Commercial retain their separate, stricter target, recovery and explicit publication/operation approvals; a Development/Test waiver never carries over.

1. **Define the candidate and target.** Record the logical instance, provider account, exact Railway project/environment and API/Web service IDs, GitHub repository ID, branch for context, full approved source SHA and expected artifact identity for each affected service. Bind tests and review to those exact SHAs. Branch names can move and are never the sole release identity. Confirm the affected services, order, schema/migration impact and acceptance criteria; a no-migration release does not authorize migrations.
2. **Collect read-only evidence.** Using authorized authenticated GitHub and Railway connections, independently verify the exact account, repository, project, environment and services; never rely on an environment name or a default environment. Record source and time. Check GitHub commit/ref and Railway live source/configuration, active deployments and service state separately for API and Web. Compare the configured source, deployed SHA and artifact/build evidence; the latest deployment or a SHA in metadata alone does not prove what artifact is active. If provider data cannot establish the required binding, record UNKNOWN and STOP. Inspect Auto Deploy, staged changes for the whole environment, queued/applying work and concurrent deployments; distinguish live configuration from staged overlays. Never expose credentials, variable values or customer data in reports.
3. **Assess independent gates.** Verify current schema version/origin and candidate compatibility, including API/Web combinations, startup policy and any migration or old-writer impact. A generic health check or previous SUCCESS does not prove a new release compatible. Review target-specific backup identity, age, database/authentication and object coverage, consistency, isolated restore evidence, recovery limitations and compatible rollback artifact under the backup guide. Missing or stale evidence is UNKNOWN/BLOCKED until an explicitly scoped, applicable Product Owner decision resolves any permissible exception. A historical DevTest disposable-data waiver is not a new waiver. Live SQL, backup, restore, migration or infrastructure actions need their own exact-target authorization.
4. **Compare without upgrading trust.** The [offline validator and comparator](../apps/api/src/update-manager/README.md) can flag invalid or contradictory declarations. Label their input and output as untrusted JSON, separate from authenticated connector observations and operator-supplied evidence. JSON flags, timestamps and matching values do not authenticate provenance. Both offline components retain `authorizedToDeploy=false`; neither issues release approval.
5. **Approve and revalidate.** Obtain explicit Product Owner authorization for the exact instance, provider project/environment/services, full SHAs, artifact/build identity where available, actions, execution order and window. Push, staging/applying provider configuration, deployment, migrations and recovery each require authorization for the operations actually listed; a local commit or this runbook is not approval. Immediately before each authorized action recheck target, source/SHA, build binding, Auto Deploy, staged changes, concurrent work, schema/recovery gates and approval scope. STOP on drift or expiry. Do not apply a staged patch containing unrelated changes.
6. **Execute only the separately authorized manual action.** Select a provider mechanism whose exact-SHA-to-artifact behavior is verified for this release; otherwise STOP. Deploying a branch can use its moving head; a redeploy may reuse an earlier deployment's configuration snapshot and is not a way to select a new SHA. Rollback selects a reviewed prior compatible artifact/configuration under separate authorization; code rollback is not database recovery. Do not enable Auto Deploy or alter service configuration as a shortcut.
7. **Verify and accept.** For each affected service, establish the settled active deployment ID/status, source SHA and available artifact identity, expected configuration and readiness; inspect relevant errors and perform only authorized functional checks. Record unchanged services separately. HTTP 200 and provider SUCCESS establish neither full workflow acceptance nor backup recovery. Report technical results, unexecuted checks and Product Owner acceptance separately. A failed or uncertain API step stops subsequent steps unless a separately approved recovery procedure says otherwise.

**STOP and preserve evidence** for wrong/ambiguous identity, unapproved or moving SHA, unavailable or contradictory provider data, unverifiable artifact, unexpected staged changes, queued/concurrent deployment, provider failure, incompatible/unknown schema, inadequate recovery evidence or failed acceptance gate. If a submission times out or its outcome is unknown, do not retry, redeploy, roll back or advance automatically. Reconcile read-only against the exact target and deployment IDs; obtain a separate decision before any further mutation. Never treat code rollback as database rollback or restore over a live database without the separate recovery gates.

### Minimal report per instance

| Field | Record |
| --- | --- |
| Target and evidence | Logical instance; provider account, project/environment IDs; connector or operator source and observation time |
| API and Web | For each: service ID, approved full SHA, configured source, active deployment ID/status, reported deployed SHA and artifact evidence or UNKNOWN |
| Release gates | Auto Deploy, staged/concurrent work, schema/origin and compatibility, backup/restore scope and limitations, rollback plan |
| Decision and outcome | Approval identity/scope/window; executed actions; post-checks; technical status, unexecuted checks and separate Product Owner acceptance |

## Offline Update Manager preflight - local Stage 1

The offline validator consumes a bounded JSON envelope from stdin and does not initiate network connections or open user-provided file paths. It cannot guarantee that the producer of stdin obtained its input offline. Its reports never authorize deployment and cannot verify provider identity, backup recovery, artifact provenance or acceptance. A READY local check confirms only input shape; overall READY is unreachable. Follow the separately authorized target, backup, recovery and promotion procedures below.


## Stage 2A comparison and scheduled updates - design only

A separate local pure comparator can compare declared GitHub and Railway-shaped values. It never queries providers, authenticates evidence, authorizes deployment or verifies release readiness. Matching identities remain unverified and do not prevent BLOCKED from other conditions, such as staged changes or failed deployments. Identity conflicts are BLOCKED; differences between branch head and deployment or between API and Web SHAs are not automatically BLOCKED. Stage 1 stdin and release behavior remain unchanged.

A future scheduled update proposal must bind a unique schedule ID, exact instance/project/environment/service identities, full approved component SHAs, Europe/Bucharest local time and resolved UTC instant, explicit execution order, approver identity, approval scope/expiry, maximum execution window, cancellation conditions, append-only audit and per-step results. DST ambiguous or nonexistent local times require explicit resolution, not silent adjustment. Future execution requires durable idempotency keys, atomic claiming with fencing and recovery, approval and target revalidation immediately before each action, artifact-to-approved-SHA verification, stop on drift or uncertainty, and an explicit unknown-outcome reconciliation path rather than automatic retries. This is a proposal, not a scheduler or permission to deploy.

## Client Production recovery boundary — 2026-11-06

The v20 checkpoint covers a PostgreSQL archive and 20 Storage objects, verified against the restored metadata. A PostgreSQL 17 isolated restore succeeded only with Vault excluded and ownership reassigned locally; application startup/login and full Supabase recovery were not tested. A Railway code rollback does not restore the database or Vault. Follow [checkpoint evidence and recovery procedure](BACKUP-RESTORE.md#client-production-v20-checkpoint-and-restore--2026-11-06).


## Commercial v20 and future promotion — 2026-11-05

Commercial API and Web `e24a1e8c81245eeaf079917c59baa5cb4422b29b` are deployed against LEGACY v20. API startup uses `COMMERCIAL_STARTUP_MODE=verify-legacy-v20`; database TLS uses `DATABASE_TLS_MODE=verify-full` and the deployment-specific CA. Push was left enabled. The owner accepted the migration without a current checkpoint; no restore capability is thereby demonstrated.

For future releases: identify and confirm one target and its versions; review migration compatibility, backup coverage and recovery; obtain explicit customer-publication approval; quiesce writers when needed; apply only separately approved migrations; deploy API then Web to the selected instance; check readiness, authenticated behavior and logs; record incomplete checks. Railway reports rollback availability for the current service deployments, but redeploying a prior code version is safe only if it is compatible with the current schema and security requirements. Do not automatically restore v18 API to v20 or infer database recovery from Railway code rollback. Recovery of database/Storage requires its own validated artifacts and authorized procedure.


## PostgreSQL connection recovery — DevTest API released, 2026-10-27

See [pre-SQL recovery policy, verification limits and rollback](DATABASE-PRE-SQL-RECOVERY-20261027.md). The local correction retries only acquisition before application SQL submission; unresolved outcomes and controlled drain remain closed. Published API-only to Development/Test at 18818b663c69b187ca6bb013e3864070c2f9423a; see [release and rollback evidence](EAUTHPROTOCOL-DEVTEST-API-RELEASE-20261027.md). Web and other instances are unchanged. Real isolated PostgreSQL integration and POSIX process-signal verification passed (eight distinct cases); see the linked evidence and remaining limitations. No migration/configuration change or automatic replay is authorized. Dated hosted snapshots below are historical evidence, not current deployment verification.

## Current v20 release and recovery boundary — 2026-10-20

Slice 3–5 are deployed to Development/Test at `eec13557b18b2f0b055099a633d81e29453c4cf9`, LEGACY v20: **deployed, partial acceptance**, not fully accepted. The one-shot migration and scoped integrity/RLS/ACL checks passed; API normal/verify and direct/proxied readiness passed. Temporary migration Pre-Deploy command/timeout were removed. Authenticated Slice 3–5 workflows, retry/concurrency, revoked-access/changed-cycle acceptance remain NOT EXECUTED / BLOCKED, not PASS; Product Owner deferred these checks to continue separately scoped development. Earlier BLOCK/fulfillment/revoked-access acceptance remains incomplete. See the [canonical release evidence and deferred tests](DEVTEST-V19-RELEASE.md#deployed-v20-state-and-development-handoff--2026-10-20).

Keep API/Web Edge Rules active and autodeploy disabled. Keep Push delivery and attachment API/processing/cleanup disabled. No general reopening, worker enablement, promotion, reset or rollback is authorized by this documentation handoff. Recovery after v20 commit requires approved v20-compatible maintenance/verify code or an authorized forward fix; v19/v18 binaries reject the ledger and are not rollback options. Never rerun a migration, edit the ledger, downgrade/drop history or replay an UNKNOWN operation automatically. Do not restore a migration-bearing deployment snapshot. Any separately authorized Edge rollback must first keep/re-establish v20 maintenance and must not expose a normal API to general traffic. A source rollback is not a database rollback.

## Current Development/Test disposable-data exception

Product Owner accepts loss of Development/Test test data and waived full v18/Vault recovery for this release. This does not authorize deletion/reconstruction, certify a current backup or weaken Client Production recovery requirements. Existing artifacts remain protected. Any recovery operation requires separate exact-target authorization and current evidence; preserve restricted ingress and operation UUIDs. Client Production and Commercial remain unchanged and outside scope. Older candidate/recovery gates below are dated history, not an instruction to repeat completed migrations.

Applies to [Development/Test](ENVIRONMENTS.md); Client Production needs a separate explicit release authorization.

A **branch** is a named line of work. A **SHA** identifies an exact Git commit. **origin** is the configured remote repository. A **fast-forward** moves a branch directly to a descendant commit without merging divergent history. **revert** creates a new commit undoing selected code changes while retaining shared history.

## Release checklist

Analysis → isolated branch → implementation → focused tests → appropriate full gate → review → commit → fetch/verify remote → fast-forward only → normal push → Railway verification → stable checkpoint.

1. Record approved base SHA, exact files/scope, tests, logical environment and expected runtime/migration impact. Confirm clean tree before starting. Never discard someone else's changes.
2. Work on the approved `codex/…` branch from that SHA. Use [test gate](MVP-TEST-GATE.md) appropriate to risk; docs-only changes do not justify rerunning full application suites.
3. Before commit: `git status --short`, `git diff --check`, explicit file staging, `git diff --cached --name-only`, `git diff --cached --check`. Review first. One approved commit; record SHA and parent.
4. `git fetch origin`; verify local and origin Development match the approved previous checkpoint. A remote change means **STOP**, not automatic pull/merge/rebase.
5. With a clean tree, `git switch feature/task-deadline`; reverify HEAD, then `git merge --ff-only <approved-source-branch>`. Replace the placeholder with the reviewed branch; no merge commit.
6. Confirm exact approved HEAD and parent, clean tree, ahead/behind 1/0. Recheck remote immediately before push. Use only `git push origin feature/task-deadline`. No force or force-with-lease.
7. Verify local/remote exact SHA, 0/0, clean tree. Keep source branch unless explicitly authorized to delete it.
8. If hosting auto-deploys, inspect exact project/environment/service/source SHA and success status. Do not manually redeploy a running automatic deployment. API: health/startup/schema/errors. Web: HTML and current main JS HTTP status. HTTP 200 is availability, not authorization/E2E correctness. Missing metadata must be reported unavailable.
9. Record actual promoted SHA, service-specific deployed SHAs (a service can legitimately skip), tests, migration status, backup/drill limitations and Product Owner acceptance separately. Update the current-state promotion marker without relabeling an old base SHA “latest”.

Useful read-only commands:

```powershell
git branch --show-current
git rev-parse HEAD
git rev-parse origin/feature/task-deadline
git rev-list --left-right --count HEAD...origin/feature/task-deadline
git status --short
git show --stat --oneline HEAD
git rev-list --parents -n 1 HEAD
```

## Rollback of shared code

### Local Slice 2B.2B browser compatibility and recovery gate

The Web candidate and minimal readiness extension are local only, based on `479c202bb564901f0c4103d78215b91636db5d1d`. Compatible readiness advertises `reassign-v19-uuid-v1` and `reassignment-terminal-v1`; old/missing identifiers block new Web intentions. A previously successful check cannot certify the next replica: keep the versioned route/UUID/authorization fences. Old cached Web needs operator-controlled acceptance/exclusion; no new bundle can remotely coordinate an already running old sessionStorage implementation. Keep old-writer exclusion and old-client controls as separate GO requirements.

New tabs share a transactional IndexedDB Task reservation and every unresolved UUID. Imported conflicts remain fenced; unknown/unauthorized outcomes remain recoverable. Canonical current Task reads precede releasing terminal operations. Do not clear IndexedDB/sessionStorage, change endpoint/origin to evade a fence, or blindly resubmit after timeout. Original actor/context may be needed after logout or access revocation; do not manually delete an inaccessible reservation as release cleanup. PWA activation is user-requested and never automatically reloads tabs; unresolved operations or unavailable storage defer activation. Caddy shell/worker/manifest revalidation does not invalidate previously cached clients or replace readiness checks.

Hosted release remains BLOCKED by replica exclusion/restart/rollback controls, current consistent v18 backup and isolated provider-compatible restore, Object Storage scope, immutable final v19 recovery artifacts and real hosted browser/PWA acceptance. No provider controls or live recovery operations are implemented by this slice. Rollback must preserve v19 compatibility and browser recovery identities; a source rollback or a cache refresh is not a database rollback.

### Local Slice 2B.2A startup and drain gate

The API-only local candidate based on `d743d138e0f7aadc95ca78d017847430477928d9` introduces strict maintenance boot and schema startup choice. Normal startup defaults to verification, not migration. It refuses v18/pristine/incompatible databases without an explicit `API_SCHEMA_POLICY=apply` choice. Default verification on v19 and explicit application on disposable v18 are tested independently. This is an intentional rollout prerequisite, not authorization to change a hosted variable or start the candidate against a live database. Existing deployed v18 behavior is unchanged.

A future release still requires exact target binding, old-writer exclusion, fresh consistent v18 checkpoint, provider-compatible isolated restore, object recovery scope and immutable final guarded v19 artifacts. Only separately authorized application may migrate. After migration, ordinary startup should verify. Maintenance liveness and old `/health` success are not GO signals; require `/health/ready`, actual deployed artifact identity and the separate cross-replica/database exclusion evidence.

The main entrypoint coordinates process-local admission, accepted handlers, database work and Push/attachment cycles. Drain must report COMPLETE before database resources close. Timeout/unresolved outcomes report INCOMPLETE, preserve work and do not authorize forceful cleanup, rollback or restart. A disconnected pre-handler request can conservatively require investigation. A timed-out drain never proves all operations rolled back. External Push outcome uncertainty must not be turned into an automatic retry; the process holds its delivery lease and closes its gate, but cannot stop another replica/restart from recovering that lease. Keep delivery disabled until a separate outcome decision.

No provider stop/restart/rollback policy, external write fence, global maintenance service or PWA coordination is implemented here. A future Railway rollback can restore old image variables; process-local flags are not an independent deployment fence. Old v18-only binaries still cannot be used against v19. No schema downgrade, queue replay, Storage deletion or hosted restore is authorized. Local tests explicitly set `API_SCHEMA_POLICY=apply` only for generated disposable migration fixtures, never as an implicit production fallback.

### Slice 2A v19 local candidate and future release gate

Slice 2A is local only, based on `31607dff90a060b0f830e8830bc2c002a480f8fe`. No hosted migration/deployment is authorized. The original Slice 2A/2B.1 startup automatically applied v19; the later local Slice 2B.2A candidate above defaults to verification and requires explicit migration choice. Absence of a justification scheduler is not a structural migration policy. A push can trigger deployment: first require exact target, fresh backup, isolated restore, compatible recovery artifact and explicit migration/release authorization. Coordinate updated Web/API: older Web ordinary reassignment without `operationId` receives 409 and requires refresh. Justification/notification orchestration has no entrypoint and remains inactive.

Old Slice 1 API `c967a34ccf9f3d6b51b0c36ab9bd5bf98cf9c2e4` rejects ledger v19 via strict initialization/v18 guards; it is not a rollback artifact for a migrated database. Never delete 19, change provenance, drop objects or overwrite live data with an old checkpoint to force startup. Retain existing BLOCK security hardening in recovery source.

The candidate v19-capable build supplies the non-destructive recovery basis: it understands the ledger, preserves assignment/deadline invariants and durable reassignment, and exposes no justification/notification workflow. The local synthetic restore helper starts the built API on a restored clone with isolated environment/cwd, loopback HTTP and Push/attachment workers disabled, verifies PostgreSQL health and unchanged data fingerprints. This proves tested-build compatibility, not custody of an immutable approved artifact or real Development/Test restoration. Before hosted migration, retain the exact reviewed v19-compatible artifact, source/configuration manifest and hashes outside Git; repeat restore/startup checks on a target-compatible clone. Any recovery deployment/cutover requires explicit exact-target authorization. See [backup gate](BACKUP-RESTORE.md#slice-2a-v19-recovery-gate--local-evidence).

### Reconciliation extension: hosted release BLOCKED

Local reconciliation/UX tests do not complete the rollout gate. Current compatibility:

| Web / API / schema | Behavior | Staged release |
|---|---|---|
| Old / old / v18 | Existing behavior, no durable reassignment UUID deduplication | Existing baseline only |
| Old / new / v19 | Reads/lifecycle remain; ordinary reassignment without ID returns 409 without writes | Workflow unavailable until approved client refresh mitigation |
| Slice 2A Web / old / v18 | Historical Zod request validation accepts but strips operationId; reconciliation endpoint is absent | Unsafe; do not send idempotency-assumed writes |
| Guarded Slice 2B.1 Web / old / v18 | New literal reassignment route returns 404 without mutation; reconciliation is absent; Web preserves UNKNOWN without fallback | Safe refusal of reassignment, not functional availability or hosted readiness |
| New / new / v19 | Durable terminal fencing, authorized recovery, canonical refresh; local tests PASS | Hosted gate still BLOCKED |
| New / new / failed migration | Ordinary startup fails before service availability; normal transactional v19 failure rolls back to intact v18 | Preserve diagnostics and obtain recovery decision |

The old API's rejection of v19 occurs at startup; already-running old replicas have no new per-write protocol fence. No test proves they cannot write after another process migrates the database. Old Web/PWA cannot bypass the new API's operation-ID requirement, but can lose ordinary reassignment availability. Forced refresh, cached service-worker behavior and in-flight old v18 operations have no completed target-specific handling proof.

Candidate strategy only: separately approve a coordinated maintenance window, prevent all relevant writers/new requests, drain and account for in-flight old operations, stop old API writers before migration, verify exact new API/recovery artifact and new Web/cache behavior, then reopen only the approved combination. Do not infer completion from a runbook or healthy HTTP response. Slice 2B.1 implements a local versioned reassignment route guard, not deployment coordination or a global write fence. Retain fresh backup/restore and immutable v19 recovery requirements above. No automatic old-binary rollback after committed v19.

The guarded Web calls only `/api/v1/requests/tasks/:taskId/reassign-v19`; never restore a fallback to the historical `/reassign` route, even for compatibility. An old server must refuse rather than strip operation identity and execute. This local guard does not update cached Slice 2A/older bundles, force PWA updates, stop old replicas, resolve uncertain pre-v19 operations, disable existing delivery workers or prevent automatic startup migration. Hosted release remains BLOCKED. Any final recovery artifact must include the approved guard, and its exact Web/API combination must be validated before reopening writes.

### General shared-code rollback

**CODE ROLLBACK != DATABASE SCHEMA DOWNGRADE.** A code revert does not reverse startup SQL or data writes. Schema v16 includes persistent relationships and constraints; old code may not preserve newer canonical columns.

Before rollback: stop uncontrolled writes if required by the incident plan, identify exact faulty SHA, inspect affected migrations/data compatibility, preserve backup evidence and obtain target-specific authorization. Create a rollback branch from the current shared checkpoint and use `git revert <approved-faulty-SHA>` after reviewing the inverse diff. Test it, review it and promote the new rollback commit through the normal flow.

Do not recommend `git reset --hard`, force push or force-with-lease as routine rollback of shared branches. Do not “fix” migration compatibility by deleting ledger rows, dropping columns, or restoring a dump over live data. A database recovery requires the separate [restore runbook](BACKUP-RESTORE.md), a fresh isolated target and a reviewed cutover plan. Never roll back to weaker authorization without explicitly assessing access exposure.

## Slice 3 first Administrator rollback

The [Slice 3 CLI](SLICE-3-FIRST-ADMINISTRATOR.md) is **IMPLEMENTED / DEVELOPMENT/TEST PASS**. The Product Owner verified API deployment and ordinary startup at `5862d7dec85d6e678f9ba37aaf450f7e9f935636`; Development/Test remained LEGACY v17 with no migration, bootstrap, new Administrator or bootstrap audit and unchanged representative business-data counts. The CLI was not executed there: LEGACY Development/Test is intentionally not a valid bootstrap target. See the [dated acceptance](INSTANCE-REGISTRY.md#developmenttest-slice-3-close-out). Successful CLEAN execution remains disposable PostgreSQL 17.6 / PGlite test evidence only.

The retained pre-v17 Development/Test checkpoint at `C:\Backups\BarrelHub\Development-Test\Database\20260909-195222\` remains **VERIFIED READABLE / RESTORE-TESTED**, with archive SHA-256 `B1B89F5DF11780E9C6A941357E8E94651AC982F17AFCB271403F1DEB07EB79FF`. Archive, manifest and ACLs were not changed or reverified during this close-out; no new backup is required for documentation-only edits. Its contents predate v17, so a code rollback is not permission to restore it over the live database. Later promotions, rollback and real CLEAN bootstrap require separate target-specific review; bootstrap additionally requires exclusive provisioning without ordinary writers/startup.

On an authorized CLEAN target, failure before commit rolls back the user and audit together. An uncertain commit acknowledgement or interrupted command requires read-only verification of the exact target, receipt, account and technical audit; do not retry automatically or retrieve credential hashes. After successful commit, code rollback must retain both records. Incorrect account details or lost access require separately reviewed account management/recovery, not DELETE, credential overwrite by bootstrap, database reset or automatic reprovisioning. Preserve the v17 ledger and CLEAN receipt; the pre-Slice-2 compatibility restriction below still applies.

## Slice 6A.2 candidate managed compatibility boundary

The [candidate implementation](MANAGED-SUPABASE-CLEAN.md) was committed and promoted as application `f4531224ce9e8fb4cfda5cebc94b0bb10086fb62`. Product Owner supplied independent [Development/Test acceptance](INSTANCE-REGISTRY.md#developmenttest-slice-6a-close-out) is PASS: API SUCCESS with the provider selector absent, LEGACY v17 startup, Web SKIPPED/unchanged and no database regression, migration, bootstrap or representative data change. This does not certify real managed CLEAN. Later API promotions still require current deployment-trigger review and explicit authorization. Existing LEGACY instances keep the provider selector absent; do not activate managed mode as a conversion or a workaround for a failed check.

Managed initialization failure rolls back app objects/defaults, receipt and ledger in the existing transaction, leaving provider state untouched. An uncertain result requires read-only exact-target verification. After successful managed initialization, retain source/configuration that understand the profile, dedicated role and immutable receipt; older standalone-only source is not a safe automatic rollback. Never delete provenance, rewrite provider ACLs or run historical seeds to obtain startup. Backup/restore must preserve or explicitly review application owner mapping; a code rollback is not a database or Storage rollback. Real new-project read-only fingerprint and separate role-provisioning gates remain pending.

## Slice 2 initialization and v17 rollback

**Historical emergency rollback, 2026-09-10:** the [runtime failure and rollback](INSTANCE-REGISTRY.md#developmenttest-slice-2-runtime-failure-and-rollback) records API `initialization_metadata_schema_invalid` and Product Owner verification of v16 with no committed v17 row. The authorized response restored pre-Slice-2 application content through a normal revert while preserving the pre-v17 recovery checkpoint. The Product Owner subsequently verified rollback recovery. The [compatibility investigation](SLICE-2-V17-COMPATIBILITY.md) records the reproduced default-grant cause and corrected implementation; the failed attempt and recovery remain historical evidence.

**Corrected second promotion, 2026-09-10 — DEVELOPMENT/TEST PASS:** the Product Owner verified application `9735757244aa9aa32faab0f6330cac08f6401785` at LEGACY schema v17, exactly one v17 row, unchanged v1–v16 history and owner-only metadata ACLs. Representative data counts remained unchanged, with no reported data loss. See the [close-out](INSTANCE-REGISTRY.md#developmenttest-slice-2-close-out). The retained pre-v17 backup remains VERIFIED READABLE / RESTORE-TESTED; its contents predate this successful migration. No database restore, metadata edit, manual migration or CLEAN initialization is authorized by this document.

**Historical pre-promotion state, 2026-09-09:** Slice 2 was implemented/tested only on disposable databases. Reversing its reviewed branch changes is a code-only operation with no live schema rollback required. After a commit, use a reviewed history-preserving revert if needed; do not reset shared history or discard unrelated work.

**Future promotion or rollback:** Development/Test now retains committed additive v17 metadata from normal LEGACY startup. Verify the exact target, backup, origin, ledger, compatibility and automatic-deployment impact before any later authorized promotion. A code rollback leaves v17 and its receipt in place; validate an older release against an isolated restored copy before considering it compatible. Prefer a reviewed forward fix when compatibility is uncertain. Do not remove v17, alter its receipt, delete ledger rows or invent a down migration as routine rollback.

**Slice A/B v18 boundary — Development/Test accepted 2026-10-03:** v18 adds Task predecessor and operational-event persistence; Slice B writes a BLOCKED clarification together with its Task/Request/audit/outbox chain. Separately authorized promotion appended v18 to Development/Test, retaining v17 provenance; see the [release evidence](INSTANCE-REGISTRY.md#developmenttest-v18-and-slice-b-close-out). Client Production and Commercial are not verified or authorized here. A code rollback leaves v18 objects, rows and ledger entry in place; it is not a schema downgrade. Do not delete Task lineage/events, drop v18 constraints or edit the ledger as a rollback shortcut. Validate older code only against an isolated restored copy before considering compatibility.

The protected [pre-v18 checkpoint](BACKUP-RESTORE.md#developmenttest-pre-v18-database-only-checkpoint) is restore-tested v17 **database-only** recovery evidence, not a current-v18 backup or permission to overwrite live data. Returning to that database checkpoint would exclude later writes, including v18 operational events, and would not restore Object Storage binaries. Any live cutover/restore requires new exact-target authorization, impact inspection and a reviewed recovery plan. Prefer a reviewed forward fix or history-preserving code revert after compatibility review; never reset shared history.

**Clean-origin databases:** never start pre-Slice-2 code against them. That code does not understand baseline coverage and can try to execute historical migrations/seeds. Preserve origin and actual migration history when selecting recovery code. Missing/malformed provenance is a stop condition, not permission to run legacy initialization.

**Disposable clean-target recovery:** a failure before commit rolls back baseline DDL, security/default privileges, receipt and v17 as one unit. An uncertain commit acknowledgement requires exact-target/receipt verification with the same approved initialization ID before a reviewed retry. A verified identical completed zero-data initialization may be a no-op; initialized/onboarded data is never adopted or cleaned. If reprovisioning is required, preserve diagnostic evidence and use a separately approved new isolated database/directory. No automatic reset/reprovision mechanism is supplied by Slice 2. Never target existing customer databases or Storage; once onboarding creates valued data, use the normal reviewed backup/recovery process.

## Restored environments and external effects

Keep Web/API traffic, attachment processing, cleanup and Push delivery disabled/disconnected while validating a recovered database. Restored pending outbox rows, subscriptions and sessions can replay effects or resurrect stale access. Do not reuse live object credentials or enable workers until the recovery/security owner approves the target, session invalidation, job handling and object consistency plan.

## Ant Design release close-out — 2026-09-22

The accepted Development/Test Web/API release is `f1b5e01b7ae65628f23e2679a041120809e9b73b` / `a85c01f43653937e96d91dbc46bed63cbe2ae9fe` at schema v17. Client Production and Report & Track Commercial were accepted separately at the SHAs recorded in [INSTANCE-REGISTRY.md](INSTANCE-REGISTRY.md). These are service-specific deployed identities, not the SHA of a future documentation commit. Any later rollback remains a reviewed history-preserving forward revert; a code rollback is not a database or Storage rollback.
