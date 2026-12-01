# Report & Track Commercial · Release B v23

Commercial physical acceptance closed at **36/36 PASS**. Its verified pre-v23 checkpoint restored 64 PostgreSQL datasets and four private objects. The [cross-instance record](PROJECT-CURRENT-STATE.md#release-b-v23-across-all-three-instances) combines the three separate acceptance and recovery results.

## Preflight on 1 December 2026

Commercial's Release A baseline was LEGACY v22 with consecutive ledger entries 1–22. Direct API liveness and readiness, proxied readiness and the branded Web page returned HTTP 200.

| Service | Active source | Railway deployment |
| --- | --- | --- |
| API | `e0043f14c74fee52c0c69ddc0ec856c1b4447601` | `f4c41e32-d8b8-4627-9351-c9d0b3f2e411` |
| Web | `c378f1c325088aebbd4d8bf90d7ba2c95c9ad579` | `9b5d6da3-b79b-45bb-9595-6d8152bce55e` |

The active API snapshot used 60-second drain and zero overlap. Its start command set `ATTACHMENTS_ENABLED=true` and enabled Task conversations and their photos. These effective values took precedence over the stored service defaults. The snapshot and direct operator connection verified LEGACY v22 and TLS `verify-full`. Push and delivery were enabled. The SQL catalog and independent S3 listing agreed on one private bucket, four objects and 5,161 bytes. The sample found zero multipart uploads or in-progress Push deliveries. The Product Owner confirmed that Commercial had no active users or customers. [Maintenance policy](INSTANCE-REGISTRY.md#commercial-maintenance-policy-on-1-december-2026)

The Supabase Free plan usage display showed 0.012 of 5 GB uncached egress, 0.004 of 5 GB cached egress and 0.001 of 1 GB Storage for the cycle 10 November–10 December 2026. The private Google Drive folder identity matched the mounted Commercial directory. The older archive visible there establishes access to the folder. Release recovery requires the fresh exact ciphertext and isolated restore.

The 29 November decision on the historical operator record remains applicable. The current operator proved approved target identity and database authority through a read-only connection. Writer exclusion remains a separate release gate. [Operator decision](RELEASE-ROLLBACK.md#commercial-operator-record-of-31-october-2026)

## Candidate and rollback

The Commercial source `785d3c958e4508307bda2c51384b5c5c7fee1361` starts from the active Commercial Web baseline. The new communications modules, the v23 migration and the API Dockerfile match Development/Test's accepted source files. The promotion retains the Report & Track header asset, TLS configuration, verify-only Commercial startup, Push scan ordering and existing Task Push allowlist. The API candidate requires LEGACY v23 and explicitly uses the Linux Dockerfile with qpdf. Update Manager's approved compatibility evidence does not cover this combined API, Web, Storage and schema change.

The Product Owner authorized publishing the exact candidate to `codex/commercial-release-b-v23-20261201`. GitHub readback matched the complete SHA. The Commercial Railway environment had zero deployment triggers.

Local checks passed for the API and Report & Track Web builds and typechecks, 110 focused Web tests, 59 API tests on isolated PostgreSQL 17.6 and 20 PDF cases on Linux with qpdf 12.3.2. A separate 30-test API run covered the final target binding and startup guard. Earlier runs exposed a Node 26 Web Storage test-environment mismatch and a PostgreSQL fixture version requirement. The successful runs used the accepted fixture and compatible test environment.

Before the migration commits, recovery can return to the verified v22 images after a fresh schema readback. After COMMIT, keep API B on v23. `COMMUNICATIONS_READ_ONLY=true` stops communication writes and communication Push dispatch while retaining access to previously published messages and files for participants. Web A can serve the operational paths with API B. A hosted restore requires separate exact-target authorization. [Commercial rollback](RELEASE-ROLLBACK.md#commercial-after-the-v23-commit)

## Protected checkpoint and migration

The API withdrawal began at 01:09:17 Bucharest time. The outgoing replica reported COMPLETE at 01:09:23 with zero pending and unresolved work, then reached the terminal Railway state. The signed PUT interval ended at 01:19:34. The checkpoint used the protected snapshot taken at 01:21:03.136 under 60 relation locks. The capture ran one PostgreSQL export and downloaded all four private objects, totaling 5,161 bytes.

| Recovery evidence | Value |
| --- | --- |
| Encrypted file | `Commercial-LEGACY-v22-pre-v23-20261130T224051Z.7z` |
| Local protected directory | `C:\Backups\BarrelHub\Report-Track-Commercial\pre-v23-20261130T224051Z` |
| Independent ciphertext | Same file under `independent-download` after download from the official Commercial Google Drive folder |
| Ciphertext size | 100,752 bytes |
| SHA-256 | `8e6446397c45fcbca6d8a7fa01ba7c1187ec43a1a01f1c2ac934206c7ee4ce0a` |
| Isolated restore confirmed | 01:25:58.477 Bucharest |
| Complete parity | 64 datasets, 24 application tables, 4 sequences, 30 roles, 24 memberships, 5 extension owners, 80 foreign keys, 12 structure categories and 4 private objects |

The first protected capture stopped before export on the v23 checkpoint helper's ledger guard. A fresh connection confirmed v22 and the first transaction closed before capture was retried with the verified v22 helper. Windows unexpectedly ended the first custody task before encryption. The Product Owner re-entered the password locally in the replacement masked form. After the independent archive had opened and the restore passed, the temporary task was removed. The isolated object restore resumed after creating the missing private lab bucket. The restored PostgreSQL database was compared read-only, with one PostgreSQL restore.

After recovery PASS, the guarded transaction applied the additive v23 migration. It submitted COMMIT at 01:26:07.620 and entered independent verification by 01:26:10.961. The fresh connection confirmed LEGACY v23, ledger 1–23 with one v23 row, intact v23 structural and access controls, unchanged fingerprints for all 64 historical datasets and preserved sequences. The four new application tables are `communications`, `communication_participants`, `communication_messages` and `communication_media`. The pre-v23 checkpoint recovers the protected cutoff.

## Installed and technically verified

| Service | Deployment | Image digest |
| --- | --- | --- |
| API | `a15679d2-c4a3-4fca-baf6-cd055125ca48` | `sha256:65092963b7ae79533dd4532eca52e37b4943dede6a85f1bd45832129662d7c9e` |
| Web | `6797c470-32a8-4dc7-8b9e-86cb49e78a7b` | `sha256:756c6f86a96ea9b8b747b2aa5883d17c54506245d5f0d1ea554597c31014e3a7a9602cd1` |

Both deployments reported SUCCESS on `785d3c958e4508307bda2c51384b5c5c7fee1361`. The API confirmed liveness and readiness, including `communications-v23` and writes enabled, at 01:28:36.472. The Release A Web still served at that point and returned HTTP 200 on proxied readiness. This established the observed compatible Web rollback path. The Web B release confirmed Report & Track branding, HTTP 200 for its JS and CSS and matching shell/worker build `e3d99894-ec79-4636-b635-e97a81d1e803` at 01:29:30.015.

The API build installed qpdf 12.3.2-r0. The installed API verified LEGACY v23 without a startup migration. Direct readback confirmed TLS `verify-full`, 23 ledger entries, RLS on the four new tables, one private bucket and its four existing objects. A Push claim scan advanced from two to three observed calls over 34 seconds, with an empty delivery queue. Six anonymous calls returned 401. The sampled deploy logs reported zero runtime errors. Participant access, signed-file response cache controls, PDF validation and draft safety passed the focused local checks. The hosted probe used public health paths and anonymous rejections. The device checklist covered authenticated flows, physical camera and gallery, PDF opening and Push delivery.

The first failed API readiness sample was 01:09:18.529 and the first recovered sample on both paths was 01:28:23.640. Observed operational downtime was **19 min 05 s**, sampled every eight seconds. The Web root returned HTTP 200 on all 156 samples. Online preparation took approximately 50 min against 30–40 min estimated, including the wait for GitHub publication authorization. Protected shutdown and recovery took approximately 17 min against 20–25 min estimated. Migration and the two deployments took approximately 4 min against 10–15 min estimated. The first capture helper, custody process and lab bucket explain the recoverable interruptions in the protected stage.

Supabase showed **0.369 of 5 GB uncached egress** after the release, compared with **0.012 of 5 GB** before it, for the same billing cycle. The dashboard reports up to an hour of lag. Release-specific billed egress and attribution to Storage or Shared Pooler remain unverified. No quota was exceeded. The two encrypted copies were retained and the isolated recovery resources were removed after verification.

## Physical acceptance after technical verification

On 1 December 2026 the Product Owner confirmed acceptance of the installed Commercial API and Web at `785d3c958e4508307bda2c51384b5c5c7fee1361`, with LEGACY v23 and ledger 1–23.

| Scope | Android | iPhone |
| --- | --- | --- |
| Release A | 5/5 PASS | 5/5 PASS |
| Release B — Informări | 8/8 PASS | 8/8 PASS |
| Compact Chat & PWA | 5/5 PASS | 5/5 PASS |
| **Commercial total** | **18/18 PASS** | **18/18 PASS** |

**COMMERCIAL RELEASE B v23 — ACCEPTED & CLOSED.** Commercial passed **36/36**. Development/Test passed **60/60** in its own acceptance. [Development/Test record](PROJECT-CURRENT-STATE.md#release-b-in-developmenttest) · [Mandatory checks for the next Client Production release](RELEASE-ROLLBACK.md#mandatory-checks-for-the-next-client-production-release)

### Device checklist

Use the installed Report & Track PWA on Android and iPhone. Confirm the baseline and brand before recording results.

1. Reopen or install the PWA. Verify Report & Track branding, session continuity, safe update and the available navigation destinations.
2. At a narrow width, use the Release A deadline picker in Create and Inbox. Check all seven days, time selection, OK and Cancel. Open the platform-specific installation instructions.
3. Open Sugestii și informări. Check that the existing Sugestie flow is reachable. Open an Informări conversation and confirm its subject and recipient display.
4. Verify the compact headers and expanded message area. Rotate with the keyboard open, check the composer, close the keyboard and confirm navigation returns. Check long subject presentation and draft protection.
5. In an authorized test conversation, verify camera and gallery, PDF selection and an external PDF open. Confirm only participants can view the files, and check a representative existing operational photo flow.
6. Confirm eligible foreground sound and visual notice, locked-screen Push to the exact conversation and preservation of an unsent reply when opening a different notification.
7. Check separate unread counts, bulk read, creator-visible read status, mute and archive. Verify a representative operational Task notification.

Record Android and iPhone outcomes only after Product Owner confirmation. Validate any synthetic hosted write scope before creating a conversation or an operational test record.
