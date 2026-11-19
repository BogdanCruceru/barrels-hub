# Controlled release and rollback

## Update Manager standard distribution workflow

Product Owner policy, 2026-11-14: use Update Manager as the preferred distribution tool for updates that are actually supported and eligible for the selected instance. This procedure preserves existing executor, evidence, recovery and exact-target approval gates; it does not authorize a live operation. See [recorded successes and limitations](PROJECT-CURRENT-STATE.md) and the [instance registry](INSTANCE-REGISTRY.md).

### Supabase usage monitoring

| Supabase organization | Instances covered by its Egress allowance |
| --- | --- |
| `BogdanCruceru's Org` | Development/Test and Client Production, in separate projects that share the allowance |
| `Report & Track` | Commercial, with a separate allowance |

1. **Before hosted tests or release.** Match the target instance to its Supabase organization and project ref. Record the billing-cycle dates, the organization's Egress usage and limit, and the remaining allowance or overage. For the project baseline, note the start and end of a representative period of ordinary activity and the Shared Pooler and Storage Egress for that period.
2. **During tests and release.** Prefer isolated tests for high-traffic scenarios. Repeat a hosted test only when it answers an outstanding question about the target or verifies a change. Close idle test sessions and extra tabs. During an authorized backup, restore or extended verification, monitor both Shared Pooler and Storage Egress for the affected project.
3. **After release.** Compare project traffic over intervals of the same duration and check whether the rate returns to baseline after the work ends. After a significant operation, check again about 24 hours later when the volume or trend warrants it. If the increase persists, investigate the project and traffic source before starting further intensive hosted tests.

Use the existing usage charts for routine checks. See the [18–19 November 2026 observations and Inbox optimization backlog](06-mvp-backlog.md#backlog-tehnic-pentru-inbox).

### A. Development

Codex inspects the existing architecture and Git state, implements the approved change on an isolated branch, runs relevant tests and security review, and prepares the GitHub candidate identified by its full immutable SHA. Record scope, affected services and compatibility evidence. Check automatic deployment triggers before any separately authorized push; a branch name or local commit alone is not a release.

### B. Validation

Development/Test is the normal first validation instance. Update Manager verifies the exact instance and candidate, compatibility, current target configuration, pending changes and applicable recovery evidence. Missing, conflicting or unreadable mandatory evidence blocks installation.

Use GitHub Actions results only when the workflow and producer are approved, the evidence is authenticated and bound to the exact candidate and required inputs, and actual coverage matches the change. The existing [compatibility workflow](../.github/workflows/devtest-web-compatibility.yml) is manually dispatched; its presence or a local PASS is not live compatibility evidence. Classes without required evidence and approved policy remain blocked. Do not generalize eligibility from another class or previous release.

### C. Installation

When an approved graphical version is installed and the target/change is eligible:

1. The operator opens Update Manager from the Desktop and selects the instance and update.
2. The operator chooses **Verifică și instalează**.
3. After the checks pass, the operator confirms the exact operation once.
4. Update Manager installs only the approved candidate and verifies the result automatically, retaining its separate backend preparation, authorization and execution gates.

Connection or masked sign-in prompts may be needed. Ordinary eligible installation does not require the operator to use PowerShell or Codex. The simplified local interface shows progress through verification, confirmation, installation and result verification; technical details and diagnostics are hidden initially. Its actual installed version must be verified separately.

### D. Reconciliation

Record VERIFIED_SUCCESS only after all mandatory checks for that exact operation pass. If evidence is incomplete or inconclusive, retain the existing operation in the durable journal. **Verifică rezultatul** resumes checking that operation without creating another operation or dispatching a new deployment.

Investigate the real cause of a blocker. Do not repeat a deployment to resolve uncertain verification. There is no automatic retry, redeploy or rollback without the separate authorization required for that action; preserve the existing journal and unresolved-operation safeguards.

### E. Instance protection and recovery

Development/Test, Client Production and Commercial retain separate deployments, PostgreSQL databases, Storage, credentials and domains. Revalidate exact project, environment and service IDs before an authorized action. Client Production contains real customer data and Storage; a Development/Test approval or waiver does not transfer to Client or Commercial.

The Client iPhone recovery exception applies only to Web candidate `2bdd69898676d6129fb0fd9cca08e9769fcc5f91` from baseline `155039f0f8dc0459cdfb87ae109901376e760b7f`: the reviewed CSS/test patch, unchanged API, verified native Web configuration/routing, no pending changes and provider-confirmed baseline Web rollback. It does not establish general Client eligibility. Complete Client PostgreSQL/Vault/Storage recovery remains uncertified; other changes retain their applicable backup and recovery gates.

A Web rollback is not a data restore and may restore earlier service configuration. Before proposing it, verify availability, target, compatibility and material configuration differences. Its execution needs separate exact-target authorization. After an authorized rollback, verify Web/API connectivity, authentication, navigation and relevant logs. A code rollback never substitutes for verified data recovery; destructive database operations require impact inspection, a verified backup, a reviewed recovery plan and exact-target approval.

The Commercial exception `COMMERCIAL_IPHONE_WEB_ROLLBACK_V1` applies only to Web candidate `1b91a58c6ec763222b8a13518cacca103efb5445` from baseline `e24a1e8c81245eeaf079917c59baa5cb4422b29b`, with unchanged API, verified configuration/routing, no pending changes and verified Web rollback. The [exact operation](COMMERCIAL-IPHONE-WEB-PREPARATION.md#final-reconciliation-and-iphone-acceptance--2026-11-14) reached VERIFIED_SUCCESS, separately from physical iPhone PASS. Full Commercial PostgreSQL/Storage restore remains NOT_TESTED. Neither this exception nor the Client exception makes another Commercial update eligible; revalidate current rollback availability before any separately authorized use.

Unsupported targets or changes stay blocked until approved support, compatibility and recovery evidence exist. Any alternative live procedure requires separate exact-target authorization and must preserve applicable safeguards. Retain earlier incidents and failed attempts as history; a later successful reconciliation does not retroactively authorize an earlier out-of-scope dispatch.

### F. Operation and credentials

Use the existing local Windows-protected token/session mechanisms; never document secret values. Preserve the distinction between implemented, locally tested, deployed, VERIFIED_SUCCESS and Product Owner-accepted evidence. In particular, local simplified UI/progress commit `69828623394ac1667f747f2806f17e91c9b1a046` does not prove that version is installed or that a new operation passed.

The older [initial external-test deployment guide](10-external-test-deployment.md) remains available for its historical/bootstrap scope. It does not replace this procedure for supported updates or authorize changes to existing instances.
