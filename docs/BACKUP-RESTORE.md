# Backup and restore

## Official backup locations

Each instance has a private folder at the root of My Drive. Use the row for the instance being backed up. The Windows paths below were verified on the operator workstation on 30 November 2026.

| Instance | Folder under My Drive | Synced Windows directory |
| --- | --- | --- |
| Development/Test | Report & Track Development Test Backups | `G:\My Drive\Report & Track Development Test Backups` |
| Report & Track Commercial | Report & Track Commercial Backups | `G:\My Drive\Report & Track Commercial Backups` |
| Client Production | Report & Track Client Production Backups | `G:\My Drive\Report & Track Client Production Backups` |

Keep private folder identifiers, direct links and recovery credentials in protected local configuration. Place only the encrypted archive in the matching Drive folder. Preserve the local archive, its manifest and the independently downloaded copy used for recovery.

For a release checkpoint, download that checkpoint from Drive. Verify its length and SHA-256 against the local manifest, then restore PostgreSQL and the private Storage objects in an isolated laboratory. Downloading an older archive establishes access to the folder. Record recovery against the exact checkpoint that passed the restore. [v22 checkpoint procedure](../tools/recovery-v22/README.md) · [Release and rollback](RELEASE-ROLLBACK.md)
