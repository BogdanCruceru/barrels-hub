# Backup and restore

## Release B v23 recovery points

Each package represents its own protected LEGACY v22 cutoff. The operator downloaded the encrypted file independently from the instance's official Drive folder, matched its hash and size, and restored PostgreSQL and the private Storage objects in isolation before COMMIT v23.

| Instance | Protected cutoff | Bytes | SHA-256 | Verified restore |
| --- | --- | ---: | --- | --- |
| Development/Test | 30 November 2026 19:24:42 UTC | 5,480,785 | `d527575e30f6e51ec3ef08688f94833ccbe85f4f17ab170c710b8dfe8ad2e29d` | 64 datasets, 28 private objects |
| Commercial | 1 December 2026 01:21:03.136 Bucharest | 100,752 | `8e6446397c45fcbca6d8a7fa01ba7c1187ec43a1a01f1c2ac934206c7ee4ce0a` | 64 datasets, 4 private objects |
| Client Production | 1 December 2026 12:53:44.423 Bucharest | 20,430,177 | `9ccf28cc9a83d288ce60e35cfdfb2927a52ef3aa8acdfb0934b46a0c6a260858` | 65 datasets, 35 private objects |

Client preflight separately restored 32 synthetic datasets and two synthetic objects. That rehearsal verified the method. The pipeline recovered actual Client data only at the protected cutoff in the table. Preserve each archive, independent copy and receipt. Later writes require a fresh authorized checkpoint to establish recovery coverage. [Development/Test recovery](PROJECT-CURRENT-STATE.md#release-b-in-developmenttest) · [Commercial recovery](COMMERCIAL-RELEASE-B-v23.md#protected-checkpoint-and-migration) · [Client recovery](CLIENT-RELEASE-B-v23.md#protected-v22-recovery)

## Official backup locations

Each instance has a private folder at the root of My Drive. Use the row for the instance being backed up. The Windows paths below were verified on the operator workstation on 30 November 2026.

| Instance | Folder under My Drive | Synced Windows directory |
| --- | --- | --- |
| Development/Test | Report & Track Development Test Backups | `G:\My Drive\Report & Track Development Test Backups` |
| Report & Track Commercial | Report & Track Commercial Backups | `G:\My Drive\Report & Track Commercial Backups` |
| Client Production | Report & Track Client Production Backups | `G:\My Drive\Report & Track Client Production Backups` |

Keep private folder identifiers, direct links and recovery credentials in protected local configuration. Place only the encrypted archive in the matching Drive folder. Preserve the local archive, its manifest and the independently downloaded copy used for recovery.

For a release checkpoint, download that checkpoint from Drive. Verify its length and SHA-256 against the local manifest, then restore PostgreSQL and the private Storage objects in an isolated laboratory. Downloading an older archive establishes access to the folder. Record recovery against the exact checkpoint that passed the restore. [v22 checkpoint procedure](../tools/recovery-v22/README.md) · [Release and rollback](RELEASE-ROLLBACK.md)

The 1 December 2026 Commercial checkpoint restored the protected LEGACY v22 cutoff before migration. The independent Drive file matched the protected local copy at 100,752 bytes and restored 64 PostgreSQL datasets and four private objects. [Archive, SHA-256 and restore evidence](COMMERCIAL-RELEASE-B-v23.md#protected-checkpoint-and-migration)

## Opening the Windows archive password form

The Development/Test operator verified this method on 30 November 2026. A hidden PowerShell launch in the same Windows session as Explorer created the form but left its main window handle at zero. The operator could reach the replacement form via Alt+Tab.

1. Select the signed-in Explorer user's session. Register a temporary Task Scheduler task for that user with the Interactive logon type and Limited run level. Start the existing PowerShell executable with `-NoProfile -STA -WindowStyle Normal -File "<local form script>"`. Leave Windows execution policy in place.
2. Show the form in the taskbar. Confirm that its PID belongs to the Explorer session, its main window handle is nonzero and matches the form handle, its title matches the expected title, and the window responds. A startup marker alone cannot establish visibility. To replace a failed launch, match its executable, script and PID, and confirm the password has yet to be submitted before stopping that process.
3. Accept the password in the two masked fields. Keep it in the local process for sealing the archive and opening the independently downloaded copy. Record only a confirmation timestamp. Leave the waiting console open until both operations finish, then remove the run-specific scheduled task.
