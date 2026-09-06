# Barrel Hub — operational current state

As-built reference inspected on 2026-09-06. Actual repository and verified infrastructure state override stale documentation. This is an operational map, not a product roadmap or a claim that every business flow has passed manual acceptance.

## Checkpoint identity

| Item | State |
|---|---|
| Normal Windows repository | `C:\Dev\barrels-hub` |
| Development branch | `feature/task-deadline` |
| Stable checkpoint at the **beginning** of Slice 3 | `b8f26d564b61ac2a1d0dae150ec8afc49cb0a1c4` |
| Historical Slice 3 branch | `codex/mvp-stabilization-backup-docs` |
| Slice 3 historical checkpoint | `8c7bd327ca9e4148142325e1cc46c2c7af8cb7a8` — completed, reviewed, committed and promoted |
| Slice 4 historical checkpoint | `08493c4518f819e7cc790a67f67b0aa2f6530c52` — completed, reviewed, committed and promoted |
| Current phase | Slice 5 — Final MVP Technical Gate; pending final verification |
| Application schema | v16, ledger `public.schema_migrations` |

The SHAs above are historical checkpoints, not evergreen “latest SHA” claims. Authoritative current repository state comes from Git: `git rev-parse HEAD`, `git rev-parse origin/feature/task-deadline`, `git status --short`, and `git rev-list --left-right --count HEAD...origin/feature/task-deadline`. Verify deployment source SHAs separately. Record each resulting promotion SHA in its release record; this document does not predict its own future commit SHA.

## What is implemented

React/PWA Web, modular NestJS API, shared Zod/TypeScript contracts; persistent users and JWT authentication; optional renewable sessions; Admin Users, Locations, Divisions, mappings, memberships and Management Scopes; scoped Task visibility and writes; scoped independent Work Requests; linked approvals, decisions, supersession and fulfillment completion gates; image attachments; generic Web Push with PostgreSQL outbox; Task and Request preview/XLSX reporting; audit and idempotency/concurrency protection.

Membership is assignment eligibility, not management authority. Roles, current user location access and active Management Scopes have distinct purposes. See [permissions](PERMISSIONS.md), not the original role matrix, for current behavior. API authorization is not replaced by hidden Web controls.

Completed stabilization includes Task lifecycle and assignment/responsible divisions, Task and Work Request authorization, Inbox/push security, Admin User mutation + audit transaction safety, Docker context hardening, Slice 2 deterministic PostgreSQL test isolation, Slice 3 operational documentation/synthetic restore proof, and Slice 4 targeted AppShell UX stabilization. Implemented functionality is not a claim that Slice 5 or Product Owner acceptance has passed.

## Environments and known deployment evidence

- Local: PGlite by default; PostgreSQL for disposable technical proof. Memory mode is nonpersistent and not a production substitute.
- Development/Test: Railway `talented-wisdom`, environment **named `production`**, services `@barrels/api` and `@barrels/web`. This label is **not Client Production**.
- Client Production: separate, protected `https://hub.foodstation.ro`; DO NOT TOUCH without separate explicit Client Production authorization. Slice 5 does not authorize a release there.

User-supplied verified evidence at the Slice 3 base: API deployment SUCCESS, build/startup PASS, PostgreSQL connected, schema v16 ready. Web SKIPPED for that SHA because no relevant Web runtime source changed. This work does not independently revalidate deployment or live variables. See [environment registry](ENVIRONMENTS.md).

User-supplied historical Slice 4 Railway evidence for `08493c4518f819e7cc790a67f67b0aa2f6530c52`: Web SUCCESS, build PASS, Railway healthcheck `/` PASS; API SKIPPED because no API runtime source changed; existing API runtime SUCCESS. This is not final Slice 5 Railway verification, which remains required after the local technical gate. No Railway access is part of this documentation correction.

## Technical validation baseline

Slice 2: two full API runs on distinct fresh disposable PostgreSQL resources, each **2122 passed / 0 failed / 2 unchanged external HEIC fixture skips**. API typecheck/build and diff check passed. These are accepted prior results, not suites rerun for documentation.

Slice 4 historical accepted evidence: polling focused **23/23 PASS**, existing AppShell mounted **7/7 PASS**, full Web **766 PASS / 0 FAIL**, Web typecheck PASS and Web build PASS. These and the Slice 2 results are earlier-slice evidence, NOT Slice 5 execution results.

The first Slice 5 attempt stopped at documentation precheck before expensive tests. Slice 5 has NOT yet rerun full API twice, full Web, the focused security gate, reporting gate or Docker API/Web gate. Reproduction commands and required database setup: [MVP test gate](MVP-TEST-GATE.md). Product Owner browser/device testing is a separate acceptance step.

## Remaining stabilization and recovery status

- Slice 3: COMPLETE. Operational documentation and **synthetic disposable** database restore drill PASS: PostgreSQL 17.11, schema v16 → v16, all 17 table counts/fingerprints matched, relationships/orphans, sequences, RLS/ACL and audit/outbox PASS; disposable resources cleaned. This is not a real backup. See [backup/restore and drill evidence](BACKUP-RESTORE.md).
- Slice 4: COMPLETE. AppShell badge polling stabilized with per-endpoint and cross-context single-flight, no polling-only serialized request storm, stale success/error isolation, semantic role/location context normalization, transient-error state preservation, recovery, and StrictMode/unmount safety. Focused Escape/focus improvement completed; bottom navigation investigated, with no demonstrated code change required.
- Slice 5: CURRENT / PENDING FINAL TECHNICAL GATE. First-attempt status: **PRECHECK BLOCKED ON STALE DOCUMENTATION**. A reviewed documentation correction is required before gate re-run. After this correction is committed/promoted, restart the final gate from the **new exact approved Git SHA**, not the historical Slice 4 SHA. Neither TECHNICALLY DONE nor MVP TECHNICAL GATE PASS is established.
- OPERATIONAL SIGN-OFF PENDING: real Development/Test DB backup **NOT EXECUTED**; real Development/Test object/attachment backup **NOT EXECUTED**; Product Owner manual sign-off **PENDING**. Client Production backup **NOT EXECUTED / DO NOT ACCESS**.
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
