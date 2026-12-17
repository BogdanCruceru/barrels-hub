# Instance and branding architecture

**Status: approved architecture; implementation and per-instance provisioning must be verified separately.** Read [project orientation](AI-PROJECT-CONTEXT.md) for the dated source observation and current limitations.

## One codebase, independent instances

Maintain **ONE CODEBASE** for the operational product. Each customer/environment instance must have:

- An independent deployment and explicitly controlled release target.
- An independent PostgreSQL database.
- Independent Object Storage and access credentials.
- Independent secrets and environment configuration.
- An independent domain/subdomain.
- A deployment-specific brand profile.

Existing Client Production, Development/Test, Report & Track Commercial and future customer Production instances must remain isolated. A different label, schema, bucket name or URL alone is not proof of data isolation. Verify actual resource identities, credential boundaries and application routing before use. The commercial instance must never depend on or expose Client Production data.

Functional updates can be shared in source code. **A feature reaches a customer only when explicitly promoted/deployed to that customer instance.** A commit or Development/Test deployment is not permission to release elsewhere. Where hosting deploys automatically on push, that push is part of the controlled promotion boundary.

Permanent branches/forks per customer are prohibited. Temporary implementation, review, documentation and release branches are allowed; their existence does not establish a permanent product fork. Multi-tenancy is **NOT** the chosen current architecture. Do not add tenant identifiers, shared tenant data or tenant authorization without explicit approval.

## Managed CLEAN principal boundary

The implemented [Slice 6A candidate](MANAGED-SUPABASE-CLEAN.md) uses a separate dedicated application PostgreSQL LOGIN role for initialization, bootstrap, API runtime and future migrations on a managed CLEAN instance. Exact non-secret `DATABASE_PROVIDER_PROFILE=supabase-clean-v1` and binding `providerProfile` select only catalog/security verification policy. They never choose a customer, database URL, Storage, brand or authorization. Provider schemas/defaults remain provider-owned, application objects remain app-owned and Data API grants are not required. This preserves one codebase/separate instances; it is not multi-tenancy.

**2026-09-10 — DEVELOPMENT/TEST LEGACY COMPATIBILITY AND HOSTED RUNTIME PASS:** application `f4531224ce9e8fb4cfda5cebc94b0bb10086fb62` was promoted after passing F1/F2 security review and disposable regressions. Product Owner supplied evidence confirms API SUCCESS with `DATABASE_PROVIDER_PROFILE` **NOT SET**, existing LEGACY schema v17 startup PASS, Web SKIPPED/unchanged and no database regression, migration, bootstrap or representative data change. See the [dated record](INSTANCE-REGISTRY.md#developmenttest-slice-6a-close-out). This exercises the unchanged LEGACY path, not real managed CLEAN initialization; the candidate remains **NOT REAL SUPABASE CERTIFIED**.

The Report & Track Commercial Supabase project is **NOT YET CREATED / NOT YET INITIALIZED**. Its separate approval sequence remains new project creation → read-only fingerprint → comparison with the candidate and STOP on mismatch → dedicated application-role provisioning approval → read-only role verification → explicit CLEAN initialization authorization. Commercial deployment and acceptance remain separate; no customer or Client Production promotion is implied by Development/Test success.

## Branding boundary

The implemented product profile identities are `barrel-hub` and `report-track`; see [BRANDING.md](BRANDING.md). Preserve the currently implemented legacy presentation by default. Do not manually replace shared logos/icons or globally replace brand strings to rebrand an instance.

Profiles control presentation only. They do not select or affect the database, Supabase project, Object Storage, authorization, roles, Location access, Membership, Management Scope, migrations, CLEAN initialization, First Administrator bootstrap or customer data. They must never grant authority, copy customer data or trigger deletion. Application initialization and infrastructure configuration remain separate responsibilities.

The Web is a static Vite build served by Caddy. [Slice 5](SLICE-5-BRANDING-PROFILES.md) implements non-secret `VITE_BRAND_PROFILE` at Web build time and non-secret `BRAND_PROFILE` at API startup for report filenames only. Missing means `barrel-hub`; explicitly invalid means build/startup failure. One source commit produces separate reviewed Web builds without forks. HTML, manifest, worker presentation and API-generated filenames must agree on the selected profile. Source implementation does not establish a configured/deployed Commercial instance; live configuration remains separately authorized.

**Slice 5 IMPLEMENTED / DEVELOPMENT/TEST PASS, 2026-09-10:** Web and API SUCCESS at `bc9b126a1c20cff522aff1a37d2918fe67fd17a7` exercised missing selectors on both services and preserved Barrel Hub, including Product Owner visual acceptance. LEGACY schema v17 and representative data remained unchanged; no migration, bootstrap or environment value change occurred. See the [dated instance evidence](INSTANCE-REGISTRY.md#developmenttest-slice-5-close-out). Client Production remains separately unverified.

**Commercial only · C+ local candidate, 17 December 2026.** The existing Commercial deployment predates this redesign. Development/Test and Client Production keep the `barrel-hub` runtime. A separate Development/Test candidate may change only the installed name and icons. Client retains the original installation. Only Report & Track Commercial may receive C+, subject to separate promotion approval. The production Web build maps the Commercial entry to an inert module for the legacy profile. Both profiles share routes, API access, session logic, authorization and service-worker protocols. Future shared changes require local visual and functional regression against both applicable customer references. See [source evidence, limits and rollback](COMMERCIAL-CPLUS-QUALIFICATION.md).

Do not rename package identities, authentication identifiers, migration locks or storage keys as a side effect of branding. Keep existing customer assets available. Approved commercial assets must be integrated as separate files through reviewed code/configuration.

## Conceptual examples

These are logical examples, not provisioned resource names, real environment values or deployment evidence.

| Logical instance | Intended profile | Deployment/data/secrets/domain boundary |
|---|---|---|
| Existing Client Production | `barrel-hub` | Existing client resources; preserve and verify before any change |
| Development/Test | `barrel-hub` only | Dedicated resources. Test Commercial in isolated local builds |
| Report & Track Commercial | `report-track` | Separate new resources; [clean baseline](REPORT-TRACK-COMMERCIAL-CLEAN.md) |
| Future customer Production | Requires its own explicit branding decision | Independent resources per customer. C+ remains Commercial-exclusive |

This strategy does not assert that any future resource exists. Record verified deployment evidence and `UNVERIFIED` fields in the [instance registry](INSTANCE-REGISTRY.md). Environment naming is defined in [ENVIRONMENTS.md](ENVIRONMENTS.md).

## Promotion and recovery

Use the [release/rollback process](RELEASE-ROLLBACK.md) for its stated Development/Test target. Client Production and other instances require their own explicit target authorization and verified promotion configuration; do not copy a Development/Test push command as a customer deployment procedure.

Apply the permanent [Development/Test-first rule](AI-PROJECT-CONTEXT.md#developmenttest-first): implement and validate features, fixes, stabilization and behavioral changes in Development/Test before any separately authorized, verified and rollback-capable customer promotion. Production instances are not first-validation environments; only an explicitly authorized emergency hotfix may use the documented exception and it must be reconciled back into Development/Test immediately.

Review database compatibility, migration effects and backup evidence before release. A code rollback is not a schema or data rollback. Never turn a client database into Commercial Clean by deleting its data. Keep recovery jobs and external delivery isolated according to [BACKUP-RESTORE.md](BACKUP-RESTORE.md).
