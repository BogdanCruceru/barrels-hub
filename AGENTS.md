# Permanent engineering rules

Read [docs/AI-PROJECT-CONTEXT.md](docs/AI-PROJECT-CONTEXT.md) first, then the relevant existing guides. Real verified repository and infrastructure state remains authoritative.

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
    - Base estimates on complexity and comparable operations. When an estimate or monitoring budget is exceeded, update the forecast, explain the delay and continue within the authorized scope while the operation progresses safely. Reapproval remains necessary for actual authority limits and system gates. Keep writer-guard and recovery deadlines enforceable. Report progress inline while work continues.

14. **Client Production protection.** Client Production is a protected operational environment. Standard post-release verification is read-only. Check the deployment IDs and SHAs, health, liveness and readiness, schema and data integrity, authorized access to existing data and photographs, configuration, security, logs and worker state. Inspect the actual side effects of each endpoint before calling it. A GET can record an audit event, renew a session or mark an item as read.

    Never create test users or accounts, locations, divisions, memberships, management scopes, tasks, reports, approvals, conversations, comments, photographs, attachments, Inbox or Push notifications, or any other fictitious records in Client Production. Do not modify real records for testing, run technical experiments or execute automated tests that produce operational writes. Run write-based functional tests in Development/Test, Commercial without active customers, or an isolated laboratory.

    Release authorization grants no permission to create test data. Each exception requires separate, explicit and prior Product Owner approval. If an executor accidentally creates QA data, stop writes immediately, report the exact records and effects, and request remediation authority. Preserve records and audit history. Never delete records automatically.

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

- Recommend Update Manager first for the exact instances and changes it actually supports and finds eligible. Follow the [canonical distribution and reconciliation workflow](docs/RELEASE-ROLLBACK.md#update-manager-standard-distribution-workflow). Unsupported categories remain blocked; a manual deployment is not an automatic bypass.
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
