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

## Web UI standard — 2026-09-22

- Ant Design `6.5.0` is the preferred Web UI library for new controls, forms and reusable interface elements. Reuse existing shared components and preserve the established Report & Track presentation; do not convert the whole UI or add another UI library without explicit approval.
- `TaskDeadlinePicker` is the shared standard for compatible editable date-time controls. It uses `dayjs` `1.11.23` aligned with Ant Design. Preserve browser-local date/time semantics, existing validation, authorization, payloads and clear/confirm/cancel behavior.
- Standard date-time selection uses `minuteStep=5`; flows that require exact all-minute precision, including blocked-task review scheduling, explicitly use `minuteStep=1`. Preserve existing non-grid minute values without rounding.
