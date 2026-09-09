# Instance registry

This is a safe deployment registry and reusable template. **No live infrastructure was inspected for its creation on 2026-09-09.** `UNVERIFIED` means current evidence is unavailable; it does not mean a check passed, failed or that a resource exists.

The [source observation](AI-PROJECT-CONTEXT.md) records a verified Git source SHA separately. Do not copy it into a deployed-SHA field without checking deployment evidence. Intended brand profile labels below describe the [approved design](BRANDING.md), not an implemented/current selector.

## Existing and planned instances

| Field | Development/Test | Existing Client Production | Report & Track Commercial | Future customer Production |
|---|---|---|---|---|
| Instance | Development/Test | Existing client | Commercial Clean, planned | Template only; no customer/resource asserted |
| Purpose | Functional validation and stabilization | Existing client's operational work | Configure and present the product with prospective customers | Independent customer operations |
| Brand profile | `barrel-hub` baseline intent; deployed presentation UNVERIFIED | `barrel-hub` intent; preserve legacy; deployed presentation UNVERIFIED | `report-track` intended; implementation/provisioning UNVERIFIED | `report-track` intended unless separately approved; UNVERIFIED |
| Environment classification | DEVELOPMENT/TEST | EXISTING CLIENT PRODUCTION | COMMERCIAL PRESENTATION, planned | CUSTOMER PRODUCTION, planned |
| Git SHA — deployed Web / API | UNVERIFIED / UNVERIFIED | UNVERIFIED / UNVERIFIED | UNVERIFIED / UNVERIFIED | UNVERIFIED / UNVERIFIED |
| Schema version — live database | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Deployment verification date | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Database isolation status | UNVERIFIED | UNVERIFIED | UNVERIFIED; separate database required | UNVERIFIED; separate database required |
| Storage isolation status | UNVERIFIED | UNVERIFIED | UNVERIFIED; separate Object Storage required | UNVERIFIED; separate Object Storage required |
| Notes | Historical provider name `production` is not Client Production; see environment guide | Protected target; dedicated update workflow and fresh verification required | No provisioned resource or working clean bootstrap is claimed | Create a distinct evidence-backed record per future customer |

Historically documented public/provider identities are in [ENVIRONMENTS.md](ENVIRONMENTS.md). They are not revalidated by this registry. Future instances have no invented service IDs, endpoints or credentials.

## Copyable record

| Field | Value |
|---|---|
| Instance | UNVERIFIED |
| Purpose | UNVERIFIED |
| Brand profile — intended / observed | UNVERIFIED / UNVERIFIED |
| Environment classification | UNVERIFIED |
| Git SHA — deployed Web / API | UNVERIFIED / UNVERIFIED |
| Schema version — live database | UNVERIFIED |
| Deployment verification date — include timezone | UNVERIFIED |
| Database isolation status — evidence/date | UNVERIFIED |
| Storage isolation status — evidence/date | UNVERIFIED |
| Notes — safe resource identifiers, domain and evidence reference | UNVERIFIED |

Populate only from target-specific authorized verification. Record Web/API SHAs separately because services may deploy or skip independently. Use the actual verification time, not a commit/document date. Keep dated release evidence when superseding an entry; do not rewrite historical records as if freshly checked.

Keep this registry free of secret values, passwords, connection strings, API keys, authentication material, signed URLs and storage credentials. Record only non-secret identifiers and safe evidence references; secrets belong in the protected per-instance configuration system. Follow [instance isolation](INSTANCE-AND-BRANDING-ARCHITECTURE.md), [release/rollback](RELEASE-ROLLBACK.md) and [backup/restore](BACKUP-RESTORE.md).
