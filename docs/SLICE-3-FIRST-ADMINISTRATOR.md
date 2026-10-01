# First Administrator bootstrap (Slice 3)

**2026-09-10 — IMPLEMENTED / DEVELOPMENT/TEST PASS.** Implementation `5862d7dec85d6e678f9ba37aaf450f7e9f935636`, developed on `feature/report-track-first-admin-bootstrap` from `9056f474a8ba2389390d0b21006b82d5bd3bb743`, was promoted to shared `feature/task-deadline` and is the Product Owner-verified successful Development/Test API application SHA. The [dated close-out](INSTANCE-REGISTRY.md#developmenttest-slice-3-close-out) distinguishes that deployment from later documentation commits. The CLI itself was not executed on Development/Test or a real Commercial target.

Product Owner runtime evidence: PostgreSQL connected, schema v17 ready and Nest startup PASS; Web skipped the Slice 3 commit and its existing deployment remains SUCCESS. Read-only verification found LEGACY origin, schema 17, one v17 row and 17 ledger rows. Counts remained users 9, Locations 4, Requests 45 and Tasks 34; `user.first_administrator_bootstrapped` count was zero. No migration, bootstrap or Administrator creation occurred. Development/Test is intentionally not a valid bootstrap target. Successful CLEAN bootstrap remains proven on disposable PostgreSQL 17.6 / PGlite targets only; no managed/customer Administrator or Commercial Clean deployment is claimed.

## Approved authentication and scope

The Product Owner approves the existing **4-digit numeric PIN as the final authentication model**, including Administrator accounts. Bootstrap uses the canonical application PIN validation and [IdentityService](../apps/api/src/auth/identity.service.ts) hashing: random salt, scrypt and existing timing-safe verification. Five failed login attempts still impose a ten-minute lock; active-user, JWT and session protections remain intact. No credential-hardening follow-up is required by this slice.

The [one-shot CLI](../apps/api/src/auth/bootstrap-first-administrator.ts) provisions the first active `EXECUTIVE_MANAGER` on an already initialized, completely empty CLEAN database. It is separate from HTTP/API startup. It loads no AppModule, starts no server or workers, and calls neither normal startup migrations, v17/v18 migrations nor the CLEAN initializer. It creates no session, refresh token, job, notification or Storage object. The original Slice 3 added no endpoint, dependency, environment variable, schema migration or Web change; later provider-only integration is described below.

## Slice 6A.2 managed validation integration

The implemented [candidate managed profile](MANAGED-SUPABASE-CLEAN.md) adds only explicit provider validation to this flow and was promoted in application `f4531224ce9e8fb4cfda5cebc94b0bb10086fb62`. A managed PostgreSQL binding includes `providerProfile: "supabase-clean-v1"`, matching non-secret `DATABASE_PROVIDER_PROFILE` in the bootstrap process. The dedicated direct-login application principal, provider footprint and app ownership/ACL/default contract are revalidated with receipt/target checks. PGlite does not accept this field. This does not alter the approved PIN/TTY rules, one-user/one-audit transaction, zero-access postconditions or repeat refusal. Historical Slice 3 runtime evidence above remains unchanged. The later [Slice 6A hosted acceptance](INSTANCE-REGISTRY.md#developmenttest-slice-6a-close-out) exercised LEGACY startup with the provider selector absent and zero bootstrap audits; no real bootstrap occurred and real managed CLEAN certification remains pending.

## Target and operator input

Use an explicitly approved target and the existing protected connection configuration, with the reviewed API already built. From the repository root:

```powershell
node apps/api/dist/auth/bootstrap-first-administrator.js --help
node apps/api/dist/auth/bootstrap-first-administrator.js --binding '<APPROVED_NONSECRET_BINDING_JSON>'
```

The binding file stays outside Git and contains only the [Slice 2 binding fields](ARCHITECTURE.md#clean-initialization-entrypoint): `engine`, `initializationId`, `exclusiveProvisioning: true`, and the engine-specific identity. PostgreSQL database/user/server address/port must match server-reported values. PGlite requires the existing canonical directory and its `PG_VERSION` file. Missing, memory, unknown or mismatched engine configuration fails closed. `DEMO_USERS_ENABLED` must be absent or the literal `false`; other values are rejected before IdentityService can enter its demo path.

The operator confirms the expected initialization UUID, then supplies display name, username, optional email, PIN and Confirm PIN. Canonical rules apply: trimmed display name 3–120 characters, normalized username 3–50 characters, optional validated email, exactly four numeric PIN digits and matching confirmation. The operator cannot select roles, inactivity, location access, Memberships, Management Scopes or bypass flags.

Both input and output must be real TTY streams. [Terminal input](../apps/api/src/auth/bootstrap-terminal.ts) is non-echoing for every field, including PIN and confirmation; it discards pasted-ahead input and restores raw/paused state on success, cancellation, validation failure or error. There is no visible stdin fallback, PIN argument, PIN environment setting or credential configuration file. PIN-named environment variables and additional binding fields are rejected. The CLI supplies no default, shared or demo PIN. Temporary PIN references are cleared on completion/failure as far as practical with JavaScript strings.

Keep other writers and ordinary application startup excluded during this explicitly authorized provisioning step. The command does not establish a new database credential or TLS configuration procedure. A successful command reports only bootstrap success and the new non-secret user UUID; failures report stable codes, without raw database errors, URLs, PINs, hashes or input objects.

## Guarded transaction and exact records

[DatabaseService](../apps/api/src/database/database.service.ts) provides a migration-free connection/transaction path. PostgreSQL uses one checked-out connection, explicit `READ COMMITTED` isolation, a ten-second lock timeout, transaction advisory lock `(103, 1701)` and deterministic `SHARE ROW EXCLUSIVE` locks over the application tables, ledger and receipt. The connection acquisition also has a ten-second bound. Idle and checked-out connection errors have non-logging handlers; query failures are sanitized. PGlite uses its existing exclusive directory ownership and connection-wide transaction serialization, without pretending to use PostgreSQL advisory locks.

Explicit read-committed isolation prevents an inherited repeatable-read default from retaining a stale empty-state snapshot while waiting. Table locks also conflict with ordinary data writers; an empty `users` row lock or advisory lock alone is insufficient. Transaction-local `row_security=off` makes queries fail if row security would filter their results; it does not grant a bypass. See [PostgreSQL locking](https://www.postgresql.org/docs/17/explicit-locking.html) and [row-security behavior](https://www.postgresql.org/docs/17/runtime-config-client.html).

After locks, the same transaction executor rechecks target identity, matching initialization UUID, `CLEAN_BASELINE`, supported effective schema 18, full existing baseline/schema/security verification, baseline ID/checksum/coverage 16 and CLEAN ledger `[17,18]`. All application data tables must be empty, including inactive users, organization relationships, Requests/approvals, Tasks, operational events, notifications, attachments, audit, sessions, outbox and push/subscription records. Both operational code sequences must remain unused. LEGACY v18/v17/v16/older, fresh/unmarked, malformed/tampered/incomplete or unsupported state is rejected.

The [bootstrap service](../apps/api/src/auth/first-administrator.service.ts) writes exactly:

| Record | Values |
|---|---|
| One `users` row | New UUID; canonical display name and username; validated email or NULL; existing salted scrypt hash; active true; roles only `["EXECUTIVE_MANAGER"]`; `location_ids=[]`; failed attempts 0; lock NULL; normal creation/update timestamps |
| One `audit_events` row | Action `user.first_administrator_bootstrapped`; resource type `user`; resource ID is the new user UUID; normal audit UUID/time; metadata only `subjectUserId`, `initializationId`, `executionMode: "operator_cli"` |

No existing technical actor convention was present, and `audit_events.actor_id` is mandatory with no users foreign key. Bootstrap reserves `00000000-0000-4000-8000-000000000003` as a **technical operator-CLI actor**. It is not an authenticated principal, creates no second user and does not claim that the new Administrator authenticated to create themselves.

Before commit, postconditions verify the exact user/audit, all other application data counts still zero, unchanged schema/receipt/ledger and unused sequences. No Location, Division, mapping, Membership or Management Scope is fabricated. Later normal administration may create additional Executive users; no global single-Executive constraint is introduced.

## Onboarding and repeat behavior

The existing Executive role can log in, access Administration and create Locations, Divisions and mappings with zero location access. Normal AdminUsers create/update contracts and active Location validation remain unchanged. After creating the organization, explicitly grant appropriate Location access and provision normal users/relationships through Administration. Empty location access grants no global operational or reporting scope. Membership means work eligibility; Management Scope means management authority; neither is required for Executive administrative capability.

Every later bootstrap attempt fails while any user or prior audit remains, including an inactive user or non-Executive. It does not reset a PIN, reactivate an account, overwrite credentials or clean data. An existing PGlite ownership lock is not stolen or deleted automatically.

## Failure and recovery

Failures before commit roll back user and audit together. Lock contention/deadlock returns a stable lock failure; other failures return sanitized input, binding, precondition, postcondition or general failure codes. No retry occurs automatically.

`first_admin_commit_outcome_unknown_verification_required` means preserve the binding/receipt and obtain read-only verification of the exact target, user count/identity and technical audit before any further decision. Lost output, interruption or uncertain acknowledgement is not permission to rerun blindly. Do not retrieve the hash or PIN as part of that verification.

After successful commit, code rollback leaves the user and audit intact. Account mistakes require a separately reviewed account-management/recovery procedure. Do not use DELETE, reset or reprovisioning as automatic bootstrap recovery; preserve the CLEAN receipt and ledger. See [Slice 3 rollback](RELEASE-ROLLBACK.md#slice-3-first-administrator-rollback).

## Validation and remaining boundaries

[Unit/terminal tests](../apps/api/src/auth/first-administrator.spec.ts) and [disposable integration tests](../apps/api/src/auth/first-administrator.integration.spec.ts) add 147 cases across input isolation, the independent zero-data table inventory, provenance/dirty-state rejection, real CLI execution, existing login/lockout/JWT/session behavior, zero-location Administration, ordinary provisioning, different-username races, inherited isolation, real connection termination, bounded lock timeout, atomic failures, uncertain commit acknowledgement and restart. PostgreSQL 17.6 and PGlite are enabled in both full gates. See the [exact gate evidence](MVP-TEST-GATE.md#report-and-track-slice-3-first-administrator-gate).

No real Administrator was created. Implementation/testing and this documentation close-out accessed or changed no live database; the subsequent independent Product Owner read-only runtime verification is recorded above. The retained pre-v17 Development/Test recovery checkpoint was untouched. Managed Commercial CLEAN provisioning/execution, clean-start Web guidance, branding, Storage readiness and commercial infrastructure remain separate work. Client Production was not accessed or changed; the [instance registry](INSTANCE-REGISTRY.md#developmenttest-slice-3-close-out) records only the supplied Development/Test evidence.
