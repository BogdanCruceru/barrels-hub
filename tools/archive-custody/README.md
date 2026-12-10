# Windows archive custody

## UX v26 custody and qualified restore

The existing Windows CurrentUser custody tooling was reused for the four UX v26 recovery points. Development/Test preparation accepted a successful DPAPI reuse check after a full Windows boot, scoped to the Development/Test slot and the Windows operator profile used in that check. Commercial and Client Production each used their own configured slot for their independently verified recovery points. Recheck the intended slot from the active profile before a future protected operation.

Keep the ciphertext and independent download in the authorized custody for the exact instance. Verify filename, size, SHA-256, sealed headers and the inner manifest before restoring the independent copy. Use the isolated lab procedure to verify database and private object parity, effective RLS and candidate/fallback startup. [LEGACY v24 recovery procedure](../../docs/RECOVERY-LEGACY-V24.md) · [Recorded checkpoints](../../docs/BACKUP-RESTORE.md#ux-v26-legacy-v24-recovery-points)

Use these commands from a reviewed Git checkout under the authorized Windows operator's profile. [Canonical backup procedure](../../docs/BACKUP-RESTORE.md#windows-archive-password-custody)

| File | Purpose |
| --- | --- |
| `Invoke-ArchiveCustody.ps1` | Select the instance and credential generation. Configure, check or revoke the local entry, or seal, verify or open an authorized archive. |
| `ArchiveCustody.psm1` | Windows DPAPI CurrentUser vault, ACL validation, masked form and isolated archive execution. |
| `Invoke-V24CheckpointCustody.ps1` | Adapter for the verified Development/Test v24 checkpoint receipt protocol. |
| `test-container-labels.ps1` | Synthetic metadata checks for the three target bindings, container roles and published ports. |

## Requirements and initial setup

- Run PowerShell 7.4 or newer on Windows. Use an interactive desktop and `-STA` for `Configure` or `-Manual` so the WPF password form can open.
- Choose the exact authorized instance and a distinct passphrase for each instance and credential generation. Keep the matching passphrase in approved independent custody. Record the instance and credential ID alongside the archive record. The example ID below names a new entry.
- Use the existing signed-in Windows profile for automated reuse. DPAPI CurrentUser binds the entry to that profile and the selected instance and generation. The private vault is under the profile's LocalAppData. Access by other processes running as that same Windows user is inside the trust boundary.

```powershell
pwsh -NoProfile -STA -File .\tools\archive-custody\Invoke-ArchiveCustody.ps1 -Action Configure -Instance 'Development/Test' -CredentialId 'checkpoint-v24-01'
pwsh -NoProfile -File .\tools\archive-custody\Invoke-ArchiveCustody.ps1 -Action Check -Instance 'Development/Test' -CredentialId 'checkpoint-v24-01'
```

Check access from the actual executor before downtime. Credential availability conveys no authorization to run a backup, restore or migration.

## Archive execution

`Seal`, `Verify` and `Open` need the exact run ID, full container ID, immediate directory under `/ram` and archive basename ending in `.7z`. Use the approved dedicated source or restore container through the local Docker Desktop Linux engine. The reviewed tool requires a read-only root, network mode `none`, logging driver `none`, no published ports, no privileged mode, a memory limit with the same swap limit, and a private `/ram` tmpfs. The only other mounts it accepts are tmpfs or the approved read-only `/kit.tar` and `/stock-config.tar` bind mounts. Bind the container to its run and role with the exact labels checked by the module. Seal uses role `source`. Open uses role `restore`.

That prepared container must have `/bin/sh`, POSIX shell utilities and the Linux 7-Zip codec exposed at `/tools/rt-codec`. The verified Linux amd64 lab used the 7-Zip `7za` binary from its reviewed kit and a compatible loader and libraries. Its launcher was:

```sh
#!/bin/sh
exec /tools/rt-libs/ld-linux-x86-64.so.2 --library-path /tools/rt-libs /tools/usr/lib/7zip/7za "$@"
```

Provision the codec and its runtime using the approved offline recovery kit or image for the actual operation. Verify `/tools/rt-codec i` in the isolated container before the cutoff. The repository supplies the script source and the expected interface. Keep runtime kit archives, receipts and released data in protected custody outside Git. The archive process sends the passphrase by private input pipe, suppresses codec logs and seals 7-Zip headers. Use the same credential for verifying and opening the independently downloaded copy. Restore and verify PostgreSQL and Storage in their isolated targets under the applicable release plan.

### Development/Test v24 custody adapter

The adapter consumes the run directory of the existing Development/Test checkpoint procedure. This directory contains operation evidence, separate from the checkout. Its `run.json` supplies the `run` field starting `DEVTEST-V24-`. Keep the same run in every receipt and a UTC deadline in `operator-deadline.utc`. The adapter stops when the deadline or abort marker applies.

| Stage | Required upstream evidence | Success marker |
| --- | --- | --- |
| `Preflight` | Existing run and deadline | `custody.ready` |
| `Seal` | Current `captured-before.json`; `lab-source.json` with that run and full container `id`; custody preflight | `cipher-tested.ready` |
| `Open` | `download-imported.ready`; matching `bytes` and `sha256` in `independent-before.json` and `sealed-before.json`; `lab-restore.json` with that run and full container `id` | `download-opened.ready` |

The verified source layout was `/ram/checkpoint-03-before/sealed.7z` and the readback layout was `/ram/independent-03-before/from-drive.7z`. Follow the existing checkpoint procedure to create the receipts. They attest capture and independent transfer. An adapter marker alone establishes only the custody step. A separate verified restore is required for the release gate. [Protected checkpoint procedure](../../docs/DEVTEST-UX-V25-LEGACY-V24-PREPARATION.md)

## Fallback, rotation and a replacement computer

Use the authorized archive command with `-Manual` and `-STA` if the saved entry cannot be used. The masked form supplies the passphrase for that invocation. On another computer, retrieve the matching historical passphrase from independent custody and use the same manual procedure. Configure a new DPAPI entry under the new authorized Windows profile if automatic reuse is required. Rotate by selecting a new credential ID for future archives and retaining older passphrases while the matching archives are kept. Revoke a local entry only after checking independent recovery.

```powershell
pwsh -NoProfile -File .\tools\archive-custody\test-container-labels.ps1
```

Earlier evidence established DPAPI reuse across processes, encrypted headers, independent download with matching SHA-256, isolated restore and masked fallback. Successful UX v25 runs reused the Commercial and Client Production slots. The UX v25 Windows boot evidence did not establish a full host restart. See the later scoped Development/Test result above. [Historical evidence and limits](../../docs/BACKUP-RESTORE.md#verified-use-and-source-custody)
