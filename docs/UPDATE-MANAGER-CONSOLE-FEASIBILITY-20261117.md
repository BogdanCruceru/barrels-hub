# Commercial API: authenticated Console transport feasibility — 2026-11-17

Historical programmatic-transport review. The subsequent Product Owner decision selected the [native deployment pilot with one assisted first retirement](UPDATE-MANAGER-NATIVE-COMMERCIAL-PILOT-20261117.md), now implemented/tested locally. This review does not require resuming SSH/WSS research and does not describe the current pilot's installation gates. Its unverified programmatic observations remain unverified; no success was inferred retroactively.

**BLOCKED for executable integration; no application code was changed.** The authenticated dashboard Console is an available access alternative described by Railway staff. This review found a concrete programmatic lead, but did not demonstrate its operation, credential authorization or exact replica binding on the existing Commercial service. Do not replace missing native evidence with a simulator, browser keystrokes, copied terminal text or an operator's success checkbox. No duplicate support request is required.

## Scope and preserved source

- Installed Update Manager: `10a08d9820cc4d35de95bd66e088f2c0eb71c50f`; execution remains disabled.
- Review source: clean `a62e3d5dab843c40c7015c1a40c9748a6f001182`, with application/Update Manager code identical to the installed SHA; its six intervening changed paths are documentation only.
- API candidate remains published `70ec476ccbc87f20f92b3692dec3d8181b0bf664`, Commercial baseline `e24a1e8c81245eeaf079917c59baa5cb4422b29b`; unchanged Web and checkpoint evidence are reused from [the installation gates](COMMERCIAL-API-INSTALLATION-GATES-20261117.md).
- The selected BEGIN worktree at `56494d3`, application candidate, installed source, other worktrees, credentials and real SQLite journal were not changed or opened by this review. No application/Update Manager suite or backup was repeated.

## Existing mechanisms inspected

| Component | Verified code behavior and consequence |
| --- | --- |
| `apps/api/src/update-manager/api-process-transport.ts` | Fixed generated Node command verifies project/environment/API/deployment/replica/SHA, one Node executable/PID/start ticks and command/cwd. Inspection checks Commercial read-only v20, PostgreSQL verify-full, worker flags and aggregate work. Signal branch rechecks the captured process/deadline, writes one operation marker and sends one SIGTERM. SSH requires the existing identity and verified known-hosts file; it has one connection attempt and no TOFU. |
| `apps/api/src/update-manager/api-maintenance-runtime.ts` | Uses that same SSH inspection before maintenance and after the new API starts; `signal()` also uses SSH. Replacing only the signal call would leave preflight and postcheck blocked. Signal requires a consumed one-use permit and a structured ACK; transport failure remains UNKNOWN. |
| `apps/api/src/update-manager/api-execution-coordinator.ts` | Requires all sealed preflight checks; durable SIGNAL claim precedes transport. COMPLETE/0/0, matching old instance, EXITED, exactly one marker and no contradiction/relaunch precede REMOVE, then one DISPATCH. Any error records STOPPED/RECONCILIATION_REQUIRED. Reconciliation without a confirmed dispatch receipt only diagnoses; it cannot resume a partial manual shutdown. |
| `apps/api/src/update-manager/api-release-journal.ts` | Same core-v5 SQLite connection and four opt-in API tables; unique `(attempt_id,kind)` for SIGNAL/REMOVE/DISPATCH, transaction committed before external effect, opaque consumed permits, no reset/delete/retry path. No extension or real journal write occurred. |
| `apps/api/src/update-manager/api-railway-observation.ts` | Drain is read independently through provider-tagged logs plus exact old deployment/instance state and current generation checks. Natural EXITED and deploymentStopped are required; COMPLETE alone is insufficient. app.close evidence remains composite, not an invented dedicated event or verified numeric API exit code. |
| `apps/api/src/update-manager/railway-oauth-local.ts`, `browser-dashboard.ts` | Persistent viewer grant is exactly `openid project:viewer offline_access`; separate member consent is not persisted. Native API uses the existing Commercial project credential through a backend closure. A dashboard browser session/cookie is not the viewer OAuth session; no permission to mint a shell capability or use the Console is inferred from successful viewer reads. |

## Current provider schema: names are evidence, not successful execution

Bounded, unauthenticated **introspection queries only** read the public Railway schema on 17 November 2026. No credential, shell token, resource-specific execution list, WebSocket session or mutation was requested.

| Surface | Observed contract | What it does not prove |
| --- | --- | --- |
| `generateShellToken(input: ShellTokenInput!): String!` | Description: short-lived five-minute token for shell/file/network access to a running deployment. Input has required environmentId, instanceId and scope, plus optional serviceId, kind and port. | Actual grant compatibility, normal-service kind/default semantics, runtime capabilities, correct routing to the captured replica or command result. A token was not minted. |
| `deploymentInstanceExecutionCreate` | Input contains only serviceInstanceId; result is Boolean. Existing [Railway employee guidance](https://station.railway.com/questions/is-it-possible-to-use-the-railway-public-4587fc2b) identifies this as Run Now for a cron job. | It accepts no guarded arbitrary command or captured PID. It must not be used to signal the running API or create another worker generation. It was not invoked. |
| `deploymentInstanceExecutions` query/subscription | Lifecycle records contain id, deploymentId, deploymentMeta, status and timestamps. | Not a receipt with guarded command identity/stdout/stderr/exit status. No records were collected or treated as signal evidence. |

The [public API documentation](https://docs.railway.com/integrations/api) confirms that GraphQL also powers the dashboard. That does not establish a particular Console wire protocol or its required authorization. The existing [EMPLOYEE Console answer](https://station.railway.com/questions/confirm-ssh-host-fingerprint-for-ssh-rai-8cd06fc6) confirms access through the signed-in dashboard, not a tested headless integration into Update Manager.

## Concrete WSS lead and limits

Public source was pinned to Railway's SDK commit **`068bd894b1de05cfb3c935d83fede597cd12723d`**, avoiding inconsistent cached main-branch snapshots:

- [Configuration](https://github.com/railwayapp/railway-ts-sdk/blob/068bd894b1de05cfb3c935d83fede597cd12723d/src/core/config.ts): TLS WebSocket endpoint derived as `wss://ssh.railway.com:2226/ws/exec` for the production GraphQL endpoint.
- [Exec protocol](https://github.com/railwayapp/railway-ts-sdk/blob/068bd894b1de05cfb3c935d83fede597cd12723d/src/core/exec-ws-client.ts): `railway-shell` subprotocol plus ephemeral JWT, command-less exec_hello/capabilities, init_exec, separate output and exit_code frames. Sending init/socket success is not command success; application output and wrapper exit remain necessary.
- [Sandbox executor](https://github.com/railwayapp/railway-ts-sdk/blob/068bd894b1de05cfb3c935d83fede597cd12723d/src/sandbox/exec.ts): token request explicitly sets `kind: "sandbox"`. It also contains connectWithRetry, legacy fallback and timeout TERM-to-KILL escalation. **Do not copy these defaults into the maintenance path.**

This is positive evidence of an authenticated WSS mechanism for Sandbox, not proof that the Commercial deployment supports the same endpoint/protocol. No kind value/default for normal deployments, existing-project-token grant or normal-service exec behavior was guessed. No SDK dependency, Cloud Agent, Sandbox, proxy, public endpoint or other resource was installed/created. The SSH implementation and strict host checks remain unchanged.

## Minimum next validation, separately authorized

One bounded native **read-only** probe can answer the remaining operational question without maintenance or another service. Estimate **10–15 minutes**, with one attempt and STOP at denial, routing mismatch, unsupported capabilities or ambiguous output.

1. Separately authorize only a transient in-memory shell capability through existing Commercial credentials and a connection to the existing exact RUNNING replica. Do not create/register keys, obtain broader grants, extract browser cookies or persist/log tokens. If required authorization or normal-deployment routing cannot be established, STOP before any command.
2. Require verified TLS/hostname, fixed official endpoint, supported command-less capability negotiation and no redirects, reconnect, legacy fallback, cancellation signals or command retry. Bind one command to the reviewed project/environment/API/deployment/replica/SHA. Do not assume a Sandbox client is compatible.
3. Execute only the existing **inspection branch**, with no signal option: process identity and the fixed Commercial TLS/v20/read-only aggregate checks. It neither starts the API/workers nor performs business writes. Keep outputs to the allowlisted inspection object and wrapper exit, with no SQL, raw errors or credentials.
4. Require exact target/process checks, bounded complete output and a confirmed wrapper exit; reobserve the same provider generation. A shell prompt, open socket, sent frame, blank terminal or verbal confirmation is not PASS. Do not invoke the coordinator, enable API execution, open/extend the real journal or prepare a live release.

This prompt did not authorize that hosted capability/probe; none was attempted. A successful probe would establish transport feasibility only. It would not prove SIGTERM, worker drain/exit or a Commercial release. A later local adapter must reuse the command builder, sealed proofs, journal permits and unchanged provider drain/removal/dispatch checks for **preflight, signal and postcheck**. Relevant local tests would cover target mismatch, unsupported capability, output truncation, missing/nonzero wrapper exit, dropped ACK, expiry, no retry/reconnect/escalation, manager restart and existing Web behavior before separately authorized publication/installation.

## Smallest assisted alternative

If programmatic access cannot be established, an operator can use Railway's authenticated Console as a **transport step inside the existing manager workflow**, subject to a separately reviewed local implementation. The manager must prepare a fixed, short-lived, operation/process-bound packet only after the existing durable SIGNAL claim, and independently corroborate safe structured evidence and provider-tagged marker/drain/EXITED before any REMOVE/DISPATCH. Protect the handed-off command against repeated or late execution; a second paste is a real risk not covered by a local one-use HTTP permit alone.

Manual input is also needed for preflight and new-process postcheck if no automatic inspection channel exists. The current coordinator/controller has no supported operator-handoff callback or trusted manual-result importer. Do not paste output into a generic success field, mark SSH PASS, alter the journal by hand, or resume a claimed partial operation through another install click. A restart/lost response/session expiry must retain the existing record and stop, never issue a second packet or automatic continuation. This is a proposed bounded assisted design, **not implemented or certified** and not authorization to perform a manual Railway release.

## Result, validation and remaining installation gates

**Result: BLOCKED at native transport proof, before Stage 2.** The block is not a demand for a stable SSH fingerprint or a new ticket: the unverified part is normal-service WSS authorization/routing/response behavior, or an audited operator handoff that preserves the same proofs.

Checks performed: clean source/installed-code comparison, four requested components plus authorization/wiring/drain source review, public schema contract reads, pinned primary SDK source review and documentation diff/link/secret review. Application code and test fixtures were not changed; accepted application and Update Manager suites are reused. New console simulations, typecheck/build and live lifecycle tests were **not run** because no executable integration was implemented. No simulator result is labelled native PASS.

Remaining sequence: authorize the one read-only transport probe (or separately scope the assisted design); implement/test a demonstrably valid adapter locally; separately authorize its publication/Desktop installation; accept the existing exact Commercial recovery receipt and its expiry; authorize local API journal/opt-in preparation and fresh preflight; finally authorize the Commercial maintenance window and one installation. Do not repeat the checkpoint or large application suites without a relevant reason. Publication of candidate 70ec476 is already complete.

Rollback for this review is documentation-only: a local revert of this review commit, without publication. There is no new launcher, dependency, real journal or hosted state to roll back. Future executable changes retain code-only rollback limits and no automatic retry/rollback for uncertain PostgreSQL/Push or provider effects.
