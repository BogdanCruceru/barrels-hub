# As-built architecture — isolated v17 fix; recovered shared runtime v16

Scope: the recovered shared application matches pre-Slice-2 `789fabf59f9effbd819123a09e398779e5d4e51f`, including the [Slice 1 operational Location catalog](AI-PROJECT-CONTEXT.md#slice-1-operational-location-catalog). Slice 2 clean initialization was rolled back after the [2026-09-10 runtime failure and rollback](INSTANCE-REGISTRY.md#developmenttest-slice-2-runtime-failure-and-rollback); its original design/test details below remain historical. The [isolated compatibility investigation](SLICE-2-V17-COMPATIBILITY.md) reconstructs that implementation with the service-role privilege fix; it is not promoted or deployed. Earlier [technical gate evidence](PROJECT-CURRENT-STATE.md) remains historical. This is source-level documentation, not a live infrastructure audit or evidence of promotion/deployment.

```text
Browser/PWA → React Web (Vite build, Caddy serving) → NestJS /api/v1
                                                    ├─ PostgreSQL application data
                                                    ├─ Supabase Storage S3 (binary images)
                                                    └─ Web Push provider (when enabled)
```

## Application boundaries

- [Web](../apps/web/src/App.tsx): navigation, forms, draft/applied report filters, authenticated API calls, stale-response/access revalidation, PWA/service worker. It does not enforce trusted authorization or access PostgreSQL directly. Legacy API URL is a build setting; renewable auth uses same-origin `/api/v1` through Vite/Caddy proxy.
- [API module map](../apps/api/src/app.module.ts): modular NestJS monolith, not microservices. HTTP prefix/CORS/validation in [main.ts](../apps/api/src/main.ts). Shared [contracts](../packages/contracts/src/index.ts) define DTOs and Zod input constraints. Guards/services/repositories provide actual authorization and transaction boundaries.
- [DatabaseService](../apps/api/src/database/database.service.ts): `postgres` via `pg`, default local `pglite`, optional nonpersistent `memory`. PostgreSQL pool connectivity is checked at startup. PostgreSQL transactions use one checked-out client; PGlite transactions use its transaction mechanism. Memory behavior is not an equivalent scope-authority store.

## Identity and authorization

[IdentityService](../apps/api/src/auth/identity.service.ts) owns application users and PIN/secret verification; this is **not Supabase Auth**. Legacy bearer JWT lifetime is two hours, with current identity validation. Demo users are opt-in only in explicit development/test mode. JWT configuration fails closed outside those modes.

Renewable auth implementation exists behind independent API/Web activation flags, with short-lived access JWT, HttpOnly rotating refresh credential, persisted family/token history, reuse/conflict handling and revocation. Defaults remain legacy; code presence is not evidence of live enablement. Details: [renewable auth](12-renewable-web-auth-dormant.md), [variable inventory](ENVIRONMENT-VARIABLES.md).

Application authorization uses current user/access state and canonical entity fields. RLS and revocation of direct `PUBLIC`/`anon`/`authenticated` access protect application tables; no permissive client policies substitute for API checks. Owners/superusers may bypass RLS: the privileged API database connection does not itself provide end-user row authorization. See [permissions](PERMISSIONS.md).

## Organization and work

- Admin catalog: PostgreSQL `locations`, `divisions`, `location_divisions`, active/inactive identities. Historical v12 seeds the three canonical Location identities on fresh legacy initialization. The separate clean initializer exists only on the isolated fix branch; Divisions/mappings are instance business data, not automatically populated defaults.
- Operational [OrganizationService](../apps/api/src/organization/organization.service.ts) uses persisted `locations` through the existing [AdminOrganizationRepository](../apps/api/src/admin-organization/admin-organization.repository.ts) in PostgreSQL/PGlite mode. `/locations` returns active rows filtered by the authenticated user's explicit current location access; empty access returns zero operational Locations. Creating a Location grants no access automatically. New active Locations are usable by authorized actors in Request creation and assignment/assignee lookup, subject to the existing backend policies; Task filters and reports remain scoped.
- Operational availability rejects inactive/nonexistent Locations for new work where required. Historical record access and idempotent replay retain their existing policies. Legacy v12's three Location seeds and startup ID/code verification remain unchanged. Separate zero-location initialization is reintroduced only in isolated source; first-Administrator bootstrap remains pending.
- Nonpersistent memory mode retains the legacy `pilotLocations` catalog. Persisted modes never fall back to that list when the database catalog is empty or unavailable. Memory-mode behavior is not proof of hosted/commercial PostgreSQL behavior.
- `users.location_ids` remains access context. `user_location_divisions` supports exact assignment eligibility. `user_management_scopes` grants role-compatible management authority. Neither silently replaces the other.
- Tasks have canonical source request, assignee, location, optional responsible division, due date and JSON lifecycle payload. States: ASSIGNED, ACKNOWLEDGED, IN_PROGRESS, BLOCKED, RESOLVED, ADMIN_CLOSED. Manager closure of a resolved Task is metadata (`managerDecision=CLOSED`), not a new CLOSED Task status. Locks/CAS protect concurrent writes. Administrative closure is not equivalent to successful fulfillment.
- Independent Requests: PROBLEM_REPORT, APPROVAL_REQUEST and SUGGESTION. PostgreSQL columns plus payload JSON hold identities/lifecycle. Scoped management, assignment eligibility, atomic Task+Request+audit/outbox and idempotent replay are implemented. Do not apply historical broad manager-role rules from an isolated helper without following the repository's authoritative checks.
- Linked approvals: parent Task and canonical location, Executive or exact Division decision authority, optional fulfillment Division. APPROVE can atomically create at most one fulfillment Task; REJECT creates none. Rejected approval may have one direct successor; historical predecessor remains. Active leaf obligations drive completion gates. A blocking approval is satisfied by APPROVED without fulfillment, or an associated RESOLVED Task with managerial CLOSED confirmation; ADMIN_CLOSED is not satisfaction. Approval remains APPROVED during fulfillment lifecycle. [Policy](../apps/api/src/work-requests/linked-approvals.policy.ts), [service](../apps/api/src/work-requests/linked-approvals.service.ts).

## Reporting, files and background work

- [Reporting](../apps/api/src/reporting/reporting.module.ts): Executive-only Task/Request reports with allowed-location filtering. One Request per row; canonical Division labels; independent/linked/superseded/fulfillment projections. Preview and export share normalized filters. Export limit 10,000; larger reports rejected, not silently truncated. XLSX via `write-excel-file`, formula sanitization, raw binary HTTP via `StreamableFile`, export audit. Export is **not a read-only health check** because it records audit.
- [Attachments](../apps/api/src/attachments/attachment-runtime.provider.ts): feature-gated Supabase **S3-compatible Storage**, AWS SDK with explicit S3 credentials, private `barrels-hub-attachments` bucket. DB holds attachment metadata, hashes, target IDs, lifecycle/processing state and object keys; bytes live outside PostgreSQL. Quarantine keys: `quarantine/<UUID>/raw`; normalized keys: `objects/<UUID>/attempt-N/image.jpg|png`. Server Sharp/libvips processing and staging cleanup workers run in the API when enabled; no Redis worker infrastructure exists. Authorized signed links expire, but already issued links remain bearer capabilities until expiry. [Backup implications](BACKUP-RESTORE.md#attachmentobject-backup-is-separate).
- Push uses subscriptions, PostgreSQL `outbox_events` and `push_deliveries`, leases, retry bounds, deduplication and current recipient revalidation before delivery. API background polling is feature-gated; sending to an external provider is not a database rollbackable action. Redis, Resend, AI recommendations and a general configurable workflow engine are historical plans, not deployed modules proven by this repository.
- [Audit](../apps/api/src/audit/audit.service.ts): actor/action/resource/time/metadata records. Mutation paths pass transaction handles where atomic audit/outbox is required. Restoring the DB also restores pending jobs, subscriptions and sessions: keep all external effects isolated after restore.

## Migration and packaging

**Recovered shared source:** DatabaseService uses the pre-Slice-2 historical v1–v16 migration chain and legacy verification. **Isolated fix source:** v17 classification, seedless initialization and effective-schema capabilities are reconstructed. The new-object security step additionally revokes `service_role` table/function access; historical migrations, baseline and contracts are unchanged. Metadata mismatch errors now name safe invariant identifiers. See the [isolated compatibility investigation](SLICE-2-V17-COMPATIBILITY.md). No live initialization or retry is authorized by this document.

### Historical Slice 2 migration design

The following records implementation `5da1919` before its 2026-09-10 rollback; it does not describe the current restored startup.

Real historical SQL/invariant verification remains in DatabaseService; [initialization and v17 metadata](https://github.com/BogdanCruceru/barrels-hub/blob/5da1919fb19c75ddb5f6e6377bcb3e4e7b07e02d/apps/api/src/database/database-initialization.ts) are separate. No newer migration existed at the approved Slice 2 source base. Historical v1–v16 SQL, v12 seeds and legacy verification are unchanged. Normal startup first classifies origin under an initialization lock. A pristine unmarked database follows the legacy path; an unmarked contiguous legacy ledger can resume that path. A verified clean receipt uses baseline coverage and never replays v1–v16. Unknown/malformed metadata, missing clean provenance, gaps/conflicting ledger entries or schema/security drift fail closed.

| Origin | Effective coverage at v17 | Persisted migration ledger |
|---|---|---|
| LEGACY | Real historical migrations plus additive v17 | Original 1–16 rows/timestamps retained; 17 appended once |
| CLEAN_BASELINE | Immutable baseline covers 1–16; v17 actually executed | Only 17; no fabricated 1–16 rows |

`schemaState()` / `hasSchemaCapability()` are the shared authority for effective coverage. [Attachment readiness](../apps/api/src/attachments/attachments.repository.ts) uses capability 9 and retains its structural checks; missing legacy-v9 history still fails. No authorization policy or empty-location access rule is relaxed. Future migrations must extend classification/coverage explicitly and record only work actually executed.

V17 adds only `schema_initialization` and its protection function/triggers: singleton origin, baseline ID/checksum/coverage for clean origin, initialization UUID and timestamp. Constraints and immutable row/truncate triggers protect the receipt; PostgreSQL applies RLS and revokes client access. It stores no credentials or customer-identifying infrastructure values. Catalog verification checks the protection schema, including enabled triggers. This is verifiable database metadata, not cryptographic attestation against a privileged owner who can rewrite both schema and data.

The [frozen clean baseline](https://github.com/BogdanCruceru/barrels-hub/blob/5da1919fb19c75ddb5f6e6377bcb3e4e7b07e02d/apps/api/src/database/clean-baseline-v16.json) has ID `report-track-clean-v16-v1`. Its SHA-256 is pinned in initialization code and covers `JSON.stringify()` of the parsed artifact (DDL, security, source reference and expected contracts), independent of file line endings/indentation. The artifact was derived from the unchanged v1–v16 chain on disposable PostgreSQL 17.11 using schema-only pg_dump, excluding comments, session settings, random psql guards and redundant public-schema creation. Historical RLS/revocations/default privileges are explicit security DDL; the global function-default policy is not assumed to be captured by a public-schema-only dump.

[Parity tests](https://github.com/BogdanCruceru/barrels-hub/blob/5da1919fb19c75ddb5f6e6377bcb3e4e7b07e02d/apps/api/src/database/database-initialization.spec.ts) independently execute historical v1–v16 and compare catalog structure, columns/defaults, constraints, indexes, sequences, rules/triggers, RLS/policies, effective grants and default privileges. Shared schema is stored once; PGlite's historical lack of PostgreSQL server-role RLS/default-privilege hardening is an explicit engine override. Neither engine executes business seed DML in the clean path. Once approved/distributed, do not edit this baseline in place; use reviewed additive migrations or a separately reviewed new baseline identity.

Startup can write schema metadata. Do not point a newer API at an old live database merely to inspect it. Never edit ledger rows to manufacture compatibility.

## Clean initialization entrypoint

**Historical Slice 2 procedure:** the entrypoint was removed from recovered shared source and is reintroduced only on the isolated fix branch. The commands below are not authorization to execute it live. Pristine-target limits remain unchanged; the provider ACL fix does not certify managed CLEAN provisioning.

The dedicated [initializer](https://github.com/BogdanCruceru/barrels-hub/blob/5da1919fb19c75ddb5f6e6377bcb3e4e7b07e02d/apps/api/src/database/initialize-clean.ts) constructs only DatabaseService/ConfigService. It does not load AppModule or dotenv, start HTTP, attachment/Push workers, outbound delivery, provisioning or credential discovery. With the reviewed API built, invoke from the repository root:

```powershell
node apps/api/dist/database/initialize-clean.js --help
node apps/api/dist/database/initialize-clean.js --binding '<APPROVED_NONSECRET_BINDING_JSON>'
```

The binding is an operator-reviewed non-secret JSON file outside Git. Both engines require a stable UUID `initializationId` and explicit `exclusiveProvisioning: true`. PostgreSQL requires `engine: "postgres"`, `database`, `user`, `serverAddress` and integer `serverPort`, matched against the server's actual current database/user/address/port after locking. The server-reported address/port can differ from a proxy hostname/port; verify them in the separately authorized provisioning workflow rather than guessing. PGlite requires `engine: "pglite"` and the exact canonical absolute `directory` matching the approved local target.

Use the intended schema-owning runtime role and existing protected process connection settings; never put passwords or connection URLs in the binding or repository. `DATA_STORE` must explicitly match the approved engine, using existing `DATABASE_URL` or `PGLITE_DATA_DIR` configuration. `DEMO_USERS_ENABLED` must be unset or the literal `false`; clean startup and IdentityService also reject demo seeding. Memory and unknown stores are rejected for initialization. No new persistent activation variable is introduced. This command does not establish a new credential or TLS provisioning procedure.

Provision a dedicated fresh target and exclude all other writers before running the command. The code verifies binding, absence of application relations/sequences/ledger/provenance and unexplained public types/routines or non-system schemas, then rechecks under locking. Existing/partial/populated targets are refused without cleanup or adoption. Supported clean targets are pristine dedicated PostgreSQL databases and approved PGlite directories; provider-prepopulated schemas, additional/default grants, changed ownership or different engine versions require separate review, not automatic allowlisting. These tests do not establish managed-provider provisioning compatibility.

Baseline DDL, PostgreSQL security/default privileges, v17, receipt and zero-count verification commit as one transaction. PostgreSQL uses a shared initialization advisory lock with a bounded wait; PGlite uses serialized work plus an exclusive sibling `.barrels-db-lock` directory held for the connection lifetime. An existing PGlite lock is never stolen: after a crash, an operator must first establish that no process owns the database and separately review recovery. Cooperative locks cannot exclude unrelated or older clients; exclusive provisioning is a prerequisite.

Do not start the ordinary application until initialization succeeds. Ordinary startup of a pristine unmarked database remains legacy initialization. An identical completed clean initialization can return `ALREADY_INITIALIZED` only after verifying its receipt, full contract, zero rows and unused code sequences. Different IDs or onboarding data are refused. An uncertain commit acknowledgement reports `clean_initialization_commit_outcome_unknown`: preserve the binding ID and verify the exact target/receipt before any reviewed retry; never reset, adopt data or invent ledger rows to resolve it.

Immediately after initialization all 16 application data tables are empty, including approvals within `work_requests`, audit/outbox, sessions, subscriptions/deliveries and attachments. The ledger has only 17; metadata has one receipt. Zero counts are not restart conditions after legitimate onboarding. First-Administrator bootstrap, clean Web UX, branding, Storage initialization and commercial infrastructure are outside Slice 2. [Recovery and rollback](RELEASE-ROLLBACK.md#slice-2-initialization-and-v17-rollback) remain separate controlled workflows.

## Packaging and health

Docker API builds on Node Alpine with HEIC-capable libvips/Sharp and starts `apps/api/dist/main.js`; Web builds Vite then serves via Caddy. [Dockerfile.api](../Dockerfile.api), [Dockerfile.web](../Dockerfile.web), [Caddyfile](../Caddyfile), [.dockerignore](../.dockerignore). API image copies the build workspace; documentation/scripts may be packaged by `COPY . .`, but no startup script invokes the restore helper. It runs only with its explicit CLI argument. Dumps/local credentials are excluded; exclusion is defense in depth, not permission to store secrets in the repo.

`GET /api/v1/health` returns configured storage/persistent status after startup. [HealthController](../apps/api/src/health.controller.ts) does **not query PostgreSQL on each request**, expose schema version, or prove every dependency is healthy. Use startup evidence and separately authorized diagnostic checks; never equate HTTP 200 with functional E2E.
