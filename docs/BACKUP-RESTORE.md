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

The 1 December 2026 Commercial checkpoint restored the protected LEGACY v22 cutoff before migration. The independent Drive file matched the protected local copy at 100,752 bytes and restored 64 PostgreSQL datasets and four private objects. [Archive, SHA-256 and restore evidence](COMMERCIAL-RELEASE-B-v23.md#protected-checkpoint-and-migration)

## Opening the Windows archive password form

The Development/Test operator verified this method on 30 November 2026. A hidden PowerShell launch in the same Windows session as Explorer created the form but left its main window handle at zero. The operator could reach the replacement form via Alt+Tab.

1. Select the signed-in Explorer user's session. Register a temporary Task Scheduler task for that user with the Interactive logon type and Limited run level. Start the existing PowerShell executable with `-NoProfile -STA -WindowStyle Normal -File "<local form script>"`. Leave Windows execution policy in place.
2. Show the form in the taskbar. Confirm that its PID belongs to the Explorer session, its main window handle is nonzero and matches the form handle, its title matches the expected title, and the window responds. A startup marker alone cannot establish visibility. To replace a failed launch, match its executable, script and PID, and confirm the password has yet to be submitted before stopping that process.
3. Accept the password in the two masked fields. Keep it in the local process for sealing the archive and opening the independently downloaded copy. Record only a confirmation timestamp. Leave the waiting console open until both operations finish, then remove the run-specific scheduled task.
