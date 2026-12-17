# Permanent engineering rules

## Railway project identification · 17 December 2026

Use immutable Railway project, environment and service IDs for technical targeting. Display labels follow `Report & Track — DEV`, `Report & Track — Commercial` and `Report & Track — [Customer Name]`. Keep the Commercial label until separately authorized allocation and technical preparation. A label neither establishes customer readiness nor changes product branding. See the [verified mapping and historical aliases](docs/RAILWAY-PROJECT-NAMES-20261217.md).

Read [docs/AI-PROJECT-CONTEXT.md](docs/AI-PROJECT-CONTEXT.md) first, then the relevant existing guides. Real verified repository and infrastructure state remains authoritative.

## Commercial operational clean state — 10 December 2026

For authorized QA in Report & Track Commercial while there are no active customers or operational client data, follow **TEST → ACCEPTANCE → CLEANUP → CLEAN STATE VERIFIED**. Inventory the minimum necessary fixtures and all dependent records and Storage objects. Keep fixtures needed for physical acceptance only for the authorized period.

Obtain target-specific cleanup authority, a verified recovery point, dependency and audit review, and a dry run for destructive cleanup. Use exact identities and expected counts. Preserve permanent accounts and configuration, security controls and mandatory audit. A historical exception requires a recorded Product Owner decision. Report retained history and operational cleanliness separately. [Commercial Clean policy](docs/REPORT-TRACK-COMMERCIAL-CLEAN.md)

## Simplicity first — proportionate risk

Product Owner policy, effective 29 November 2026.

1. Assign one primary executor to each release. That executor owns preparation, the protected window, recovery and the final report.
2. Use one complete prompt per objective. Include the target, allowed operations, acceptance, time budget, rollback and stop conditions together.
3. Before maintenance, demonstrate from that executor's actual session the required repository, Railway, database, credential, container and independent recovery access. Keep credentials out of output. A missing capability keeps the service online.
4. Reuse working procedures and evidence tied to the same source, target and conditions. Recheck the parts affected by drift or a failed gate.
5. Remove duplicate tests, audits, backups and approvals. Preserve required compatibility, verified recovery, target-specific authority and checks that depend on current state.
6. Prefer the simplest existing method that meets those requirements. Introduce a new mechanism only for an identified protection gap.
7. Size the controls to the instance's data, users, active writers and impact of downtime. Keep security, isolation and data-protection requirements enforceable.
8. Development/Test permits technical downtime without a formal maintenance window. Commercial follows that approach while the Product Owner confirms there are no active users. For Client Production, agree maintenance and authorization appropriate to actual risk and customer activity. Apply the required data protections for each instance. [Maintenance policy](docs/RELEASE-ROLLBACK.md#maintenance-by-instance)
9. Complete everything possible while the application is online, including rehearsals, credentials, rollback selection and checking the exact source and tools.
10. Involve the Product Owner only for an indispensable decision, missing authority, access held exclusively by the owner or a material change in risk or scope. Reuse authority already granted for the exact action.
11. Deliver one consolidated final report with outcome, evidence, elapsed time, remaining risk and any decision required. Escalate an immediate operational blocker when it occurs.
12. Record online preparation, operational downtime and recovery separately. Establish decision checkpoints and actual technical deadlines before starting. Reassess after meaningful failures and follow the authorized recovery path when a required gate fails. Bring an unavailable service to a stable, protected state.
13. **Time estimation & progress monitoring.** Apply this rule to every technical operation performed by Codex or ChatGPT Work across all project conversations.

    - **Before execution**, give the start time in `Europe/Bucharest`, the main stages and an estimate for each, the total estimated duration, the expected finish time, the monitoring budget, applicable technical deadlines and estimated downtime.
    - **During execution**, update at every stage change and at least every five minutes during longer stages when execution permits. Show the current Romanian time, current stage and its estimated duration, total elapsed time, estimated time remaining, updated finish time, cumulative downtime, blockers and any delay against the initial estimate with its cause.
    - **At completion**, include the original total estimate, actual total duration, actual duration of each stage, variance from the estimate, actual downtime, causes of delay and opportunities to simplify. Identify any missing baseline or unmeasured interval explicitly.
    - Estimate the AI agent’s effective execution time from measured, comparable operations and the concrete complexity of the current task. Separate analysis, implementation, testing, release and external dependencies. State ranges where uncertainty matters, report the maximum time budget and progress, and recalibrate using actual results. Avoid universal reduction factors and artificial waiting. Keep mandatory authorization, security, recovery and system gates enforceable even when the forecast changes.
    - Use the historical AI timing evidence for comparable work and preserve SIMPLICITY FIRST — PROPORTIONATE RISK, ONE OBJECTIVE — ONE EXECUTOR and minimum Product Owner intervention. [Measured AI stages](docs/AI-PROJECT-CONTEXT.md#rule-13--durate-efective-ai)
    - Base forecasts on the actual progress. When an estimate or monitoring budget is exceeded, update the forecast, explain the delay and continue within the authorized scope while the operation progresses safely. Reapproval remains necessary for actual authority limits and system gates. Keep writer-guard and recovery deadlines enforceable. Report progress inline while work continues.

14. **Client Production protection.** Client Production is a protected operational environment. Standard post-release verification is read-only. Check the deployment IDs and SHAs, health, liveness and readiness, schema and data integrity, authorized access to existing data and photographs, configuration, security, logs and worker state. Inspect the actual side effects of each endpoint before calling it. A GET can record an audit event, renew a session or mark an item as read.

    Never create test users or accounts, locations, divisions, memberships, management scopes, tasks, reports, approvals, conversations, comments, photographs, attachments, Inbox or Push notifications, or any other fictitious records in Client Production. Do not modify real records for testing, run technical experiments or execute automated tests that produce operational writes. Run write-based functional tests in Development/Test, Commercial without active customers, or an isolated laboratory.

    Release authorization grants no permission to create test data. Each exception requires separate, explicit and prior Product Owner approval. If an executor accidentally creates QA data, stop writes immediately, report the exact records and effects, and request remediation authority. Preserve records and audit history. Never delete records automatically.

15. **No unauthorized restrictions.** Product Owner policy, effective 13 December 2026, for all instances, project conversations and future Report & Track / Barrels Hub development. Deliver maximum authorized functionality within its permissions and safeguards.

    - **Authority.** An additional functional restriction requires demonstrated technical justification and explicit Product Owner approval. Indispensable security controls and applicable legal obligations are exceptions, limited to what is necessary. Stay within the authorization for the exact operation and target.
    - **Product scope.** Apply this approval rule to artificial usage limits, restrictions by account or user, mandatory pilot accounts, preapproved questions or wording, artificial feature expiry, arbitrary caps, limits on AI access to otherwise authorized operational information, added approval mechanisms, redundant confirmations, administrative release blocks and unjustified deactivation of existing features.
    - **Qualification.** Keep test and laboratory safeguards scoped to the authorized qualification. Prepare technically qualified features for general availability under the Product Owner's requirements and existing permissions. Retain the approved scope of a live instance until activation is authorized.
    - **Releases.** Maintain legal and administrative documentation separately from technical qualification and installation. If an applicable legal obligation is indispensable before activating a specific processing operation, state the condition and hold only that operation. Proceed with unaffected authorized release work when the separation is technically safe. Reuse approvals already granted for the same scope.
    - **Required safeguards.** Preserve authentication, authorization, individual permissions, Management Scopes, instance isolation, protection of credentials and secrets, data integrity, backup and rollback, approved financial caps, Rule 14 and applicable legal obligations.
    - **Restriction proposal.** Present the demonstrated risk, why the restriction is necessary, its impact on users, the less restrictive alternative and a recommendation for the Product Owner's decision. Prefer the least restrictive safe option.

### Environment-specific proportionate risk — 8 December 2026

**Development/Test.** Use synthetic data for development, experimentation and validation probes. Keep test restrictions scoped to those activities under Rule 15. Size protection to the actual data and activity of the instance. Prefer fast, controlled delivery, the smallest sufficient set of checks and simple checkpoints and recovery. Reuse valid tests, simulations and evidence. Repeat backups, restores, audits or tests only when a concrete technical reason affects the decision. Authorized technical downtime needs no formal maintenance window. Treat a limitation as a release blocker when it affects a required control or recovery path. Record any accepted loss of synthetic data explicitly, with its exact scope and recovery consequences.

**Commercial.** While the Product Owner confirms there are no active customers or real operational data, use the proportionate procedure for the actual inventory and activity. Reuse compatible Development/Test evidence for tests and migration rehearsals. Choose backup, recovery and any maintenance arrangements based on the real deployment. Deletion or loss of data requires its own authorization. Reevaluate the policy when customer use or real operational data begin.

**Client Production.** Give real customer data first priority and apply rule 14 in full. Keep operational verification read-only under rule 14. Complete the target-specific backup, recovery, migration and rollback checks required by the risk. Reuse valid pre-production evidence for matching technical scenarios and keep the mandatory checks for the exact target.

**Before any extra verification**, establish the concrete risk, whether valid evidence already exists, which changed conditions could invalidate it, whether a simpler check is sufficient and whether the result could change the decision. Run it only when it adds evidence that matters.

Security, authorization, instance isolation, data integrity, schema compatibility and necessary migration protections apply in every instance. Each recovery exception requires an explicit decision for the specific risk, target and data at stake. The environment label grants no authority for data loss.

### Focused regression testing — 8 December 2026

- **REG-01 — OPTIONAL FEATURE REGRESSION.** When a change introduces or modifies optional functionality in a flow, verify the base flow both with the option and without it.
- **REG-02 — CONSECUTIVE OPERATIONS.** When a change affects a creation form, its initialization or navigation to or from it, verify at least two consecutive operations in the same session. Confirm separate identifiers, drafts and persistent outcomes.
- **REG-03 — PERSISTENT OUTCOME VERIFICATION.** For modified essential flows, run a relevant integration probe that checks the persistent result, its integrity and absence of duplicates. Frontend mocks alone are insufficient when the change affects the Web/API contract, the order of operations or persistence.

Apply the rules in proportion to impact and reuse valid evidence for matching scenarios. Run the focused checks affected by the change. Full suite reruns require a specific risk or coverage reason. Run probes that write data in Development/Test or an isolated laboratory. Client Production rule 14 remains in effect.

[Incident and regression evidence](docs/UX-V25.1-INFORMARI-RELEASES-20261208.md)

## Windows archive password custody — 8 December 2026

Use Windows DPAPI `CurrentUser` for reusable archive passphrases, bound to the exact instance and credential generation. Configure the passphrase once in the masked local form. Keep recovery custody independent of the workstation and keep distinct passphrases for Development/Test, Commercial and Client Production. Before downtime, confirm access from the actual executor or verify availability of the masked manual fallback. Keep passphrases out of arguments, environment variables, transcripts, plaintext files and Project Sources. Backup, recovery, independent download and restore still require their existing authority, target and evidence. Use the [reviewed archive custody scripts](tools/archive-custody/README.md) from Git and prepare the isolated runtime and independent custody before downtime. [Backup and restore](docs/BACKUP-RESTORE.md#windows-archive-password-custody)

## Independent AI Verification — Railway Cloud Agent

Product Owner policy, effective 7 December 2026.

ChatGPT Work may recommend Railway Cloud Agent as an independent source of analysis and verification when risk, complexity or uncertainty justifies a second opinion. Recommended uses are:

- Verification of solutions proposed by Work.
- Additional review of code implemented by Codex.
- Diagnosis of technical incidents.
- Review of deployment and migration plans.
- Investigation of UNKNOWN operations in Update Manager.
- Identification of overlooked risks or missing safeguards.

Permanent rules:

1. Reuse the existing **DevTest — AI Technical Diagnostic** automation, scoped exclusively to Development/Test. Do not create a second automation or separately launch a standalone agent for this workflow.
2. Keep Run as Railway, APPROVE_EDITS and `enabled=false`. Keep scheduled and automatic triggers inactive; do not add bootstrap, credentials or expand access.
3. Use the agent selectively, on demand, within the exact authorized scope, with checks of the intended target and authority, supervised manual execution and an appropriate time and cost budget. The residual risk accepted for earlier manual experiments is not standing authority for new or unattended operations. APPROVE_EDITS does not certify complete credential isolation.
4. Provide the original relevant evidence, preferably without the other agents' conclusions. Minimize and anonymize material as appropriate; never disclose secrets or protected customer data. Supply scoped code/evidence rather than unnecessary direct repository access.
5. Never approve edits requested by the agent. Its purpose is diagnosis and recommendations, not remediation. Stop on unauthorized access or attempted modifications.
6. Verify its findings independently against technical evidence. Separate confirmed findings, hypotheses and insufficient evidence; check false positives and specific proposed fixes before accepting them.
7. Do not make the agent's opinion a mandatory release gate.
8. Agreement between agents does not replace tests, exact-target evidence or mandatory security, compatibility, recovery and release gates. For UNKNOWN operations, reconcile the original operation without duplicate dispatch, unjustified rollback or premature success; an AI report grants no operation authority.
9. Preserve rule 14 for Client Production and isolation between all three instances. The Development/Test agent has no authority to operate on Commercial or Client Production.
10. Avoid duplicate checks and assess the benefit against time and cost. Invoke a second opinion when it can materially improve the decision, not as routine overhead.

## Update distribution policy - 2026-11-14

- Recommend Update Manager first for the exact instances and changes it actually supports and finds eligible. Follow the [canonical distribution and reconciliation workflow](docs/RELEASE-ROLLBACK.md#update-manager-standard-distribution-workflow). For an unsupported category, use another release path only under its exact authorization and applicable safety gates.
- Inspect Git branch, HEAD, origin and dirty state before changes. Preserve existing work and history; use an isolated branch and commit only the approved scope after focused tests and security/diff review. Documentation-only changes need document checks, not application suites.
- Bind every release to the exact candidate SHA and target. Use approved, authenticated compatibility evidence covering that change; unrelated tests and earlier successful operations do not establish eligibility.
- Keep Development/Test, Client Production and Commercial isolated, with separate deployments, databases, Storage, credentials and domains. A shared codebase does not authorize cross-instance access or copying live data.
- Preserve the existing application, role/location rules and backend authorization. Prioritize data protection, security, correctness, recovery and stability.
- Push, merge, deployment, infrastructure/secret changes, hosted migrations and restore require explicit authorization for the exact scope and target. Local implementation, a commit or a test PASS does not grant that authorization.
- Preserve exact-target confirmation, mandatory compatibility/configuration/recovery checks and the durable operation journal. Reconcile an uncertain result against the existing operation; do not dispatch another deployment or automatically retry or roll back without the required separate authorization.
- The Client and Commercial iPhone recovery exceptions applied to their exact historical Web patches. The later Release B restores cover each instance's protected PostgreSQL and private Storage cutoff. Revalidate backup currency and scope for a later operation. [Release B recovery evidence](docs/BACKUP-RESTORE.md#release-b-v23-recovery-points)
- Never put credentials, tokens, passwords or live data in source, documentation, logs or conversation. Use the existing local Windows-protected credential/session mechanisms.
- Distinguish local implementation, deployed evidence, VERIFIED_SUCCESS and Product Owner acceptance. Assess permanent documentation before closing material changes; report DOCUMENTATION UPDATE REQUIRED or DOCUMENTATION IMPACT: NONE with a reason.

The recorded scope and evidence limits are in [current state](docs/PROJECT-CURRENT-STATE.md) and the [instance registry](docs/INSTANCE-REGISTRY.md). Existing architecture, security and historical documentation remain in place.
