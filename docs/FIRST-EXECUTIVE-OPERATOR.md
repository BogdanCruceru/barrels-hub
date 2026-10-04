# First Executive operator command

**2026-09-11: implemented and locally validated; pending review, not run against a hosted instance.** This command provisions one account on an already initialized ordinary PostgreSQL v16 installation. It does not initialize or migrate a database, start the API/workers, expose an HTTP route, or change Locations. See the [commercial baseline](REPORT-TRACK-COMMERCIAL-CLEAN.md) and [instance isolation rules](INSTANCE-AND-BRANDING-ARCHITECTURE.md).

## v18 release boundary — 2026-10-04

Commercial is now accepted at schema v18; this existing operator command remains deliberately **v16-only**. It refuses a v18 ledger with `schema_v16_required` and no user/audit/ledger writes (retained Commercial regression PASS). It is not a provisioning/repair procedure for the accepted v18 instance. The historical installation steps below require a reviewed v16 source and separate target authorization; do not bypass the gate or downgrade a schema. [Accepted release evidence](COMMERCIAL-V18-RELEASE-PREPARATION.md).

## Preconditions

- Obtain target-specific authorization and independently verify the intended isolated installation and reviewed application source. Keep the API/workers stopped while provisioning. Do not target an existing customer installation.
- Initialize the database through the normal v1-v16 application path first. The operator command requires exactly ledger versions 1 through 16; it cannot repair or upgrade an incomplete installation.
- Every application table except the migration ledger and three legacy Locations must be empty. This includes all users (also inactive users), Divisions/mappings, memberships/scopes, requests/approvals, Tasks, notifications, attachments, outbox, push, sessions and prior audit records.
- The Location catalog must contain only the original BP / RN / CP IDs, codes and names. Active or inactive seed rows are accepted and preserved.
- Use the existing protected connection configuration outside Git: `DATA_STORE=postgres`, `DATABASE_URL` supplied through the operator's approved environment, and `DEMO_USERS_ENABLED` absent or `false`. No new connection/provisioning environment variable is required. Never put connection values or PINs in command arguments, repository files, transcripts or logs.

The command checks application state only. It does not certify cloud configuration, inspect Object Storage or establish backups. Verify those separately before presentation use.

## Invocation

From the repository root, with existing dependencies installed, build the reviewed source:

```powershell
pnpm --filter @barrels/contracts build
pnpm --filter @barrels/api build
```

Then run explicitly in an interactive input/output terminal with the approved connection environment already available:

```powershell
pnpm --filter @barrels/api operator:first-executive
```

`pnpm --filter @barrels/api operator:first-executive --help` displays usage without connecting. The compiled entry point is `apps/api/dist/operator/create-first-executive.js`. No account values or connection strings are accepted as arguments; redirected input/output is refused.

The command prompts for username, display name and a PIN without echo. It reuses existing username/display-name/four-digit PIN validation and `IdentityService.createUser` normalization and hashing. Press Ctrl+C to cancel before provisioning. Line editing depends on terminal capabilities; cancelling and restarting is safe before submission. The command never prints the PIN, connection value, validation payload or raw database error.

## Result and safety

One transaction locks the application tables against concurrent writes, checks the ledger and empty state, creates the user through `IdentityService.createUser`, and records one `user.first_executive_provisioned` event through `AuditService.record`. The new account is the event's actor/resource, with metadata identifying the operator-command origin; no existing application administrator is impersonated.

The account is always active, with exactly `EXECUTIVE_MANAGER`, empty location access and no memberships or management scopes. Operators cannot select extra roles/access. No operational data or Location changes are made. The migration ledger is untouched. Two concurrent invocations cannot both pass the empty-user check; repeat execution is refused. An error before commit rolls back both user and audit. Lock contention is bounded and fails without automatic retry.

On failure or an interrupted/uncertain completion, independently inspect the target's user/audit state before another attempt. Do not delete users or other data to make the command pass. Account recovery after successful provisioning uses a separately reviewed process, not this first-account command.

## Commercial installation flow

1. Initialize the normal v1-v16 database.
2. Run the first-Executive command once.
3. Start the ordinary API and log in as that Executive.
4. Deactivate BP, RN and CP through existing Administration. This is a separate operator action with its existing authorization and audit behavior; the command does not perform it.
5. Create the customer's real Locations/Divisions and mappings. Explicitly configure user location access, memberships and applicable management scopes before operational work.

After step 4 and before customer organization setup: one Executive, zero **active** operational Locations, three inactive legacy technical Location rows, zero Divisions/mappings/memberships/scopes and zero operational records. Technical provisioning/login/deactivation audit and session records are expected. Empty location access never grants global access.

The inactive seeds remain visible in Administration, can be reactivated by an authorized Executive, and reserve codes BP/RN/CP. The Home empty-catalog setup card does not appear because the physical catalog is not empty. Historical access/reporting rules remain intact; this first account has no access to those seeds. Real Locations can be created through the normal UI with other unique codes.

## Local validation

The focused [operator tests](../apps/api/src/operator/create-first-executive.spec.ts) cover the exact account/audit result, unchanged seeds/ledger, rejected pre-existing users and data, incomplete/newer ledgers, repeat/concurrent provisioning, rollback after audit failure, no implicit initialization, hidden PIN input, cancellation and error redaction. Concurrency and rollback use disposable local PostgreSQL; identity/audit/v12/startup regressions and API typecheck/build also passed. This evidence is not hosted acceptance or authorization to run the command against a real instance.
