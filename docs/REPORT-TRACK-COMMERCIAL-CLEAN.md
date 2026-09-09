# Report & Track Commercial Clean

**Status: approved product concept; not yet an implemented or verified deployment.** The application needs the changes below before this baseline can be claimed. Follow [instance isolation](INSTANCE-AND-BRANDING-ARCHITECTURE.md) and [branding](BRANDING.md).

## Purpose and initial baseline

Present the existing product to prospective customers and configure their organization together from scratch. No fake demo organization is seeded and no current-client data is copied.

| Initial item | Required count/state |
|---|---|
| Executive/Administrator account | Exactly **one** active account using the existing `EXECUTIVE_MANAGER` role |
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

## Current implementation gaps

These remaining findings describe the source after Slice 1, as recorded in [project orientation](AI-PROJECT-CONTEXT.md), not live data:

1. [DatabaseService](../apps/api/src/database/database.service.ts) migration v12 inserts three legacy client locations. Startup also verifies their IDs/codes. Removing seed inserts alone will not produce a valid zero-location installation; removing existing rows is not the approved solution.
2. [IdentityService](../apps/api/src/auth/identity.service.ts) creates no users by default. Explicit development/test demo mode seeds six users and is unsuitable for the one-Administrator baseline. There is no dedicated production first-Administrator command.
3. [User create/update contracts](../packages/contracts/src/index.ts) and the [Web access model](../apps/web/src/admin-user-access-model.ts) require at least one location. Initial Executive provisioning/editing needs a narrowly scoped solution; do not relax operational authorization.
4. [Location administration](../apps/web/src/AdminOrganizationPage.tsx), [Home](../apps/web/src/HomePage.tsx) and [request creation](../apps/web/src/CreateRequestPage.tsx) need clearer clean-start guidance. Existing empty Tasks, Requests, Inbox, approvals and report states should be preserved and tested.

Current [clean-start tests](../apps/api/src/database/database-clean-start.spec.ts) enforce the legacy three-location baseline. Future work needs separate legacy and Commercial Clean tests, including restart, one-account bootstrap, empty authorized catalogs, onboarding and authorization regression.

## Future provisioning safeguards

Design an explicit clean initialization path and a transaction-safe, operator-controlled one-Executive bootstrap. It must verify the intended fresh target, reject nonempty/duplicate provisioning, avoid default/shared credentials and preserve existing-instance behavior. The exact command, initialization metadata and validation changes require implementation review; this document does not authorize executing them.

Use separate deployment, PostgreSQL, Object Storage, secrets and domain. Never derive the new instance from a client backup or enable live-client delivery/storage credentials. Record independent verification in [INSTANCE-REGISTRY.md](INSTANCE-REGISTRY.md). Account identity, protected credential provisioning and approved asset integration remain prerequisites before presentation use.
