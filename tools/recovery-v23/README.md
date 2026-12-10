# LEGACY v23 recovery reader components

## Qualified LEGACY v24 profile

UX v26 used this reader for four independently downloaded PostgreSQL and Storage checkpoints. The target supplied its own protected runner, settings and recovery kit. Use `snapshotLegacyV24(client, { verifyV23, verifyV24 })` with both verifiers from the reviewed build, PostgreSQL 17.6 and a transaction in read-only repeatable-read mode. The origin must be LEGACY, with one initialization row and ledger 1–24 in order. The existing `snapshot` entry keeps the v23 LEGACY and historical CLEAN_BASELINE contracts.

| Component | Purpose |
| --- | --- |
| `checkpoint.cjs`, `catalog.cjs`, `structure.sql` | Read the strict v24 schema, dataset, key, sequence, role, ACL, policy and object catalogue. |
| `photo-storage.cjs`, `s3.cjs` | Classify and verify private objects, including v24 PDF records. Preserve the observed headers and verify bytes and SHA-256 on readback. |
| `archive-tables.cjs`, `verify-rows.cjs` | Compare dump table signatures with the restored rows. |
| `database-access.cjs`, `client-vault-acl.cjs` | Restore and verify ACL parity inside the verified disposable database. |
| `bootstrap-extension-owners.sql`, `provider-realtime-bootstrap.sql` | Prepare the isolated provider-shaped database under the qualified lab runner. |

Match the modules to [the QUALIFIED SHA-256 manifest](LEGACY-V24-QUALIFIED-SHA256.json). `qualifiedSha256` hashes the actual source bytes used in the run. `gitLfSha256` hashes the same source with LF line endings for verification against Git blobs. The synthetic PDF fixture differs only in its module import paths.

The allowed missing `Content-Disposition` branch is bound to the previously reviewed Development/Test project and its canonical PDF keys. Capture still checks the private cache header, MIME, canonical key, ETag, length, SHA-256 and exact readback. The one-object Commercial cleanup variant remains in private custody with its exact binding and receipt. Apply its qualified procedure only to that reviewed input. Use the [LEGACY v24 recovery procedure](../../docs/RECOVERY-LEGACY-V24.md) for writer exclusion, DPAPI, restore isolation, the effective RLS probe, API startup and cleanup.

```powershell
node --test tools/recovery-v23/photo-storage.test.cjs tools/recovery-v23/pdf-header-profile.test.cjs tools/recovery-v23/legacy-v24-ledger.test.cjs
pwsh -NoProfile -File tools/archive-custody/test-container-labels.ps1
```

These focused tests use synthetic input and make no provider calls. The four isolated restore results are recorded with their exact archived inputs in the [UX v26 recovery evidence](../../docs/BACKUP-RESTORE.md#ux-v26-legacy-v24-recovery-points).

## Historical v23 profile

These components preserve the reader and isolated Vault ACL helper used in UX v25 pre-v24 checkpoint work. Use them in an authorized target-specific recovery process, with isolated restore targets and protected receipts. [Release and rollback](../../docs/RELEASE-ROLLBACK.md#ux-v25-rollback-on-legacy-v24) · [Backup evidence](../../docs/BACKUP-RESTORE.md#ux-v25-pre-v24-recovery-points)

| File | Contract |
| --- | --- |
| `s3.cjs` | Exports `objectsClient(sdk, config)`. The caller supplies the approved AWS S3 SDK module and matching connection settings from protected configuration. Hosted dispatch is restricted to reads on the exact bound storage endpoint. Creation, upload and verification of restored objects require the distinct isolated restore target. |
| `photo-storage.cjs` | Builds the v23 private object plan and validates metadata, inventory, file length and SHA-256. |
| `client-vault-acl.cjs` | Exports `readVault(client)` and `reconcileIsolatedVault(client, database, expected)`. On a fresh isolated database, the latter compares the verified source ACL, removes only known extra grants and verifies parity in one transaction. The target must be an eligible disposable database on loopback with the isolation marker and the expected role. |
| `catalog.cjs`, `checkpoint.cjs`, `structure.sql` | Local dependencies for ACL comparison and v23 catalogue checks. The full `snapshot` path requires PostgreSQL 17.6, a read-only repeatable-read transaction and the verified v23 schema check supplied by its caller. `structure.sql` is a read-only catalogue query. |
| `photo-storage.test.cjs` | Existing synthetic tests for object integrity, PDF inventory and hosted write refusal. |

The historical PDF exception is scoped to the verified Development/Test project and its legacy Informări document keys. The reader preserves the absence of `Content-Disposition` where allowed and checks it after isolated restore. ETag, MIME, private cache header, byte limits, SHA-256 and private access remain checked.

Use the Node.js version approved for the recovery runner. Its caller supplies the existing `@aws-sdk/client-s3` instance and the PostgreSQL client. These modules load without installing either dependency because connections are supplied by the caller. Keep authentication, checkpoint manifests, input object bytes and operation evidence outside Git. The original publication qualified the v23 reader and credential tooling. Use the separately qualified LEGACY v24 profile above for v24 datasets and PDFs.

From a new checkout the existing synthetic tests run without connections or credentials:

```powershell
node --test tools/recovery-v23/photo-storage.test.cjs
```
