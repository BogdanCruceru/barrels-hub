# Barrel Hub — operational current state

As-built reference inspected on 2026-09-06. Actual repository and verified infrastructure state override stale documentation. This is an operational map, not a product roadmap or a claim that every business flow has passed manual acceptance.

## Checkpoint identity

| Item | State |
|---|---|
| Normal Windows repository | `C:\Dev\barrels-hub` |
| Development branch | `feature/task-deadline` |
| Stable checkpoint at the **beginning** of Slice 3 | `b8f26d564b61ac2a1d0dae150ec8afc49cb0a1c4` |
| Slice branch | `codex/mvp-stabilization-backup-docs` |
| Slice 3 promotion | **PENDING REVIEW — not committed/promoted by this work** |
| Application schema | v16, ledger `public.schema_migrations` |

The base SHA above is historical once Slice 3 is promoted; it is not an evergreen “latest SHA”. Before commit update this document's promotion status; after commit record the actual resulting SHA in the promotion report/release record. A commit cannot embed its own final SHA. Verify the current checkpoint with `git rev-parse HEAD`, `git rev-parse origin/feature/task-deadline`, and the deployment source SHA; do not infer it from this page alone.

## What is implemented

React/PWA Web, modular NestJS API, shared Zod/TypeScript contracts; persistent users and JWT authentication; optional renewable sessions; Admin Users, Locations, Divisions, mappings, memberships and Management Scopes; scoped Task visibility and writes; scoped independent Work Requests; linked approvals, decisions, supersession and fulfillment completion gates; image attachments; generic Web Push with PostgreSQL outbox; Task and Request preview/XLSX reporting; audit and idempotency/concurrency protection.

Membership is assignment eligibility, not management authority. Roles, current user location access and active Management Scopes have distinct purposes. See [permissions](PERMISSIONS.md), not the original role matrix, for current behavior. API authorization is not replaced by hidden Web controls.

## Environments and known deployment evidence

- Local: PGlite by default; PostgreSQL for disposable technical proof. Memory mode is nonpersistent and not a production substitute.
- Development/Test: Railway `talented-wisdom`, environment **named `production`**, services `@barrels/api` and `@barrels/web`. This label is **not Client Production**.
- Client Production: separate, protected `https://hub.foodstation.ro`; not inspected or operated on in Slice 3.

User-supplied verified evidence at the Slice 3 base: API deployment SUCCESS, build/startup PASS, PostgreSQL connected, schema v16 ready. Web SKIPPED for that SHA because no relevant Web runtime source changed. This work does not independently revalidate deployment or live variables. See [environment registry](ENVIRONMENTS.md).

## Technical validation baseline

Slice 2: two full API runs on distinct fresh disposable PostgreSQL resources, each **2122 passed / 0 failed / 2 unchanged external HEIC fixture skips**. API typecheck/build and diff check passed. These are accepted prior results, not suites rerun for documentation.

Web has prior accepted feature validation; do not invent a current combined Web count from older chat checkpoints. Reproduction commands and required database setup: [MVP test gate](MVP-TEST-GATE.md). Product Owner browser/device testing is a separate acceptance step.

## Remaining stabilization and recovery status

- Slice 3: documentation and **synthetic** database restore proof; pending review/promotion. Live DB backup and object backup NOT EXECUTED. See [backup/restore and drill evidence](BACKUP-RESTORE.md).
- Slice 4 and Slice 5: remaining stabilization stages; precise scope, owner and acceptance criteria **TO BE DECIDED/confirmed by Product Owner**. No authoritative specification for them exists in this repository; do not turn historical backlog items into commitments.
- Backup frequency, retention, RPO/RTO and object-backup automation remain explicit operational decisions, not completed capabilities.

## Safe continuation

1. Read this page, [architecture](ARCHITECTURE.md) and the relevant runbook.
2. Confirm logical environment, approved base SHA, clean working tree, branch and origin. Stop on unexpected state.
3. Follow [release/rollback](RELEASE-ROLLBACK.md); obtain separate approval for live writes, credentials, deployments or Client Production.
4. Never use a restored snapshot with delivery workers or live object credentials enabled until isolation and access have been reviewed.
5. Preserve evidence outside chat; no dump, token, PIN, private key or live environment values in Git.

## Documentation map

[Architecture](ARCHITECTURE.md) · [Permissions](PERMISSIONS.md) · [Environments](ENVIRONMENTS.md) · [Variable inventory](ENVIRONMENT-VARIABLES.md) · [Release/rollback](RELEASE-ROLLBACK.md) · [Backup/restore](BACKUP-RESTORE.md) · [Troubleshooting](TROUBLESHOOTING.md) · [Test gate](MVP-TEST-GATE.md).

Numbered 01–10 documents are preserved historical plans/decisions, not current operational authority. [Push details](11-generic-web-push.md) and [renewable auth](12-renewable-web-auth-dormant.md) are subsystem references; deployment activation must still be verified separately.
