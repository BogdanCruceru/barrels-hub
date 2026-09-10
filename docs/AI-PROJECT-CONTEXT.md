# Project orientation: Barrel Hub and Report & Track

- Context status: MAINTAINED
- Last context review: 2026-09-10
- Repository source of truth: YES
- ChatGPT Project Sources require refresh after relevant repository changes.

The real repository and infrastructure state override historical values recorded in documentation.

This is the master orientation for humans, Codex and ChatGPT. Permanent engineering rules live in [AGENTS.md](../AGENTS.md). Approved future architecture below is a product decision, not a claim that its implementation or infrastructure already exists.

## Product and workflow

Barrel Hub is an existing operational workflow application for organizations with physical locations and operational teams. Extend the working application; do not rebuild it from scratch. The Product Owner is not a programmer: explain outcomes, risks and decisions in plain language.

Core workflow: problem/request → assignment → responsible person and deadline → explicit takeover → execution → blockage and follow-up when necessary → evidence → completion → management verification → closure.

Requests include problem reports, approval requests and suggestions. Tasks carry execution, deadlines, responsibility, blockage and evidence. Linked approvals can require fulfillment Tasks and affect completion gates. Resolution, management verification and administrative closure are distinct; administrative closure does not prove successful fulfillment. Inbox/notifications and scoped reports/exports support follow-up.

## Roles and authorization

- Executive/Administrator: the existing code role is `EXECUTIVE_MANAGER`, not a separate Administrator role. It administers users and organization catalogs and has operational/reporting authority only where the applicable backend policy grants it.
- Location Manager: management authority uses an active location-wide Management Scope.
- Division Manager: management authority uses an active exact Location + Division scope where the endpoint permits it.
- Staff/executors and functional roles: work eligibility and actions depend on current identity, location access, assignment, memberships and endpoint rules. Functional roles are not Division identities.
- Membership = work/assignment eligibility. Management Scope = management authority. Neither replaces roles or `users.location_ids`; empty location access never means global access.

Backend authorization is mandatory. Task read, Task writes, Request management, approvals, assignment and reporting have separate policies. New Task approvals use server-owned Executive-first routing; stored legacy Division-authority approvals keep their explicit rules. See [permissions](PERMISSIONS.md) and the current [Task](../apps/api/src/authorization/task-read.policy.ts), [Request](../apps/api/src/authorization/independent-request.policy.ts) and [approval](../apps/api/src/work-requests/linked-approvals.service.ts) implementations.

## Codebase and instances

The monorepo contains [React/TypeScript Web](../apps/web/package.json), [NestJS/TypeScript API](../apps/api/package.json) and [shared contracts](../packages/contracts/src/index.ts). Deployment uses Railway; application persistence uses PostgreSQL and attachments use separate Object Storage. PGlite/memory development modes are not proof of hosted PostgreSQL behavior.

The approved commercial evolution is **Report & Track**, using one codebase with separate deployments, databases, Object Storage, secrets, domains and brand profiles. Existing Client Production keeps its legacy presentation until a reviewed, explicitly promoted change. Development/Test is separate; a provider environment named `production` does not establish its business classification. Report & Track Commercial and future customer Production instances are separate intended targets, not existing resources certified by these documents.

The Commercial Clean presentation instance starts with one Executive/Administrator and no organization or operational data. Configure the organization with the prospective customer, then create the first scenario. Never populate it from a Client Production backup or a fake demo organization. See the [exact baseline and implementation gaps](REPORT-TRACK-COMMERCIAL-CLEAN.md).

Commercial Clean v1 presentations are Product Owner/operator-controlled. Prospect self-service accounts, unattended trials and unrestricted public prospect access are not approved; they require a separate Product Owner decision and authentication/security review. This rule does not redesign authentication or claim implemented access controls.

## Slice 1: operational Location catalog

**Implemented in Slice 1:** PostgreSQL/PGlite operational Location existence and listing use persisted organization data through the existing repository. New active Locations created in Administration can participate in Request creation, assignment/assignee lookup and scoped filters/reports when the actor has explicit legitimate location access and satisfies the applicable backend policy. Creating a Location grants no access automatically; empty access returns zero operational Locations. Inactive/nonexistent Locations are rejected for new work where required, while historical read/replay policies remain unchanged. See the [runtime architecture](ARCHITECTURE.md#organization-and-work).

**Still pending:** first-Administrator bootstrap, clean-start UX, configurable branding and commercial infrastructure provisioning. The separate zero-location database initializer is reintroduced only on the isolated compatibility-fix branch below; it is not promoted or deployed. Historical v12 seeds and legacy ID/code verification intentionally remain unchanged; Commercial Clean is not fully implemented. See the [remaining implementation gaps](REPORT-TRACK-COMMERCIAL-CLEAN.md#current-implementation-gaps).

Slice 1 source and tests were verified on **2026-09-09** on `feature/report-track-location-catalog`, based on `3ad6fc168acde1015954ec8829cc8aac94d097ad`. Development/Test promotion to `e84673bbacf6998c1be4251917e6925ff59a46ac`, successful API deployment and Product Owner manual acceptance are now recorded in the [dated Slice 1 close-out](INSTANCE-REGISTRY.md#developmenttest-slice-1-close-out). Web deployment was skipped for that promotion; the existing Web remains successful. This is not Client Production or Commercial Clean deployment evidence.

## Slice 2: clean database initialization

**2026-09-10 — rollback initiated:** the Development/Test Slice 2 API failed with `InitializationError: initialization_metadata_schema_invalid`. Product Owner verification found schema v16, one v16 row and no committed v17 row. Shared application source was restored to pre-Slice-2 `789fabf59f9effbd819123a09e398779e5d4e51f`; the Product Owner subsequently verified recovery and representative data preservation. Clean initialization is absent from that recovered shared source, and Commercial Clean remains NOT deployed/verified. The cause and isolated fix are recorded below. See the [2026-09-10 runtime failure and rollback](INSTANCE-REGISTRY.md#developmenttest-slice-2-runtime-failure-and-rollback).

**2026-09-10 — isolated fix, not promoted:** on `fix/report-track-v17-supabase-compat` from recovered source `02f4e19b0fbee2f196a86907ff9ae4897c042ab7`, the original failure was reproduced on disposable PostgreSQL 17.6. Managed public-schema defaults retained `service_role` access to the new metadata table/function. The fix revokes that access only on those new objects and retains the strict owner-only contract, with safe invariant diagnostics. See the [isolated compatibility investigation](SLICE-2-V17-COMPATIBILITY.md) for read-only evidence, regressions, rollback proof and the managed-target decision. Slice 2 Development/Test acceptance remains outstanding.

**Historical implementation/test evidence for `5da1919fb19c75ddb5f6e6377bcb3e4e7b07e02d`, tested locally on disposable databases (not current functionality):** a dedicated one-shot initializer creates an empty PostgreSQL/PGlite application schema from immutable baseline `report-track-clean-v16-v1`, with persisted `CLEAN_BASELINE` provenance and additive v17 metadata. It creates zero users, including zero Administrators. The future one-Executive Commercial Clean baseline still requires a separate bootstrap slice.

Legacy databases retain their real v1–v16 ledger rows and append v17 once. Clean databases record baseline coverage 16 separately and only the actually executed v17 ledger row. Normal startup classifies and verifies origin before historical SQL; it never converts an existing database to clean based on an environment flag. Clean startup skips historical seeds and rejects demo user seeding. Unknown/malformed history or provenance fails closed. Attachment readiness uses the shared effective-schema capability while preserving its structural checks and backend authorization.

Initialization requires verified target binding and exclusive provisioning. It rejects existing/ambiguous targets; it does not clean, adopt or delete existing data. Zero operational/audit/session/outbox/subscription counts are initialization postconditions, not permanent restart requirements after onboarding. See the [operator entrypoint and limitations](ARCHITECTURE.md#clean-initialization-entrypoint), [commercial status](REPORT-TRACK-COMMERCIAL-CLEAN.md#historical-slice-2-clean-database-foundation) and [rollback boundaries](RELEASE-ROLLBACK.md#slice-2-initialization-and-v17-rollback).

This Slice 2 implementation review is dated **2026-09-09**, on `feature/report-track-clean-initialization` from `789fabf59f9effbd819123a09e398779e5d4e51f`. It is source/test evidence, not a deployed application SHA or a claim of live v17 migration. No Development/Test live database, Client Production, Storage or hosted infrastructure was accessed or changed for this implementation. The [instance registry](INSTANCE-REGISTRY.md) retains separately verified runtime evidence.

## Verified source observation and historical differences

Repository inspection on **2026-09-09**, after fetching origin, verified the Development/Test source `origin/feature/task-deadline` at **`f9d77c13d20234c61d93fb89b4f45bc32ab4c924`**. This is the original documentation source observation, not an evergreen latest SHA or a live deployed SHA. No live infrastructure was inspected during that original documentation task; later verified Development/Test source and deployment evidence is recorded separately in the [instance registry](INSTANCE-REGISTRY.md#developmenttest-slice-1-close-out). Other instances remain UNVERIFIED.

The earlier Client release audit used `codex/client-v16-20260908` at `17037fa9161b728ee3050a0c23a81d00cb7e1459`. Its file tree matched the Development/Test source, but its commit history was different. It was not selected as this documentation base.

Historical records remain intact:

- [PROJECT-CURRENT-STATE.md](PROJECT-CURRENT-STATE.md) records an earlier technical gate with manual sign-off and a real Development/Test backup pending. Its branch/phase labels and test counts are dated evidence.
- A later closeout on `origin/docs/manual-testing-stabilization-closeout`, commit `c139cf9f3f94a8280bbf80198b9637190ba056f4`, records manual stabilization closed and a completed Development/Test database backup for the application checkpoint above. That documentation commit is not an application release. Its file is not present on this source line; inspect it without switching branches with `git show c139cf9f3f94a8280bbf80198b9637190ba056f4:docs/manual-testing-stabilization-closeout-2026-09-07.md`.
- That later backup evidence does not establish a binary Storage backup, a restore test of the real archive, or current backup coverage. Do not erase earlier dated evidence or treat any of it as current Production verification.
- [ARCHITECTURE.md](ARCHITECTURE.md) distinguishes recovered shared v16 behavior from the isolated v17 compatibility fix and retains the original Slice 2 design/test history. First-Administrator bootstrap, clean-start UX and configurable branding remain pending.
- The older [permission matrix](PERMISSIONS.md) and numbered planning documents need current endpoint code and the later executive-first rules alongside them. They do not authorize broad manager access or new functionality.

## Safe development and deployment

Verify the approved source, branch, SHA, tracking state and working tree before implementation. Verify the logical target, actual deployed service SHAs, schema, configuration and isolation before any separately authorized deployment. Never infer Client Production state from a source branch, historical record or another instance. Important infrastructure-dependent actions require safely verified current evidence; documentation-only work does not require a live connection.

Follow analysis → plan → isolated branch → implementation → focused tests → full relevant tests → review → commit → later controlled deployment. Review automatic deployment triggers before pushing. Keep Client Production promotion separate from Commercial infrastructure work. API startup runs migrations; running it against a live database is not a read-only inspection. Destructive work requires impact inspection, backup and rollback/recovery planning. Never expose secrets.

## Context maintenance and freshness

1. Repository documentation is a maintained snapshot, not a substitute for real-state verification. Keep verified implemented behavior distinct from approved future behavior.
2. When a verified material change affects product rules, architecture, authorization, database/schema, infrastructure, environments, deployment strategy, branding, Commercial Clean, backup/recovery or instance topology, update the relevant repository documentation as part of the same controlled workflow.
3. Before an important task is considered complete, explicitly report either **DOCUMENTATION UPDATE REQUIRED** or **DOCUMENTATION IMPACT: NONE**, with a short justification. Do not knowingly leave permanent repository documentation stale.
4. If implementation removes a documented limitation, update or remove the obsolete current-state statement after verification. Preserve dated historical records as history.
5. ChatGPT Project Sources are snapshots/copies of repository documents. Repository documentation remains the source of truth for those copies; real verified repository/infrastructure state remains authoritative.
6. After a committed material change to a document mirrored in ChatGPT Project Sources, remind the Product Owner to refresh that Project Source.

## ChatGPT Project Source Sync

Currently mirrored documents:

- [docs/AI-PROJECT-CONTEXT.md](AI-PROJECT-CONTEXT.md)
- [docs/INSTANCE-AND-BRANDING-ARCHITECTURE.md](INSTANCE-AND-BRANDING-ARCHITECTURE.md)
- [docs/REPORT-TRACK-COMMERCIAL-CLEAN.md](REPORT-TRACK-COMMERCIAL-CLEAN.md)

When any of these documents changes materially and the change is committed or promoted to the shared Development/Test source, remind the Product Owner to refresh the corresponding ChatGPT Project Source from the repository version. Refreshing the Project Source is a separate manual action; do not assume automatic synchronization.

## Detailed documentation

| Topic | Reference |
|---|---|
| Approved isolation and instance strategy | [Instance and branding architecture](INSTANCE-AND-BRANDING-ARCHITECTURE.md) |
| Commercial baseline and onboarding | [Report & Track Commercial Clean](REPORT-TRACK-COMMERCIAL-CLEAN.md) |
| Approved copy and pending visual integration | [Branding](BRANDING.md) |
| Deployment evidence and unknowns | [Instance registry](INSTANCE-REGISTRY.md) |
| Environment terminology | [Environments](ENVIRONMENTS.md) |
| Existing implementation and permissions | [Architecture](ARCHITECTURE.md), [permissions](PERMISSIONS.md) |
| Configuration names and operational checks | [Environment variables](ENVIRONMENT-VARIABLES.md), [troubleshooting](TROUBLESHOOTING.md) |
| Release, recovery and validation | [Release/rollback](RELEASE-ROLLBACK.md), [backup/restore](BACKUP-RESTORE.md), [test gate](MVP-TEST-GATE.md) |
