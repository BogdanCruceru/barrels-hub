# UX v25 across all three instances · 8 December 2026

The Product Owner accepted **56/56 physical checks**. Android and iPhone each passed 28/28, with no observations. The separate local Home & Attachments acceptance passed 9/9. Previous release totals remain UX v24 80/80 and Release B v23 118/118.

| Instance | API and Web source | API deployment | Web deployment | Physical acceptance |
| --- | --- | --- | --- | --- |
| Development/Test | `083b355464c9dfb6022f87cd3b9f9147c3b65ec4` | `15e06003-db32-42f7-808b-1b69ea5315b7` | `edca7b0c-d146-4569-8fa0-88de7166b3dc` | 32/32, including PERF-01 16/16 |
| Commercial | `5aa5c87acbb42dfd24f5c31c686e3beb5d3ab9d2` | `410aeb22-8954-4d49-9a5a-97ebed606f3d` | `34b9781b-2ccc-4dce-9b67-ac2971500f6b` | 12/12, limitations accepted |
| Client Production | `ff9762e5bde3d376f12ddaf4666e99f67e190a56` | `fc6d6749-c755-4d50-bff8-1aa7cf88bc97` | `492b5d8d-81b0-4bf6-a264-c042997ab718` | 12/12, read-only under rule 14 |

Railway reported `SUCCESS` for all six deployments. Read-only PostgreSQL checks confirmed LEGACY v24, ledger 1–24 with exactly one v24 entry per instance. Commercial retains Report & Track branding and Client Production retains Barrels Hub and same-origin API routing. The release classification is **API + WEB + MIGRATION**. This close-out is **DOCUMENTATION_ONLY**.

## PERF-01

| Measurement | Before | After |
| --- | ---: | ---: |
| Development/Test Railway `GET /requests` median | 2,183 ms (n=9) | 90 ms (n=5) |
| Development/Test Railway `GET /requests/inbox` median | 779.5 ms (n=4) | 95 ms (n=5) |
| Synthetic PostgreSQL calls, 32 / 128 / 512 visible requests | 96 / 384 / 1,536 | 1 / 1 / 1 |
| Synthetic HTTP median, 128 eligible approvals | 1,277.78 ms | 13.76 ms |
| Chromium Cereri route, paired synthetic HTTP calls | 32 | 8 |

Hosted values use small observational samples, with different counts before and after. The local timing and call counts measure separate controlled probes. No reduction in billed Supabase egress was established. [Hosted PERF-01 release](DEVTEST-PERF-01-RELEASE-20261208.md) · [Local benchmark and 684 test results](PERF-01-LOCAL-20261208.md)

The API consolidated sequential request visibility and authorized projection into a single bounded PostgreSQL read. The Web shares identical in-flight reads only within the same access context, keeps detailed and badge counts separate, and continues revalidation after changes and foregrounding. Opening an unread notification provides immediate feedback and prevents duplicate actions while the existing server confirmation or reconciliation resolves the result. The Product Owner accepted PERF-01 16/16 and described navigation as “Considerabil mai rapidă”. The hosted Staff Cereri and Inbox browser timings after PERF-01 remain unconfirmed.

The UX v25 comparison held `GET /requests` to one PostgreSQL call and matched all nine access cases, including revocation. The paired HTTP median was 11.87 ms on PERF-01 and 12.16 ms on UX v25 at 128 requests. The 84 paired Chromium traversals preserved the measured median request count on each tested route. Those figures are local. [UX v25 comparison](UX-V25-ATTACHMENTS.md#verificare-locală-din-8-decembrie-2026)

## Home, navigation and attachments

HOME-01 and HOME-02 add the four direct Acasă actions and remove the redundant create chooser and shared Creează item. Contextual Înapoi, historical routes, request-type filters and role-based routes remain available. ATTACH-01 adds PDF support to eligible private photo workflows. ATTACH-02 automatically stages selections and publishes ordinary conversation attachments after server confirmation, preserving unsent text. Request creation, Task resolution and other operational actions still require explicit submission. [UI specification](05-ui-spec.md#ux-v25--acasă-navigație-și-atașamente) · [Attachment model and security](UX-V25-ATTACHMENTS.md)

The 625 focused UX checks and 29 migration checks were completed before promotion. Commercial recorded 88 targeted checks. Client recorded 121 PostgreSQL authorization tests, 104 Web tests and 20 PDF tests with qpdf 12.4.2 in the exact API image. In Commercial, actual PDF upload, direct Task publishing, mixed batches and reading historic photographs in the UI lacked eligible fixtures. The binary version of qpdf there was **NOT OBSERVED**. In Client, hosted verification under rule 14 was read-only with zero QA records or test writes. The Client physical checklist passed for visible controls, navigation, branding and usable existing sessions. No separate confirmation established automatic handoff in an already-open Client PWA or audited live attachment downloads.

## Migration, recovery and availability

Each successful migration used an authorized protected cutoff, a complete encrypted PostgreSQL and private Storage checkpoint, a separate download from the instance's official Google Drive folder, SHA-256 verification and isolated restoration before COMMIT. The API drained with `COMPLETE`, `pending=0`, `unresolved=0` and replica withdrawal. The Development/Test plan honored the 610-second bound for potentially valid PUTs. Commercial and Client showed zero valid PUTs at cutoff. Writers remained excluded through the protected transaction. Client separately held provider metadata locks until readiness. Each successful COMMIT was reconciled in a new connection.

| Instance | Writer protection recorded | Restored data / private objects | Total execution | API downtime |
| --- | --- | ---: | ---: | ---: |
| Development/Test | 61 locked relations | 68/68 · 35/35 | ~46 min | 16 min 43 s |
| Commercial | 61 locked relations | 68/68 · 4/4 | ~35–36 min | 6 min 45 s |
| Client Production | 65 locked relations and 37 separate provider locks held until readiness | 69/69 · 42/42 | ~32 min | 6 min 40 s |

Client recorded 57 Caddy proxy errors during the intervention, zero afterward. The Web shell responded throughout the observed release windows. Archive names, exact bytes, independent-copy SHA-256 and private destinations are recorded in [Backup and restore](BACKUP-RESTORE.md#ux-v25-pre-v24-recovery-points). These checkpoints restore their protected **pre-v24** cutoffs. Subsequent changes require their own recovery evidence.

In the first Development/Test attempt, the temporary password custody process exited before sealing. The Product Owner reported closing the owning Terminal during the operation, consistent with the early form exit. The transaction ended before COMMIT. A new read at 16:29:42 EET confirmed v23, ledger 1–23 and parity for 68 datasets and 35 objects. The API reopened on v23. The attempt lasted approximately 46 min with 25 min 45 s of API downtime. No encrypted checkpoint or isolated restore was completed in that attempt. [Attempt and safe return](DEVTEST-UX-V25-RELEASE-ATTEMPT-20261208.md) · [Preparation and transaction protection](DEVTEST-UX-V25-LEGACY-V24-PREPARATION.md)

Post-COMMIT recovery keeps v24 and all data. The verified pair uses the same v24 API image with `apps/api/dist/main-conversation-photo-rollback.js` and the target's compatible Web image. Task conversation media writes, processing and cleanup are suspended. Authorized access to published photos and PDFs, text and eligible operational functions remains available. Older v23 API images are ineligible on v24. Downgrade and live restore require separate decisions. [Exact image, configuration and rollback pairs](RELEASE-ROLLBACK.md#ux-v25-rollback-on-legacy-v24)

## Operating rules and custody

The risk policy distinguishes Development/Test, unused Commercial and Client Production. It reuses valid evidence while keeping security, authorization, isolation, compatible schema and recovery conditions. Authenticated operational verification in Client continues under rule 14. [Permanent policy](../AGENTS.md#environment-specific-proportionate-risk--8-december-2026)

The Windows procedure uses DPAPI CurrentUser with isolated per-instance slots and independent recovery custody. The fresh Commercial and Client checkpoints were sealed and opened without re-entering the passphrase. Development/Test also used the saved slot. Separate process reuse, masked manual fallback and historical 7-Zip archives remain supported. [Procedure and coverage](BACKUP-RESTORE.md#windows-archive-password-custody)

## Release records

- [Development/Test, successful migration and acceptance](DEVTEST-UX-V25-LEGACY-V24-RELEASE-20261208.md)
- [Commercial, migration and accepted fixture limits](COMMERCIAL-UX-V25-LEGACY-V24-RELEASE-20261208.md)
- [Client Production, migration and read-only acceptance](CLIENT-UX-V25-LEGACY-V24-RELEASE-20261208.md)
