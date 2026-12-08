# LEGACY v23 recovery reader components

These components preserve the reader and isolated Vault ACL helper used in UX v25 pre-v24 checkpoint work. Use them in an authorized target-specific recovery process, with isolated restore targets and protected receipts. [Release and rollback](../../docs/RELEASE-ROLLBACK.md#ux-v25-rollback-on-legacy-v24) · [Backup evidence](../../docs/BACKUP-RESTORE.md#ux-v25-pre-v24-recovery-points)

| File | Contract |
| --- | --- |
| `s3.cjs` | Exports `objectsClient(sdk, config)`. The caller supplies the approved AWS S3 SDK module and matching connection settings from protected configuration. Hosted dispatch is restricted to reads on the exact bound storage endpoint. Creation, upload and verification of restored objects require the distinct isolated restore target. |
| `photo-storage.cjs` | Builds the v23 private object plan and validates metadata, inventory, file length and SHA-256. |
| `client-vault-acl.cjs` | Exports `readVault(client)` and `reconcileIsolatedVault(client, database, expected)`. On a fresh isolated database, the latter compares the verified source ACL, removes only known extra grants and verifies parity in one transaction. The target must be an eligible disposable database on loopback with the isolation marker and the expected role. |
| `catalog.cjs`, `checkpoint.cjs`, `structure.sql` | Local dependencies for ACL comparison and v23 catalogue checks. The full `snapshot` path requires PostgreSQL 17.6, a read-only repeatable-read transaction and the verified v23 schema check supplied by its caller. `structure.sql` is a read-only catalogue query. |
| `photo-storage.test.cjs` | Existing synthetic tests for object integrity, PDF inventory and hosted write refusal. |

The historical PDF exception is scoped to the verified Development/Test project and its legacy Informări document keys. The reader preserves the absence of `Content-Disposition` where allowed and checks it after isolated restore. ETag, MIME, private cache header, byte limits, SHA-256 and private access remain checked.

Use the Node.js version approved for the recovery runner. Its caller supplies the existing `@aws-sdk/client-s3` instance and the PostgreSQL client. These modules load without installing either dependency because connections are supplied by the caller. Keep authentication, checkpoint manifests, input object bytes and operation evidence outside Git. This release publishes the v23 reader components and credential tooling. A complete capture and restore of a current v24 dataset, including PDF types added by v24, requires a separately qualified profile.

From a new checkout the existing synthetic tests run without connections or credentials:

```powershell
node --test tools/recovery-v23/photo-storage.test.cjs
```
