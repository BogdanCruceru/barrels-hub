# Report & Track Commercial Clean

**Status as of 2026-10-04: Commercial v18 + Slice C DEPLOYED / PRODUCT OWNER MANUALLY ACCEPTED.** API/Web SHA `4fe2a92e05db0b00d6f772ff6fcd2adc41ae39f2`, normal v16 → v17 → v18 PASS, LEGACY provenance and manual Supabase **43/43 PASS**. Report & Track branding, renewable auth/public API routing preserved; attachments, S3 and demo users disabled. Login/session, navigation, Create Request UI, Inbox, Tasks, Reports and Admin smoke acceptance PASS; no important runtime/UI issues observed. Attachments were not tested as enabled functionality. [Full release evidence](COMMERCIAL-V18-RELEASE-PREPARATION.md).

Approved pre-upgrade boundary: `C:\Backups\BarrelHub\Report-Track-Commercial\commercial-20260922-101405`, v16, isolated restore/7 checksums PASS, encrypted archive/local–Drive hash match preserved, explicit NO-STORAGE. Earlier checkpoints remain historical/fallback evidence. Restore requires separate authorization and can lose newer writes; schema downgrade is not normal rollback. Old-code startup/read passed, not exhaustive write certification. No live access or configuration change in this close-out.

Installation steps below remain historical v16 provisioning guidance, not a certified new-instance v18 operator procedure; the existing first-Executive command remains v16-only. Each new instance needs separate target authorization/verification. Follow [instance isolation](INSTANCE-AND-BRANDING-ARCHITECTURE.md) and [branding](BRANDING.md).

## Current architecture decision

**2026-09-11 — simple commercial candidate:** the Product Owner selected the pre-CLEAN v16 product plus independent Web/product improvements on `commercial/simple-supabase`. The commercial target will use a new isolated Supabase project and the normal PostgreSQL connection path. CLEAN initialization/provenance, managed profiles/fingerprints/certification, dedicated managed application-role verification and CLEAN-only bootstrap are excluded. The preserved previous branch is fallback source only. See [project context](AI-PROJECT-CONTEXT.md#simple-commercial-candidate).

The presentation baseline below remains a product target, not the result of startup alone. The approved simple flow preserves normal v1-v16 migrations, provisions one Executive through the [operator command](FIRST-EXECUTIVE-OPERATOR.md), then deactivates the three legacy Locations through existing Administration. Original Slice 4/5 validation records concern their original source; this recombined candidate requires its own checks and later release authorization.

## Commercial checkpoint and visual acceptance — 2026-09-12

The commercial installation has a **VERIFIED LOCAL RECOVERY CHECKPOINT — NOT RESTORE-TESTED** at source/remote SHA `254b2862d45aa186f91c8bc67d4c22b20eab27f0` on `commercial/simple-supabase`. See the [recovery record](BACKUP-RESTORE.md#report--track-commercial-checkpoint--2026-09-12) for the local backup path and verified source archive, Git history bundle, PostgreSQL dump, migrations 1–16, 17 application tables and checksums. Object backup was not required at this checkpoint. The observed database had one active Executive, zero active Locations and three inactive Locations, with no operational records or Storage objects.

The Product Owner confirms an AES-256 encrypted 7z copy was created and tested successfully, stored in Google Drive, and the local original preserved. Credentials and secrets are intentionally excluded from recovery metadata and held separately. No commit, deployment or production mutation occurred during backup creation; the working tree remained clean.

**Production visual acceptance after `254b286`: PASS**, based on the Product Owner's manual verification:

- Inactive Locations no longer appear in the normal Organization Locations view.
- The inactive-Location toggle and count no longer appear.
- Report & Track Organization controls are visually correct.
- Inbox state/category controls are visually correct.

This acceptance covers the listed UI changes. For the 2026-09-12 checkpoint, the database restore test remained pending; that limitation was addressed by the separate 2026-09-16 restore-tested checkpoint below. Testing the encrypted 7z archive did not satisfy the database restore test.

## Historical Commercial recovery checkpoint — 2026-09-17

The deployed/preferred values below refer only to that date, not the accepted v18 application or current pre-upgrade recovery boundary.

The Commercial branch is `commercial/simple-supabase`. Its verified application/recovery source baseline for this checkpoint is `c098b3f10d7c5d95ce6ac2c6b4d50d8d9750295f`, schema v16. The deployed Web SHA is `f8095d5ad816008c62d2e51b3de2b483452a12df`; the deployed API SHA is `c2fbfdce8aa4caf95af0c0ec07dfcab098f9b627`. Later docs-only commits may advance branch HEAD without changing this baseline or either deployed service SHA.

The current preferred checkpoint is `C:\Backups\BarrelHub\Report-Track-Commercial\report-track-commercial-20260917-104436`, **VERIFIED LOCAL RECOVERY CHECKPOINT — RESTORE-TESTED**. Source archive, Git bundle and PostgreSQL dump verification; isolated restore; application-aware verification; and zero unexplained aggregate differences passed. Storage was empty, so no binary Object Storage backup was required. Checksum coverage and checksum sidecar, ACL/security evidence and retention of earlier Commercial checkpoints all passed.

The local encrypted archive `report-track-commercial-recovery-20260917-104436.7z` uses 7zAES and passed its local 7-Zip test with **Everything is Ok**. Google Drive encrypted-copy synchronization was confirmed by the Product Owner; off-site byte-level/hash identity was not independently reverified. This does not assert independent Drive hash verification, Drive restore testing or provider backup/PITR certification.

## Historical Commercial recovery checkpoint — 2026-09-16

At that date, the preferred Report & Track Commercial recovery checkpoint was `C:\Backups\BarrelHub\Report-Track-Commercial\report-track-commercial-20260916-192903` at `c2fbfdce8aa4caf95af0c0ec07dfcab098f9b627` on `commercial/simple-supabase`. It is **VERIFIED LOCAL RECOVERY CHECKPOINT — RESTORE-TESTED** and remains historical/fallback evidence.

- Tracked source archive: PASS, exact SHA, 384 tracked entries.
- Git bundle and bundle verification: PASS.
- PostgreSQL custom-format dump: 372,205 bytes; server 17.6; PostgreSQL 17.11 tooling; schema v16.
- Storage: zero attachment metadata, relevant bucket rows and relevant object rows; no object copy required.
- Restore: PASS in a disposable local Supabase PostgreSQL container using tmpfs and no network.
- Verification: schema v16, aggregate counts with zero differences and application-aware checks all PASS.
- Checksums: 18 permanent artifacts, SHA-256 file and sidecar PASS.
- Security/cleanup: no secrets stored, no Production writes, no Client Production access and disposable resources removed.

The previous fallback checkpoint remains preserved at `C:\Backups\BarrelHub\Report-Track-Commercial\report-track-commercial-20260912-151425` and remains **VERIFIED LOCAL RECOVERY CHECKPOINT — NOT RESTORE-TESTED**. This historical record is a protected local recovery copy; its dated facts do not claim a cloud/off-site copy.

## Purpose and initial baseline

Present the existing product to prospective customers and configure their real organization together from scratch. No current-client data is copied and demo users remain disabled. Normal migrations retain three legacy technical Locations, which the operator deactivates before presentation use.

| Initial item | Required count/state |
|---|---|
| Executive/Administrator account | Exactly **one** active account using the existing `EXECUTIVE_MANAGER` role |
| Additional operational users | **Zero** |
| Active operational Locations | **Zero** |
| Legacy technical Location rows | Exactly **three**, inactive: BP / RN / CP |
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

The initial Executive has empty location access; this must never grant global operational access. Necessary schema/migration metadata is permitted. The three inactive legacy Location identities remain for existing startup verification; no active Location, Division or mapping is required as an operational placeholder.

The baseline describes the installation before presentation activity. Login and setup legitimately create system audit/session records; do not disable security auditing to keep every technical table empty. Creating the first customer scenario naturally changes the operational counts. The one-account requirement is the initial baseline, not a permanent restriction on creating users during onboarding.

## Presentation access — Commercial Clean v1

The initial presentation model is Product Owner/operator-controlled: the Product Owner or operator controls the presentation and organization setup. Prospect self-service accounts, unattended trials and unrestricted public prospect access are not approved Commercial Clean v1 behavior. Users configured during guided onboarding remain subject to this access rule.

Such prospect access requires a separate Product Owner decision and authentication/security review. This is an approved access policy, not an authentication redesign or a claim that new access controls have been implemented.

## Presentation onboarding

Normal v1-v16 initialization → first-Executive operator command once → Administrator login → deactivate BP/RN/CP → real Locations → Divisions → Location-Division mappings → Users → Memberships → Management Scopes → first operational scenario. See the [operator procedure](FIRST-EXECUTIVE-OPERATOR.md). The command never deletes or deactivates Locations itself.

Administration → Organization → Locations shows only active Locations for every brand, with no inactive cards, counts or reveal/reactivation controls. With zero active Locations it shows “Nu există locații active.” and allows creating real Locations. Inactive records remain stored and reserve their codes; backend reactivation capabilities remain unchanged. This generic UI behavior does not depend on seed IDs or customer identities. The Home empty-catalog setup card still does not appear with these physical rows present. That remaining presentation limitation does not prevent creating real Locations or obtaining zero active operational Locations; historical access/reporting behavior is unchanged.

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

The [operational integration tests](../apps/api/src/organization/organization.locations.postgres.spec.ts) verify Administration-created Locations, all three legacy Locations, authorization, assignment and scoped filters/reports. This [verified source behavior](AI-PROJECT-CONTEXT.md#slice-1-operational-location-catalog) also passed [Development/Test deployment verification and Product Owner manual acceptance on 2026-09-09](INSTANCE-REGISTRY.md#developmenttest-slice-1-close-out). Slice 1 by itself does not implement Commercial Clean zero-location initialization or initial Executive/bootstrap provisioning: legacy v12 seeds and startup verification remain unchanged.

### Slice 4 source implementation

**2026-09-10 — LOCAL TESTS PASS; NOT PROMOTED / NOT HOSTED-ACCEPTED.** [Slice 4](SLICE-4-CLEAN-START-UX.md) implements the clean-start Web guidance on `feature/report-track-clean-start-ux`, based on shared source `db0c4049b4a9bc5d2f05b0e203c0527d226741b7`:

- One Executive-only Home setup card uses a successfully loaded empty Administration Location catalog. A persisted inactive Location also means the catalog is not empty. No forced redirect or new onboarding route.
- Existing Location/Division forms and mapping checkboxes remain the configuration workflows. Users receives active-Location prerequisites and separate work eligibility / management authority explanations.
- Confirmed zero authorized Location options show a compact Create Request blocked state. Non-Executives receive no Administration action. Failed reads remain errors, with retry, never an empty-scope claim.
- After an explicit own-Location access save, **Reîncarcă accesul** uses existing server session verification. Failed reload retains the successful save and last verified principal with retry; no automatic access, Membership or Management Scope grants occur.
- Guidance uses persisted data, not completion flags, percentages, a wizard or CLEAN/LEGACY frontend configuration. Existing Requests/Tasks/Reports/Inbox empty states and server-authorized history remain intact.
- Final-review R1–R3 corrections bind Organization/Users catalog and editor reads to the latest active session/request context. Pending, failed or obsolete reads cannot establish empty prerequisites. Create Request keeps the same user's draft Location during blocked revalidation, retains it after a successful authorized retry, or requires explicit reselection after access removal. Another principal cannot inherit the Location draft. See the [corrected behavior and evidence](SLICE-4-CLEAN-START-UX.md#r1r3-freshness-corrections).
- The subsequent local [Organization conflict-recovery correction](SLICE-4-CLEAN-START-UX.md#organization-conflict-recovery-correction) checks the mutation's captured context/read generation before starting recovery. Obsolete callbacks cannot supersede newer pending/populated catalog reads or apply loading/error/finalization state. Legitimate recovery remains available, with retry on failure; no shared-hook or other production-page change was needed.

After the recovery correction, typecheck/build and both full Web runs passed (61 files / 1006 tests each), including nine new recovery cases and retained R1–R3/failed-Division-create coverage. No API/contracts/database/env/dependency changes. Hosted desktop and real 320/360/390px mobile acceptance remain pending; jsdom does not prove physical layout. Commercial infrastructure and real bootstrap remain separately authorized work.

### Slice 5 source implementation

**2026-09-10 — IMPLEMENTED LOCALLY / REVIEW AND HOSTED ACCEPTANCE PENDING.** [Product profiles](SLICE-5-BRANDING-PROFILES.md) now supply the approved Report & Track logo, icons, navy/blue/green identity, HTML/PWA/push presentation and branded report filenames. Missing selectors retain the exact legacy Barrel Hub presentation. Explicit `report-track` Web/API selections are required for a future Commercial instance; branding cannot select data targets, grant access, initialize, bootstrap or reset data.

This removes the source-level configurable-branding gap. It does not provision or deploy Commercial Clean, create a real Administrator, establish empty Storage or authorize a customer release. Development/Test keeps its Barrel Hub baseline; no hosted configuration or runtime was changed. Exact mobile/browser and installed-PWA acceptance remains separately recorded work.

## Current implementation gaps

These source constraints and pre-provisioning follow-ups were recorded for the 2026-09-11 candidate in [project orientation](AI-PROJECT-CONTEXT.md). The dated commercial checkpoint above supplies later observed installation and scoped visual evidence; the safeguards still apply to new instances:

1. [DatabaseService](../apps/api/src/database/database.service.ts) migration v12 inserts three legacy client Locations and startup verifies their IDs/codes. After initial migration, inactive rows are accepted. Keep all migrations unchanged and deactivate these rows manually through Administration; do not delete them.
2. [IdentityService](../apps/api/src/auth/identity.service.ts) creates no users by default. Demo mode remains unsuitable. The new [first-Executive command](FIRST-EXECUTIVE-OPERATOR.md) reuses identity creation and transactional auditing, enforces empty application state, and creates exactly one active Executive with empty access. Local validation passed; review and real target execution were pending at that source checkpoint. The 2026-09-12 database observation confirms one active Executive in the commercial installation.
3. Normal [user create/update contracts](../packages/contracts/src/index.ts) and the [Web access model](../apps/web/src/admin-user-access-model.ts) still require at least one location. The operator command is limited to first-account creation; subsequent user editing follows normal organization setup and does not relax operational authorization.
4. Independent Web guidance and access refresh are retained from Slice 4; their recombined candidate validation and later hosted acceptance remain separate from source history.

Existing [clean-start tests](../apps/api/src/database/database-clean-start.spec.ts) retain the legacy three-location baseline. The [operator tests](../apps/api/src/operator/create-first-executive.spec.ts) cover first-account creation, empty access, no operational side effects, concurrency/repeat rejection, transactional rollback and credential redaction. Identity/audit/database regressions and API typecheck/build passed locally. Hosted onboarding and integrated acceptance remain separate work.

## Future provisioning safeguards

Use the ordinary PostgreSQL application path on a separately authorized new isolated project. Follow the bounded operator procedure once, then deactivate the legacy Locations through Administration. Do not introduce CLEAN provenance, managed provider certification or automatic reset/cleanup. No hosted migration, account creation or cloud execution is authorized by this document update.

Use separate deployment, PostgreSQL, Object Storage, secrets and domain. Never derive the new instance from a client backup or enable live-client delivery/storage credentials. Record independent verification in [INSTANCE-REGISTRY.md](INSTANCE-REGISTRY.md). Account identity, protected credential provisioning and hosted acceptance of the integrated approved brand assets remain prerequisites before presentation use.
