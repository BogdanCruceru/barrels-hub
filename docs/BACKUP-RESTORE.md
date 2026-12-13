# Backup and restore · AI v3 · 13 December 2026

## Checkpointurile AI v3 · 13 decembrie 2026

Checkpointurile dinaintea extensiei registrului AI v3 acoperă schema privată și metadatele declarate. Ele completează checkpointurile anterioare LEGACY v24. Hotfixul API v3.1 a reutilizat aceste dovezi și imaginile compatibile, cu schema și istoricul păstrate.

| Instanță | Punct verificat și restaurare izolată | Custodie și limită |
| --- | --- | --- |
| Development/Test | 17:52:42 EET. Șapte seturi financiare și de metadate **7/7**, DDL, drepturi, zece politici și trei funcții. | Arhivă locală criptată de 24.192 de octeți. Descărcarea independentă externă rămâne neverificată. [Dovada](AI-ASSISTANT-V3-DEVTEST-RELEASE.md#protecția-datelor-checkpoint-și-extensia-financiară) |
| Commercial | 20:47:42 EET. Schema privată **8/8**, amprentele datelor, ACL și RLS. | Arhivă sigilată și citire independentă din custodia privată a instanței. [Dovada](COMMERCIAL-AI-V3-PWA-QUALIFICATION.md#execuție-commercial--13-decembrie-2026) |
| Client Production | 21:47:16 EET. Schema privată **8/8**, amprentele datelor, ACL și RLS. | Copia sigilată și citirea independentă au trecut SHA-256. Cheia Saved Conversations se păstrează separat. [Dovada](CLIENT-AI-V3-PWA-QUALIFICATION.md#execuție-client-production--13-decembrie-2026) |

Restaurările de mai sus au verificat numai aria exportată pe PostgreSQL 17.6 izolat. Limitele istorice de recuperare integrală, Storage și custodie rămân cele consemnate în checkpointurile aplicabile. [Revenirea API și Web](RELEASE-ROLLBACK.md#revenire-ai-v31-și-share-target)

# Backup and restore

## Checkpointurile AI v2.2 · 13 decembrie 2026

| Instanță | Cutoff și arhivă | Recuperare independentă |
| --- | --- | --- |
| Commercial | 12:46 EET, `Commercial-LEGACY-v24-pre-AI-v22-20261213T101457Z.7z` · 116.832 octeți · SHA-256 `eafb9e43f357fb70ff835cb1b5dc91e501498adf42ae5719afe022f20da02f8e` | 73/73 seturi de date și 4/4 obiecte private din copia descărcată din Drive. |
| Client Production | 13:20:31 EET, `Client-Production-LEGACY-v24-pre-AI-v22-20261213T111644Z.7z` · 24.273.857 octeți · SHA-256 `8c48bc940aa2cbb718cbbc69ffa30487e050e6db264d58fa3f3c50ab63f47aea` | 74/74 seturi de date și 49/49 obiecte private din copia descărcată din Drive. |

Ambele restaurări izolate au verificat filtrarea Storage, candidații și fallback-urile AI v1 pe schema extinsă. Cheia Client a fost recuperată separat din DPAPI. Dovada Commercial include copia cheii în checkpointul criptat anterior creării tabelei Saved Conversations. Copiile ulterioare păstrează custodia cheilor separat. Checkpointul AI consolidat Development/Test are readback local și restore izolat pentru 8/8 seturi amprentate. Copia externă independentă a acelui checkpoint rămâne neconfirmată.

După restore fizic, păstrează Saved Conversations blocat până la reconcilierea independentă a ștergerilor. Un rollback de cod păstrează extensiile și registrul financiar. [Commercial](AI-ASSISTANT-V22-COMMERCIAL-RELEASE.md#checkpoint-și-instalare) · [Client Production](AI-ASSISTANT-V22-CLIENT-PRODUCTION-RELEASE.md#checkpoint-protejat) · [Development/Test](AI-ASSISTANT-V2-DEVTEST-RELEASE.md#checkpoint-și-retenție)

## Prior cumulative backup evidence

# Backup and restore

## Commercial AI checkpoint — 12 December 2026

The coherent PostgreSQL and Storage snapshot was captured at **19:46:50 EET** on Commercial `ac182a3d`, LEGACY v24, ledger 1–24. A separate download from the private Drive folder matched **110,960 bytes** and SHA-256 `d223f96137be1852dedf9cfa3e15f14cd52c41c5cea7b4f94d0206e1fae97c17`. The isolated restore matched **68/68 datasets and 4/4 objects**. RLS and candidate and fallback startup verification passed. The previous API also passed startup verification after the private AI ledger was installed with generation OFF. The checkpoint stopped and resumed the same API deployment within 64.592 seconds. AI rollback retains the new ledger and its commitments. [Release and fallback identifiers](AI-ASSISTANT-COMMERCIAL-20261212.md)

## Client Production AI checkpoint · 12 December 2026

The protected cutoff was **15:09:40 EET**. The encrypted archive `Client-Production-LEGACY-v24-pre-AI-20261212-mxkfey17.7z` was independently downloaded and matched **23,870,241 bytes** and SHA-256 `a2603ec230cd81cad41522b75f38a03bc19ecf816b2537a32297e21b7735f253`. Its inner manifest SHA-256 is `6682c5295a94a777051c686cce7f839187b13ffce42bf0e026aedc30e62acbf2`.

The isolated restore matched **69/69 PostgreSQL datasets** and **45/45 private Storage objects**. Restricted RLS hid all private objects from the probe role. The API candidate and the previous exact fallback started in `verify`. The fallback also passed over the restored database after installing the private ledger with AI OFF. [Client AI release and rollback](AI-ASSISTANT-CLIENT-PRODUCTION-20261212.md) · [Qualified procedure](RECOVERY-LEGACY-V24.md)

## UX v26 LEGACY v24 recovery points

Four independently downloaded encrypted archives were verified and restored in isolated PostgreSQL and Storage. Each belongs to its own instance, cutoff and separate private custody location. The existing official backup locations remain applicable. The filenames below identify the encrypted archives in the authorized custody. Private folder identifiers, password material, database row data and object contents stay with the operator evidence.

| Operation | Cutoff on 10 December 2026, EET | PostgreSQL datasets | Storage objects | Dump bytes | Storage bytes |
| --- | --- | ---: | ---: | ---: | ---: |
| Development/Test pre-release | 13:32:09.615 | 68/68 | 43/43 | 972.779 | 7.896.663 |
| Commercial pre-release | 15:23:28.511 | 68/68 | 4/4 | 542.926 | 5.161 |
| Commercial pre-cleanup | 16:27:22.454 | 68/68 | 6/6 | 555.567 | 6.402 |
| Client Production pre-release | 18:34:11.159 | 69/69 | 45/45 | 897.223 | 23.436.987 |

| Encrypted archive | Archive bytes | Archive SHA-256 | Inner manifest SHA-256 |
| --- | ---: | --- | --- |
| `Development-Test-LEGACY-v24-pre-UX-v26-20261210T111428Z.7z` | 7.913.185 | `7c7a3fe0b9151d0ce1e7babfa6ea37d07dac449088d6166a74e9ac3d3d6bb213` | `a537a447e4fccf1cfd2fb1481b0b0b16a936c3f0018063aca9cdfaab2adbccff` |
| `Commercial-LEGACY-v24-pre-UX-v26-20261210T131638Z.7z` | 106.208 | `76b40d67dc9e5de98d2451080a9fb9ebf8094ee46e58012dfcf387012fa537b2` | `10b361d182e12a14970609e89efa604762c01a647aa4b6fcc19861ffd7e8d15c` |
| `Commercial-LEGACY-v24-pre-cleanup-UX-v26-20261210T142335Z.7z` | 120.384 | `c71f7c0e4051800fe1fca8ad6f214469f4970c3539cf04e9937fd1eb998bfd91` | `98b0ff2a1e543bd18bdc4be759dcb0dc2f643a69d0e450d92a7ddbf720b8f2d9` |
| `Client-Production-LEGACY-v24-pre-UX26-20261210T163000Z.7z` | 23.862.945 | `91530850819d09a4d3f9fc3ec956b3528cbb7f5889819dab3da36aa53345b3c4` | `61296aa27ea436274af2ef39f2750bf0eb7b1c5c9bd3e6f7ce44ab8177cc3ff7` |

At each cutoff, the verified manifest and restore covered database rows, roles, ownership, access control, sequences, foreign keys, audit and private object bytes and headers. Restricted RLS with `row_security=on` and both candidate and fallback startup in `verify` passed. The source and restored datasets matched after startup. Commercial pre-cleanup remains a separate recovery point from Commercial pre-release.

The Development/Test preparation recorded **DPAPI reuse after full Windows boot PASS** for the demonstrated Development/Test slot under its Windows CurrentUser profile. The Commercial and Client recovery points demonstrate reuse of their own slots across seal and open operations. Reconfirm DPAPI access from the intended profile and the independent archive custody before a new protected operation. The earlier v25 boot limitation below describes that dated evidence.

These archives stop at their recorded cutoffs. A future operation must revalidate data coverage, writer exclusion, archive currency, independent access and restore scope. [Method qualified in UX v26](RECOVERY-LEGACY-V24.md) · [Close-out](UX-V26-MANAGER-AUTHORITY-CLOSEOUT-20261210.md)

## UX v25 pre-v24 recovery points

The encrypted 7-Zip archive from each instance was downloaded independently from its official private Google Drive folder. The copy matched the local archive by byte length and SHA-256, then supplied the isolated PostgreSQL and private Storage restore used to authorize COMMIT v24.

| Instance and protected cutoff (Bucharest) | Encrypted archive | Bytes | SHA-256 | Verified restore |
| --- | --- | ---: | --- | --- |
| Development/Test · 8 December 2026, 18:19:04.773 | `Development-Test-LEGACY-v23-pre-v24-20261208T155656Z.7z` | 7,898,273 | `5ad3f50ebefd1d2e3e355ea3538814a32e42558cfa55148c047d38eebb4cd89c` | 68/68 sets, 35/35 private objects |
| Commercial · 8 December 2026, 19:12:16 | `Commercial-LEGACY-v23-pre-v24-20261208T170000Z.7z` | 104,704 | `1c877fb351bbf79b32d0fece9f9630c173ed031bb9439ed3298179ede6f91a9d` | 68/68 sets, 4/4 private objects |
| Client Production · 8 December 2026, 19:51:49 | `Client-Production-LEGACY-v23-pre-v24-20261208T173800Z.7z` | 22,293,297 | `abe42c18dfc4364fea6764cfddb3104102ee1533bdf90ccecb491e3cac3190a9` | 69/69 sets, 42/42 private objects |

Use the [official destination for the exact instance](#official-backup-locations). Preserve the encrypted local copy, independent download and protected evidence. These archives represent the pre-v24 cutoff at each target. Live changes after that point require a fresh authorized checkpoint. Preserve absent optional historical headers during recovery as verified for three Development/Test Informări PDFs. Keep this compatibility bounded to the verified inventory and preserve the Content-Type, private cache policy and object hashes. [Detailed outcomes and rollback](UX-V25-CLOSEOUT-20261208.md#migration-recovery-and-availability)

## Windows archive password custody

Use [Invoke-ArchiveCustody.ps1](../tools/archive-custody/Invoke-ArchiveCustody.ps1) from the reviewed checkout under the signed-in Windows operator's profile. Use PowerShell 7.4 or newer on Windows and an interactive `-STA` session for configuration or manual fallback. The first setup opens a masked form, writes a DPAPI `CurrentUser` record under `%LOCALAPPDATA%\BarrelHub\ArchiveCustody` and closes. Each later operation starts its own PowerShell process. The vault and record ACLs require the current user as owner with access limited to that identity. Processes running as that user remain inside the trust boundary.

### Configure once per instance and generation

1. Select the authorized instance and the release or archive credential ID. Use a distinct passphrase for each of `Development/Test`, `Commercial` and `Client Production`. Retain the matching passphrase in the custodian's approved, independent recovery location before relying on the local copy. Keep only the instance and credential ID alongside the archive record.
2. Run the command from the reviewed checkout. Type the passphrase into the two masked fields and wait for `PASS`.

```powershell
pwsh -NoProfile -STA -File .\tools\archive-custody\Invoke-ArchiveCustody.ps1 -Action Configure -Instance 'Development/Test' -CredentialId 'checkpoint-v24-01'
```

3. From the actual executor profile, run `Check` before downtime. It verifies the local credential is readable. Verify the archive and restore with the recovery procedure for the exact target.

```powershell
pwsh -NoProfile -STA -File .\tools\archive-custody\Invoke-ArchiveCustody.ps1 -Action Check -Instance 'Development/Test' -CredentialId 'checkpoint-v24-01'
```

### Seal, verify and open

Use `Seal`, `Verify` and `Open` with the same instance and credential ID, the verified isolated container and run IDs, and the archive basename within its approved `/ram` work directory. For the authorized Development/Test v24 checkpoint, use [Invoke-V24CheckpointCustody.ps1](../tools/archive-custody/Invoke-V24CheckpointCustody.ps1) for `Preflight`, `Seal` and `Open`. The prepared isolated Docker Desktop Linux container supplies `/tools/rt-codec` and its 7-Zip runtime. Check that the codec and the authorized run are ready before downtime. At each stage, supply the matching capture, transfer or restore-laboratory receipt. The actual capture and independent restore remain separate required operations. [Runtime and receipt contract](../tools/archive-custody/README.md#developmenttest-v24-custody-adapter)

`Seal` creates a 7-Zip archive with encrypted headers and verifies it before reporting success. The passphrase goes to the existing 7-Zip tool over a private standard-input pipe in the network-disabled local container. The Windows process clears its temporary password buffers and closes the pipe. Keep the archive and independent copy encrypted outside the private restore container. Follow the [official Drive procedure](#official-backup-locations) for the fresh checkpoint, verify the length and SHA-256, restore into isolated targets and check the manifest and data before proceeding.

### Manual fallback and recovery on another machine

If the saved entry is unavailable, run the authorized archive command with `-Manual` from the custodian's interactive Windows session. Enter the passphrase in the masked form for that operation. `-Manual` keeps the supplied password in that invocation and closes the form before using it. For loss of the workstation or Windows profile, recover the matching passphrase independently and use the same manual path on the replacement machine. To resume automatic reuse there, configure a new local copy from that recovery custody.

For rotation, configure a new credential ID and select it for future archives. Keep the old credential in independent custody for as long as its archives are retained. The archive stays in its original 7-Zip format. Select the matching historical credential ID or `-Manual` to open an older archive. Use the explicit `Revoke` action when the operator's local copy needs to be removed, after checking the independent recovery path.

### Local verification on 8 December 2026

The laboratory reused a previously saved synthetic credential in separate PowerShell processes. It sealed a 1,215-byte archive with encrypted headers, compared the independent loopback HTTP download by length and SHA-256, verified it with 7-Zip, and recovered one PostgreSQL 17.6 row and one synthetic object. The masked fallback opened the copy with the selected DPAPI entry absent. Cross-instance access and overwrite attempts were rejected. The test slots and isolated containers were removed. Official Drive verification, actual passphrase setup and any hosted checkpoint or migration require their own authorized execution.

### Verified use and source custody

Development/Test, Commercial and Client Production used separate DPAPI slots for their successful v24 releases. The real Commercial and Client checkpoints were sealed and opened in separate processes without re-entering the passphrase. Distinct slots isolate selection and DPAPI entropy. Future generations use distinct passphrases under the permanent rule. Preserve the matching historical passphrase in independent custody. The lab confirmed reuse in new processes after resumption. Windows boot metadata did not establish a complete host restart. The masked manual fallback was exercised in the lab.

The published tooling is available at [technical revision 7f35140](https://github.com/BogdanCruceru/barrels-hub/commit/7f351400acb024c0ebb6ae334b3d070012827fc7). The [archive custody module and adapter](../tools/archive-custody/README.md) and the [historical PDF reader and isolated Vault ACL helper](../tools/recovery-v23/README.md) include their Git dependencies. To reproduce the tested source, check out `7f351400acb024c0ebb6ae334b3d070012827fc7` or select a reviewed descendant. The operator supplies the approved isolated runtime and private configuration for the authorized operation.

The historical source commits are `192e985a5ffa38dff9b02f2983927a718b6803ca` for DPAPI and `55b94fd977aabc8870fd1b237e5dbd95eca98753` for the reader corrections. The GitHub publication verified a clean export of the staged tools with synthetic credentials and fixtures. It preserved the observed UX v25 evidence and its limits. The v23 reader does not establish end-to-end recovery of current v24 datasets.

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

Historical procedure from 30 November 2026. Use the current DPAPI flow and its masked manual fallback above for new checkpoints.

The Development/Test operator verified this method on 30 November 2026. A hidden PowerShell launch in the same Windows session as Explorer created the form but left its main window handle at zero. The operator could reach the replacement form via Alt+Tab.

1. Select the signed-in Explorer user's session. Register a temporary Task Scheduler task for that user with the Interactive logon type and Limited run level. Start the existing PowerShell executable with `-NoProfile -STA -WindowStyle Normal -File "<local form script>"`. Leave Windows execution policy in place.
2. Show the form in the taskbar. Confirm that its PID belongs to the Explorer session, its main window handle is nonzero and matches the form handle, its title matches the expected title, and the window responds. A startup marker alone cannot establish visibility. To replace a failed launch, match its executable, script and PID, and confirm the password has yet to be submitted before stopping that process.
3. Accept the password in the two masked fields. Keep it in the local process for sealing the archive and opening the independently downloaded copy. Record only a confirmation timestamp. Leave the waiting console open until both operations finish, then remove the run-specific scheduled task.
