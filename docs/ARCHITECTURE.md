# As-built architecture — schema v16

## Web component standard — 2026-09-22

Ant Design `6.5.0` is the preferred library for new Web controls, forms and reusable interface elements. Reuse existing shared components before creating new ones; this is not a prescription to convert stable existing UI or add another UI library. `TaskDeadlinePicker` is the shared standard for compatible editable date-time inputs, using `dayjs` `1.11.23`. Standard flows use `minuteStep=5`; exact-minute flows such as blocked-task review scheduling explicitly use `minuteStep=1`. Existing Report & Track branding, validation, authorization, payloads, browser-local-to-UTC conversion, OK/cancel and clear/reset behavior remain application contracts. Real-browser desktop/mobile acceptance remains required for popup geometry and focus-sensitive behavior.

Scope: repository at the historical [Slice 3 base](PROJECT-CURRENT-STATE.md), with the [Slice 1 operational Location catalog update](AI-PROJECT-CONTEXT.md#slice-1-operational-location-catalog). This is source-level documentation, not a live infrastructure audit or evidence of promotion/deployment.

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

## Slice 4 Web guidance and access reload

The [simple commercial candidate](AI-PROJECT-CONTEXT.md#simple-commercial-candidate) retains this Web product behavior with ordinary PostgreSQL v1-v16 startup. The following Slice 4 evidence refers to its original source checkpoint; no CLEAN initializer, provenance, managed profile or bootstrap command is included here.

[Slice 4](SLICE-4-CLEAN-START-UX.md) is locally implemented/tested on its isolated branch, not deployed or accepted on Development/Test. Existing Web routes host contextual guidance: Home reads the Executive-only Administration Location catalog; Organization and Users use their persisted catalogs; Create Request distinguishes confirmed empty authorized options from unavailable reads. No schema-provenance flag, wizard, persisted progress or global account scan is introduced.

An explicit own-Location access save offers **Reîncarcă accesul**. `AuthProvider.reloadAccess()` reuses existing stored/renewable session restoration and server `/me` verification. Transient failure retains the saved account result and previous verified principal; the page provides retry. Invalid authentication still expires normally. Delayed results cannot overwrite a newer login or its stored session. No save response or locally selected Location becomes an authentication grant. Backend authorization, Membership/Management Scope validation and historical visibility policies remain unchanged; API, contracts, schema, dependencies and environment settings are unchanged.

Mounted tests and responsive CSS review passed. The [manual acceptance checklist](SLICE-4-CLEAN-START-UX.md#manual-acceptance-after-authorized-promotion) remains required, including real 320/360/390px rendering. No live target was inspected or changed for this implementation.

## Identity and authorization

[IdentityService](../apps/api/src/auth/identity.service.ts) owns application users and PIN/secret verification; this is **not Supabase Auth**. Legacy bearer JWT lifetime is two hours, with current identity validation. Demo users are opt-in only in explicit development/test mode. JWT configuration fails closed outside those modes.

Renewable auth implementation exists behind independent API/Web activation flags, with short-lived access JWT, HttpOnly rotating refresh credential, persisted family/token history, reuse/conflict handling and revocation. Defaults remain legacy; code presence is not evidence of live enablement. Details: [renewable auth](12-renewable-web-auth-dormant.md), [variable inventory](ENVIRONMENT-VARIABLES.md).

Application authorization uses current user/access state and canonical entity fields. RLS and revocation of direct `PUBLIC`/`anon`/`authenticated` access protect application tables; no permissive client policies substitute for API checks. Owners/superusers may bypass RLS: the privileged API database connection does not itself provide end-user row authorization. See [permissions](PERMISSIONS.md).

## Organization and work

- Admin catalog: PostgreSQL `locations`, `divisions`, `location_divisions`, active/inactive identities. v12 seeds the three canonical location identities on clean start; Divisions/mappings are instance business data, not automatically populated defaults.
- Operational [OrganizationService](../apps/api/src/organization/organization.service.ts) uses persisted `locations` through the existing [AdminOrganizationRepository](../apps/api/src/admin-organization/admin-organization.repository.ts) in PostgreSQL/PGlite mode. `/locations` returns active rows filtered by the authenticated user's explicit current location access; empty access returns zero operational Locations. Creating a Location grants no access automatically. New active Locations are usable by authorized actors in Request creation and assignment/assignee lookup, subject to the existing backend policies; Task filters and reports remain scoped.
- Operational availability rejects inactive/nonexistent Locations for new work where required. Historical record access and idempotent replay retain their existing policies. Slice 1 leaves v12's three Location seeds and startup ID/code verification unchanged. The later [first-Executive operator command](FIRST-EXECUTIVE-OPERATOR.md) provisions one account on an already initialized empty v16 installation without running migrations; the operator then deactivates the seeds in Administration. This yields zero active operational Locations while preserving three required physical identities. Target execution and hosted acceptance remain pending.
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

Real schema SQL and invariant verification are in DatabaseService, not a Supabase CLI migration directory. `onModuleInit()` applies v1–v16 using the migration ledger and versioned PostgreSQL advisory-lock/transaction paths. Do not edit ledger rows or run a separate invented migration command. Startup may perform schema work; do not point a newer API at an old live DB merely to inspect it.

Docker API builds on Node Alpine with HEIC-capable libvips/Sharp and starts `apps/api/dist/main.js`; Web builds Vite then serves via Caddy. [Dockerfile.api](../Dockerfile.api), [Dockerfile.web](../Dockerfile.web), [Caddyfile](../Caddyfile), [.dockerignore](../.dockerignore). API image copies the build workspace; documentation/scripts may be packaged by `COPY . .`, but no startup script invokes the restore helper. It runs only with its explicit CLI argument. Dumps/local credentials are excluded; exclusion is defense in depth, not permission to store secrets in the repo.

`GET /api/v1/health` returns configured storage/persistent status after startup. [HealthController](../apps/api/src/health.controller.ts) does **not query PostgreSQL on each request**, expose schema version, or prove every dependency is healthy. Use startup evidence and separately authorized diagnostic checks; never equate HTTP 200 with functional E2E.
