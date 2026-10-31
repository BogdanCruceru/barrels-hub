# Permanent engineering rules

Read [docs/AI-PROJECT-CONTEXT.md](docs/AI-PROJECT-CONTEXT.md) first as the master AI orientation document, then the relevant detailed guides. Real verified repository/infrastructure state remains authoritative.

- Preserve the existing application. Prioritize data protection, security, correctness, rollback, stability, simplicity, UX, performance, then development speed.
- Maintain one shared codebase. Use separate deployments, PostgreSQL databases, Object Storage, secrets and domains per customer/environment. Do not maintain permanent customer-specific code forks or branches.
- Keep Existing Client Production, Development/Test and Report & Track Commercial isolated from one another. Sharing source code does not authorize sharing data, credentials or deployment targets.
- Select branding per deployment; preserve the exact legacy presentation by default. Never rebrand a customer by manually replacing shared assets.
- Multi-tenancy is not the current architecture. Do not introduce tenant identifiers or tenant authorization without explicit approval.
- Membership means work/assignment eligibility; Management Scope means management authority. Membership != Management Scope. Roles and location access remain separate inputs to endpoint-specific policies.
- Empty location access must never mean global access. Enforce authorization in the backend; UI filtering and hidden controls are not authorization.
- Verify real repository state before important changes and real target infrastructure state before infrastructure-dependent actions. Historical documentation is not current deployment evidence. Stop on unexpected dirty work or an ambiguous source/target; never discard others' changes.
- Before completing any material product, architecture, authorization, database, infrastructure, deployment, branding, environment, Commercial Clean, backup/recovery or instance topology change, assess whether permanent project documentation is affected.
- Before closing such a task, explicitly report either **DOCUMENTATION UPDATE REQUIRED** or **DOCUMENTATION IMPACT: NONE**, with a short justification.
- Do not knowingly leave permanent repository documentation stale. Update affected documents in the same controlled workflow; when implementation removes a documented limitation, update or remove its obsolete current-state statement after verification.
- Do not perform destructive database work without impact inspection, a verified backup, a reviewed rollback/recovery plan and target-specific authorization. A code rollback is not a database rollback.
- Implement and validate all new features, bug fixes, stabilization work and behavioral changes in Development/Test first, even when the issue was discovered in Client Production or another customer instance. Client Production and customer instances are not experimentation or first-validation environments; production incident investigation may use read-only evidence, but the fix must be developed and tested in Development/Test first.
- After Development/Test acceptance, promote the exact approved change separately to Commercial and/or Client Production only through an explicitly authorized, verified and rollback-capable promotion. An emergency production hotfix may bypass this sequence only with explicit authorization when delay creates greater operational or data-safety risk; reproduce, test and reconcile it back into Development/Test immediately afterward.
- Use isolated branches, focused tests, relevant regression checks and review before promotion. A feature reaches a customer only through explicitly authorized promotion/deployment to that instance; check automatic deployment triggers before pushing.
- Never expose secrets in source, documentation, logs, tool output or conversation. Keep credentials and backups outside the repository; do not copy live data into commercial/demo instances.

## Efficient working protocol — 2026-10-03

This is the canonical protocol; other project documents should reference it rather than duplicate it.

### Normal flow and real STOP boundaries

For an approved feature: analysis/inspection → implementation → focused tests and directly relevant regressions → security/data/UX diff review → affected permanent documentation → local commit → concise report. Use an isolated branch and confirm the working tree is clean after the commit. This Product Owner-approved default authorizes Codex to complete low-risk local operations, including the local commit after successful verification, within the approved task scope without repeated permission requests. An explicit review-only, no-edit or no-commit instruction overrides this default; never include unrelated work.

STOP for a genuine material boundary: unresolved product decisions; unexpected repository/source drift; unrelated dirty work; unapproved schema/design expansion; a material test defect; authorization/security broadening; destructive action; live DB/infrastructure/configuration work outside the prompt; or a new risk materially different from the authorized scope. Preserve unrelated changes and evidence; do not automatically repair drift. Client Production's critical customer data take priority over speed or release convenience; local autonomy never authorizes operations on Client Production or Commercial.

### Product Owner authorization by sent prompt

When preparing the next technical prompt for the Product Owner, explain what it will do, its risk, rollback, estimated duration, and provide the exact Codex prompt. The Product Owner decides whether to send it; no separate conversation turn asking “Do you authorize?” is required.

A sent prompt authorizing a feature uses the local workflow above unless it sets a narrower boundary. Push, merge, deployment, hosted migrations, infrastructure changes and other live operations require separate explicit authorization for the exact scope and target; a local commit or local test PASS does not authorize them. A prompt granting those operations authorizes **only those explicitly listed operations**. Do not ask again for the same authorization inside that scope. This is not blanket permission: a new live database mutation, destructive SQL, live restore/overwrite, credential/secret/configuration change, Railway/Supabase infrastructure change, unlisted deployment/push, or Client Production/Commercial access requires a new explicit prompt covering that action. All existing security, backup and rollback/recovery gates remain mandatory.

### Git, database and security

- Before modifications verify branch, HEAD, origin and clean/dirty state. Before promotion verify the exact source, destination, topology and automatic deployment triggers.
- Preserve history. No force push, `reset --hard`, shared-history rebase or branch deletion unless specifically reviewed and authorized as an exceptional case. Prefer fast-forward promotion and a reviewed `git revert` for shared rollback.
- Inspect database impact first; prefer additive, reversible migrations. Never rewrite historical migrations or edit migration-ledger rows to manufacture compatibility. Destructive DB work requires impact analysis, a verified backup, recovery/rollback plan and exact-target authorization. Code rollback is not DB rollback.
- Backend authorization is authoritative; UI hiding is not authorization. Never expose or persist secrets in source, documentation, logs or conversation.

### Proportional testing and time/cost control

- Run focused tests and directly relevant regressions, plus typecheck/build when relevant. Do not automatically run expensive unrelated full suites for a narrow change or documentation-only work.
- Broaden testing when shared infrastructure/contracts/persistence changed, security/authorization risk requires it, or regression evidence indicates wider impact.
- Group compatible completed features into reviewed releases rather than deploying each local slice independently. Retain test/build/review evidence tied to its exact source; rerun checks only when later changes, failures, drift or unresolved risks invalidate that evidence. Reverify current target identity and safety controls before authorized hosted execution; avoiding repetitive investigations never waives an execution safety gate.
- Before every technical action requested of the Product Owner, communicate an estimated duration.
- For work likely to exceed about 20–30 minutes, state the problem, why now, expected benefit, risk if deferred, estimate, maximum time budget, success criteria, stopping condition and simpler fallback.
- After 1–2 meaningful failed cycles, STOP and reassess rather than retry mechanisms indefinitely. A new approach must remain within authorization; do not weaken safety gates to finish.

### Reporting and source of truth

Default concise report: STATE / CHANGES / TESTS / REVIEW / SAFETY / GIT / DEPLOYMENT / VERDICT. Expand only when risk or failure needs detail. Report documentation impact under the permanent rules above, and distinguish technical PASS from Product Owner acceptance and deployed evidence.

Real repository, real deployed state and real infrastructure override chats and stale documentation. Codex executes and verifies; Codex is not the final source of truth.

## Web UI standard — 2026-09-22

- Ant Design `6.5.0` is the preferred Web UI library for new controls, forms and reusable interface elements. Reuse existing shared components and preserve the established brand presentation; do not convert the whole UI or add another UI library without explicit approval.
- `TaskDeadlinePicker` is the shared standard for compatible editable date-time controls. It uses `dayjs` `1.11.23` aligned with Ant Design. Preserve browser-local date/time semantics, existing validation, authorization, payloads and clear/confirm/cancel behavior.
- Standard date-time selection uses `minuteStep=5`; flows that require exact all-minute precision, including blocked-task review scheduling, explicitly use `minuteStep=1`. Preserve existing non-grid minute values without rounding.
