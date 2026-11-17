# Instance registry

## Update Manager close-out service snapshot

Observed during the 2026-11-18 Desktop delivery (Europe/Bucharest). Each listed service was `SUCCESS` and kept the same deployment through the Desktop-only release. All three environments had zero pending Railway work. DevTest and Client API commit metadata was read back by those exact deployment IDs during close-out. This dated snapshot does not replace a fresh preflight or certify data recovery.

| Instance | API commit and deployment | Web commit and deployment |
| --- | --- | --- |
| Development/Test | `56494d3889360f4795ccc93d04aaf73e93e412e5` · `9955856d-ab23-4049-8228-8552cd8012b2` | `b11f5ff60486771beafc87734e4f55bef94d020d` · `6295f3fd-6144-4455-a10b-a34a9009f9bc` |
| Client Production | `56494d3889360f4795ccc93d04aaf73e93e412e5` · `f312e218-3f3a-4c7c-a160-d51bad65a1ef` | `2bdd69898676d6129fb0fd9cca08e9769fcc5f91` · `9c8de668-3bb9-44a1-a912-acd2b32ab1f8` |
| Report & Track Commercial | `70ec476ccbc87f20f92b3692dec3d8181b0bf664` · `5199ccf9-5f2e-4da0-a653-a3f8c3dcb04f` | `1b91a58c6ec763222b8a13518cacca103efb5445` · `f72bc053-5d42-47b0-8aeb-bfb9dd6dc6dd` |

The matching Commercial API and Web journal receipts are VERIFIED_SUCCESS. The three selectors reported all configured updates up to date. The [Desktop release record](UPDATE-MANAGER-API-DURABLE-PROGRESS-20261117.md#evidence-based-ux-desktop-delivery--2026-11-18) and [close-out](../tools/update-manager-browser/README.md#technical-and-operational-close-out) separate the Desktop SHA from hosted application versions. Earlier state, eligibility and setup entries below are historical. Project, environment and service bindings remain as listed in this registry.

## Commercial cold-proof correction — 2026-11-17

Read-only inspection still finds G1 e24 / 7b8d1ebb / 577f833c administratively stopped, zero running replicas and unchanged Web f72bc053/1b91a58. The [cold-only verifier correction](COMMERCIAL-COLD-STOP-PROOF-20261117.md) passed locally and on fresh read-only provider evidence. No new API generation, Stop/Remove, hosted change or journal supersession occurred; original UNKNOWN SIGNAL is retained. Exact corrected Desktop delivery belongs to its protected receipt. The new proof does not certify graceful closure or the owner's future 70ec476 update.

## Commercial API cold Stop — historical state, 2026-11-17

The separately authorized single Stop of e24 deployment 7b8d1ebb-a997-4ddb-9983-0dc8c510c8e8 was acknowledged. Provider observation at 20:13 Europe/Bucharest reports deploymentStopped=true, original replica 577f833c-65c7-4f18-9019-3d8f7a451985 STOPPED, and the same G1 entry retained in activeDeployments/SUCCESS. No new API deployment exists; current API recovery/readiness is BLOCKED. [The actual recovery record](COMMERCIAL-COLD-RECOVERY-STOPPED-20261117.md) supersedes earlier RUNNING and preparation estimates. Commercial Web remains f72bc053/1b91a58; DevTest/Client service IDs/deployments remain unchanged and online. Installed manager remains 466676a; f63ec923 SIGNAL UNKNOWN and its journal are unchanged. Stop must not be repeated.

## Update Manager native Desktop delivery — 2026-11-17

Update Manager 466676ab9d81005725d34e32256f84e79e3a3581 is now published on its dedicated branch and installed side by side, with a452 retained for Desktop rollback. The [delivery record](UPDATE-MANAGER-NATIVE-DESKTOP-DELIVERY-20261117.md) confirms preserved real journal/DPAPI and unchanged histories for all six hosted services. Commercial remains e24a1e8 at original G1 7b8d1ebb/replica 577f833c, with unchanged Web 1b91a58; five saved settings are not its effective configuration. The historical f63ec923 attempt remains STOPPED/SIGNAL UNKNOWN with no supersession table or downstream claim. Baseline recovery and candidate installation are prepared only, not performed or authorized by this delivery.

## Commercial automatic API preparation — current follow-up, 2026-11-17

The [local native successor](UPDATE-MANAGER-NATIVE-AUTOMATION-20261117.md) is implemented/tested but unpublished/uninstalled. Read-only observation still finds e24a1e8 at original deployment 7b8d1ebb/replica 577f833c RUNNING and unchanged Web 1b91a58; its effective pnpm/no-drain configuration is not changed by saved next-deployment settings. The historical f63ec923 operation remains STOPPED with SIGNAL UNKNOWN and no downstream claims, and its real journal is unchanged. Three locations and three Push subscriptions remain; task/delivery/attachment workload is absent at inspection. Native baseline recovery, administrative supersession and the owner's later 70ec476 update are separate future actions. No hosted instance, Desktop installation or real-journal state was changed by this task.

## Commercial first API attempt — 2026-11-17

Authenticated read-only observation at 17:29 Europe/Bucharest confirmed the same API e24a1e8, deployment 7b8d1ebb-a997-4ddb-9983-0dc8c510c8e8, replica 577f833c-65c7-4f18-9019-3d8f7a451985 RUNNING, direct/proxy readiness PASS and unchanged Web 1b91a58. Attempt f63ec923-6ac8-4047-b802-e3a8341ab87b is STOPPED/RECONCILIATION_REQUIRED with one UNKNOWN SIGNAL and no REMOVE/DISPATCH. [The incident and local correction](UPDATE-MANAGER-API-ASSISTED-TIMEOUT-20261117.md) supersede the earlier setup readiness; no hosted modification, Desktop replacement or real-journal write occurred during diagnosis. OS-process continuity/no-effect remains unproven, so another attempt stays BLOCKED.

## Commercial API initial configuration — 2026-11-17

The separately authorized [initial setup](COMMERCIAL-API-USER-SETUP-20261117.md) saved only five next-deployment API lifecycle settings: direct Node start, `/api/v1/health/ready`, health timeout 300 seconds, drain 60 seconds and overlap 0. No deployment occurred: API remains e24a1e8c81245eeaf079917c59baa5cb4422b29b, deployment 7b8d1ebb-a997-4ddb-9983-0dc8c510c8e8, replica 577f833c-65c7-4f18-9019-3d8f7a451985; its effective old manifest is unchanged. Commercial Web remains 1b91a58c6ec763222b8a13518cacca103efb5445, deployment f72bc053-5d42-47b0-8aeb-bfb9dd6dc6dd. Installed manager a452f9a has local Commercial execution opt-in and a preserved core-v5/API-v1 journal with zero API attempts. The 17:08 preflight passed all required checks for the owner to initiate exact 70ec476; this does not claim an installed candidate, completed shutdown or FULL RESTORE PASS. Other instance bindings and hosted configurations were not changed.

## Update Manager distribution scope — 2026-11-14

Update Manager is the preferred distribution tool only for supported and eligible updates; use the [standard workflow](RELEASE-ROLLBACK.md#update-manager-standard-distribution-workflow) and revalidate the exact target before each authorized action. A real Development/Test Web operation and the exact Client iPhone Web operation have VERIFIED_SUCCESS evidence; this does not establish general eligibility for either instance. Client Production contains real data and Storage, and its exact iPhone exception does not waive recovery requirements for other changes. Commercial remains separate; only its exact iPhone operation now has VERIFIED_SUCCESS and Product Owner physical iPhone PASS. This does not validate other Commercial updates or full data restoration. The instance bindings below remain distinct.

## Approved Update Manager read-only targets — 2026-11-07

The Product Owner approved only status, deployment history and non-sensitive metadata reads for the exact project/environment/API/Web bindings below. This is not deployment, redeploy, rollback, settings or database authorization. The executable registry is `apps/api/src/update-manager/approved-read-only-targets.ts`; the synthetic fixture remains separate. Provider identity and access must still be checked. Active deployment remains UNKNOWN unless independently evidenced.

| Instance | Project ID | Environment ID | API service ID | Web service ID |
| --- | --- | --- | --- | --- |
| Development/Test | `a7e9f609-19e0-43c6-bb00-0f2b0f3e6941` | `d1e67287-4880-47c7-aae5-f98f48141298` | `c1bb2912-88df-49d1-9d47-d8de2338050c` | `424378c4-f2a9-48b1-a95c-620871339aa8` |
| Client Production | `a8c01a79-56d9-4e44-a50b-b9f5d406b381` | `864f7470-3b98-467a-9f60-e0042c87df99` | `c0e77764-8416-4994-8c87-d42384cc60f8` | `e0d6b60a-98f9-443a-a48d-e12c2acf970e` |
| Commercial | `e46cb947-e96d-4fbe-8812-cefb98b64425` | `05f0f479-ad4a-4594-a747-465f008784bb` | `bd5c00ad-aaef-4c6f-b81b-9842d07dcd1d` | `a1c2b06e-bf2a-4ed2-bf83-d741bcd991c1` |


## Commercial Web update — 2026-11-14

For the unchanged Commercial project/environment/services above, Web is now 1b91a58c6ec763222b8a13518cacca103efb5445 (deployment f72bc053-5d42-47b0-8aeb-bfb9dd6dc6dd, confirmed SUCCESS); API remains e24a1e8c81245eeaf079917c59baa5cb4422b29b. Read-only SQLite confirms VERIFIED_SUCCESS for operation 0c4abf54-72c2-42f3-9443-767e4a722203, one dispatch and one reconciliation event. Physical iPhone PASS is a separate Product Owner confirmation. No reinstallation or rollback occurred during reconciliation. See the [canonical final record and evidence boundaries](COMMERCIAL-IPHONE-WEB-PREPARATION.md#final-reconciliation-and-iphone-acceptance--2026-11-14). The dated 2026-11-05 snapshot below remains historical; no schema, Storage, full-restore or other-instance status is advanced by this Web-only closeout.

## Client Production Web update — 2026-11-14

For the unchanged Client project/environment/services above, Web is now `2bdd69898676d6129fb0fd9cca08e9769fcc5f91`; API remains `155039f0f8dc0459cdfb87ae109901376e760b7f`. The existing iPhone operation reached **VERIFIED_SUCCESS**, with no duplicate deployment or rollback. See the [canonical final record](CLIENT-IPHONE-WEB-POLICY.md#final-reconciliation--2026-11-14) for deployment IDs, checks, physical acceptance and journal totals. The 2026-11-05 table below is retained as history; this Web-only result adds no new schema, backup or full-recovery evidence.

## Client Production recovery evidence — 2026-11-06

The v20 PostgreSQL archive and all 20 Storage objects are retained in the protected [backup location](BACKUP-RESTORE.md#client-production-v20-checkpoint-and-restore--2026-11-06). Isolated PostgreSQL 17 restoration succeeded only with Supabase Vault excluded; application login against the restored copy, original ownership and full Supabase recovery remain unverified. This is dated recovery evidence, not an assertion of current deployment or current data after 2026-11-06.


## Verified service snapshot — 2026-11-05

| Instance | Railway project | API and Web commit | Schema evidence |
| --- | --- | --- | --- |
| Development/Test | `a7e9f609-19e0-43c6-bb00-0f2b0f3e6941` | `ef323e859a961782b859a0b871447852e2a8b648` | Supabase `ogjorcenpvkrknjvarve`; ledger max 20, 20 entries, read-only query |
| Client Production | `a8c01a79-56d9-4e44-a50b-b9f5d406b381` | `155039f0f8dc0459cdfb87ae109901376e760b7f` | Supabase `hvpvodjhmmqklrgshwsw`; ledger max 20, 20 entries, read-only query |
| Report & Track Commercial | `e46cb947-e96d-4fbe-8812-cefb98b64425` | `e24a1e8c81245eeaf079917c59baa5cb4422b29b` | Supabase `iejwixsxkesqyfrwscdr`; LEGACY v20 verified at deployment |

All six latest Railway deployments returned SUCCESS. Source SHAs are service deployment metadata, not a claim that all product workflows passed. Dev/Test, Client and Commercial use distinct projects; never infer that an operation against one is authorized for another. Commercial API `bd5c00ad-aaef-4c6f-b81b-9842d07dcd1d` and Web `a1c2b06e-bf2a-4ed2-bf83-d741bcd991c1` are on branch `commercial/v20-tls-release-20261105`. Commercial's `DATABASE_TLS_MODE=verify-full`, `COMMERCIAL_STARTUP_MODE=verify-legacy-v20`, CA and Push settings were recorded during release; current secret values were not read. Historical entries below remain dated evidence.


## Development/Test v20 — deployed, partial acceptance, 2026-10-20

Approved API/Web SHA `eec13557b18b2f0b055099a633d81e29453c4cf9` is deployed from `codex/devtest-v20-release` to `talented-wisdom`, project `a7e9f609-19e0-43c6-bb00-0f2b0f3e6941`, environment `d1e67287-4880-47c7-aae5-f98f48141298` (provider name `production`, logical Development/Test). API service `c1bb2912-88df-49d1-9d47-d8de2338050c`, deployment `2a4e1949-5e58-4561-b0df-1cbeec1a77b8`, is normal/verify; Web service `424378c4-f2a9-48b1-a95c-620871339aa8`, deployment `3d97c7f7-b8da-40b2-a008-fc2d260a7fd3`, is online. Supabase `ogjorcenpvkrknjvarve` is LEGACY v20; private bucket `barrels-hub-attachments` remains the configured Storage binding. Migration, preserved-data checks and scoped RLS/ACL/integrity verification passed. No Storage or role change is claimed outside the approved v20 migration.

**DEPLOYED, PARTIAL ACCEPTANCE, not fully accepted.** Slice 3–5 are deployed. Direct/proxied readiness and existing-session refresh passed smoke checks; authenticated justification request/response, participant Inbox, managerial analysis/multiple clarification rounds, retry/concurrency and revoked-access/changed-cycle acceptance are NOT EXECUTED / BLOCKED, not PASS. Product Owner deferred further manual acceptance to resume separately scoped development. Older BLOCK/fulfillment/revoked-access acceptance remains incomplete. The [canonical v20 record](DEVTEST-V19-RELEASE.md#deployed-v20-state-and-development-handoff--2026-10-20) lists exact gaps and distinguishes earlier v19 evidence.

API/Web autodeploy remain disabled. Both services retain enabled temporary Edge Rules: priority 10 Allow operator IPv4 `95.76.72.144` (verified at activation), priority 20 Block 403 for all other public sources/all paths, including IPv6; private networking is separate. General access has not reopened. API overrides `WEB_PUSH_DELIVERY_ENABLED=false ATTACHMENTS_ENABLED=false` keep Push delivery and attachment API/processing/cleanup disabled. Temporary Pre-Deploy migration command and timeout are absent. Old v19 writers were zero at the migration gate. Do not select an incompatible v19/v18 binary, rerun migration or enable controls/workers without separate authorization.

Product Owner accepts disposable Dev/Test data and waived full v18/Vault recovery for this release only; no reset/deletion or current full-state backup is certified. Cross-instance isolation was confirmed by Product Owner through Railway; this documentation closeout does not re-inspect providers or extract other-instance identifiers. Client Production and Commercial remain unchanged. Older local-only/blocker sections below are historical snapshots superseded for current Dev/Test by this record.

This is a safe deployment registry and reusable template. No live infrastructure was inspected at its initial creation on 2026-09-09; later dated evidence and the 2026-10-03 Development/Test v18/Slice B and Slice C close-outs are recorded below. `UNVERIFIED` means current evidence is unavailable; it does not mean a check passed, failed or that a resource exists. Older sections are historical snapshots, not current deployed-SHA claims.

The [source observation](AI-PROJECT-CONTEXT.md) records a verified Git source SHA separately. Do not copy it into a deployed-SHA field without checking deployment evidence. [Slice 5](SLICE-5-BRANDING-PROFILES.md) branding capability is deployed and accepted on Development/Test using the missing-selector `barrel-hub` default. The explicit Report & Track profile has local validation only; no hosted Commercial instance is asserted.

## Slice 2A local candidate — 2026-10-17

`codex/slice-2a-assignment-persistence`, based on `31607dff90a060b0f830e8830bc2c002a480f8fe`, contains the local v19 persistence/idempotency candidate. No hosted database, Railway service, environment variable, Client Production or Commercial target was accessed or changed for this implementation. Disposable synthetic PostgreSQL and loopback-only recovery API startup are local evidence only. There is no new deployment SHA/schema claim; last verified Development/Test remains API `c967a34ccf9f3d6b51b0c36ab9bd5bf98cf9c2e4`, Web `00a2621e17685834ab10763fd79abf13d43159b6`, LEGACY v18.

Slice 1 API deployment/safe smoke and Product Owner login/Task-list checks remain PASS, BLOCK UI action visible; full manual functional acceptance stays DEFERRED until the complete MVP. v19 hosted release remains separately gated by fresh backup/isolated restore and preservation of an approved v19-compatible recovery artifact; old Slice 1 API cannot read the new ledger. See [local validation](PROJECT-CURRENT-STATE.md#slice-2a-local-persistence-candidate--2026-10-17). No commit, push, hosted migration, deployment or historical notifications are authorized by this record.

The reconciliation extension is implemented locally only: operation receipts COMPLETED/ABORTED, durable same-ID fencing, recovery independent of the ordinary form, delayed-response protection and authorized canonical refresh. API gate: 44 files / 1248 PASS / zero skips; Web: 2 files / 171 PASS / zero skips; API/Web typecheck/build and populated terminal-state synthetic restore/startup PASS. The pre-commit review verified 36 candidate files (30 modified, six new, including the authorized controller addition) with an initially empty index. The Product Owner subsequently authorized one local implementation commit only; obtain its identity and working-tree state from Git. Hosted deployment/migration remains explicitly BLOCKED pending separately approved compatibility, old-writer quiescence, cache/in-flight handling, fresh backup/restore and approved immutable recovery artifact. The last verified hosted SHAs/schema and deferred full manual acceptance above remain unchanged.

## Existing and planned instances

### Slice 2B.1 local guard — no hosted change

Slice 2A is committed locally at `968a563f5ba5a0f3dbb2a26c431b989797500487`. Subsequent local Slice 2B.1 corrections add the exclusive `/api/v1/requests/tasks/:taskId/reassign-v19` Web/API route and incompatible-server recovery guidance. Real old/new HTTP routing tests use disposable v18/v19 PostgreSQL only. No hosted database, Storage, Railway, environment variables, branches or deployed services are changed. The new route prevents unsafe reassignment execution on old API; it does not make reassignment available there or resolve cached-client, old-writer and recovery release gates. Hosted readiness remains NO; see [local guard state](PROJECT-CURRENT-STATE.md#slice-2b1-local-mixed-version-reassignment-guard--2026-10-17).

Local Slice 2B.1 evidence: 1250 API and 176 mounted Web tests PASS with zero failures/skips; final affected API file rerun PASS; API/Web typecheck/build PASS. PostgreSQL 17.11 was owned/disposable/loopback-only with inherited live-capable credentials removed. This records local technical validation only; it does not supersede deployed SHAs/schema or the deferred full manual MVP acceptance.

**Historical Slice 6A close-out, recorded 2026-09-10 — MANAGED CLEAN CANDIDATE IMPLEMENTED / DEVELOPMENT/TEST LEGACY COMPATIBILITY AND HOSTED RUNTIME PASS:** API SUCCESS at application `f4531224ce9e8fb4cfda5cebc94b0bb10086fb62` with `DATABASE_PROVIDER_PROFILE` NOT SET; Web skipped this commit and remained active/unchanged. Independent read-only verification confirmed unchanged LEGACY schema v17, ledger and representative data, with no migration or bootstrap. See the [dated evidence and limits](#developmenttest-slice-6a-close-out). Earlier Slice 1–5 records remain historical evidence. Real Supabase managed CLEAN certification remains **NO**; the Commercial Supabase project is **NOT YET CREATED / NOT YET INITIALIZED**. No live infrastructure was accessed during that documentation close-out.

| Field | Development/Test | Existing Client Production | Report & Track Commercial | Future customer Production |
|---|---|---|---|---|
| Instance | Development/Test | Existing client | Commercial Clean, planned | Template only; no customer/resource asserted |
| Purpose | Functional validation and stabilization | Existing client's operational work | Configure and present the product with prospective customers | Independent customer operations |
| Brand profile | **`barrel-hub` via missing selectors; hosted default presentation PASS**, Slice 5 Product Owner evidence | `barrel-hub` intent; preserve legacy; deployed presentation UNVERIFIED | `report-track` implemented and locally validated; hosted instance NOT yet deployed | `report-track` intended unless separately approved; UNVERIFIED |
| Environment classification | DEVELOPMENT/TEST | EXISTING CLIENT PRODUCTION | COMMERCIAL PRESENTATION, planned | CUSTOMER PRODUCTION, planned |
| Git SHA — source release / deployed Web / API | All `b3ab71efb5686f4f9d5e37afb1653b5442b181d9`; deployed, partial acceptance; restricted test access | UNVERIFIED / UNVERIFIED | UNVERIFIED / UNVERIFIED | UNVERIFIED / UNVERIFIED |
| Schema version — live database | LEGACY v19, ledger 1–19; migration and RLS/ACL/integrity verification PASS | UNVERIFIED | Not reverified by this Dev/Test handoff; older creation/provisioning statements below are historical | UNVERIFIED |
| Deployment/recovery verification date | v19 release/handoff 2026-10-19; pre-v18 database-only recovery evidence remains historical, not a v19 backup | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Database isolation status | UNVERIFIED | UNVERIFIED | UNVERIFIED; separate database required | UNVERIFIED; separate database required |
| Storage isolation status | UNVERIFIED | UNVERIFIED | UNVERIFIED; separate Object Storage required | UNVERIFIED; separate Object Storage required |
| Notes | Accepted pre-v18 checkpoint `pre-v18-20261002-121523` restores v17 and is DB-only, restore-tested; Object Storage binaries excluded. Earlier checkpoints preserved. Provider name `production` is not Client Production | Protected target; dedicated update workflow and fresh verification required | Commercial Supabase project NOT YET CREATED / NOT YET INITIALIZED; no real Administrator provisioned; managed candidate NOT REAL SUPABASE CERTIFIED | Create a distinct evidence-backed record per future customer |

The Development/Test release/schema cells above reflect the 2026-10-19 handoff. Non-Development/Test provisioning/planning cells preserve older snapshots and are not current assertions that Commercial does not exist; Product Owner identifies it as an existing disposable-test-data instance that must remain untouched. No Client Production/Commercial infrastructure was inspected or changed for this handoff. Historically documented public/provider identities are in [ENVIRONMENTS.md](ENVIRONMENTS.md). Future instances have no invented service IDs, endpoints or credentials.

## Development/Test BLOCK authorization security release — 2026-10-17

**DEPLOYMENT / SAFE SMOKE PASS; PRODUCT OWNER LOGIN / TASK-LIST CHECKS PASS; BLOCK ACTION VISIBLE. FULL MANUAL FUNCTIONAL ACCEPTANCE DEFERRED UNTIL COMPLETE MVP IMPLEMENTATION.** Deployment was verified at approximately 11:28 UTC (14:28 Europe/Bucharest); subsequent limited manual evidence was supplied by the Product Owner for this documentation closeout. Only Development/Test was released. Clean `feature/task-deadline` at approved `c967a34ccf9f3d6b51b0c36ab9bd5bf98cf9c2e4` had direct parent `00c8b383a155cec53b12f74572d5964dad96ef5a`; remote matched that parent immediately before the normal one-commit push and matched the approved SHA afterward. The six reviewed Slice 1 files introduce no migration or deployment/configuration changes. Retained local validation: 37 API suites / 1104 tests, no skips, disposable PostgreSQL concurrency/rollback coverage, API typecheck/build PASS.

Live target: Railway project `talented-wisdom` (`a7e9f609-19e0-43c6-bb00-0f2b0f3e6941`), provider environment `production` (`d1e67287-4880-47c7-aae5-f98f48141298`). Both services track `feature/task-deadline`; no staged configuration changes were returned by describe-environment or get-staged-changes.

| Service | Verified deployment evidence |
|---|---|
| API `c1bb2912-88df-49d1-9d47-d8de2338050c` | Auto-deployment `0ef3e9eb-4b29-4e20-8d96-58e3368d971b` SUCCESS, commit metadata `c967a34ccf9f3d6b51b0c36ab9bd5bf98cf9c2e4`, one running replica |
| Web `424378c4-f2a9-48b1-a95c-620871339aa8` | Candidate `ba7f5276-6302-4626-8669-f440d20601ce` SKIPPED by `/apps/web/**` watch scope; active `0274d529-2b73-4daf-af81-0b94335c5e93` SUCCESS at `00a2621e17685834ab10763fd79abf13d43159b6`, one running replica |

API health at 11:27:31 UTC returned HTTP 200 with `status=ok`, `storage=postgres`, `persistent=true`. API logs confirmed PostgreSQL/schema v18 ready at 11:27:25 UTC and successful Nest startup at 11:27:26 UTC; no warnings/errors were observed in the reviewed runtime window. Web root and `/assets/index-CD5DN_Z8.js` returned HTTP 200, login rendered with legacy branding and no observed browser warnings/errors, and unauthenticated `/api/v1/me` and `/api/v1/requests/tasks` returned 401 after deployment. Railway reported both services online, zero warning/critical notifications and zero recent failures. Its status API additionally surfaced an old empty staged-work item dated 2026-09-11, with zero changes; the dedicated staged-changes endpoint returned nothing staged. It was left untouched.

At the original deployment smoke gate no designated synthetic account was available, so Codex left authenticated checks pending. The Product Owner subsequently supplied manual verification of authenticated login and the Task list and confirmed that the BLOCK UI action is visible. This supplied evidence does not certify session persistence/renewal, Task detail, authorized/revoked-access BLOCK execution, fulfillment or application Inbox/Web Push end-to-end behavior. Full manual functional acceptance is DEFERRED until the complete MVP is implemented. Codex performed no Task/access edits, notification tests, direct database connections, migrations, environment-variable changes or manual redeploys during the release or documentation closeout. Normal pre-existing background processing was not independently audited for notification delivery.

Rollback evidence: previous healthy API `6109e9a8-ae70-45e1-9400-78715d6888f2` and Web `0274d529-2b73-4daf-af81-0b94335c5e93`, both at `00a2621e17685834ab10763fd79abf13d43159b6`, were identified and Railway reported them rollback/redeploy-capable before release. No rollback was executed. Any recovery needs an explicit target-specific decision under [release/rollback](RELEASE-ROLLBACK.md), including the security exposure of restoring the older BLOCK authorization; code rollback is not database recovery. The protected pre-v18 checkpoint remains historical v17/database-only and excludes later v18 actions and Storage binaries; no new backup was created or claimed.

Read-only before/after checks confirmed Client Production and Commercial service source branches and active deployment IDs unchanged. Their branches remain `owners-release` and `commercial/simple-supabase`; neither was pushed or deployed. No Slice 2 work was started.

## Development/Test Slice C close-out

**2026-10-03 — SLICE C CLOSED / C1 AND C2 IMPLEMENTED, DEPLOYED AND PRODUCT OWNER MANUAL ACCEPTANCE PASS.** Shared `feature/task-deadline` was verified clean and equal to origin at accepted application `00a2621e17685834ab10763fd79abf13d43159b6` before this documentation commit. Documentation advances Git source only, not the deployed application SHA. Scope is Development/Test only; Client Production and Commercial records/targets are unchanged.

The prior promotion verified project `talented-wisdom` (`a7e9f609-19e0-43c6-bb00-0f2b0f3e6941`), environment `production` (`d1e67287-4880-47c7-aae5-f98f48141298`), Web/API source `feature/task-deadline`. Accepted API deployment `6109e9a8-ae70-45e1-9400-78715d6888f2` and Web deployment `0274d529-2b73-4daf-af81-0b94335c5e93` both succeeded at `00a2621e17685834ab10763fd79abf13d43159b6`. API health HTTP 200 reported PostgreSQL/persistent, startup confirmed v18 and successful Nest start; Web root/current JS returned HTTP 200. No important startup/runtime errors were observed; Web had only nonblocking Docker/Caddy warnings. The Product Owner supplies final runtime confirmation at the same SHA/schema. No additional migration, manual DB mutation, manual redeploy or configuration change occurred. This close-out does not connect to the database.

Manual **C1 PASS** covers same-Task resolution correction, shared Inbox/Task detail review and BLOCKED clarification UX/deadlines. Manual **C2 PASS** covers acceptance plus linked follow-up, shared review UI, refresh/no duplicates, operational/open Request, separate Task report rows, one Request report row and role visibility/authorization. This is explicitly supplied acceptance, not inferred from deployment SUCCESS or a blanket all-workflow certification. [Feature behavior and limits](TASK-FOLLOWUP-PERSISTENCE-V18.md) remain authoritative: independent Problem Reports only, strict linear chain, sole `assignedTaskId` pointer, unchanged review authority, Executive/exact Division Manager follow-up authority, minimal read-only capability, unchanged report columns and unsupported memory mutation (503).

Retained technical evidence: six PostgreSQL 17.11 API files / 152 tests, zero failures/skips, including capability, Task read, C2A atomicity/idempotency/concurrency, C1 and Slice B; PGlite 118 PASS; Web regressions 305 PASS plus 94 follow-up/correction/date tests each under Bucharest and UTC; API/Web typecheck/build, diff review and secret scan PASS. Disposable test resources were removed. Expensive tests were not rerun for this docs-only close-out.

Existing watch patterns `/apps/api/**` and `/apps/web/**` imply docs-only pushes should skip both services; this must be observed after push, not assumed as runtime evidence. Project Sources refresh is pending after this commit. Protected pre-v18 recovery evidence remains unchanged: it restores v17, excludes Storage binaries and does not preserve later v18 actions.

## Development/Test v18 and Slice B close-out

**Close-out date: 2026-10-03 — V18 + SLICE B CLOSED / PRODUCT OWNER MANUAL ACCEPTANCE PASS.** Only Development/Test is in scope. Real Git preflight confirmed shared `feature/task-deadline` at `01fe53e54cf706687eb549b9bb70f5e6119ee014`, clean and equal to origin. A later documentation commit advances source only; retrieve its exact SHA from Git, not from deployed-service metadata.

| Release component | Reviewed application commit |
|---|---|
| Slice A persistence/recovery foundation | `504266d81e1d9e379c34e8d44ce573328bbd60ea` |
| Slice B BLOCKED manager clarification | `897facb74e97da3f90d2636bc006d3f987a1ba57` |
| Create Request past-deadline feedback | `829ff8bf3d39267a860eb881010349e290cc00b4` |
| Task-flow deadline-feedback consistency | `01fe53e54cf706687eb549b9bb70f5e6119ee014` |

Read-only Railway inspection for this close-out confirmed project `talented-wisdom` (`a7e9f609-19e0-43c6-bb00-0f2b0f3e6941`), provider environment `production` (`d1e67287-4880-47c7-aae5-f98f48141298`), both services sourced from `feature/task-deadline`:

| Service | Accepted deployed SHA / observed state |
|---|---|
| Web `424378c4-f2a9-48b1-a95c-620871339aa8` | `01fe53e54cf706687eb549b9bb70f5e6119ee014`, SUCCESS; deployment `b0a66085-5077-46ad-9b5e-fe1941ecc967` |
| API `c1bb2912-88df-49d1-9d47-d8de2338050c` | `897facb74e97da3f90d2636bc006d3f987a1ba57`, SUCCESS; deployment `fc3b3eb3-f601-432a-bee5-bb1cbbbd2bb8` |

The different SHAs are legitimate: both later application commits changed only Web paths and API was correctly SKIPPED for each. Actual watch patterns remain `/apps/web/**` and `/apps/api/**`; AGENTS/docs-only promotion should skip both services. That future skip is an expectation until separately observed after push, not a replacement runtime SHA. No manual deployment or Railway configuration/variable change is part of this close-out.

Accepted promotion/database evidence, **not rerun during this docs task**: live schema max version 18, one v17 row, one v18 row; predecessor/operational-event objects, expected constraints/indexes and RLS verified read-only. v18 was applied through the authorized normal migration path, not manual schema/ledger mutation. The later Web-only promotion retained an identical 18-row migration-ledger fingerprint before/after; no additional migration ran. Web root/current JS asset returned HTTP 200 and no important build/runtime errors were observed during that promotion.

Product Owner acceptance supplied for this close-out: **Slice B manual PASS; past-deadline UX manual PASS; representative TaskDeadlinePicker flows PASS.** This is not blanket acceptance of every historic MVP checklist item. Technical evidence remains retained: Slice A disposable PostgreSQL/restore, PGlite, First Administrator, lifecycle/authorization and typecheck/build PASS; Slice B atomicity/idempotency/clarification authorization regressions PASS; final deadline UX Web regressions 327 tests / 11 files PASS, 19 focused tests each under Bucharest and UTC PASS, Web typecheck/build and diff review PASS. Expensive suites/drills were not rerun for documentation.

Recovery evidence is canonical in the [protected pre-v18 database-only checkpoint](BACKUP-RESTORE.md#developmenttest-pre-v18-database-only-checkpoint). It restores v17, excludes Object Storage binaries and does not preserve later v18 actions. This close-out performs no live database connection or mutation, no Client Production or Commercial access, and no Slice C implementation. Their state is not reverified or promoted by this record.

## Historical Development/Test recovery and deployment evidence — 2026-09-17

The preferred checkpoint and service SHAs below describe that date only; the later release/checkpoint records above supersede current-state interpretation without changing the historical evidence.

The Development/Test branch is `feature/task-deadline`. Its verified application/recovery source baseline for this checkpoint is `a85c01f43653937e96d91dbc46bed63cbe2ae9fe`, schema v17. Deployed API is `a85c01f43653937e96d91dbc46bed63cbe2ae9fe`; deployed Web is `bc9b126a1c20cff522aff1a37d2918fe67fd17a7`. Later docs-only commits may advance branch HEAD without changing this baseline or either deployed service SHA. Migration 17 provides `schema_initialization` provenance metadata with immutability and PostgreSQL security controls.

The preferred checkpoint at that date was `C:\Backups\BarrelHub\Development-Test\devtest-20260917-110700`, **VERIFIED DEVELOPMENT CHECKPOINT — DB RESTORE-TESTED / OBJECT STORAGE INTENTIONALLY EXCLUDED**. Tracked source archive, Git bundle, DB dump, migration ledger through v17, isolated DB restore, application-aware verification, `schema_initialization` v17 verification, checksum coverage/sidecar, ACL security after removal of the unresolved root-only SID and secret scan all passed. Previous backups remain preserved.

Development/Test contains 17 attachment metadata rows and 17 observed Storage objects. Their binaries were intentionally excluded as disposable test data with Product Owner acceptance. This checkpoint restores the documented source and database scope, but does not restore those 17 attachment binaries and must not be described as full Object Storage recovery.

The local encrypted archive `development-test-recovery-20260917-110700.7z` uses 7zAES and passed its local 7-Zip test with **Everything is Ok**. Google Drive encrypted-copy synchronization was confirmed by the Product Owner; off-site byte-level/hash identity was not independently reverified. This does not invent provider identities, claim independent Drive hash verification or Drive restore testing, or certify binary Storage recovery.

## Development/Test Slice 1 close-out

**Verification date: 2026-09-09; read-only checks completed at 14:37 UTC.** Scope: Development/Test only. Railway project `talented-wisdom` (`a7e9f609-19e0-43c6-bb00-0f2b0f3e6941`), environment `d1e67287-4880-47c7-aae5-f98f48141298`, has the provider label `production`; it is not Existing Client Production. No Client Production access or verification was performed.

### Verified source, deployment and schema

| Check | Dated evidence |
|---|---|
| Shared source | After `git fetch origin`, local and origin `feature/task-deadline` both equalled `e84673bbacf6998c1be4251917e6925ff59a46ac`; working tree CLEAN before close-out documentation edits |
| Promoted implementation | Slice 1 commit `49cc84edcd0027404477ffedad0d29d7dfe06868`, followed by backup-procedure documentation commit `e84673bbacf6998c1be4251917e6925ff59a46ac` |
| API deployment | Railway `@barrels/api`, deployment `b756e30d-2f17-4e57-8537-37c20d5279e6`: SUCCESS at `e84673bbacf6998c1be4251917e6925ff59a46ac` |
| API startup | Reviewed 125 runtime log entries in the 2026-09-09 14:09–14:15 UTC startup window. PostgreSQL connected and schema v16 ready at 14:11:45 UTC; Nest application successfully started. No important startup errors observed in that window |
| Web active deployment | Railway `@barrels/web`, deployment `926b6448-2225-4fc6-af10-7554ffddd84e`: SUCCESS at `f9d77c13d20234c61d93fb89b4f45bc32ab4c924` |
| Web for Slice 1 promotion | `e84673bbacf6998c1be4251917e6925ff59a46ac`, deployment record `c170c5d7-240f-4a3b-ac36-f6973c4e22ed`: SKIPPED. Verified watch path `/apps/web/**`; the promoted changes contain no `apps/web/` files. The existing successful Web deployment remains active |
| Live schema ledger | Authorized read-only query on Development/Test Supabase project `ogjorcenpvkrknjvarve`: `MAX(schema_migrations.version) = 16`; count of version 16 rows = **1** |

The schema query inspected only those two ledger values; no data or schema was modified. This evidence does not constitute a new database/Storage isolation audit. No manual deployment, redeployment or configuration change was performed during close-out.

### Accepted automated and manual evidence

Previously accepted automated evidence for Slice 1: focused tests, contracts build, API typecheck and API build **PASS**. Two full API runs each passed **98 files and 2,409 tests**, with **2 expected HEIC skips** per run. These suites were not rerun for the close-out Markdown changes.

**Product Owner manual acceptance, 2026-09-09 — PASS:**

- Created active persisted Location **Test Slice 1 / TS1** through Administration.
- Before granting user access, TS1 did not appear in the operational Request creation Location selector; existing authorized legacy Locations continued to appear. Creating a Location did not automatically grant operational access.
- After explicit authorized setup, TS1 became operationally visible and successfully participated in the Request/Task flow.
- A real Development/Test task displayed Location **TS1 — Test Slice 1**, Responsible Division **Sala de mese**, Responsible **Staff Barrels Pub**, and Status **Așteaptă preluarea**.

These are Product Owner observations, not additional manual tests performed during this documentation close-out. **Slice 1: persisted operational Location catalog — Development/Test PASS.** This acceptance does not establish Commercial Clean zero-location initialization or first-Administrator bootstrap; the [remaining implementation gaps](REPORT-TRACK-COMMERCIAL-CLEAN.md#current-implementation-gaps) still apply.

### Retained backup checkpoint

The accepted pre-promotion checkpoint is `C:\Backups\BarrelHub\Development-Test\Database\20260909-155703\`, containing `barrels-hub-devtest-db-20260909-155703.dump` and `backup-verification.txt`, outside Git. Archive status: **VERIFIED READABLE / NOT RESTORE-TESTED**. The [dated backup evidence](BACKUP-RESTORE.md#actual-backup-status--evidence-recorded-2026-09-09) records the checksum, catalog reconciliation and ACL verification. This is retained pre-flight evidence, not a new archive verification or restore test during close-out; object Storage backup remains separate.

## Development/Test pre-v17 recovery evidence

**Verified 2026-09-09 — PRE-V17 recovery evidence only.** The new Development/Test checkpoint is `C:\Backups\BarrelHub\Development-Test\Database\20260909-195222\`, containing `barrels-hub-devtest-db-20260909-195222.dump` and the non-secret `backup-verification.txt`. Status: **VERIFIED READABLE / RESTORE-TESTED**. See the [checkpoint details and checksum](BACKUP-RESTORE.md#pre-v17-developmenttest-recovery-checkpoint).

The full restore to a new owned disposable PostgreSQL **17.6** target exited **0**. Its ledger was **v16**, with exactly **one v16 row** and **zero v17 rows**; data, structure, constraints, indexes and sequences were verified. Disposable resources were removed, and archive/manifest ACLs were restricted to the operator, SYSTEM and Administrators. The earlier Slice 1 backup remains separate historical evidence.

This record does not advance the deployed Web/API SHAs or certify v17 deployment, Slice 2 Development/Test PASS or Commercial Clean deployment. Client Production remains unverified by this checkpoint. Object Storage recovery is separate and unchanged; runtime/schema verification after promotion must be recorded independently.

## Development/Test Slice 2 runtime failure and rollback

**2026-09-10 — Product Owner supplied runtime/database evidence; rollback initiated, runtime recovery not yet verified.**

| Check | Evidence / decision |
|---|---|
| Attempted Development/Test source | `2598470f2a12e9fdefe45d3bf1f086aac0e1e557`, including Slice 2 implementation `5da1919fb19c75ddb5f6e6377bcb3e4e7b07e02d` |
| API runtime | **FAILED / CRASHED**, in a crash/restart loop; `InitializationError: initialization_metadata_schema_invalid` |
| Reported stack | `verifyMetadataSchema`, `classifySchema`, `applyV17`, `DatabaseService.runSchemaMigrationV17`, `DatabaseService.transaction`, `DatabaseService.withInitializationLock` |
| Independent read-only database verification after crashes | `MAX(schema_migrations.version) = 16`; v16 rows = **1**; v17 rows = **0**; total ledger rows = **16**. V17 did **not** commit |
| Development/Test Supabase | Product Owner reports **ACTIVE_HEALTHY** |
| Authorized recovery | Reviewed history-preserving revert of Slice 2 application/test/helper changes, restoring exact content from `789fabf59f9effbd819123a09e398779e5d4e51f`; preserve the pre-v17 recovery checkpoint above |
| Recovery boundary | No database restore, ledger/metadata edit, manual migration, CLEAN initializer, Storage change or manual Railway action. No Client Production access or new claim about its state |
| Commercial Clean | **NOT deployed/verified**; clean initialization removed from restored source |

The failure record above was captured before recovery verification. **Subsequent Product Owner verification, 2026-09-10:** recovery accepted; API SUCCESS; Web SUCCESS with its rollback push skipped; database v16 with one v16 row, zero v17 rows and 16 total ledger rows. Representative counts remained 9 users, 4 Locations, 45 Requests and 34 Tasks, with active TS1. No data loss was reported. Recovered shared source is `02f4e19b0fbee2f196a86907ff9ae4897c042ab7`; this statement does not substitute a source SHA for separately verified service deployment metadata.

**Historical status before the second promotion:** Slice 2 was not yet deployed/accepted. The [compatibility investigation](SLICE-2-V17-COMPATIBILITY.md) records the subsequently reproduced Supabase `service_role` default-grant defect on the new v17 metadata objects and its fix. The successful second promotion is recorded separately below; Commercial Clean remains NOT deployed/verified.

## Development/Test Slice 2 close-out

**2026-09-10 — IMPLEMENTED / DEVELOPMENT/TEST PASS.** The Product Owner independently verified the following runtime/database evidence after the corrected second promotion. This documentation close-out performed no live database, Railway or Client Production inspection; no deployment ID or exact verification time was supplied.

| Check | Verified evidence |
|---|---|
| Shared source before close-out | After `git fetch origin`, local and origin `feature/task-deadline` both equalled `9735757244aa9aa32faab0f6330cac08f6401785`; ahead/behind 0 / 0, working tree CLEAN |
| Corrected API deployment | **SUCCESS**, application SHA `9735757244aa9aa32faab0f6330cac08f6401785` |
| API startup logs | PostgreSQL connected; schema v17 ready; Nest application successfully started |
| Web for corrected Slice 2 promotion | **SKIPPED**; existing Web remains **SUCCESS**. No new Web application SHA is asserted |
| Live schema ledger | Schema version **17**; v16 rows **1**; v17 rows **1**; total ledger rows **17** |
| Initialization provenance | **LEGACY**; initialization receipt exists; `baseline_id`, `baseline_checksum` and `baseline_version` are all **NULL**. Development/Test did not execute the CLEAN initializer |
| Historical v1–v16 ledger integrity | Before and after fingerprint: `465b534b4e8a99c31920ebc7d2688db9`. Historical versions/timestamps remained unchanged |
| Provider-grant hardening | `public.schema_initialization`: owner-only privileges. `public.schema_initialization_immutable()`: owner-only EXECUTE. No `service_role` privilege remains on either object |
| Representative business data | Before/after counts unchanged: users **9**, locations **4**, work_requests **45**, tasks **34**; TS1 remains present and active. No reported data loss. These observations do not claim a full business-data checksum comparison |
| Retained pre-v17 recovery checkpoint | `C:\Backups\BarrelHub\Development-Test\Database\20260909-195222\`; **VERIFIED READABLE / RESTORE-TESTED**; archive SHA-256 `B1B89F5DF11780E9C6A941357E8E94651AC982F17AFCB271403F1DEB07EB79FF`. Archive and manifest retained unchanged; [full backup evidence](BACKUP-RESTORE.md#pre-v17-developmenttest-recovery-checkpoint) |

The close-out documentation commit advances shared source only; it is **not** an API or Web deployed application SHA. Its documentation-only paths are expected to skip both API and Web deployment, leaving the successful API application at `9735757244aa9aa32faab0f6330cac08f6401785` active. That post-close-out skip is an expectation, not a new runtime observation.

The first failed attempt and verified v16 rollback above remain historical evidence. The accepted [fixed-implementation test evidence](SLICE-2-V17-COMPATIBILITY.md#validation-and-promotion-boundary) was not rerun for this documentation-only close-out. Commercial Clean infrastructure, managed-provider CLEAN execution, first-Administrator bootstrap, clean-start Web UX and Report & Track branding remain outside this acceptance. Client Production was not accessed or certified as v17; Object Storage recovery remains separate.

## Development/Test Slice 3 close-out

**2026-09-10 — IMPLEMENTED / DEVELOPMENT/TEST PASS.** The Product Owner independently verified the runtime and read-only database evidence below after Slice 3 promotion. This documentation close-out performed no live database, Railway or Client Production inspection. No deployment ID or exact verification time was supplied.

| Check | Verified evidence |
|---|---|
| Shared source before close-out | After `git fetch origin`, local and origin `feature/task-deadline` both equalled `5862d7dec85d6e678f9ba37aaf450f7e9f935636`; ahead/behind 0 / 0, working tree CLEAN |
| Slice 3 implementation / API application SHA | `5862d7dec85d6e678f9ba37aaf450f7e9f935636`, promoted from parent `9056f474a8ba2389390d0b21006b82d5bd3bb743`; API deployment **SUCCESS** |
| Ordinary API startup | **PASS**; runtime logs confirmed PostgreSQL connected, schema v17 ready and Nest application successfully started |
| Web for Slice 3 commit | **SKIPPED**; existing Web remains **SUCCESS**. No new Web application SHA is asserted |
| Live schema / provenance | Schema version **17**; v17 rows **1**; total ledger rows **17**; origin **LEGACY**. No schema migration occurred during this promotion |
| Bootstrap execution / account creation | First Administrator CLI **NOT EXECUTED**; no Administrator was created by bootstrap |
| Bootstrap audit verification | **0** events for action `user.first_administrator_bootstrapped` |
| Representative business data | Counts unchanged: users **9**, locations **4**, work_requests **45**, tasks **34**. This is representative count evidence, not a full business-data checksum comparison |
| Retained pre-v17 recovery checkpoint | `C:\Backups\BarrelHub\Development-Test\Database\20260909-195222\`; **VERIFIED READABLE / RESTORE-TESTED**; archive SHA-256 `B1B89F5DF11780E9C6A941357E8E94651AC982F17AFCB271403F1DEB07EB79FF`. Archive, manifest and ACLs untouched; no new backup/restore or archive verification during this close-out. [Full recovery evidence](BACKUP-RESTORE.md#pre-v17-developmenttest-recovery-checkpoint) |

Development/Test is intentionally **not a valid first-Administrator bootstrap target**: it is LEGACY v17 and must reject the CLEAN-only CLI. No bootstrap attempt or CLEAN initializer execution was needed for acceptance. Successful CLEAN bootstrap remains proven on disposable PostgreSQL **17.6** / PGlite targets through the [accepted test gate](MVP-TEST-GATE.md#report-and-track-slice-3-first-administrator-gate), including two full API runs of 101 files / 2634 passes / two known HEIC skips each. Those suites were not rerun for documentation changes.

The [approved design](SLICE-3-FIRST-ADMINISTRATOR.md) remains unchanged: explicit target/receipt binding, one-shot operator CLI, exclusive provisioning without ordinary writers/startup, one active Executive with empty Location access, zero Memberships/Management Scopes, one technical audit event, atomic writes and concurrency controls, and the Product Owner-approved four-digit PIN model. No public/automatic bootstrap is introduced.

The close-out documentation commit advances shared source only; it is **not** a deployed API or Web application SHA. Documentation-only paths are expected to skip both services, leaving API application `5862d7dec85d6e678f9ba37aaf450f7e9f935636` active. That post-close-out skip is an expectation, not an additional runtime observation.

At this Slice 3 checkpoint, Commercial Clean infrastructure, managed/customer Administrator provisioning, clean-start Web UX and Report & Track branding remained pending; later Slice 4/5 evidence is recorded below. Client Production was not accessed or changed by this promotion/close-out, and its current state remains independently unverified. Storage and its recovery evidence are separate. No live database writes, bootstrap, configuration change or manual deployment was performed during this close-out.

## Development/Test Slice 4 close-out

**2026-09-10 — IMPLEMENTED / DEVELOPMENT/TEST PASS.** The following hosted and manual observations were supplied by the Product Owner. They were not repeated as live checks by Codex during this documentation-only task.

| Check | Evidence / boundary |
|---|---|
| Shared source before documentation close-out | After `git fetch origin`, local and origin `feature/task-deadline` both equalled `ebccb796ec3f26186ed15fb620f5fb404cd9f0df`, ahead/behind 0/0, working tree CLEAN |
| Final Slice 4 Web application | `ebccb796ec3f26186ed15fb620f5fb404cd9f0df` — Web deployment SUCCESS, confirmed by Product Owner |
| API for Slice 4 | SKIPPED; no new API application deployment or SHA claimed |
| Database | Unchanged; Development/Test remains LEGACY, schema v17. No database/migration/bootstrap change introduced by Slice 4 |
| Desktop hosted manual acceptance | PASS. `EXECUTIVE_MANAGER` opened normal Home, saw **Locațiile tale: 4**, usable navigation and no obvious layout regression. **Configurează organizația** correctly did not appear because persisted Locations already exist |
| Physical phone manual acceptance | Real-device mobile visual/interaction acceptance PASS on the tested device, confirmed by Product Owner; device/browser details were not supplied |
| Device-matrix limitation | Exact 320/360/390 browser widths were not separately certified; no exhaustive all-device geometry matrix was performed. This is not a Slice 4 closure blocker: Product Owner accepted the real-device result alongside responsive code/test coverage |
| CLEAN-specific empty states | Automated production-component test evidence retained. These states were not naturally exercised on populated LEGACY Development/Test, and business data was not modified to manufacture a clean instance |
| Accepted automated gate | Organization/freshness 2 files / 38 PASS; broader regression 14 files / 240 PASS; Web typecheck/build PASS; both full Web runs 61 files / 1006 PASS. R1/R2/R3/P2 PASS. These tests were not rerun for documentation-only edits |

The documentation close-out commit advances shared Git source beyond the Web application SHA above; it must not be recorded as a deployed Web or API application SHA. Because close-out changes only README/docs, both Web and API are expected to skip its push, leaving the accepted Web application active. Those post-push skip results are expectations, not additional runtime verification in this record.

This closes Slice 4 within the [recorded acceptance scope](SLICE-4-CLEAN-START-UX.md#hosted-acceptance-and-limits). It does not establish Commercial Clean deployment, a managed CLEAN Administrator, first-customer environment readiness or completed Report & Track branding. Client Production was not accessed or changed and remains independently unverified. No live database, Storage, environment/configuration or manual deployment action was performed during this documentation close-out.

## Slice 5 local implementation boundary

**Historical pre-promotion observation, 2026-09-10 — source implementation only.** Branch `feature/report-track-branding` started at shared `88552330359abff6e9785b836dc1538d8d35461f`. Product profiles, approved artwork, generated icons and presentation selectors were implemented locally without live configuration or runtime changes during that implementation. Subsequent promotion and supplied hosted default-profile acceptance are recorded below; the local explicit Report & Track evidence remains distinct from future Commercial hosted acceptance. Client Production was unchanged/unverified by that work.

## Development/Test Slice 5 close-out

**Recorded 2026-09-10 — IMPLEMENTED / DEVELOPMENT/TEST PASS.** Runtime evidence and manual hosted observations below were supplied by the Product Owner after promotion. They were not repeated as live checks during this documentation-only close-out. Deployment IDs and exact verification time were not supplied.

| Check | Evidence / boundary |
|---|---|
| Shared source before documentation close-out | After `git fetch origin`, local and origin `feature/task-deadline` both equalled `bc9b126a1c20cff522aff1a37d2918fe67fd17a7`; ahead/behind **0 / 0**, working tree **CLEAN** |
| Preserved promotion history | Shared base `88552330359abff6e9785b836dc1538d8d35461f` → original Slice 5 `1b60d78e9f291c7c15fe5178f8124a617539d889` → export correction/final application `bc9b126a1c20cff522aff1a37d2918fe67fd17a7`; fast-forward and normal push, no force or merge commit |
| Deployed Web application | **SUCCESS**, SHA `bc9b126a1c20cff522aff1a37d2918fe67fd17a7` |
| Deployed API application / startup | **SUCCESS**, SHA `bc9b126a1c20cff522aff1a37d2918fe67fd17a7`; API startup **PASS** |
| Web selector / observed default | `VITE_BRAND_PROFILE` **NOT SET** → `barrel-hub`; real missing-selector compatibility **PASS** |
| API selector / observed default | `BRAND_PROFILE` **NOT SET** → `barrel-hub`; real missing-selector compatibility **PASS** |
| Product Owner hosted visual acceptance | **PASS**: visible Barrel Hub presentation unchanged; existing logo, OPERATIONS HUB, colors and layout remain; no accidental Report & Track product branding appeared |
| Database / schema / data | Unchanged; origin **LEGACY**, schema **17**, representative data unchanged. No new per-table counts supplied and no database access during this close-out |
| Migration / CLEAN initialization / bootstrap | **NONE**; branding does not select or execute these operations |
| Environment values changed | **NONE**; both selectors deliberately remained absent |
| Explicit Report & Track capability | Implemented logo, generated icons, navy/blue/green palette and product surfaces; local explicit Web production build and API filename behavior **PASS**, invalid selectors fail safely |
| Report & Track hosted state | **NOT yet deployed**; visual acceptance belongs to later isolated Commercial infrastructure/provisioning, not a Slice 5 Development/Test failure |
| Accepted automated evidence | Original Web 63 files / 1,046 PASS twice; API 102 files / 2,645 PASS plus two known HEIC skips each, twice. Corrected Web 63 files / 1,072 PASS twice; focused correction 70 PASS; additional Web regressions 87 PASS; final pre-promotion synthetic export probe 48 PASS. Build matrix/typechecks and detailed evidence remain in the [test gate](MVP-TEST-GATE.md#report-and-track-slice-5-branding-gate); application suites were not rerun for this close-out |

The close-out documentation commit advances shared Git source beyond `bc9b126a1c20cff522aff1a37d2918fe67fd17a7`; it is **not** a new deployed Web or API application SHA. README/docs-only changes are expected to be **SKIPPED** by both services, leaving the accepted application above active. These post-close-out skip results are expectations, not runtime observations performed here.

This closes Slice 5 Development/Test acceptance for its intended legacy/default compatibility purpose. The explicit Report & Track profile must later be selected on a separately authorized isolated instance with both selectors reviewed together; no Commercial resources or customer readiness are asserted. Client Production was not accessed, upgraded or newly verified. No database, Storage, live environment/configuration or manual Railway action was performed during this documentation close-out.

## Development/Test Slice 6A close-out

**Recorded 2026-09-10 — MANAGED CLEAN CANDIDATE IMPLEMENTED / DISPOSABLE SECURITY AND REGRESSION PASS / DEVELOPMENT/TEST LEGACY COMPATIBILITY AND HOSTED RUNTIME PASS.** Runtime and post-deployment read-only database evidence below were independently verified and supplied by the Product Owner. They were not repeated as live checks during this documentation-only close-out. The exact runtime verification time was not supplied.

| Check | Evidence / boundary |
|---|---|
| Shared source before documentation close-out | After `git fetch origin`, local and origin `feature/task-deadline` both equalled `f4531224ce9e8fb4cfda5cebc94b0bb10086fb62`; ahead/behind **0 / 0**, working tree **CLEAN** |
| Preserved promotion history | Shared base `e60607fb57958e12820be764a8e506b306e975d4` → reviewed application `f4531224ce9e8fb4cfda5cebc94b0bb10086fb62`; one implementation commit, fast-forward and normal push, no force or merge commit |
| Deployed API application | SHA `f4531224ce9e8fb4cfda5cebc94b0bb10086fb62`, deployment `13ef39b9-00d4-4afa-a89f-6be2bb2f76fe`, **SUCCESS** |
| API runtime logs | PostgreSQL connected, schema v17 ready, Nest application successfully started |
| API provider selector | `DATABASE_PROVIDER_PROFILE` **NOT SET**; no variable added or managed policy selected |
| Actual hosted path | Missing selector + existing LEGACY schema-v17 database → existing LEGACY startup **PASS**; no `supabase-clean-v1` footprint, dedicated managed-role, effective-access or role-graph policy applied |
| Web for the application commit | **SKIPPED**; existing Web active/unchanged. Its last separately verified application SHA remains the Slice 5 `bc9b126a1c20cff522aff1a37d2918fe67fd17a7` record above |
| Database provenance / version | `origin=LEGACY`, `schema_version=17` |
| Migration ledger | `ledger_rows=17`, `v17_rows=1` |
| Representative application counts | `users=9`, `locations=4`, `work_requests=45`, `tasks=34` |
| First Administrator bootstrap | `first_admin_bootstrap_audits=0`; no bootstrap or real Administrator creation |
| Database acceptance | **NO DATABASE REGRESSION / NO MIGRATION / NO BOOTSTRAP / NO REPRESENTATIVE DATA CHANGE** |
| F1 / F2 | Both **PASS** in accepted disposable PostgreSQL security tests; second security diff review passed with no required corrections |
| Accepted regression evidence | F1 11, F2 51, managed 132, broader seven-file regression 392; API typecheck/build PASS; two full API runs each 103 files / 2,777 PASS / two unchanged HEIC skips. See the [retained test gate](MVP-TEST-GATE.md#slice-6a4b-f2-effective-privilege-correction); not rerun for this close-out |
| Real Supabase managed CLEAN certification | **NO**; hosted Development/Test acceptance exercised LEGACY only |
| Commercial Report & Track Supabase project | **NOT YET CREATED / NOT YET INITIALIZED** |

The docs-only close-out commit advances shared source beyond `f4531224ce9e8fb4cfda5cebc94b0bb10086fb62`; it must **not** be recorded as a deployed API or Web application SHA. Both services are expected to **SKIP** the docs-only push. The active API application should remain `f4531224ce9e8fb4cfda5cebc94b0bb10086fb62`, and Web should remain unchanged. These post-close-out skips are expectations, not additional runtime observations.

The candidate remains `supabase-clean-v1` and **NOT REAL SUPABASE CERTIFIED**. The future workflow is separately authorized new Supabase project creation → read-only fingerprint → compare against the candidate → STOP on mismatch → dedicated application-role provisioning approval → read-only application-role verification → explicit CLEAN initialization authorization. Provider isolation, Commercial backup/restore planning and hosted Commercial acceptance remain separate gates. No Owners or Client Production access, live SQL, Storage/environment change, Commercial cloud resource creation or manual Railway deployment occurred during this documentation close-out.

## Copyable record

| Field | Value |
|---|---|
| Instance | UNVERIFIED |
| Purpose | UNVERIFIED |
| Brand profile — intended / observed | UNVERIFIED / UNVERIFIED |
| Environment classification | UNVERIFIED |
| Git SHA — deployed Web / API | UNVERIFIED / UNVERIFIED |
| Schema version — live database | UNVERIFIED |
| Deployment verification date — include timezone | UNVERIFIED |
| Database isolation status — evidence/date | UNVERIFIED |
| Storage isolation status — evidence/date | UNVERIFIED |
| Notes — safe resource identifiers, domain and evidence reference | UNVERIFIED |

Populate only from target-specific authorized verification. Record Web/API SHAs separately because services may deploy or skip independently. Use the actual verification time, not a commit/document date. Keep dated release evidence when superseding an entry; do not rewrite historical records as if freshly checked.

Keep this registry free of secret values, passwords, connection strings, API keys, authentication material, signed URLs and storage credentials. Record only non-secret identifiers and safe evidence references; secrets belong in the protected per-instance configuration system. Follow [instance isolation](INSTANCE-AND-BRANDING-ARCHITECTURE.md), [release/rollback](RELEASE-ROLLBACK.md) and [backup/restore](BACKUP-RESTORE.md).

## Accepted Ant Design releases and recovery records — 2026-09-22

| Instance | Branch | Web / API SHA | Schema | Checkpoint at that date |
|---|---|---|---|---|
| Development/Test | `feature/task-deadline` | `f1b5e01b7ae65628f23e2679a041120809e9b73b` / `a85c01f43653937e96d91dbc46bed63cbe2ae9fe` | v17 | `C:\Backups\BarrelHub\Development-Test\devtest-20260922-102535` |
| Client Production | `owners-release` | `b0e5f459d38f75876b7c064dbac04846d27c1d82` / `b0e5f459d38f75876b7c064dbac04846d27c1d82` | v16 | `C:\Backups\BarrelHub\Client-Production\barrels-hub-client-prod-20260922-082236` |
| Report & Track Commercial | `commercial/simple-supabase` | `ba567824a6209d6a3791e93757717e3c44c7d514` / `c2fbfdce8aa4caf95af0c0ec07dfcab098f9b627` | v16 | `C:\Backups\BarrelHub\Report-Track-Commercial\commercial-20260922-101405` |

These are dated accepted release records; future documentation commits must not be substituted for the deployed service SHAs. The detailed recovery scope, archive names and verified local/Drive SHA-256 values are in [BACKUP-RESTORE.md](BACKUP-RESTORE.md). The wrong-target Development/Test directory `C:\Backups\BarrelHub\Development-Test\devtest-20260922-101405` is preserved and excluded.
