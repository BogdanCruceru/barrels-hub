# Report & Track Commercial Clean

## Commercial deployment baseline — 2026-11-05

This is the historical v20 baseline. The [Update Manager close-out snapshot](INSTANCE-REGISTRY.md#update-manager-close-out-service-snapshot) records the newer Commercial API and Web deployments. The later Web release includes separately recorded physical iPhone acceptance. Product-wide acceptance and recovery limits remain outside that exact release evidence.

Report & Track Commercial is an independent LEGACY v20 deployment, not a clean reinitialization. API and Web run `e24a1e8c81245eeaf079917c59baa5cb4422b29b`; the existing administrator was retained. API uses strict verified PostgreSQL TLS and read-only v20 schema verification at startup; Push remains configured enabled. API/Web deployments succeeded and an existing authenticated administrator session was observed. A fresh login, actual Push delivery, complete approval/comment flow and physical mobile acceptance have not been independently confirmed. Integrated Dev/Test features include tasks, requests, approvals/comments, Inbox, Workload and administration, subject to these acceptance limits.

Migration was explicitly approved without a current full checkpoint and completed without clean installation. The code snapshot is not a database or Storage backup. See [current registry](INSTANCE-REGISTRY.md), [backup coverage](BACKUP-RESTORE.md), and [release/rollback](RELEASE-ROLLBACK.md). Dated clean-install and older recovery descriptions below are historical and do not authorize reset or describe current verified recovery.


**Status: approved product concept; Commercial Clean is NOT yet deployed.** Slices 1–5 provide the implemented capabilities below, with Development/Test acceptance on the existing LEGACY instance. Separate Commercial provisioning and its remaining acceptance are required before this baseline can be claimed. Follow [instance isolation](INSTANCE-AND-BRANDING-ARCHITECTURE.md) and [branding](BRANDING.md).

## Purpose and initial baseline

Present the existing product to prospective customers and configure their organization together from scratch. No fake demo organization is seeded and no current-client data is copied.

| Initial item | Required count/state |
|---|---|
| Executive/Administrator account | Exactly **one** active account using the existing `EXECUTIVE_MANAGER` role |
| Technical bootstrap audit | Exactly **one** `user.first_administrator_bootstrapped` event after Slice 3 bootstrap |
| Additional operational users | **Zero** |
| Locations | **Zero** |
| Divisions | **Zero** |
| Location-Division mappings | **Zero** |
| Memberships | **Zero** |
| Management Scopes | **Zero** |
| Requests | **Zero** |
| Tasks | **Zero** |
| Approvals | **Zero** |
| Notifications | **Zero** |
| Operational attachment records | **Zero** |
| Historical operational data | **None** |
| Object Storage | **Empty**, including staging/quarantine objects |

The initial Executive has empty location access; this must never grant global operational access. Necessary schema/migration metadata is permitted and is not a fake organization. No Location, Division or mapping is an approved mandatory system placeholder.

The baseline describes the installation before presentation activity. Login and setup legitimately create system audit/session records; do not disable security auditing to keep every technical table empty. Creating the first customer scenario naturally changes the operational counts. The one-account requirement is the initial baseline, not a permanent restriction on creating users during onboarding.

## Presentation access — Commercial Clean v1

The initial presentation model is Product Owner/operator-controlled: the Product Owner or operator controls the presentation and organization setup. Prospect self-service accounts, unattended trials and unrestricted public prospect access are not approved Commercial Clean v1 behavior. Users configured during guided onboarding remain subject to this access rule.

Such prospect access requires a separate Product Owner decision and authentication/security review. This is an approved access policy, not an authentication redesign or a claim that new access controls have been implemented.

## Presentation onboarding

Administrator login → Locations → Divisions → Location-Division mappings → Users → Memberships → Management Scopes → first operational scenario.

Explicitly grant the Executive the intended location access after creating locations and before operating there. Do not infer an access grant from creating a catalog entry. Memberships configure work eligibility; Management Scopes configure role-compatible authority. Do not manufacture management scopes for the Executive simply to obtain administrative access.

The first scenario should demonstrate reporting, assignment, deadline, takeover, execution/blockage, evidence, resolution and management verification/closure. Empty pages and catalogs should explain the next setup step, while retaining backend permission checks.

## Transition to customer Production

Report & Track Commercial Clean is a presentation/onboarding environment. If a prospect becomes a paying customer, the default safe process is to provision a separate customer Production instance with independent:

- Deployment.
- PostgreSQL database.
- Object Storage.
- Secrets.
- Domain.

Do not automatically turn the presentation instance into customer Production or promote presentation/test records into customer Production. If there is a business reason to migrate deliberately entered presentation data, it requires explicit Product Owner approval, data review and a separate migration plan. This is the approved future process, not an implemented provisioning or migration capability.

## Reset and reuse for presentations

Commercial Clean must not be reset for the next presentation using ad-hoc `DELETE` statements or partial manual cleanup. The safe reset direction is:

- Restore/reprovision from a verified clean baseline, or
- Another explicitly reviewed disposable-environment procedure.

A Commercial Clean reset must never target or modify Existing Client Production, future customer Production, customer Storage or customer databases. This is an architectural safety rule only; the reset mechanism is not designed or implemented here.

## Implemented: Slice 1 operational Location catalog

Slice 1 removed fixed `pilotLocations` as the runtime authority for operational Location existence/listing in PostgreSQL/PGlite. [OrganizationService](../apps/api/src/organization/organization.service.ts) now reads the existing persisted organization repository. New active Locations created in Administration can be used in Request creation and assignment/assignee lookup when the actor has explicit legitimate location access and meets the applicable backend policy. Creating a Location still grants no access automatically; empty access never grants global access. Inactive/nonexistent Locations remain rejected for new operational work where required, and historical read/replay policies remain unchanged.

The [operational integration tests](../apps/api/src/organization/organization.locations.postgres.spec.ts) verify Administration-created Locations, all three legacy Locations, authorization, assignment and scoped filters/reports. This [verified source behavior](AI-PROJECT-CONTEXT.md#slice-1-operational-location-catalog) also passed [Development/Test deployment verification and Product Owner manual acceptance on 2026-09-09](INSTANCE-REGISTRY.md#developmenttest-slice-1-close-out). It does not implement Commercial Clean zero-location initialization or initial Executive/bootstrap provisioning: legacy v12 seeds and startup verification remain unchanged.

## Implemented: Slice 2 clean database foundation

**2026-09-10 — Slice 2 IMPLEMENTED / DEVELOPMENT/TEST PASS.** The corrected API application at `9735757244aa9aa32faab0f6330cac08f6401785` successfully upgraded Development/Test through normal LEGACY startup to schema v17. The Product Owner verified exactly one v17 row, unchanged v1–v16 history, owner-only metadata privileges without `service_role` access, unchanged representative business-data counts and active TS1, with no reported data loss. The [dated close-out](INSTANCE-REGISTRY.md#developmenttest-slice-2-close-out) records the full evidence and retained pre-v17 restore-tested checkpoint.

**Historical first attempt:** Development/Test API startup failed with `initialization_metadata_schema_invalid`; Supabase `service_role` default grants on new v17 metadata objects caused the strict verifier to reject them. V17 did not commit and the database remained v16. The rollback succeeded before the corrected promotion. See the preserved [failure/rollback record](INSTANCE-REGISTRY.md#developmenttest-slice-2-runtime-failure-and-rollback) and [compatibility investigation](SLICE-2-V17-COMPATIBILITY.md).

Slice 2 implements the separate database foundation in [DatabaseService](../apps/api/src/database/database.service.ts) and the [one-shot operator entrypoint](../apps/api/src/database/initialize-clean.ts). Disposable PostgreSQL and PGlite tests verify empty initialization, restart, synthetic onboarding, legacy compatibility, rollback, contention, target binding, schema/security parity and refusal of malformed provenance/history. Development/Test used LEGACY origin, not the CLEAN initializer. Commercial Clean infrastructure remains NOT deployed/verified; no clean baseline execution on a managed Commercial Supabase project is claimed.

The immutable seedless v16 baseline records `CLEAN_BASELINE` origin, baseline ID/checksum/coverage and a non-secret initialization UUID/time in v17 metadata. Its migration ledger contains only v17, which actually ran. Legacy installations retain their real 1–16 rows/timestamps, original v12 seeds and ID/code verification, and append v17. Neither an environment variable nor ordinary application startup can select clean initialization for an existing database.

The immediate database postcondition is **zero users**, Locations, Divisions, mappings, Memberships, Management Scopes, Requests (including approvals), Tasks, notifications, attachment records, audit/outbox rows, sessions and subscriptions/deliveries. The one Executive in the presentation baseline above is a later bootstrap requirement, not something Slice 2 supplies. Object Storage remains separate and unverified by database initialization.

Clean-origin startup rejects demo seeding, verifies schema/security/provenance and never replays legacy seeds. Valid onboarding data is retained across restart. Repeating the initializer is allowed only for the identical completed initialization while its zero-data/unused-sequence postconditions still hold; it never resets an instance after presentation activity. Memory mode remains a legacy development convenience, not Commercial Clean evidence.

Use the [fresh-target procedure and supported-target limits](ARCHITECTURE.md#clean-initialization-entrypoint). The reset/reuse rule above remains unchanged; no reset mechanism, first-Administrator bootstrap, Web UX, branding or infrastructure provisioning is implemented by Slice 2.

## Implemented: Slice 3 first Administrator bootstrap

**2026-09-10 — IMPLEMENTED / DEVELOPMENT/TEST PASS.** Implementation `5862d7dec85d6e678f9ba37aaf450f7e9f935636` was promoted and the Product Owner verified API SUCCESS and healthy ordinary startup. Development/Test remained LEGACY v17, with one v17 row and 17 ledger rows. No migration, bootstrap or Administrator creation occurred; `user.first_administrator_bootstrapped` count was zero, and representative counts remained users 9, Locations 4, Requests 45 and Tasks 34. Web skipped the Slice 3 commit; its existing deployment remains SUCCESS. See the [dated close-out](INSTANCE-REGISTRY.md#developmenttest-slice-3-close-out).

The [operator CLI and technical guide](SLICE-3-FIRST-ADMINISTRATOR.md) implement the one-account step after Slice 2 initialization. Explicit target binding, matching CLEAN receipt, effective v17, the frozen baseline and all zero-data/unused-sequence conditions are rechecked after locks. One guarded transaction creates one active Executive with empty location access and one technical audit event, leaving organization, Memberships, Management Scopes and operational data empty. It rejects LEGACY, used or malformed targets and never calls startup migrations or the initializer. Real execution requires exclusive provisioning with no ordinary writers or application startup on the target during bootstrap.

The CLI was not executed against Development/Test, which is intentionally not a valid bootstrap target. Successful CLEAN bootstrap remains proven only on disposable PostgreSQL 17.6 / PGlite targets. This acceptance does not establish deployed Commercial Clean infrastructure, a managed/customer Administrator, clean-start Web UX or completed Report & Track branding. Client Production was not accessed or changed.

The existing **4-digit numeric PIN is the approved final product authentication model**, including Administrators. The operator chooses it through non-echoing PIN/confirmation prompts. Existing scrypt hashing, timing-safe verification, lockout and session protections remain intact; no default/shared PIN or credential-hardening follow-up is introduced. Bootstrap has no public endpoint or automatic startup behavior.

The Executive can log in and configure the organization without fabricated Location access or relationships. Normal create/update rules still require valid Locations; explicitly grant access before operational use. Repeat bootstrap is rejected, and post-commit mistakes require separately reviewed account recovery. Successful source/disposable tests do not establish a commercial deployment, real Administrator, empty Object Storage or Production readiness.

## Current implementation gaps

### Slice 4 source implementation

**2026-09-10 — IMPLEMENTED / DEVELOPMENT/TEST PASS.** [Slice 4](SLICE-4-CLEAN-START-UX.md) was promoted to shared `feature/task-deadline` at final application `ebccb796ec3f26186ed15fb620f5fb404cd9f0df`, from base `db0c4049b4a9bc5d2f05b0e203c0527d226741b7`. Product Owner verification records Web SUCCESS, API SKIPPED and an unchanged LEGACY schema v17 database; see the [dated close-out](INSTANCE-REGISTRY.md#developmenttest-slice-4-close-out). Its behavior remains:

- One Executive-only Home setup card uses a successfully loaded empty Administration Location catalog. A persisted inactive Location also means the catalog is not empty. No forced redirect or new onboarding route.
- Existing Location/Division forms and mapping checkboxes remain the configuration workflows. Users receives active-Location prerequisites and separate work eligibility / management authority explanations.
- Confirmed zero authorized Location options show a compact Create Request blocked state. Non-Executives receive no Administration action. Failed reads remain errors, with retry, never an empty-scope claim.
- After an explicit own-Location access save, **Reîncarcă accesul** uses existing server session verification. Failed reload retains the successful save and last verified principal with retry; no automatic access, Membership or Management Scope grants occur.
- Guidance uses persisted data, not completion flags, percentages, a wizard or CLEAN/LEGACY frontend configuration. Existing Requests/Tasks/Reports/Inbox empty states and server-authorized history remain intact.
- Final-review R1–R3 corrections bind Organization/Users catalog and editor reads to the latest active session/request context. Pending, failed or obsolete reads cannot establish empty prerequisites. Create Request keeps the same user's draft Location during blocked revalidation, retains it after a successful authorized retry, or requires explicit reselection after access removal. Another principal cannot inherit the Location draft. See the [corrected behavior and evidence](SLICE-4-CLEAN-START-UX.md#r1r3-freshness-corrections).
- The subsequent local [Organization conflict-recovery correction](SLICE-4-CLEAN-START-UX.md#organization-conflict-recovery-correction) checks the mutation's captured context/read generation before starting recovery. Obsolete callbacks cannot supersede newer pending/populated catalog reads or apply loading/error/finalization state. Legitimate recovery remains available, with retry on failure; no shared-hook or other production-page change was needed.

After the recovery correction, typecheck/build and both full Web runs passed (61 files / 1006 tests each), including nine new recovery cases and retained R1–R3/failed-Division-create coverage. Organization/freshness 2 files / 38 and broader regression 14 files / 240 also passed. No API/contracts/database/env/dependency changes. These accepted tests were not rerun for documentation-only close-out.

Product Owner hosted desktop regression PASS: normal populated Home, **Locațiile tale: 4**, no inappropriate first-step card, usable navigation and no obvious layout regression. Real-device mobile visual/interaction acceptance PASS on the tested physical phone. Exact 320/360/390 browser widths were not separately certified and no exhaustive device matrix was performed; the Product Owner accepted this limitation for Slice 4 closure alongside responsive code/test coverage. CLEAN-specific empty-state acceptance remains automated production-component evidence, not a manually manufactured empty LEGACY instance. Commercial infrastructure, managed CLEAN Administrator/customer provisioning and hosted Report & Track visual acceptance remain separately authorized work; Slice 5 implementation/default-profile acceptance is recorded below.

### Slice 5 source implementation

**2026-09-10 — IMPLEMENTED / DEVELOPMENT/TEST PASS.** [Product profiles](SLICE-5-BRANDING-PROFILES.md) supply the approved Report & Track logo, generated icons, navy/blue/green identity, HTML/PWA/push presentation and branded report filenames. Product Owner supplied verification records Web and API SUCCESS at `bc9b126a1c20cff522aff1a37d2918fe67fd17a7`, both selectors absent and the real `barrel-hub` fallback PASS. The Product Owner visually confirmed unchanged logo, OPERATIONS HUB, colors and layout, with no accidental Report & Track branding. Development/Test remains LEGACY schema 17 with unchanged representative data; no migration, bootstrap or environment value change occurred. See the [dated close-out](INSTANCE-REGISTRY.md#developmenttest-slice-5-close-out).

Canonical non-secret selectors are Web `VITE_BRAND_PROFILE` and API `BRAND_PROFILE`, accepting exactly `barrel-hub` / `report-track`; missing defaults to `barrel-hub`, explicitly invalid fails. A future isolated Commercial instance must explicitly set both `VITE_BRAND_PROFILE=report-track` and `BRAND_PROFILE=report-track`, reviewed together. Branding is presentation only: it cannot select a database, Supabase project, Storage or customer data, affect roles, authorization, Location access, Membership or Management Scope, or trigger migrations, CLEAN initialization, First Administrator bootstrap or reset. Internal Barrel identifiers remain unchanged.

The explicit Report & Track Web production build and API filename behavior passed locally; correction `bc9b126a1c20cff522aff1a37d2918fe67fd17a7` preserves matching filenames and substitutes the active Web fallback for recognized opposite-profile filenames after existing sanitization, without changing download bytes. This removes the configurable-branding implementation gap. Hosted Report & Track is **NOT yet deployed**; its visual/mobile/browser/installed-PWA acceptance belongs to the later isolated Commercial stage, not a Slice 5 Development/Test failure. No Commercial resource, real Administrator, empty Storage or customer release is established. Client Production remains unchanged/unverified by this close-out.

### Slice 6A.2 candidate managed CLEAN path

**2026-09-10 — IMPLEMENTED / DISPOSABLE SECURITY AND REGRESSION PASS / DEVELOPMENT/TEST LEGACY COMPATIBILITY AND HOSTED RUNTIME PASS.** Application `f4531224ce9e8fb4cfda5cebc94b0bb10086fb62` was promoted to shared `feature/task-deadline` after the second security diff review passed with no required corrections. The [candidate managed guide](MANAGED-SUPABASE-CLEAN.md) defines a dedicated application PostgreSQL LOGIN principal and exact `supabase-clean-v1` policy. Initializer/bootstrap binding `providerProfile` must agree with non-secret runtime/process `DATABASE_PROVIDER_PROFILE`. The same principal owns application objects and serves initialization, bootstrap, runtime and future migrations; provider schemas/defaults remain provider-owned and untouched. F1 catalog-helper qualification and F2 effective privilege/transitive role protections are PASS on disposable PostgreSQL. Unsafe unknown roles and privilege drift are refused during initialization, startup, repeat and bootstrap; provider security is never automatically repaired. The trusted administrator list, separately approved narrow engine capability handling, frozen baseline and v17 receipt remain unchanged.

Product Owner supplied independent evidence records Development/Test API SUCCESS with PostgreSQL connected, schema v17 ready and successful Nest startup. `DATABASE_PROVIDER_PROFILE` was **NOT SET**, so existing LEGACY startup passed without selecting managed mode. Web skipped this application commit and remained active/unchanged. Independent read-only verification confirmed LEGACY schema 17, 17 ledger rows, one v17 row, users 9, Locations 4, Requests 45, Tasks 34 and zero First Administrator bootstrap audits: no database regression, migration, bootstrap or representative data change. See the [dated instance evidence](INSTANCE-REGISTRY.md#developmenttest-slice-6a-close-out); the later docs-only SHA is not a deployed application SHA.

The Report & Track Commercial Supabase project is **NOT YET CREATED / NOT YET INITIALIZED**. This Development/Test acceptance is **NOT REAL SUPABASE CERTIFIED**. The real provisioning gate remains: separately authorized new project creation → read-only fingerprint → compare with `supabase-clean-v1` → STOP on mismatch → dedicated application-role provisioning approval → read-only application-role verification → explicit CLEAN initialization authorization. No real Commercial Administrator, Storage readiness or hosted Commercial acceptance is established. Operator-controlled presentation, separate customer Production, reset/reuse safeguards and instance isolation remain unchanged.

### Remaining boundaries

These findings describe the remaining boundaries after the Slice 2 foundation and Slice 3–6A Development/Test acceptance on LEGACY v17. Successful CLEAN bootstrap was separately tested on disposable targets, as recorded in [project orientation](AI-PROJECT-CONTEXT.md):

1. Commercial Clean target provisioning, approved account identity and real initializer/bootstrap execution still require separate review and authorization. Source code supplies both commands; neither runs automatically. Explicit development/test demo mode remains limited to legacy workflows.
2. [User create/update contracts](../packages/contracts/src/index.ts) and the [Web access model](../apps/web/src/admin-user-access-model.ts) continue to require at least one Location. Slice 3 handles initial Executive creation only; after creating the organization, use normal administration to grant Location access. Bootstrap is not a credential-reset or account-edit command.
3. Clean-start Web guidance is implemented and Development/Test accepted in Slice 4 within the recorded desktop/real-device and automated-test scope. Slice 5 product profiles are implemented and Development/Test accepted for the missing-selector Barrel Hub path. Neither acceptance deploys Commercial Clean, provisions a managed CLEAN Administrator or first commercial customer environment, or certifies hosted Report & Track visuals. Explicit Report & Track local evidence is PASS; its isolated hosted provisioning and visual acceptance remain separate.

The existing [fresh legacy startup tests](../apps/api/src/database/database-clean-start.spec.ts) retain the three-location baseline. Historical [Slice 2 initialization tests](https://github.com/BogdanCruceru/barrels-hub/blob/5da1919fb19c75ddb5f6e6377bcb3e4e7b07e02d/apps/api/src/database/database-initialization.spec.ts) verified the zero-user/zero-location clean foundation and its history, security and restart rules; the [corrected test evidence](SLICE-2-V17-COMPATIBILITY.md#validation-and-promotion-boundary) adds provider-grant regressions. [Slice 3 tests](SLICE-3-FIRST-ADMINISTRATOR.md#validation-and-remaining-boundaries) now verify one-account bootstrap, CLI input and backend onboarding/authorization. Development/Test acceptance does not establish Commercial Clean provisioning; Slice 4 automated evidence and Product Owner hosted observations retain their distinct scopes.

## Future provisioning safeguards

The clean database initializer and first-Executive bootstrap are implemented, but this document does not authorize executing them against a live target, including Development/Test. Commercial Clean provisioning remains separate. The operator-controlled bootstrap verifies provenance and target identity, rejects nonempty/duplicate provisioning and preserves existing-instance behavior. No real account or commercial target has been provisioned by this implementation task.

Use separate deployment, PostgreSQL, Object Storage, secrets and domain. Never derive the new instance from a client backup or enable live-client delivery/storage credentials. Record independent verification in [INSTANCE-REGISTRY.md](INSTANCE-REGISTRY.md). Account identity, protected credential provisioning and hosted acceptance of the integrated approved brand assets remain prerequisites before presentation use.
