# Permanent engineering rules

Read [docs/AI-PROJECT-CONTEXT.md](docs/AI-PROJECT-CONTEXT.md) first, then the relevant existing guides. Real verified repository and infrastructure state remains authoritative.

## Update distribution policy - 2026-11-14

- Recommend Update Manager first for the exact instances and changes it actually supports and finds eligible. Follow the [canonical distribution and reconciliation workflow](docs/RELEASE-ROLLBACK.md#update-manager-standard-distribution-workflow). Unsupported categories remain blocked; a manual deployment is not an automatic bypass.
- Inspect Git branch, HEAD, origin and dirty state before changes. Preserve existing work and history; use an isolated branch and commit only the approved scope after focused tests and security/diff review. Documentation-only changes need document checks, not application suites.
- Bind every release to the exact candidate SHA and target. Use approved, authenticated compatibility evidence covering that change; unrelated tests and earlier successful operations do not establish eligibility.
- Keep Development/Test, Client Production and Commercial isolated, with separate deployments, databases, Storage, credentials and domains. A shared codebase does not authorize cross-instance access or copying live data.
- Preserve the existing application, role/location rules and backend authorization. Prioritize data protection, security, correctness, recovery and stability.
- Push, merge, deployment, infrastructure/secret changes, hosted migrations and restore require explicit authorization for the exact scope and target. Local implementation, a commit or a test PASS does not grant that authorization.
- Preserve exact-target confirmation, mandatory compatibility/configuration/recovery checks and the durable operation journal. Reconcile an uncertain result against the existing operation; do not dispatch another deployment or automatically retry or roll back without the required separate authorization.
- The Client iPhone recovery exception is limited to that exact patch. Complete Client PostgreSQL/Vault/Storage recovery remains uncertified. A Web rollback is not a data restore. Only the [exact Commercial iPhone update](docs/COMMERCIAL-IPHONE-WEB-PREPARATION.md) has a recorded VERIFIED_SUCCESS and separate Product Owner physical iPhone PASS; its Web rollback exception does not certify full PostgreSQL/Storage restore (NOT_TESTED) or other Commercial releases.
- Never put credentials, tokens, passwords or live data in source, documentation, logs or conversation. Use the existing local Windows-protected credential/session mechanisms.
- Distinguish local implementation, deployed evidence, VERIFIED_SUCCESS and Product Owner acceptance. Assess permanent documentation before closing material changes; report DOCUMENTATION UPDATE REQUIRED or DOCUMENTATION IMPACT: NONE with a reason.

The recorded scope and evidence limits are in [current state](docs/PROJECT-CURRENT-STATE.md) and the [instance registry](docs/INSTANCE-REGISTRY.md). Existing architecture, security and historical documentation remain in place.
