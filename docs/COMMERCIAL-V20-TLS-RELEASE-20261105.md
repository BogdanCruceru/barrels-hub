# Commercial v20 TLS release candidate — local only

This candidate builds on the full Commercial integration `f1e4f56`, guarded migration `a962699`, and verified TLS `c99aae0`. The currently deployed API is `a2312c37`, with Commercial LEGACY v18; Web remains on `4fe2a92`. No deployment or live migration is authorized by this document.

## Startup contract

The Commercial API must use `COMMERCIAL_STARTUP_MODE=verify-legacy-v20`, `DATABASE_TLS_MODE=verify-full`, the existing `DATABASE_TLS_CA_PEM` and `DATABASE_URL`, `DATA_STORE=postgres`, and `API_SCHEMA_POLICY=verify` (or unset). The previous `verify-legacy-v18` setting is rejected by v20. The mode verifies LEGACY origin, exact ledger through v20, v18/v19/v20 invariants and required baseline structures inside a read-only transaction; it cannot initialize or migrate a schema. Demo seeding and attachments must remain disabled in this mode. Push remains enabled when configured; its first cycle is scheduled after listen and may write notification data only after startup. The standard non-Commercial startup and Dev/Test features are preserved.

Do not use this API in normal mode on v18. The v20 migration operator is separate, has an explicit approval and exact-target gates, validates CA and hostname, requires operator-declared writer exclusion and maintenance, and applies existing v19 and v20 inside one transaction. Its declared gate is not evidence that writers are actually excluded.

## Proposed future sequence — separate approval required

1. Recheck Commercial target, current ledger, administrator/session, CA, independent configuration, API/Web source pins, pending Railway changes and recovery. Decide and verify a recovery point and procedure, including the effects of rollback on all newer data. No current restore point or restore test is established by this local preparation.
2. Establish an independently verified maintenance window and exclude **all** writers, old API replicas, Push/other workers and direct clients. If using this candidate's maintenance-only server, verify the previous API has fully stopped and that maintenance serves without constructing the application/database/worker; `API_RELEASE_MODE=maintenance` or `--writers-excluded` by itself does not prove exclusion. This maintenance deployment is a separate code/infrastructure action from migration and needs exact approval.
3. Run the reviewed Commercial migration entrypoint once under its target/approval/CA gates. Check its output and independently verify the ledger and preserved administrator/data. If the transaction outcome is unknown, keep writers excluded and inspect the real state; never retry automatically. Failed v20 before commit rolls back v19 and v20 together; post-commit is not reversed by reverting code.
4. In a separate approved API deployment, atomically select the candidate with `API_RELEASE_MODE=normal`, `COMMERCIAL_STARTUP_MODE=verify-legacy-v20`, and retained TLS settings. Verify strict TLS and hostname, v20 read-only startup, readiness, auth/session renewal, authorization, API and Push logs; restore access only after the checks pass.
5. Promote the reviewed Web commit separately with its own source/watch rules. Verify Report & Track branding, desktop/mobile flows, Tasks, approvals including no self-approval, comments, Inbox, Workload and administrator. Do not deploy or modify other instances.

## Rollback and outstanding gates

Before migration, reverting the maintenance/API deployment to the previous v18 release is a possible availability rollback, subject to retaining TLS. After committed v20, **do not assume** that v18 API or Web can safely operate on v20: backward compatibility has not been established. Keep maintenance and writers excluded while evaluating a forward fix or an explicitly authorized, verified database recovery. Existing historical checkpoints are not evidence of a current restorable snapshot, and no restore was attempted. Rollback of code cannot undo schema/data changes. The prior potentially exposed database credential remains a separate security issue; rotation is not part of this preparation. Live migration and service changes need new Product Owner authorization.
