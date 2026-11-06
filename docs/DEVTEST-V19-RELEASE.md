# Development/Test v20: disposable-data release and historical v19 record

## Manual Update Manager MVP — Development/Test

Use the shared [manual preflight and report](RELEASE-ROLLBACK.md#manual-update-manager-mvp) for a new release, then apply this runbook's relevant target-specific safety and recovery gates. Reverify the logical Development/Test project, environment and individual API/Web services against current authenticated provider evidence; the provider environment name alone does not identify the business instance. Confirm current Auto Deploy, staged and concurrent work, source and active artifact, schema compatibility and recovery before a separately authorized action. A prior disposable-data waiver or deployment SUCCESS is limited to its recorded release and is not approval, a current backup or acceptance of a new release. Preserve the dated records below as historical evidence, not live state.

## Workload release execution — 2026-10-20

### Inbox-only assignment generation activated — 2026-10-20

#### Final Inbox acceptance checks — 2026-10-20

The three outstanding Inbox reminder checks below are now PASS, superseding their unconfirmed status in the earlier activation snapshot. This is acceptance of this controlled Inbox scope, not blanket acceptance of Slice 3–5 or physical-device Push. No deployment, migration, source change or other-instance operation was performed.

- **BLOCK before five minutes:** fresh synthetic BT-2026-0042 / cycle `5c78a56d-5622-456d-acc2-25874aecd57e` was assigned to Staff Barrels Pub at `2026-10-20T16:51:47.938868Z`, due at 19:55 Europe/Bucharest. The authorized assignee reported BLOCK without ACK at `16:55:19.451Z`, age 211.512 seconds. At `16:57:30.602066Z`, age 342.663 seconds, it remained BLOCKED with zero reminders and no ACK; worker scan count was 526. Location access remained intact throughout this proof, so the later revocation does not explain suppression.
- **Different recipient:** only synthetic BT-2026-0038 was administratively classified from Bar & Beverages to Sala de mese, using existing memberships without granting eligibility. Executive Manager reassigned it from Manager Barrels Pub to Staff Barrels Pub at `16:49:07.863526Z`, new cycle `af212f69-bc12-4786-8897-76683e6f38fb`. The former cycle is ended; exactly one current/open cycle and one assignment event target Staff. Staff's authenticated session displayed the Task and its notification. The former manager retains legitimate management reads; reassignment does not revoke those permissions. Current-cycle execution/reminder eligibility moved to Staff, and no event recipient/cycle mismatch was found.
- **Revoked access:** baseline Staff was active, role STAFF, with Barrels Pub and Test Slice 1 access and active Sala de mese memberships in both. With Staff authenticated in a separate browser and Executive Manager retained for recovery, the existing administration flow temporarily removed only Barrels Pub access. Read-only DB evidence confirmed its removal and the associated membership becoming inactive. Authenticated backend Task and assignment-notification list refreshes excluded the Barrels Pub data; Inbox became empty and a known Task URL did not expose the synthetic Task. Proxy HTTP logs record fresh list requests at `16:57:50Z` with HTTP 200 (authorized filtered lists, not a claimed individual-resource 403). The admin immediately restored Barrels Pub; final DB verification confirmed identical access/membership sets, unchanged STAFF role and active identity. Task and notification visibility returned. No password/PIN or permanent privilege change was made.

Final integrity: zero logical duplicates and zero notification-recipient/cycle mismatches; BLOCK reminder count remains zero after restored access. Push SENT remains 358 and delivery rows 388, unchanged. Push delivery and attachment workers remain disabled, API normal/verify and schema v20 unchanged. Edge Rules/autodeploy restrictions are retained. Web Push testing requires its own authorization; no Push/device outcome is claimed here. Synthetic test records and audit history are preserved.

This is the current configuration; disabled-generation statements in the dated snapshots below are historical. Product Owner authorized Development/Test only. API deployment `52f00183-9146-46f0-b18c-86d3e4b70800` runs the same approved `b5510fba5ccca9dcc7120486a7cd9a0a7330ee34`; Web remains `133f41d` / `cb42fd25-42b1-409f-b6d3-6dbf020546de`. Actual deployment Details and effective service configuration confirm `API_RELEASE_MODE=normal API_SCHEMA_POLICY=verify TASK_ASSIGNMENT_NOTIFICATIONS_ENABLED=true WEB_PUSH_DELIVERY_ENABLED=false ATTACHMENTS_ENABLED=false`. Pre-Deploy is empty. Schema remains LEGACY v20; no migration, permission or Storage change. Edge Rules remain active and autodeploy disabled. Only the existing Inbox generation worker was enabled; Push, attachment processing and cleanup remain disabled. No Client Production or Commercial operation was performed.

Before activation, read-only inspection found zero existing eligible unacknowledged cycles, avoiding a historical backlog for this activation. The scan is not a persistent cutover boundary: repeat this backlog gate before any later activation. Runtime scan counters increased after the configuration deployment. Redeploying an existing deployment reuses its configuration snapshot: an initial redeploy retained the false flag. The actual activation required reviewing and applying the staged start-command change. For immediate disable, stage/apply the false flag, or use a separately verified same-source false-flag deployment; do not assume redeploy applies newly saved configuration.

Controlled synthetic hosted evidence: BT-2026-0038 received one assignment event and one reminder 300.282 seconds after assignment; BT-2026-0040 was acknowledged before its threshold and has zero reminders after the threshold. Personal Inbox cards survived refresh and authorized Task navigation. BT-2026-0039 and BT-2026-0041 were BLOCKED without ACK, but both blocks occurred after their reminder had been generated: these do **not** prove suppression when BLOCK precedes five minutes. Existing notifications were retained. No further timing retries were attempted.

The operator authenticated the authorized Executive Manager session without exposing credentials. BT-2026-0038 was intentionally reassigned to the same eligible synthetic assignee, Manager Barrels Pub: UI confirmed the operation and canonical reload, and refresh did not resubmit it. Its new current cycle is `74bcc929-1fe7-4330-bf75-c0ed00e30caf`, assigned at `2026-10-20T12:55:46.783903Z`, with one assignment notification and zero reminders initially and at 136 seconds. Exactly one reminder was created at `2026-10-20T13:01:00.302130Z`, 313.518 seconds after the new assignment (the worker polls rather than promising delivery at precisely 300 seconds). Final read-only verification still found exactly one open/current cycle and zero duplicate logical events. The prior cycle remains historical. Different-recipient reassignment is not tested because the form offers only this eligible account; no membership/role/access changes were made. An initial accessibility snapshot incorrectly presented the selectable current assignee as disabled; direct read-only HTML inspection established eligibility before the operation.

Read-only checks found zero duplicate logical assignment/reminder events. Push SENT remained 358 and total delivery rows 388, unchanged from the pre-activation baseline. API/Web are online with one replica each and no pending work. Acceptance remains partial: pre-threshold BLOCK suppression, changed recipient, revoked-access mutation and physical-device Push acceptance are not hosted PASS. Push remains unauthorized and disabled. No application source change or local test rerun was needed for this configuration/test task.

### Routing hotfix deployed — 2026-10-20

API now runs approved `b5510fba5ccca9dcc7120486a7cd9a0a7330ee34`, pinned from `codex/fix-justification-inbox-routing`, deployment `3ce8be1a-6d30-473c-8933-aaa6aa3031ef`; previous API `2a751c9a-bbb3-456f-be00-484b92ce30f8` is REMOVED. Web was not changed or redeployed: it remains `133f41d`, deployment `cb42fd25-42b1-409f-b6d3-6dbf020546de`. Both have one healthy running replica and no pending work. Normal/verify startup and current-schema readiness confirm v20 compatibility; no migration/DB changes were performed. Pre-Deploy remains empty. Reminder generation, Push delivery and attachments are still explicitly false in the API start command. API/Web autodeploy remain disabled and operator-only Edge Rules active. Client Production/Commercial sources and remote refs were checked read-only and unchanged; only the hotfix branch was pushed.

**Inbox routing blocker resolved; overall acceptance remains partial.** Direct/proxied health/readiness are HTTP 200 with persistent DB. The existing operator session loads Inbox without the previous error, including after refresh; Web HTTP logs confirm authenticated justification Inbox GET 200 after the hotfix. Unauthenticated Inbox and UUID request-detail GETs return 401 direct and proxied; synthetic invalid tokens return 401 through Web. No error entries were returned from the new API deployment's error-log check. No notification-generating test, permission mutation or credential access was performed. The old 500 entries in unchanged Web deployment logs predate this hotfix.

Authenticated hosted request-detail GET and a negative test with a real authenticated account lacking permission remain **BLOCKED / NOT EXECUTED**, because no suitable controlled account/client interaction was available; do not infer them from 401 or the manager Inbox read. Retained local HTTP coverage verifies detail handler routing, principal forwarding and 403/404 propagation, alongside JWT/service regressions (193 PASS); it is distinct from hosted acceptance. Resume only those outstanding controlled checks when a designated test account/client is available. No general reopening, notification activation or further deployment is authorized by this record. Recovery must remain schema-v20-compatible and target-specific; no rollback was required.

### Local routing hotfix — not deployed

Historical local-preparation evidence (superseded by deployment above): branch `codex/fix-justification-inbox-routing` corrects the confirmed first-match Express collision by registering the specific justification controllers before `WorkRequestsController` and its generic `requests/:id` route. Public paths, JWT guard, service authorization, notification persistence and schema remain unchanged. The new real HTTP regression derives the two controllers' relative order from production `WorkRequestsModule` metadata rather than hardcoding a safe test order; before the fix five assertions failed, including the observed 500 instead of an Inbox response. After the fix, all 11 HTTP cases pass: Inbox/nonempty/empty/no-store, request details, missing/invalid credentials, propagated service authorization/not-found/unavailable errors, sanitized unexpected errors and the guarded notification-read route. Service boundaries are synthetic in this transport test; it does not recertify hosted Location/RLS behavior. Together with existing Requests service and JWT guard regressions, 193 API tests pass with no skips; API typecheck/build pass. No DB, Web, infrastructure or hosted state was changed during that local preparation. Notification generation and Push still require separate authorization.

**Deployed, partial acceptance; release acceptance BLOCKED.** API/Web now run approved SHA `133f41de7082653f0f92e4d535b0959ba25fc0c8` from `codex/devtest-workload-reminders-release` in Development/Test only. This supersedes the eec13557 hosted-source record below. API deployment `2a751c9a-bbb3-456f-be00-484b92ce30f8` and Web deployment `cb42fd25-42b1-409f-b6d3-6dbf020546de` are online with one replica each; prior deployments are no longer active. No schema files changed and no migration or data-changing test was run. API remains normal/verify on schema v20; Pre-Deploy is empty.

The effective API start command explicitly forces `TASK_ASSIGNMENT_NOTIFICATIONS_ENABLED=false WEB_PUSH_DELIVERY_ENABLED=false ATTACHMENTS_ENABLED=false`. Both autodeploy controls remain disabled; both Edge Rules remain enabled in order (Allow operator `95.76.72.144`, then Block all other public paths/sources). Local public IP matched the Allow rule. Client Production/Commercial sources and remote branch refs were inspected read-only and remain unchanged. Only the dedicated release branch was pushed.

Direct and proxied health/readiness passed (HTTP 200; persistent DB and current-schema readiness). Workload and assignment Inbox endpoints rejected unauthenticated direct/proxied GETs with 401. Existing operator session survived Web refresh. Authenticated Workload loaded one Task without errors; a nonmatching search returned the correct empty state. Inbox assignment notification read showed no error and zero cards while generation was disabled; no assignment/reminder/Push was created for testing. Positive notification delivery, revoked-account/cycle tests and physical-device acceptance remain unexecuted here; retained local evidence is separate.

**Acceptance blocker:** the existing justification Inbox GET `/api/v1/requests/justification-notifications` hits generic `requests/:id` and returns HTTP 500 (`invalid input syntax for type uuid: "justification-notifications"`). The shadowing controller order and generic route also exist in eec13557; its old runtime logs contain no matching observed failure, so prior hosted occurrence is unverified. No unapproved fix or rollback was attempted: reverting to that source would retain the same route conflict. Functional probing stopped and the test tab was closed to stop polling. Next authorization: local routing correction with an actual HTTP transport regression test, followed by a separately approved DevTest release. Keep restrictions and notification generation disabled.

Recovery remains schema-v20-compatible code only, without a downgrade/reset or migration replay. The prior v20-compatible deployment remains identified above for a separately evaluated release regression; it is not a fix for this route conflict. No general access, workers or notifications were enabled.

## Future Workload / assignment reminder release — local preparation only

The local `codex/workload-assignment-reminders` candidate requires no schema migration and no new hosted service. Do not run either one-shot migration CLI. A separately authorized combined API/Web release must retain v20 verify, controlled access, disabled autodeploy and attachment processing, and identify/exclude incompatible old writers before enabling new notification generation. Review existing pending legacy assignment Push events and preserve uncertain delivery evidence; do not replay historical events or clear browser data.

`TASK_ASSIGNMENT_NOTIFICATIONS_ENABLED` defaults off. Enabling it separately authorizes the existing worker to generate persistent Inbox reminders even when `WEB_PUSH_DELIVERY_ENABLED=false`; it does not itself enable outbound Push. Actual Push delivery requires its own approved configuration/activation. Publish and accept the compatible Web/service worker before sending the new reminder type, which older cached workers do not recognize. No live flags or services were changed during implementation. Test synthetic assignment/ACK/BLOCK, same/new-assignee reassignment, revoked access, scope/cycle changes, restart/concurrency and both notification types; then separately validate iOS/Android/desktop permissions, closed app, locked phone, offline/TTL and click-through under approved restricted test access. Do not claim device delivery/sound guarantees or hosted acceptance from local PASS. Preserve the deployed v20 partial-acceptance record below until a separately authorized release changes it.

## Deployed v20 state and development handoff — 2026-10-20

**DEPLOYED, PARTIAL ACCEPTANCE; not fully accepted.** Approved API/Web source `eec13557b18b2f0b055099a633d81e29453c4cf9` is deployed from `codex/devtest-v20-release`. This record supersedes the dated local-preparation and v19 snapshots below. Evidence is retained from the completed release operations and Product Owner handoff; this documentation closeout performs no hosted inspection or changes.

- Target: Railway `talented-wisdom`, project `a7e9f609-19e0-43c6-bb00-0f2b0f3e6941`, environment `d1e67287-4880-47c7-aae5-f98f48141298` (provider name `production`, logical Development/Test); Supabase `ogjorcenpvkrknjvarve`, LEGACY v20.
- API service `c1bb2912-88df-49d1-9d47-d8de2338050c`, normal deployment `2a4e1949-5e58-4561-b0df-1cbeec1a77b8`; Web service `424378c4-f2a9-48b1-a95c-620871339aa8`, deployment `3d97c7f7-b8da-40b2-a008-fc2d260a7fd3`. Both online with one running replica at the activation check; no pending work or deployment errors observed. API startup is normal/verify. Direct and Web-proxied readiness returned HTTP 200; unauthenticated Task reads returned 401. Existing operator session survived refresh; this is smoke evidence, not the designated two-account acceptance flow.
- The guarded v20 CLI ran exactly once in maintenance deployment `b7d81183-9225-4ce4-9c28-75152594b825`, with PASS/schema20/no-HTTP/no-workers receipt. Read-only checks confirmed LEGACY ledger 1–20, preserved existing data at migration, the review journal/constraints/FKs/append-only guard, RLS/ACL and no partial migration. Old v19 writers were zero at the migration gate. Temporary Pre-Deploy command and timeout were removed and verified absent before normal activation. **Do not rerun either migration CLI.**
- Activation checks retained 37 Tasks, 47 Requests, three assignment cycles, zero justification requests/review events, zero orphan review references and zero duplicate ordinals; Push delivery records remained 388. These are scoped integrity checks, not proof of unexecuted workflows or full backup recovery.
- Both API/Web autodeploy remain **DISABLED**. Edge Rules remain enabled: priority 10 Allow operator IPv4 `95.76.72.144` (verified at activation), priority 20 Block 403 for all other public sources/all paths, including IPv6. Private networking is separate. General access has not reopened; earlier operator mobile-data denial is historical evidence, not a new independent external-source API probe. Reverify operator IP before future access changes.
- API process overrides remain `WEB_PUSH_DELIVERY_ENABLED=false ATTACHMENTS_ENABLED=false`: Push delivery and attachment API/processing/cleanup are disabled. No enablement, general reopening or promotion is authorized by this handoff. Client Production and Commercial remain unchanged.

### V20 acceptance explicitly deferred

Product Owner pauses further authenticated manual testing and resumes separately scoped development. Slice 3–5 are implemented and deployed, but the following hosted tests are **NOT EXECUTED / BLOCKED, not PASS**:

| Area | Unexecuted controlled acceptance |
|---|---|
| Slice 3 — manual justifications | Manager creates a request for a current ASSIGNED/unacknowledged cycle; designated executor responds; authorized manager reads; duplicate/concurrent requests and retries produce no duplicates |
| Slice 4 — persistent Inbox | Request/reply notifications reach the correct participants; persist after refresh/relogin; read state and authorized Task navigation work |
| Slice 5 — managerial review | ANALYZED; required-message CLARIFICATION_REQUESTED; executor supplementary reply; subsequent analysis; multiple rounds preserve ordered history without overwrite or duplication |
| Backend authorization / cycle integrity | Wrong actor, revoked Location access and changed/invalidated assignment cycle are denied without writes or information exposure; review/reply retries remain authorized and idempotent |

The browser had an operator session, not a designated manager/executor test pair; no authentication bypass or real-account permission changes were attempted. To resume acceptance, the operator must authenticate the designated test accounts interactively. Earlier BLOCK/fulfillment/revoked-access acceptance also remains incomplete. Prior local tests and v19 reassignment/PWA evidence remain distinct and do not turn these hosted cases into PASS. Do not clear UNKNOWN operation identities to force a refresh.

Recovery after v20 commit must use approved v20-compatible maintenance/verify code or a separately reviewed forward fix, never a v19/v18 binary, schema downgrade, ledger edit or automatic reset. Disposable Development/Test data waive the full v18/Vault recovery prerequisite only; they authorize neither deletion nor reconstruction. Existing artifacts remain protected. Client Production recovery requirements are unchanged. This handoff authorizes no new hosted operations.

## Combined Slice 3–5 / v20 release preparation — LOCAL ONLY, 2026-10-19

This is the single current Development/Test runbook; the v18-to-v19 record below is historical and must not be replayed. Local source includes Slice 3 `9c96d1d6e55b6589db3e4b1bcf22e125a374e1da`, Slice 4 `c6e214ca8d807ceb260902da77ae2da9542da3c2` and Slice 5 `71c9953841e883ade9488a77aa9a96c5b6fc804a` in direct ancestry. The release-preparation commit adds the v20 one-shot invocation; record its exact SHA from Git after review. Hosted state remains b3ab71ef / LEGACY v19, deployed with partial acceptance. No provider inspection or hosted mutation is performed by this local preparation.

Scope: manual justification request/response, persistent targeted Inbox, ANALYZED and clarification history. No automatic threshold, acceptance/rejection, sanctions, Push, historical jobs or escalation. The only schema change is the already reviewed additive v20 journal. Existing Task/BLOCK/fulfillment/reassignment behavior and authorization remain intact. Original responses/history are retained; manager review requires existing Task write authority. Replies target the manager who requested that clarification. Retries reauthorize the current actor/cycle and cannot overwrite history.

### Fixed target and local preparation

Only Railway `talented-wisdom`, project `a7e9f609-19e0-43c6-bb00-0f2b0f3e6941`, environment `d1e67287-4880-47c7-aae5-f98f48141298`, API `c1bb2912-88df-49d1-9d47-d8de2338050c`, Web `424378c4-f2a9-48b1-a95c-620871339aa8`; Supabase `ogjorcenpvkrknjvarve`, database `postgres`, PostgreSQL 17. The exact configured direct or approved session-pooler endpoint/project-qualified user is checked internally without logging it. These are pinned configuration checks; fresh runtime identity, ledger and writer evidence are execution gates, not inferred from local tests. Previously supplied instance-isolation evidence is retained; Client Production and Commercial are out of scope.

From a clean reviewed source, build/typecheck with installed local tools (no hosted access):

```powershell
Push-Location packages/contracts
node node_modules/typescript/bin/tsc -p tsconfig.json
if ($LASTEXITCODE -ne 0) { throw 'Contracts build failed' }
Pop-Location
Push-Location apps/api
node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit
if ($LASTEXITCODE -ne 0) { throw 'API typecheck failed' }
node node_modules/@nestjs/cli/bin/nest.js build
if ($LASTEXITCODE -ne 0) { throw 'API build failed' }
Pop-Location
node apps/api/dist/database/migrate-devtest-v20.js --help
node apps/api/dist/database/migrate-devtest-v20.js --prepare-predeploy --ca-file 'C:\Backups\BarrelHub\Development-Test\Certificates\prod-ca-2021.crt'
if ($LASTEXITCODE -ne 0) { throw 'Pre-Deploy preparation failed' }
```

The final command only validates the public CA and prints a configuration JSON; it never connects to a database or migrates. It contains a single `node -e` command with the public CA embedded, no credentials, and a 300-second Pre-Deploy timeout. Preserve/review that exact JSON and its SHA-256 with the new source/build manifest in a unique external release directory at the separately authorized artifact gate. Existing v19 archives do not contain the v20 CLI and must not be relabelled as this release. GitHub → Railway builds the exact newly approved commit using existing Dockerfiles, unchanged Web build settings and Caddy private proxy; no registry/new service is needed. Confirm the built API contains `/app/apps/api/dist/database/migrate-devtest-v20.js` before any migration deployment. No new container image is built or published by this task.

The generator reuses the reviewed v19 Node-wrapper semantics: approved CA file hash `700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7`, valid X.509 CA, exclusive 0600 `/tmp/barrels-devtest-ca.crt`, exactly one absolute CLI child and propagated exit/signal. Only an exact PASS/schema20/no-HTTP/no-workers receipt permits success. Do not append `&&`, shell environment assignments or migration commands to the generated command. The child is equivalent to:

```text
API_RELEASE_MODE=maintenance API_SCHEMA_POLICY=apply node /app/apps/api/dist/database/migrate-devtest-v20.js --execute-devtest-v20 --writers-excluded --ca-file /tmp/barrels-devtest-ca.crt
```

This line describes child environment/argv, not a compound command to paste into Railway. The generator scopes maintenance/apply to the child. The main service stays maintenance/verify. CLI SSL remains CA/hostname verified, with no URL overrides. No HTTP listener, AppModule, initializer, seeds or delivery/attachment workers are started. The transaction checks LEGACY ledger 1–19 and its invariants, locks v20 migration execution, applies only v20, verifies complete LEGACY 1–20, then commits. A repeated/concurrent invocation is rejected once v20 is present. `--writers-excluded` acknowledges an external gate; it is not a database fence.

### Minimal hosted sequence — SEPARATE AUTHORIZATION REQUIRED

1. Pin the preparation commit and compatible API/Web build identities; confirm CA, safe test accounts and operator IP. Recheck current API/Web autodeploy DISABLED, no staged/queued/concurrent deployment and no automatic old-deployment rollback/restart path. Keep existing Edge Rules and all Push/attachment disablement. Do not change Client Production/Commercial refs or settings.
2. Publish the compatible API code in **maintenance/verify**, preserving restricted Web/direct API ingress. Confirm maintenance on both public API and Web proxy. Drain/remove all prior normal API replicas and workers, resolve in-flight/UNKNOWN outcomes, and prevent reconnection. Immediately before migration, verify only approved Development/Test identity, LEGACY v19 invariants, zero old writers and zero relevant active/prepared transactions. Any unknown is STOP; maintenance health alone proves none of these guarantees.
3. With explicit migration/deployment authorization, set only the generated temporary Pre-Deploy command/timeout. Trigger exactly one controlled deployment with the main process still maintenance/verify. Never use normal API startup with apply. Require one CLI invocation and receipt PASS/schema20; inspect ledger 1–20, journal/trigger/FKs/uniques, original provenance, RLS/ACL and absence of partial objects or old writers read-only. Remove Pre-Deploy and timeout immediately and verify effective removal before another deployment.
4. Publish matching Web while API remains maintenance; verify Caddy/proxy/build identity. Then activate only this v20-compatible API with normal/verify, keeping Edge Rules, disabled autodeploy and disabled Push/attachment processing. Existing stale v19 Web may still use unchanged lifecycle/reassignment routes, but cannot supply the Slice 3–5 UX. Require operator refresh/update and correct API/Web versions for acceptance; do not clear UNKNOWN operation UUIDs or browser storage. Incompatible reassignment never falls back to a legacy route.
5. Controlled synthetic acceptance: login/session, Task list/detail, manual request → original response → ANALYZED → multiple clarification/reply rounds, refresh/relogin/history, Inbox target/read/navigation, current-cycle/reassignment and revoked-access denial, UUID retry/no duplication; existing BLOCK/fulfillment, reassignment/PWA UNKNOWN and authorization. Check DB/schema readiness, errors and no external delivery. Record unexecuted cases as incomplete. Keep public restrictions until separate acceptance/reopening authorization.

Expected maintenance window: 20–40 minutes after builds/control verification, a planning estimate only. No reset, data deletion, whole-v18/Vault recovery or new permanent infrastructure is required by this plan. Existing history is preserved.

### Failure and recovery

Before schema commit, a confirmed rolled-back failure leaves v19 intact: keep maintenance, remove temporary Pre-Deploy/timeout and diagnose; any new attempt needs an explicit decision. Only after proving v19 unchanged may the previously healthy v19 artifact be considered under separate recovery authorization. A timeout, disconnected COMMIT or `COMMIT_OUTCOME_UNKNOWN` is **never retried**: preserve maintenance and perform read-only ledger/structural verification, then decide recovery. Deployment SUCCESS without the exact receipt is unverified, not PASS.

After v20 commit, the old v19 binary is not a rollback option. Keep a compatible v20 maintenance artifact and matching Web; use an approved forward fix. No schema downgrade, ledger edit, journal deletion, automatic reset or data replay. Data being disposable does not authorize reconstruction. Client Production/Commercial are unchanged. Hosted release remains pending explicit authorization and the fresh execution gates above; local PASS is not hosted acceptance.

### Combined release-preparation evidence

68 distinct tests PASS, zero skipped: new v20 CLI/wrapper/integration (39), unchanged v19 CLI regression (25), and v20 schema migration (4). The new populated-v19 test verifies complete row parity for Requests/Tasks/cycles/justification requests/audit/Inbox/outbox/Push records, followed by clarification/reply, deduplicated retry and revoked-access denial. Concurrent invocations produce one migration; interruption/connection loss rolls back, lost COMMIT acknowledgement stays UNKNOWN, verify-only startup succeeds at v20. VM tests exercise the exact generated Node expression with synthetic child outcomes; these are not Railway certification. Built CLI help/denial tests reject AppModule/HTTP/worker loading and fail with nonzero exit. Actual public-CA preparation succeeds without connection or migration; generated command UTF-8 SHA-256: `2fa105c92c12b7702cbb42141ee863d5875553bd10e648047999d15dc22a0d90` (hash of the command string only, not JSON/newline).

API typecheck/build PASS. Existing Slice 5 API authorization/history and Web evidence (385 focused API / 223 mounted Web PASS) is retained for unchanged application source; no business code, Web, contract, dependency or schema-definition changes occurred in this preparation. Do not add those counts to claim a newly executed full suite. Disposable PostgreSQL 17.11 uses tmpfs, loopback-only publishing and the harness marker; no hosted connection, production secrets or Storage access. The task-owned container and generated databases are cleaned after validation. DOCUMENTATION UPDATE REQUIRED: completed in this runbook and affected permanent orientation/current-state/recovery pointers.

Status: **DEPLOYED, PARTIAL ACCEPTANCE — DEVELOPMENT/TEST ONLY**, 2026-10-19. Not fully accepted. Additional manual acceptance is paused by Product Owner decision; functional development may resume. This does not authorize general access, worker enablement or promotion to another instance.

## Deployed state and development handoff — 2026-10-19

Approved API/Web application source is `b3ab71efb5686f4f9d5e37afb1653b5442b181d9`, published through `codex/devtest-v19-release`. The local development checkout remains `codex/slice-2b2b-web-pwa-release-safety` at that SHA; documentation changes do not change the deployed application identity.

- Railway `talented-wisdom`, environment named `production`, is logical Development/Test. API normal deployment: `e62f8849-6b0f-4db2-a489-18ecc6a78edd`; Web: `8dc96ddc-7978-452b-83cb-65afa9f646b3`. Both succeeded at the approved SHA. Client Production and Commercial were not changed.
- The corrected one-shot wrapper ran the migration CLI exactly once in deployment `618eb82f-077d-4dc2-b1dc-0b5b2c0c5272`, with a validated PASS/schema19/no-HTTP/no-workers receipt. Read-only inspection confirmed LEGACY ledger 1–19, preserved v1–v18 ledger/provenance fingerprints, v19 tables/indexes/constraints/trigger, RLS/ACL checks and no partial migration. Old v18 API deployment was removed and old writers/transactions were zero at the migration gate. Do not rerun the migration.
- Temporary Pre-Deploy command and its timeout were removed. Normal API startup uses `API_RELEASE_MODE=normal API_SCHEMA_POLICY=verify`; PostgreSQL-backed readiness and both fixed protocol identifiers returned HTTP 200 directly and through Web. Startup logs showed no important errors in the inspected window.
- Effective acceptance start command scopes `WEB_PUSH_DELIVERY_ENABLED=false ATTACHMENTS_ENABLED=false` to the API process. Push delivery and attachment processing/cleanup remain disabled; the attachment API is also disabled by that flag. Do not enable them implicitly during further development or acceptance. Existing Inbox/outbox persistence is not proof of external delivery.
- API/Web autodeploy remain **DISABLED**. Both services retain enabled Edge Rules: priority 10 allows the operator IPv4 `95.76.72.144`; priority 20 blocks every path (`*`) with HTTP 403 for all other public sources, including IPv6. Reverify the operator IP before a future change. Rules apply to service public domains, not private networking. Railway administrative access remains the rollback channel. Operator GETs and the private Web → API proxy passed; the normal deployment's internal healthcheck succeeded.
- Product Owner manually confirmed denial on Web from mobile data. A separate external-IP API 403 probe was not independently certified by Codex. Rule configuration alone is not that test. General public access has **not** been reopened. Removal of the restrictions, enabling autodeploy/workers, another deployment or promotion requires separate authorization.

### Acceptance evidence and unfinished tests

| Area | Evidence / remaining boundary |
|---|---|
| Migration / schema | PASS from CLI receipt plus read-only ledger, structural and security checks; not a backup/restore claim |
| Authentication / session / Web | Existing session recovery, Task list/detail, PWA update and refresh passed smoke testing. This is not exhaustive authentication/device acceptance |
| Reassignment / recovery | Synthetic `BT-2026-0037` / `BH-2026-0047` exercised durable reassignment, canonical refresh and no duplicate effects. Last Codex aggregate check found two intentional COMPLETED operations, three cycles with one current cycle, zero orphan pointers and unchanged sent-Push count. UNKNOWN was observed before refresh; Codex's final reconciliation check then stopped at login. Product Owner subsequently confirms reassignment/PWA recovery verified; retain that supplied evidence separately from Codex execution |
| BLOCK / fulfillment / revoked access | **INCOMPLETE, not PASS.** No completed hosted executor BLOCK/justification/resume/finalization, fulfillment-restriction or revoked-access backend acceptance is claimed. Earlier local regression results remain separate evidence |
| Test account context | The latest read-only check assigned `BT-2026-0037` to active `Manager Barrels Pub`, location BP. `Staff Barrels Pub` has location access but is neither assignee, reporter nor authorized manager for this Task. Product Owner subsequently confirms manual takeover with Manager Barrels Pub. This Task is ordinary, not fulfillment; fulfillment needs a dedicated scenario |

Product Owner stopped further manual testing for this handoff. Preserve any unresolved operation UUID and browser context; never clear storage or fabricate a PASS to close acceptance. Full acceptance and general reopening remain pending. No Client Production/Commercial acceptance is implied.

### MVP implementation boundary and next slice

Local Slice 4 now extends the unpublished Slice 3 candidate with persistent recipient-scoped in-app justification notifications, without a schema change or Push/jobs. This does not change deployed b3ab71ef or complete hosted acceptance. See [current Slice 4 scope, validation and promotion boundary](PROJECT-CURRENT-STATE.md#report--track-slice-4--local-persistent-justification-notifications-2026-10-19).

The following implementation inventory describes the deployed `b3ab71ef` source. A separately authorized, locally reviewed and committed Slice 3 candidate now adds manual justification API/Web on existing v19 storage; [current state](PROJECT-CURRENT-STATE.md#report--track-slice-3--local-manual-justification-candidate-2026-10-19) and [permissions](PERMISSIONS.md#report--track-slice-3--manual-justification-local-candidate) define that review scope. It has not been deployed and does not close hosted acceptance or authorize a release. Product Owner review and separately authorized integration are the next gates; no release operations occurred during implementation.

Implemented source includes the existing Task lifecycle, BLOCK security hardening (active canonical assignee/current Location access rechecked transactionally), overdue ordinary ASSIGNED → BLOCK without prior ACKNOWLEDGE, and the existing stricter fulfillment acknowledgement requirements. v19 adds assignment cycles across approved assignment paths, monotonic deadline revisions and atomic request invalidation, justification-request persistence/uniqueness and authorized internal reads, durable reassignment UUIDs/COMPLETED/ABORTED reconciliation, the versioned route guard, cross-tab IndexedDB recovery, safe PWA updates, maintenance/drain and schema-verifying startup.

`TaskJustificationRequestsRepository` is persistence only: there is no registered request generator, public response/decision workflow or notification scheduler. `observeLegacyBatch` is an internal bounded primitive (maximum 100), not a runnable historical job. The existing generic Inbox, outbox, Push, manager review and reports do not implement the new justification-specific workflow, persistent notification context or workload view.

Recommended next development slice: the smallest explicit unacknowledged-assignment justification flow on the existing v19 model (authorized create/read/respond contracts, API and Web, idempotency and stale-cycle/deadline/access tests), initially synthetic and manually initiated, without historical jobs or Push activation. Review the exact response/audit model and any schema need before implementation; the current table alone does not supply that workflow. Later slices still need overdue justification orchestration, persistent Inbox/Push context, controlled historical batching, manager decisions and one-stage alternative-manager escalation, and workload limited to authorized Task reads. Preserve existing BLOCK/fulfillment and do not fold the separate ACKNOWLEDGE/START atomicity issue, permission widening, automatic BLOCK, lifecycle redesign or disciplinary scoring into that slice.

The preparation instructions below remain reference procedures, not instructions to repeat a completed migration. Current state in this section supersedes earlier local-only/binding/ingress blockers. No new tests or hosted changes were performed for this documentation handoff.

## Instance-specific Product Owner decision

Development/Test data may be lost. A full v18/Vault backup and restore is **not** a prerequisite for this specific release. Reuse the existing database with the additive v19 migration; no reset, deletion, Vault-key export or new recovery infrastructure is required or authorized. Existing backup evidence remains preserved. This is not certification of whole-Supabase recovery.

Client Production contains critical real data: no migration, configuration change, credential change or data operation is authorized there. Commercial has disposable test data but must remain unchanged. The Development/Test exception does not relax any Client Production recovery requirement or authorize a Commercial operation.

## Source and resource gates

The entrypoint was added from base `d7b0b701e515346593ee685e11e4fc478e66c50c` and committed in approved source `b3ab71efb5686f4f9d5e37afb1653b5442b181d9`. It changes no Task lifecycle, authorization, Web or schema definition. Images from the older base do **not** contain it. Matching local API/Web artifacts were built, verified and preserved before the separately authorized GitHub → Railway release; Railway built the approved release branch, rather than consuming the local archives through a registry.

Allowed Railway target: project `a7e9f609-19e0-43c6-bb00-0f2b0f3e6941` (`talented-wisdom`), environment `d1e67287-4880-47c7-aae5-f98f48141298` (provider name `production`), API `c1bb2912-88df-49d1-9d47-d8de2338050c`, Web `424378c4-f2a9-48b1-a95c-620871339aa8`. Development/Test Supabase `ogjorcenpvkrknjvarve`, private bucket `barrels-hub-attachments`, is supported by prior operator endpoint/metadata evidence. No fresh live SQL is claimed by this implementation.

The Product Owner confirmed cross-instance DB/Storage isolation through Railway before authorizing this Development/Test release. This is operator-supplied evidence, not an independently extracted Client Production/Commercial binding manifest; no new identifiers or secrets are inferred here. Earlier connector-only binding blockers are historical. Future target changes still require positive binding evidence; shared bindings with Development/Test are a STOP.

The CLI checks Railway IDs and the configured direct hostname/user or exact approved session-pooler hostname/project-qualified user, database `postgres` and port 5432 before connecting. These checks do not independently prove that another instance does not share that database; retain the separately supplied isolation evidence.

## Rebuild reference and retained local artifacts

The approved builds were completed; do not rebuild for this handoff. Retained directory: `C:\Dev\BarrelHub-ReleaseArtifacts\v19-b3ab71efb5686f4f9d5e37afb1653b5442b181d9-20261018-183851-ff8ccc5b`. `api-image.tar` SHA-256: `8828fbccfe6db8d843ed9540a728c58e6cebd77c3ab447cb2a964c1242306249`; `web-image.tar`: `d45544d3b1cd65dd9198fbb5036e70d791ca9d1bd1b119293972ce1ad7a2fbaf`. `BUILD-MANIFEST.json` and checksum inventory are retained alongside them. These archives are local recovery candidates, not evidence of a completed real-data restore or byte-identical Railway-built images. The commands below describe a future separately authorized rebuild; retain the actual manifest/export inventory rather than assuming the example's combined `images.tar` layout.

For a separately authorized rebuild of this exact reviewed release, run the following in PowerShell from `C:\Dev\barrels-hub`. Allow 10–25 minutes for both container builds, depending on cached layers and network access. This prepares local artifacts only: no push, registry publication, container startup or hosted operation. Confirm the pinned source commit and parent; never substitute a later documentation/development HEAD. Docker and dependency downloads are build prerequisites, not release authorization.

```powershell
$ErrorActionPreference = 'Stop'
$releaseSha = 'b3ab71efb5686f4f9d5e37afb1653b5442b181d9'
if ((git rev-parse "$releaseSha^{commit}").Trim() -ne $releaseSha -or $LASTEXITCODE -ne 0 -or (git status --porcelain)) { throw 'Source gate failed' }
if ((git rev-parse "$releaseSha^").Trim() -ne 'd7b0b701e515346593ee685e11e4fc478e66c50c') { throw 'Unexpected release parent' }
$authMode = Read-Host 'Existing approved Dev/Test VITE_AUTH_RENEWABLE_SESSIONS_MODE (non-secret; Enter if unset)'
if ($authMode -notin @('', 'disabled', 'pilot', 'enabled')) { throw 'Unreviewed Web auth mode' }
$bundle = Join-Path $env:TEMP ('barrels-v19-' + $releaseSha + '-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $bundle -ErrorAction Stop | Out-Null
$source = Join-Path $bundle 'source'
New-Item -ItemType Directory -Path $source -ErrorAction Stop | Out-Null
git archive --format=tar --output="$bundle/source.tar" $releaseSha
if ($LASTEXITCODE -ne 0) { throw 'Source archive failed' }
tar -xf "$bundle/source.tar" -C $source
if ($LASTEXITCODE -ne 0) { throw 'Source extraction failed' }
docker build --label "org.opencontainers.image.revision=$releaseSha" -f "$source/Dockerfile.api" -t "barrels-devtest-api:$releaseSha" $source
if ($LASTEXITCODE -ne 0) { throw 'API build failed' }
docker build --label "org.opencontainers.image.revision=$releaseSha" --build-arg VITE_API_URL=/api/v1 --build-arg VITE_BRAND_PROFILE=barrel-hub --build-arg "VITE_AUTH_RENEWABLE_SESSIONS_MODE=$authMode" -f "$source/Dockerfile.web" -t "barrels-devtest-web:$releaseSha" $source
if ($LASTEXITCODE -ne 0) { throw 'Web build failed' }
docker image save --output "$bundle/images.tar" "barrels-devtest-api:$releaseSha" "barrels-devtest-web:$releaseSha"
if ($LASTEXITCODE -ne 0) { throw 'Image export failed' }
@("SourceSHA=$releaseSha", 'VITE_API_URL=/api/v1', 'VITE_BRAND_PROFILE=barrel-hub', "VITE_AUTH_RENEWABLE_SESSIONS_MODE=$authMode") | Set-Content "$bundle/BUILD-MANIFEST.txt"
docker image inspect --format '{{.Id}} {{index .Config.Labels "org.opencontainers.image.revision"}}' "barrels-devtest-api:$releaseSha" "barrels-devtest-web:$releaseSha" | Add-Content "$bundle/BUILD-MANIFEST.txt"
if ($LASTEXITCODE -ne 0) { throw 'Image inspection failed' }
docker version --format '{{.Client.Version}} {{.Server.Version}}' | Add-Content "$bundle/BUILD-MANIFEST.txt"
if ($LASTEXITCODE -ne 0) { throw 'Docker version inspection failed' }
Get-FileHash -Algorithm SHA256 "$bundle/source.tar", "$bundle/images.tar", "$bundle/BUILD-MANIFEST.txt", "$source/pnpm-lock.yaml", "$source/apps/api/src/database/schema-v19.ts" | ForEach-Object { "$($_.Hash)  $($_.Path)" } | Set-Content "$bundle/SHA256SUMS.txt"
$bundle
```

The source archive includes the exact Dockerfiles and pinned dependency lockfile; image IDs and exported-byte checksums identify the produced candidates. Docker base tags can change, so repeated builds need not have identical image IDs: retain reviewed candidates without overwriting them. `/api/v1` uses the Web Caddy proxy bound to the Development/Test API; direct and proxied readiness passed during activation. No credentials or live environment files are included by `git archive`. The approved API image's CLI inclusion was verified before release; the actual hosted CLI receipt is recorded above.

## Existing one-shot command

Run **only after separate hosted migration authorization**, as a temporary Railway Pre-Deploy command in its separate container while the existing API stays in maintenance. Use the reviewed artifact and existing service credentials in memory. Never retrieve/print environment values, use a connection URL argument, or run the migration through normal API startup. SSH is not required for this route.

The wrapper materialized the approved public CA (not a private key) temporarily inside the Pre-Deploy container and checked SHA-256 `700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7`. `/tmp/barrels-devtest-ca.crt` is that invocation's temporary path, not a persistent runtime file or authorization for another execution.

```sh
API_RELEASE_MODE=maintenance API_SCHEMA_POLICY=apply node /app/apps/api/dist/database/migrate-devtest-v19.js \
  --execute-devtest-v19 --writers-excluded \
  --ca-file /tmp/barrels-devtest-ca.crt
```

The shell example above documents the underlying CLI, not a compound Railway command to paste. The failed 2026-10-19 attempt (`4d762f12-6a00-46a4-8042-9890334f19a2`) used `node -e '<CA bootstrap>' && ...`; its logs showed only CA validation. A direct argv replay reproduces exit 0 with zero CLI calls because `&&` and the migration tail are arguments to Node, not shell operators. Deployment SUCCESS therefore did not establish migration execution. Read-only inspection confirmed intact LEGACY v18 with no partial v19 objects, and Pre-Deploy was removed. Do not retry that invocation or redeploy its stored configuration.

Corrected local preparation is retained outside Git under `C:\Dev\BarrelHub-ReleaseArtifacts\v19-b3ab71efb5686f4f9d5e37afb1653b5442b181d9-20261018-183851-ff8ccc5b\invocation-fix-20261019`. `prepare-v19-predeploy.cjs --ca-file <approved-public-CA>` produces the reviewed `predeploy-command.json`: one `node -e` expression, no trailing shell operators or environment assignments. It validates the pinned CA and validity dates, creates the exclusive 0600 temporary CA file, invokes the absolute CLI path exactly once using `spawnSync(process.execPath, argv)` with maintenance/apply scoped to that child, and propagates failure, signal and UNKNOWN outcomes without retry. Exit 0 additionally requires the CLI's exact PASS/schema19/no-HTTP/no-workers receipt. No raw child error/output or environment is logged.

`verify-v19-predeploy.cjs <approved-public-CA>` passed 11 synthetic cases against the existing approved API image, with networking disabled, a read-only root, temporary `/tmp` and no host mounts or credentials. It covers the old false-success reproduction, direct/shell invocation of the correction, exit 7 propagation, UNKNOWN without retry, CA failure before child execution, non-overwrite, missing success receipt, child termination, and actual CLI target rejection before connection. The CLI exists at `/app/apps/api/dist/database/migrate-devtest-v19.js` and the correction works from `/tmp`. These are invocation tests, not a hosted migration retry or v19 acceptance.

The separately authorized controlled retry used the generated command and 300-second timeout after the required v18/maintenance/old-writer checks. It completed once, and both temporary settings were removed. The database is now v19: do not execute this v18-only entrypoint again. A future COMMIT UNKNOWN in any separately authorized migration requires read-only state inspection, never automatic replay.

`--writers-excluded` is an explicit operator acknowledgement, **not** a database fence or proof of provider controls. The CLI requires `API_RELEASE_MODE=maintenance`, `DATA_STORE=postgres`, the exact Railway IDs, and explicit per-process `API_SCHEMA_POLICY=apply`. Verify/absent policy rejects execution. No persistent environment change is made by the command. A separate read-only state check must precede execution; a rerun against v19 is rejected, not silently replayed.

The CLI loads no AppModule, HTTP server, configuration-file loader or delivery/attachment worker. It pins CA and hostname verification with `rejectUnauthorized=true` and rejects connection/TLS override parameters. It uses only the existing v19 function under an advisory transaction lock, validated runtime DB/server version, existing LEGACY v18 classification, DDL/security verification and one transaction. It does not rerun v1-v18 migrations, seed data, backfill cycles or dispatch notifications. Output is fixed JSON codes, never raw PostgreSQL errors or stack traces.

## Controlled release sequence — reference after completed deployment

1. Close the isolation gate. Confirm the exact approved new commit/artifact, public CA, operator test account, and all controls below. Any unknown control is STOP. No full v18/Vault recovery is required for disposable Development/Test data.
2. In Development/Test only, disable autodeploy on both services and exclude queued/concurrent deployments. Read Source/Deploy/Networking settings and final deployment-resolved Dockerfile/start commands; do not infer these from repository files. Confirm restart policy, overlap and drain timeouts, and that no previous deployment can restart or be automatically restored. Resolve the empty pending-work discrepancy before proceeding.
3. Deploy the reviewed API artifact in maintenance (`API_RELEASE_MODE=maintenance`, normal schema policy `verify`). Its liveness can be healthy without DB/AppModule; business and direct API routes return 503. Verify both public API and Web-proxy mutation attempts are rejected. A Web maintenance page alone is insufficient.
4. Require all previous API deployments/replicas REMOVED, not sleeping, and no restart/rollback/queued path selecting them. Confirm old accepted requests/workers finished or were terminated with transaction outcomes inspected. Accepting test-data loss does not permit migration while old writers remain. A separately authorized, aggregate-only inspection of Dev/Test connections/active/prepared transactions is required at this live gate. Do not terminate unrelated/provider sessions. Unknown writers or incomplete drain: STOP.
5. Execute the one-shot command above while the main maintenance process remains active. Require exit 0 / PASS and separately verify LEGACY v19 ledger/security. Never run normal HTTP startup with `apply` as the migration mechanism.
6. Publish matching Web; switch API to normal with `API_SCHEMA_POLICY=verify`. Keep general external mutation ingress closed and allow only operator acceptance traffic through the verified Edge Rules configuration recorded above. Normal boot itself does not preserve maintenance. Do not add a permanent service or expose an unguarded preview route. Keep Push delivery and attachment processing/cleanup disabled during migration/acceptance; their later enablement requires verified Storage binding and explicit release acceptance.
7. Smoke tests on synthetic accounts/tasks: readiness protocols `reassign-v19-uuid-v1` and `reassignment-terminal-v1`; login/session/logout; Task list/details; revoked Location access and wrong assignee denied with no writes; overdue ASSIGNED BLOCK and fulfillment restrictions; reassignment UUID retry/terminal reconciliation; ledger/RLS/ACL/cycle integrity. Test cached Web/new Web, refresh/suspended PWA/multiple tabs; incompatible reassignment must fail safely, no legacy fallback. Never clear unresolved browser operation UUIDs to force success. Check errors/outbox without dispatching real notifications.
8. Reopen external access only after acceptance. Preserve the deployment/version evidence and final non-secret settings. Re-enable automation only for the approved source after review. No Client Production/Commercial branch or service change.

Planning downtime: 20–40 minutes after preparation, not a measured SLA. No new permanent services or recovery projects. Build/runtime usage still follows the existing provider plan.

## Recovery and current control limits

Before v19 commit, confirmed rollback retains v18. After v19 commit, old Slice 1 API is not compatible: keep maintenance and recover with an approved v19-compatible artifact or separately reviewed fix. An explicitly authorized future test-data rebuild is an alternative; it is not an automatic reset or schema downgrade. Full-state Client recovery rules remain unchanged.

`COMMIT_OUTCOME_UNKNOWN` means COMMIT may have succeeded: STOP, inspect state read-only, never retry blindly. `CONNECTION_LOST_STATE_CHECK_REQUIRED` similarly needs a state check. Only `INTERRUPTED_ROLLED_BACK` / `MIGRATION_FAILED_ROLLED_BACK` report confirmed explicit rollback. Failed binding/policy/CA checks occur before connection.

Latest inspected release state: both services online, one replica each, source `codex/devtest-v19-release` at the approved SHA; API/Web watch paths `/apps/api/**` and `/apps/web/**`. No pending work was reported after release; the former empty-patch discrepancy is not a current blocker. API restart policy is NEVER. API start command is normal/verify with delivery/attachments disabled as recorded above. The Web config-file override resolves to Caddy; its private proxy reached the ready API. Historical serialized Web metadata (`pnpm --filter @barrels/web dev`) alone must not be treated as effective runtime evidence. No broad restart/rollback guarantee or future release authorization is inferred from these observations.

## Local validation evidence

The candidate passed 204 tests across eight focused/regression suites, with zero failures or skipped tests. Native PostgreSQL tests used a disposable PostgreSQL 17.11 cluster marked `bh103.disposable_cluster=on`, published only on loopback; the blockage-review suite also includes its existing PGlite fixture. Coverage includes v18-to-v19 success, wrong target/schema rejection, interrupted migration rollback, lost COMMIT acknowledgement, verify-only startup, release maintenance/drain and BLOCK/fulfillment compatibility. API typecheck and build passed using installed local tools. The disposable cluster was removed after testing. These results do not prove provider controls or hosted acceptance.

No hosted migration/deployment/service stop/configuration change is authorized by this document. Local tests and implementation are not Product Owner acceptance or promotion authorization.
