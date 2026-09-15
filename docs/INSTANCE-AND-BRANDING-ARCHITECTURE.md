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

## Branding boundary

The implemented product profile identities are `barrel-hub` and `report-track`; see [BRANDING.md](BRANDING.md). Preserve the currently implemented legacy presentation by default. Do not manually replace shared logos/icons or globally replace brand strings to rebrand an instance.

Profiles control presentation only. They must never grant authority, select a database/storage target, copy customer data or trigger bootstrap/deletion. Application initialization and infrastructure configuration remain separate responsibilities.

The Web is a static Vite build served by Caddy. [Slice 5](SLICE-5-BRANDING-PROFILES.md) implements non-secret `VITE_BRAND_PROFILE` at Web build time and non-secret `BRAND_PROFILE` at API startup for report filenames only. Missing means `barrel-hub`; explicitly invalid means build/startup failure. One source commit produces separate reviewed Web builds without forks. HTML, manifest, worker presentation and API-generated filenames must agree on the selected profile. Source implementation does not establish a configured/deployed Commercial instance; live configuration remains separately authorized.

Do not rename package identities, authentication identifiers, migration locks or storage keys as a side effect of branding. Keep existing customer assets available. Approved commercial assets must be integrated as separate files through reviewed code/configuration.

## Conceptual examples

These are logical examples, not provisioned resource names, real environment values or deployment evidence.

| Logical instance | Intended profile | Deployment/data/secrets/domain boundary |
|---|---|---|
| Existing Client Production | `barrel-hub` | Existing client resources; preserve and verify before any change |
| Development/Test | `barrel-hub` baseline; explicit profile tests allowed | Dedicated non-client resources and controlled test data |
| Report & Track Commercial | `report-track` | Separate new resources; [clean baseline](REPORT-TRACK-COMMERCIAL-CLEAN.md) |
| Future customer Production | `report-track`, unless another profile is explicitly approved | Independent resources per customer; no shared customer database or credentials |

This strategy does not assert that any future resource exists. Record verified deployment evidence and `UNVERIFIED` fields in the [instance registry](INSTANCE-REGISTRY.md). Environment naming is defined in [ENVIRONMENTS.md](ENVIRONMENTS.md).

## Promotion and recovery

Use the [release/rollback process](RELEASE-ROLLBACK.md) for its stated Development/Test target. Client Production and other instances require their own explicit target authorization and verified promotion configuration; do not copy a Development/Test push command as a customer deployment procedure.

Apply the permanent [Development/Test-first rule](AI-PROJECT-CONTEXT.md#developmenttest-first): implement and validate features, fixes, stabilization and behavioral changes in Development/Test before any separately authorized, verified and rollback-capable customer promotion. Production instances are not first-validation environments; only an explicitly authorized emergency hotfix may use the documented exception and it must be reconciled back into Development/Test immediately.

Review database compatibility, migration effects and backup evidence before release. A code rollback is not a schema or data rollback. Never turn a client database into Commercial Clean by deleting its data. Keep recovery jobs and external delivery isolated according to [BACKUP-RESTORE.md](BACKUP-RESTORE.md).
