# COMMON-ARCHITECTURE · Web Push · 17 December 2026

All three releases use one limit of 20 active non-expired subscriptions per account in @barrels/contracts. Enrollment is serialized per account with a PostgreSQL transaction lock. Every endpoint retains its owner. An active subscription can be reused at the 20-subscription limit. Explicit expiry excludes it from capacity and status. Successful admission reconciles expired entries. Existing worker responses 404/410 invalidate a specific endpoint and prevent replay. No age-based eviction, new table, scheduled cleanup, or manual management interface. A distinct 21st valid registration is refused. Temporary provider failures keep the registration. The Web client distinguishes conflict, invalidation and capacity errors and requires explicit active confirmation. Session renewal waits for enrollment. An unknown expiry cannot authorize cleanup. Capacity can still be exhausted.

---

# Railway project labels and instance identity · 17 December 2026

Use immutable Railway project, environment and service IDs for technical targeting. Display labels follow `Report & Track — DEV`, `Report & Track — Commercial` and `Report & Track — [Customer Name]`. Keep the Commercial label until separately authorized allocation and technical preparation. A label neither establishes customer readiness nor changes product branding.

- **Report & Track — DEV** · previously `talented-wisdom` · project `a7e9f609-19e0-43c6-bb00-0f2b0f3e6941`
- **Report & Track — Commercial** · previously `report-track-commercial` · project `e46cb947-e96d-4fbe-8812-cefb98b64425`
- **Report & Track — Barrels** · previously `barrels-hub-owners` · project `a8c01a79-56d9-4e44-a50b-b9f5d406b381`

The provider environment is called production in all three projects. Preserve logical roles, services, domains, deployment branches and backup paths independently of display names.

[Railway naming, immutable IDs and rollback](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/RAILWAY-PROJECT-NAMES-20261217.md)

---

# Shared architecture · 17 December 2026

**COMMERCIAL EXCLUSIVE REDESIGN** is permanent. Keep one shared product and business logic. Only Report & Track Commercial may use C+ layouts, tokens, navigation, logos and themes. Preserve Barrels Hub by default. Development/Test has a narrow install identity exception for Barrels DEV and its icon. Client Production has no exception. Verify shared frontend changes locally against both legacy baselines for visual and functional parity without modifying hosted instances.

| Web selection | Result |
|---|---|
| Commercial `report-track` | Report & Track, C+ Premium Intelligent Command Center, Reper 02, Dark first and Light available with locally persisted preference, R&Track installed short name |
| Development/Test `barrel-hub-dev` | Barrels DEV as both installed names and distinct DEV artwork. Internal profile and worker remain `barrel-hub`. |
| Client selector absent | Original Barrels Hub by default, including installed name and icons |

Keep a single registration at `/sw.js` and the existing origin per instance, root id, start and scope. No global replacement of CSS, assets, Ant Design theme or AppShell. The two Web branches are separate release snapshots with different selectors. Neither is a permanent product fork. The documentation merge does not integrate runtime code.

[17 December release record and six deployment references](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/RELEASE-CLOSEOUT-20261217.md)

---

# Common architecture · AI v3.1 and Share Target · 13 December 2026

The semantic API negotiates read-only Function Calling, canonical projections, evidence validation and authorized contextual continuation. Input capacity is cumulative at 2,500 / 6,000 / 10,000 tokens. The final round has no tools and can reuse an existing reserved round for corrected synthesis. Token measurement costs zero in the ledger. Runtime diagnostics retain technical states and measurements. Share Target stages account-bound files temporarily in the PWA and hands them to the normal uploader. [Architecture](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/04-system-design.md#asistentul-ai-v3-și-v31) · [Share Target](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/PWA-SHARE-TARGET.md)

## Prior common architecture

# Common architecture · AI v2.2 · 13 December 2026

Unified Chat uses capability negotiation, current canonical authorization and signed local selection context. The three private tables are `ai_help.quality_turns`, `ai_help.saved_conversations` and `ai_help.assistant_preferences`. RLS and limited grants keep metadata, encrypted user-owned conversations and private preferences separate. LEGACY v24 ledger 1–24 and financial revision 1 are retained across isolated instances. [Canonical design](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/04-system-design.md#asistentul-ai-v22)

## Prior cumulative architecture

# Common architecture — UX v26 · 10 December 2026

UX v26 uses one product model across three isolated deployments. Direct assignment persists Request and Task together. Optional routing uses `triageDivisionId` for independent problems. Triaj and redirection preserve audit, version checks, idempotency, outbox deduplication and current authority. The requester receives an Inbox update without Push on redirection. Eligible managers in the destination division are revalidated before delivery. Workload remains Task-oriented.

The unified user editor uses transactional aggregate reconciliation and `accessStateToken`. Location and Division expose the same mapping. The administrative authority summary comes from the backend. UX v25.1 Informări stays intact. The approved build pairs use capability-driven Web/API compatibility on LEGACY v24. [System design](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/04-system-design.md) · [UX specification](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/05-ui-spec.md) · [Instance registry](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/INSTANCE-REGISTRY.md#ux-v26-accepted-baselines)

## Prior cumulative source

# Common architecture · UX v25 · 8 December 2026

LEGACY v24 extends the private attachment catalogue with optional `attachments.pdf_filename`. Available photos retain width and height requirements. Available PDFs use validated PDF bytes and metadata without image dimensions. PostgreSQL DDL and the ledger change committed atomically. Objects, historical photos, access bindings and existing Informări storage were retained. Readiness advertises `attachmentDocuments: pdf-v24` once the API verifies the upgraded schema.

Eligible request forms, Task progress, blockage, resolution, conversations and official corrections accept mixed photo/PDF lots. Existing Informări use their separate `communication_media` contract. The private bucket, staging, canonical processing and cleanup are reused. qpdf validates the original bytes. PDF objects skip photo processing and thumbnails and load on demand. Direct conversation send is confirmed by the server, preserves text drafts and reconciles uncertain responses through existing idempotency. Core creation, resolution and official correction retain their confirmations. [Attachment architecture](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/UX-V25-ATTACHMENTS.md) · [UI specification](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/05-ui-spec.md)

PERF-01 consolidates authorized request projection in PostgreSQL. Web in-flight read deduplication remains scoped to current access, with separate detail and badge counts. [Performance evidence](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/PERF-01-LOCAL-20261208.md)

## Prior architecture and evidence

# Release B v23 · Shared architecture · 1 December 2026

Informări uses `communications`, `communication_participants`, `communication_messages` and `communication_media` under RLS on LEGACY v23. The API publishes messages, recipients, media links and notification intents atomically. Each deployment uses its own private bucket. The PDF patch inspects structure with bounded qpdf execution, keeps accepted original bytes and serves private downloads. Compact Chat preserves profile branding and navigation. Notification navigation protects local drafts and unresolved writes. PWA updates still coordinate a safe switch across windows. Informări stay outside Rapoarte. Voice is deferred. [Informări implementation](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/RELEASE-B-INFORMARI-v23.md) · [System design](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/04-system-design.md#informări-în-release-b)

## Earlier Project Source preserved in full

The dated records below retain their original scope. Use the release revision above for the accepted v23 baseline.

# Client Production v22 — 30 November 2026

The three v22 deployments remain isolated. Client kept its two functioning S3 keys. During its protected migration window, the verified provider Storage write paths were covered by PostgreSQL locks, native API drain, PUT expiry and reconciliation of transfers. Private objects were captured by conditional reads and validated individually, including the zero-byte marker. Existing keys and read-only backup tooling alone do not exclude other writers. [Client writer protection and recovery](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/RELEASE-ROLLBACK.md#client-writer-guard-and-checkpoint-custody)

## Earlier Project Source preserved in full

# Commercial v22 photo activation — 29 November 2026

The Commercial API alone holds the dedicated S3 access key. Private objects in barrels-hub-attachments have a 10 MiB application limit. The Product Owner accepted the Commercial key's access to all buckets in this project, its bypass of Storage RLS and the provider's standard wildcard CORS. API authorization controls issuance. A signed URL grants the holder access to one object and method for 600 seconds for staging PUT or 60 seconds for GET. Five issuing routes apply `Cache-Control: private, no-store`. The decision is scoped to the Commercial project. [Storage decision and cache controls](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/TASK-CONVERSATION-PHOTOS-V22.md)

## Earlier Project Source preserved in full

# Common architecture — shared v18 product

## Current architecture and proposed updater — 2026-11-06

The shared product runs as separately deployed instances with independent databases, Storage and credentials. An updater is proposed only: versioned non-secret instance registry, release manifest, compatibility and backup checks, explicit client approval, target-specific deployment, health/login/log checks, recorded results and schema-compatible code rollback. Database recovery remains separate. An MVP can use existing GitHub/Railway tools; no orchestration service is implemented. Older version labels below are historical.

---
Historical material retained below; earlier current-state statements are superseded by the dated section above.


Shared architecture only: no target-specific deployed SHA, domain, recovery path or runtime certification here. Read the appropriate INSTANCE file before operations.

## Components and boundaries

Monorepo: apps/web (React/TypeScript/PWA, Vite), apps/api (NestJS/TypeScript modular monolith), packages/contracts (TypeScript/Zod DTO/input schemas). Modular controllers/services/policies/repositories, not microservices or a generalized workflow engine.

Browser/PWA → Web serving/proxy layer → NestJS /api/v1 → PostgreSQL application persistence. Optional branches are Object Storage attachment processing and external Web Push delivery. API validation/authorization is authoritative; UI visibility/state is not a security boundary.

One codebase, isolated deployment/database/Storage/secrets/domains per instance. NOT a multi-tenant shared database; no tenant_id assumption. Temporary release/documentation branches do not authorize permanent customer forks.

Web profile selectors choose presentation per deployment (barrel-hub or report-track); missing retains legacy, invalid explicit values fail. Branding does not select data or grant permissions. API profile affects branded export filenames. Instance routing can be public API or same-origin proxy; never transfer one instance's routing assumptions blindly.

## Authentication and authorization

IdentityService owns application identities/PIN validation; this is not Supabase Auth. Legacy bearer JWT and optional renewable sessions share current identity validation. Renewable mode uses short-lived access JWT, HttpOnly rotating refresh credentials, persisted family/token records, reuse detection, bounded conflict handling and revocation. Activation is independent API/Web configuration, not inferred from source presence.

Task read, Task writes, independent Request access, linked approvals, reporting and administration use separate policies. Current database identity, canonical entity fields, Location access and applicable active scopes are authoritative. RLS/direct client-role privilege restrictions protect tables but do not replace API end-user authorization; privileged DB connections may bypass RLS.

## Persistence and migrations

PostgreSQL through pg; local PGlite supported; optional memory is nonpersistent, not equivalent authority/rollback. PostgreSQL transactions use a checked-out client; PGlite uses its transaction mechanism. Locks/CAS and optimistic versions protect lifecycle changes.

DatabaseService and schema modules own migrations/invariant checks. Startup may write schema. Historical migrations are retained; LEGACY upgrade appends v17 provenance and v18 foundation. v17/v18 have separate transaction boundaries; do not imply the complete upgrade is one transaction.

schema_initialization records immutable provenance where applicable. LEGACY retains real historical ledger rows; CLEAN_BASELINE uses verified immutable baseline coverage rather than fabricated 1–16 rows. Shared CLEAN tooling existing in source is not activation/certification for any instance; new provisioning requires its own reviewed path.

v18: tasks.predecessor_task_id is nullable for historical Tasks, no self-link, same-source-Request relation and one-direct-child partial unique index. task_operational_events persists typed BLOCKED_CLARIFICATION, RESOLUTION_CORRECTION and FOLLOW_UP_CREATED with actor/instruction/time, direct-child relationship and actor/Task/type/key idempotency fingerprint contract. PostgreSQL constraints, RLS and exposed-role revocations guard integrity/security.

Request payload.assignedTaskId is the only current Task pointer; no active_task_id duplication. Follow-up compound transaction and narrow read-only capability are described in COMMON-AI-PROJECT-CONTEXT.md.

## Organization/work/reporting

Persisted Users, Locations, Divisions, active mappings, memberships and management scopes. New catalog Locations grant no automatic access. Legacy technical Location seeds and CLEAN-origin behavior must not be conflated. Tasks carry canonical source/assignee/location/Division/deadline plus lifecycle payload.

Task states include ASSIGNED, ACKNOWLEDGED, IN_PROGRESS, BLOCKED, RESOLVED and ADMIN_CLOSED. Manager acceptance is managerDecision=CLOSED on a resolved Task, not a separate CLOSED status. Linked approval fulfillment gates remain distinct from administrative closure and independent Problem Report follow-up.

Reporting is Executive-only with authorized Location filters; Task and Request preview/export share normalized filters. XLSX limit 10,000; larger exports rejected, not silently truncated. Formula-injection sanitization and audited export are retained. Export is not a read-only diagnostic because it writes audit. Correction/follow-up do not change columns/order.

## Inbox, audit, outbox and optional files

Manager notifications/read-state and durable audit accompany workflow writes. PostgreSQL outbox_events / push_deliveries support leases, retries, deduplication and current recipient revalidation. Delivery workers are feature-gated; external sends are not rollbackable with a DB transaction.

Attachments are OPTIONAL deployment capability: protected parent authorization, metadata/hashes/lifecycle in PostgreSQL, binary images in separate private S3-compatible Object Storage. AWS SDK, Sharp/libvips processing, quarantine/normalized object paths and gated staging/cleanup workers. Signed links remain bearer capabilities until expiry. DB restore alone cannot recover bytes; enabled state/scope is instance-specific.

Web is built then served through Caddy; API runs compiled NestJS. Ant Design 6.5.0/dayjs 1.11.23 and TaskDeadlinePicker preserve local-time → UTC and confirm/cancel semantics. Mounted/jsdom tests cannot certify all physical-browser geometry.

GET /api/v1/health reports configured storage/persistent state after startup; it does not query PostgreSQL on every request or expose schema. Combine health with authorized startup/schema evidence and manual acceptance.

No claim of deployed Redis, Resend, AI recommendations, tenant engine or broad configurable workflow engine.

---

## 2026-10-22 addendum — v20 Dev/Test and scheduled notification behavior

The shared v18 foundation above remains historical architecture. Development/Test later reported v19/v20 incremental functionality for persisted manager clarification cycles, Inbox/workload and automated assignment reminders. Confirm exact migrations/schema/controller routes against actual repo; this export has not independently inspected SQL/TypeScript.

Assignment reminder uses existing scheduled worker/scanner and persistent Inbox/outbox pathways; logical idempotency and canonical assignment-cycle timing are essential. Generation and external Web Push delivery are **independently controlled**. At last verified Codex report for Dev/Test, generation was enabled and Push delivery disabled. External Web Push was not tested. An experimental recipient-filter patch was committed locally as `825d823` but deliberately **not deployed**; keep its branch/commit separate from UX work. Web Push enablement requires checking actual subscriptions, pending outbox work, secrets (without disclosing values), scope and provider readiness. Keep attachment processing/cleanup separately disabled where so configured.

Mobile-first UX compaction belongs to apps/web and existing styling/components, not a new backend workflow. Maintain current endpoint contracts and API authorization, test Chromium and physical-device results separately. The local UX branch SHA is not the deployed Web SHA.


## Development/Test v22 close-out — 26 November 2026

Development/Test LEGACY v22 reuses the Inbox and authorized conversation paths. Narrow counter queries refresh after relevant actions and foreground return. Task details share a zoomable photo viewer. The conversation includes paginated operational history loaded on demand. A confirmed correction persists the instruction, official reason, reopening, audit and notification effects atomically. Ordinary conversation preserves Task status. [Accepted behavior](https://github.com/BogdanCruceru/barrels-hub/blob/f4bcf5efcef2fb9b3cee216b54d500d7170da85d/docs/PROJECT-CURRENT-STATE.md)

Slice C links published photos and thumbnails to Task messages. A text-free message requires a published photo. Publication and correction share the transaction boundary. Drafts stay private until committed. The archive counts distinct accessible images and loads a full-size image on demand. The v22 rollback API can serve published photos with the compatible Web. [Data and object lifecycle](https://github.com/BogdanCruceru/barrels-hub/blob/f4bcf5efcef2fb9b3cee216b54d500d7170da85d/docs/TASK-CONVERSATION-PHOTOS-V22.md)

The PWA safely coordinates handoff across windows, pending writes and active uploads. The later Web-only change accounts for the different hosted Web/API SHAs. Native drain passes through maintenance before a new normal writer starts. [PWA handoff](https://github.com/BogdanCruceru/barrels-hub/blob/f4bcf5efcef2fb9b3cee216b54d500d7170da85d/docs/PWA-AUTOMATIC-UPDATES.md) · [Drain procedure](https://github.com/BogdanCruceru/barrels-hub/blob/f4bcf5efcef2fb9b3cee216b54d500d7170da85d/docs/RAILWAY-NATIVE-API-DRAIN.md)

Canonical merge [f4bcf5efcef2fb9b3cee216b54d500d7170da85d](https://github.com/BogdanCruceru/barrels-hub/commit/f4bcf5efcef2fb9b3cee216b54d500d7170da85d).


## Release A — Mobile UX & PWA · 30 November 2026

The shared deadline picker displays all seven date columns, hours, minutes and OK in one responsive popup. The home page offers native installation where available, platform guidance otherwise, and hides the invitation in standalone mode. The build-ID and multi-window update protocol, dirty-form and upload guards, session handling, Push and private signed-URL cache policy continue to apply. Hosted Chrome handoff with an existing authenticated session was verified on Development/Test.

[Installed SHAs and Railway deployments](https://github.com/BogdanCruceru/barrels-hub/blob/dd96d77c50714b7419a2a8f5f4b9a0ab9763c651/docs/INSTANCE-REGISTRY.md#release-a-web-deployments) · [Technical and device verification](https://github.com/BogdanCruceru/barrels-hub/blob/dd96d77c50714b7419a2a8f5f4b9a0ab9763c651/docs/PROJECT-CURRENT-STATE.md#release-a-mobile-ux-and-pwa) · [Prior images](https://github.com/BogdanCruceru/barrels-hub/blob/dd96d77c50714b7419a2a8f5f4b9a0ab9763c651/docs/RELEASE-ROLLBACK.md#release-a-web-rollback)


## Release B in Development/Test on 30 November 2026

Development/Test now supports private internal conversations, recipient selection, unread counts, photographs and original PDF attachments on LEGACY v23. The server validates PDFs with qpdf and stores the original bytes. Authorized users download them through short-lived signed URLs. The Web application delegates opening documents to the device. Voice is deferred. Historical data, user sessions and the protected PWA update path were preserved during this promotion.
