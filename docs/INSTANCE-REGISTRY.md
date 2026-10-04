# Instance registry

This is a safe deployment registry and reusable template. No live infrastructure was inspected at its initial creation on 2026-09-09; the later Development/Test Slice 1 verification on that date is recorded below. `UNVERIFIED` means current evidence is unavailable; it does not mean a check passed, failed or that a resource exists.

The [source observation](AI-PROJECT-CONTEXT.md) records a verified Git source SHA separately. Do not copy it into a deployed-SHA field without checking deployment evidence. Brand profiles and selectors are implemented locally in [Slice 5](SLICE-5-BRANDING-PROFILES.md). Labels below still distinguish intended/default selection from independently verified deployed presentation.

## Existing and planned instances

**Simple commercial source candidate, 2026-09-11:** `commercial/simple-supabase` starts from the accepted Slice 1 v16 source and retains independent product updates. This is historical source context. The current Commercial recovery/deployment evidence is recorded below; no provider resource identifier, credential or unverified infrastructure value is inferred by this registry update. See the [candidate architecture](AI-PROJECT-CONTEXT.md#simple-commercial-candidate).

| Field | Development/Test | Existing Client Production | Report & Track Commercial | Future customer Production |
|---|---|---|---|---|
| Instance | Development/Test | Existing client | Report & Track Commercial, current hosted recovery evidence | Template only; no customer/resource asserted |
| Purpose | Functional validation and stabilization | Existing client's operational work | Configure and present the product with prospective customers | Independent customer operations |
| Brand profile | `barrel-hub` baseline intent; deployed presentation UNVERIFIED | `barrel-hub` intent; preserve legacy; deployed presentation UNVERIFIED | `report-track`; manually accepted 2026-10-04 | `report-track` intended unless separately approved; UNVERIFIED |
| Environment classification | DEVELOPMENT/TEST | EXISTING CLIENT PRODUCTION | REPORT & TRACK COMMERCIAL; detailed provider identity UNVERIFIED | CUSTOMER PRODUCTION, planned |
| Git SHA — deployed Web / API | `f9d77c13d20234c61d93fb89b4f45bc32ab4c924` / `e84673bbacf6998c1be4251917e6925ff59a46ac` | UNVERIFIED / UNVERIFIED | `4fe2a92e05db0b00d6f772ff6fcd2adc41ae39f2` / `4fe2a92e05db0b00d6f772ff6fcd2adc41ae39f2` | UNVERIFIED / UNVERIFIED |
| Schema version — live database | v16; exactly one v16 ledger row | UNVERIFIED | v18; manual post-migration 43/43 PASS | UNVERIFIED |
| Deployment verification date | 2026-09-09, checks completed at 14:37 UTC | UNVERIFIED | 2026-10-04 acceptance evidence; no fresh live access during docs close-out | UNVERIFIED |
| Database isolation status | UNVERIFIED | UNVERIFIED | UNVERIFIED; separate database required | UNVERIFIED; separate database required |
| Storage isolation status | UNVERIFIED | UNVERIFIED | UNVERIFIED; separate Object Storage required | UNVERIFIED; separate Object Storage required |
| Notes | Slice 1 Development/Test PASS; see dated evidence below. Provider name `production` is not Client Production; see environment guide | Protected target; dedicated update workflow and fresh verification required | v18 + Slice C manually accepted; pre-upgrade checkpoint `commercial-20260922-101405` is v16/restore-tested, explicit NO-STORAGE. Attachments/S3/demo users disabled. Instance isolation remains required. | Create a distinct evidence-backed record per future customer |

Historically documented public/provider identities are in [ENVIRONMENTS.md](ENVIRONMENTS.md). Only the Development/Test targets identified in the dated verification below were revalidated here. Future instances have no invented service IDs, endpoints or credentials.

## Report & Track Commercial — accepted v18 deployment

Production branch `commercial/simple-supabase`, API/Web application SHA `4fe2a92e05db0b00d6f772ff6fcd2adc41ae39f2`. API deployment `5244ab84-6f7c-4f06-9a70-31794d048d66` and Web deployment `4b01df3d-fcb1-49d7-89e5-7b02b785f487`: SUCCESS. Health/root/current JS HTTP 200, persistent PostgreSQL, normal v16 → v17 → v18 PASS. Product Owner manual application acceptance PASS; manual Supabase post-migration **43/43 PASS**. Report & Track branding, renewable auth/public API routing preserved; attachments/S3/demo users disabled. Detailed evidence and snapshot counts: [Commercial release record](COMMERCIAL-V18-RELEASE-PREPARATION.md).

Approved pre-upgrade recovery checkpoint `C:\Backups\BarrelHub\Report-Track-Commercial\commercial-20260922-101405`: schema v16, isolated restore and 7/7 checksums PASS, encrypted archive/local–Drive hash match preserved, explicit NO-STORAGE. Session-only refresh-token variance 18 versus 21 accepted; no business-data drift identified. Recovery requires separate authorization and may lose newer writes. This registry update uses supplied evidence without live inspection.

## Report & Track Commercial — historical 2026-09-17 evidence

The following deployed/preferred values describe 2026-09-17 only, superseded by the accepted v18 release and retained 2026-09-22 pre-upgrade checkpoint above.

The Commercial branch is `commercial/simple-supabase`. Its verified application/recovery source baseline for this checkpoint is `c098b3f10d7c5d95ce6ac2c6b4d50d8d9750295f`; deployed Web is `f8095d5ad816008c62d2e51b3de2b483452a12df` and deployed API is `c2fbfdce8aa4caf95af0c0ec07dfcab098f9b627`. Schema is v16. Later docs-only commits may advance branch HEAD without changing this baseline or either deployed service SHA. The current preferred checkpoint is `C:\Backups\BarrelHub\Report-Track-Commercial\report-track-commercial-20260917-104436`, **VERIFIED LOCAL RECOVERY CHECKPOINT — RESTORE-TESTED**: source archive, Git bundle, PostgreSQL dump, isolated restore, application-aware verification, zero unexplained aggregate differences, checksum/sidecar and ACL/security evidence all passed. Storage was empty, so no binary Object Storage backup was required.

The associated 7zAES archive `report-track-commercial-recovery-20260917-104436.7z` passed its local 7-Zip test with **Everything is Ok**. Google Drive encrypted-copy synchronization was confirmed by the Product Owner; off-site byte-level/hash identity was not independently reverified. The 2026-09-16 and 2026-09-12 checkpoints remain dated historical evidence. This record does not certify provider backup/PITR, invent missing provider details or weaken the permanent Development/Test-first rule.

## Development/Test Slice 1 close-out

**Verification date: 2026-09-09; read-only checks completed at 14:37 UTC.** Scope: Development/Test only. Railway project `talented-wisdom` (`a7e9f609-19e0-43c6-bb00-0f2b0f3e6941`), environment `d1e67287-4880-47c7-aae5-f98f48141298`, has the provider label `production`; it is not Existing Client Production. No Client Production access or verification was performed.

### Verified source, deployment and schema

| Check | Dated evidence |
|---|---|
| Shared source | After `git fetch origin`, local and origin `feature/task-deadline` both equalled `e84673bbacf6998c1be4251917e6925ff59a46ac`; working tree CLEAN before close-out documentation edits |
| Promoted implementation | Slice 1 commit `49cc84edcd0027404477ffedad0d29d7dfe06868`, followed by backup-procedure documentation commit `e84673bbacf6998c1be4251917e6925ff59a46ac` |
| API deployment | Railway `@barrels/api`, deployment `b756e30d-2f17-4e57-8537-37c20d5279e6`: SUCCESS at `e84673bbacf6998c1be4251917e6925ff59a46ac` |
| API startup | Reviewed 125 runtime log entries in the 2026-09-09 14:09–14:15 UTC startup window. PostgreSQL connected and schema v16 ready at 14:11:45 UTC; Nest application successfully started. No important startup errors observed in that window |
| Web active deployment | Railway `@barrels/web`, deployment `926b6448-2225-4fc6-af10-7554ffddd84e`: SUCCESS at `f9d77c13d20234c61d93fb89b4f45bc32ab4c924` |
| Web for Slice 1 promotion | `e84673bbacf6998c1be4251917e6925ff59a46ac`, deployment record `c170c5d7-240f-4a3b-ac36-f6973c4e22ed`: SKIPPED. Verified watch path `/apps/web/**`; the promoted changes contain no `apps/web/` files. The existing successful Web deployment remains active |
| Live schema ledger | Authorized read-only query on Development/Test Supabase project `ogjorcenpvkrknjvarve`: `MAX(schema_migrations.version) = 16`; count of version 16 rows = **1** |

The schema query inspected only those two ledger values; no data or schema was modified. This evidence does not constitute a new database/Storage isolation audit. No manual deployment, redeployment or configuration change was performed during close-out.

### Accepted automated and manual evidence

Previously accepted automated evidence for Slice 1: focused tests, contracts build, API typecheck and API build **PASS**. Two full API runs each passed **98 files and 2,409 tests**, with **2 expected HEIC skips** per run. These suites were not rerun for the close-out Markdown changes.

**Product Owner manual acceptance, 2026-09-09 — PASS:**

- Created active persisted Location **Test Slice 1 / TS1** through Administration.
- Before granting user access, TS1 did not appear in the operational Request creation Location selector; existing authorized legacy Locations continued to appear. Creating a Location did not automatically grant operational access.
- After explicit authorized setup, TS1 became operationally visible and successfully participated in the Request/Task flow.
- A real Development/Test task displayed Location **TS1 — Test Slice 1**, Responsible Division **Sala de mese**, Responsible **Staff Barrels Pub**, and Status **Așteaptă preluarea**.

These are Product Owner observations, not additional manual tests performed during this documentation close-out. **Slice 1: persisted operational Location catalog — Development/Test PASS.** This acceptance does not establish Commercial Clean zero-location initialization or first-Administrator bootstrap; the [remaining implementation gaps](REPORT-TRACK-COMMERCIAL-CLEAN.md#current-implementation-gaps) still apply.

### Retained backup checkpoint

The accepted pre-promotion checkpoint is `C:\Backups\BarrelHub\Development-Test\Database\20260909-155703\`, containing `barrels-hub-devtest-db-20260909-155703.dump` and `backup-verification.txt`, outside Git. Archive status: **VERIFIED READABLE / NOT RESTORE-TESTED**. The [dated backup evidence](BACKUP-RESTORE.md#actual-backup-status--evidence-recorded-2026-09-09) records the checksum, catalog reconciliation and ACL verification. This is retained pre-flight evidence, not a new archive verification or restore test during close-out; object Storage backup remains separate.

## Slice 5 local implementation boundary

Report & Track branding is retained as independent product functionality on the simple commercial candidate. Web and API selectors are implemented; no new deployed SHA, hosted verification, cloud setting or first-Administrator provisioning is established. Historical Slice 4/5 validation concerns the original feature branches. See [candidate context](AI-PROJECT-CONTEXT.md#simple-commercial-candidate) and [branding](SLICE-5-BRANDING-PROFILES.md).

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

## Accepted Commercial Ant Design release and recovery record — 2026-09-22

| Instance | Branch | Web / API SHA | Schema | Current checkpoint |
|---|---|---|---|---|
| Report & Track Commercial | `commercial/simple-supabase` | `ba567824a6209d6a3791e93757717e3c44c7d514` / `c2fbfdce8aa4caf95af0c0ec07dfcab098f9b627` | v16 | `C:\Backups\BarrelHub\Report-Track-Commercial\commercial-20260922-101405` |

The checkpoint has explicit NO-STORAGE scope: attachments are disabled and zero attachment rows were observed; provider-side Storage objects were not independently enumerable. Detailed archive and checksum evidence is in [BACKUP-RESTORE.md](BACKUP-RESTORE.md). This dated record does not change the separate Client Production or Development/Test registries.
