# COMMON-RELEASE-RECOVERY · Web Push · 17 December 2026

After reconciliation and target-specific authorization select that instance's previous Web first, then its API only if required. Keep profiles and VAPID settings unchanged. The previous API refreshed all 20 existing subscriptions on a synthetic PGlite database but blocked a new one. It lacks current concurrency, expiry and replay protections. Never prune to ten or restore the database to roll back code.

Commercial Web `b170f8b2-5682-41c8-a189-744cd04d135a` (`10a0700247cdd8dd4a3bc68cbcbea07a20a47d67`), API `f0b1779e-9e71-485b-85c1-705f0ee81059` (`15b7d8248f90f263287b12a4d5f9136f2ada17d6`).

Barrels Web `ec0525e2-7930-4820-9732-b45929017def` (`b7c985693b5d104fe18ed4701637bf0cb5d6e559`), API `afeea7e5-e91c-4b98-9659-249a61845907` (`445e9276343d9b71a57b539c1259b5bd4742fd16`).

Keep `VITE_BRAND_PROFILE=barrel-hub-dev` and the existing VAPID settings. For authorized DEV recovery reconcile first, then select the exact Web artifact `6b593c70-129e-43ea-9fd4-ce18b948ab98` at `d405938c1dd534a96cf27a1ed7f637c1988928ba` and, if needed, API `b4d993e0-f98c-422d-9f55-58ca8c5fa914` at `2e0a47da8849cd07a2f1415a9368b4d47400aebf`. The previous API applies the old cap of ten to new admissions. Code rollback neither removes newer records nor reactivates invalidated ones. No schema change or routine database restore.

---

# Release and recovery · 17 December 2026

Product Owner accepted both Web releases, 45/45 applicable physical checks. No API, schema, data or Client release. Compare each actual deployment SHA with its artifact. Historical AI commits appear in both cumulative diffs. The release-specific patches start at the preserved API commits.

- Commercial A. Keep `commercial/v20-tls-release-20261105`, source pin `e24a1e8c81245eeaf079917c59baa5cb4422b29b` and `report-track`. Prior Web `09784bc4a9beb73e12a7e8ac5c094b9e483bb748`, deployment `60b3b484-ef9c-40fc-9285-0d238cd76510`.
- Development/Test B. Restore the earlier Web configuration with `codex/task-ux-chat` and source pin `18c7989aa0ea7b401a2a796eae994f62f35327e5`. Restore the **absence** of `VITE_BRAND_PROFILE` without intermediate deployment and verify it. Prior Web `c9927d79e4215616d2983e845c68196ecde9c445`, deployment `30e89bef-ebac-4529-b417-913c189af754`.

Reconcile state before any separately authorized rollback. Select the exact prior artifact once. Verify SHA, manifest, session, worker, readiness and all unaffected services. No rollback or database restore was run. An independent external Development/Test backup copy remains unverified. [Recovery procedures](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/RELEASE-ROLLBACK.md) · [Open evidence and test maintenance](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/TECHNICAL-DEBT-20261217.md)

[17 December release record and six deployment references](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/RELEASE-CLOSEOUT-20261217.md)

---

# Common release and recovery · AI v3.1 and Share Target · 13 December 2026

The qualified shared hotfix was deployed API-only in each instance with a compatible prior image. App schema and the existing financial journal are preserved. Web images have independent fallback. Before the v3 journal extension, isolated restores verified 7/7 scoped datasets in Development/Test and 8/8 in both Commercial and Client Production. The Development/Test independent external copy remains unverified. [Rollback procedure](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/RELEASE-ROLLBACK.md#revenire-ai-v31-și-share-target) · [Restore evidence](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/BACKUP-RESTORE.md#checkpointurile-ai-v3--13-decembrie-2026)

## Prior common release and recovery

# Common release and recovery · Rule 15 · 13 December 2026

Technical qualification and installation remain governed by exact-target authorization and the applicable technical gates. Maintain legal and administrative records as a separate workstream. When a legal prerequisite is indispensable for a specific processing operation, identify the obligation, hold that operation, and verify its disabled state after any safe authorized installation. Preserve backups, rollback, access controls, instance isolation, approved budgets and Rule 14. Use already granted approvals for their exact scope. [Canonical release procedure](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/RELEASE-ROLLBACK.md#instalare-tehnică-și-activarea-prelucrării) · [Rule 15](https://github.com/BogdanCruceru/barrels-hub/blob/main/AGENTS.md#simplicity-first--proportionate-risk)

## Prior cumulative release and recovery record

# Common release and recovery · AI v2.2 · 13 December 2026

Independent encrypted Drive readback and isolated restore matched 73/73 datasets and 4/4 private objects for Commercial and 74/74 and 49/49 for Client Production. Client key recovery used a separate DPAPI custody record. Fallbacks afbeb9be and a4e7e53c were verified on the extended schema. The consolidated Development/Test AI checkpoint retains its local recovery proof and external-copy limit.

A code rollback retains data, extensions and finance. Keep Saved Conversations off after restore until deletions have been independently reconciled. Preserve exact-target authority and Rule 14. [Backup evidence](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/BACKUP-RESTORE.md#checkpointurile-ai-v22--13-decembrie-2026) · [Rollback](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/RELEASE-ROLLBACK.md#ai-v22--revenire-de-cod)

## Prior cumulative release and recovery record

# Common release and recovery — UX v26 · 10 December 2026

LEGACY v24, ledger 1–24, stayed unchanged. Prepare online and confirm the exact target. Publish controlled sources, capture one coherent instance checkpoint, verify encrypted independent download and restore in isolation, confirm compatible fallback, then promote API, pass its gate and promote Web. Verify the served build and collect physical acceptance. Development/Test and eligible Commercial do not require a formal maintenance window. Client Production uses risk-proportionate protection and rule 14.

Independent restores passed at 68/68 datasets and 43/43 objects for Development/Test, 68/68 and 4/4 for Commercial pre-release, 68/68 and 6/6 for Commercial pre-cleanup, and 69/69 and 45/45 for Client Production. The Development/Test DPAPI after-full-boot proof applies to the demonstrated slot and Windows profile. A compatible API fallback preserves RESOLVE and routed data. An application rollback leaves database history and saved revocations intact. [Recovery procedure](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/RECOVERY-LEGACY-V24.md) · [Checkpoint inventory and hash evidence](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/BACKUP-RESTORE.md#ux-v26-legacy-v24-recovery-points) · [Release and rollback](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/RELEASE-ROLLBACK.md)

## Prior cumulative source

# Release and recovery · UX v25.1 Informări · 8 December 2026

This hotfix changes Web only. A compatible Web rollback retains the API and LEGACY v24, ledger 1–24. Verify current Railway availability and exact instance before an authorized rollback.

| Instance | Previous Web deployment | Effect |
| --- | --- | --- |
| Development/Test | `d1cf7160-9da2-45d9-b239-66234f9d51ae` | Keeps the 404/409 fixes and restores two-step confirmation for all active users |
| Commercial | `34b9781b-2ccc-4dce-9b67-ac2971500f6b` | UX v25 Web, Informări 404/409 can recur |
| Client Production | `492b5d8d-81b0-4bf6-a264-c042997ab718` | UX v25 Web, Informări 404/409 can recur |

The post-COMMIT API fallback for the UX v25 migration retains its existing scope. [Canonical rollback and image digests](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/RELEASE-ROLLBACK.md#ux-v251-informări-web-rollback) · [Hotfix release and acceptance](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/UX-V25.1-INFORMARI-RELEASES-20261208.md)

## Prior release and recovery records

# Published recovery components · 8 December 2026

Use the exact reviewed GitHub tools for DPAPI and historical v23 recovery. Check access from the authorized Windows executor before downtime. The Development/Test v24 adapter consumes the authorized checkpoint's protected receipts. Preserve the proven bounds for optional historical PDF metadata and use Vault ACL reconciliation only on the prepared isolated database. Keep independent download, SHA-256 and readback verification as required by the release. Post-COMMIT recovery keeps v24 and its compatible image pair. [Archive custody](https://github.com/BogdanCruceru/barrels-hub/tree/7f351400acb024c0ebb6ae334b3d070012827fc7/tools/archive-custody) · [Reader and ACL helper](https://github.com/BogdanCruceru/barrels-hub/tree/7f351400acb024c0ebb6ae334b3d070012827fc7/tools/recovery-v23) · [Release procedure](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/RELEASE-ROLLBACK.md)

## Earlier release and recovery records

# Common release and recovery · UX v25 · 8 December 2026

After COMMIT v24, keep v24 and all data. Reconcile uncertain state before retry. Use the exact v24 API image with `main-conversation-photo-rollback.js` and the target's compatible Web. It preserves authorized published media reads and suspends Task conversation attachment writes, processing and cleanup. Commercial keeps `verify-legacy-v24` and `verify-full` TLS. The old v23 API is ineligible. A live restore requires separate exact-target authorization. [Exact image pairs](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/RELEASE-ROLLBACK.md#ux-v25-rollback-on-legacy-v24)

The pre-v24 cutoffs restored 68/68 datasets and 35/35 objects in Development/Test, 68/68 and 4/4 in Commercial, and 69/69 and 42/42 in Client Production. Each exact encrypted archive was downloaded independently from Drive, matched SHA-256 and was restored before COMMIT. API downtime was 16 min 43 s, 6 min 45 s and 6 min 40 s respectively. The 57 Client proxy errors occurred during the intervention. DPAPI CurrentUser worked from separate processes and at the Commercial and Client checkpoints without re-entry. Keep offline independent password custody and the masked fallback. [Archive hashes and coverage](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/BACKUP-RESTORE.md#ux-v25-pre-v24-recovery-points) · [Custody procedure](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/BACKUP-RESTORE.md#windows-archive-password-custody)

## Environment-specific proportionate risk — 8 December 2026

- **Development/Test** uses the simplest sufficient checkpoint for the synthetic inventory, reuses matching tests and rehearsals and permits authorized technical downtime without a formal window. Verify each fresh cutoff where recovery policy requires it.
- **Commercial** applies proportionate procedures for the real inventory while the Product Owner confirms no clients or real operational data. Reuse compatible Development/Test evidence and reevaluate when use changes.
- **Client Production** keeps rule 14, read-only operational checks and the mandatory target-specific backup, migration, recovery and rollback checks.

Before an additional backup, restore, audit or test, identify the concrete risk and release decision it can change, check the existing evidence and any changed conditions, and use the simplest sufficient method. Security, authorization, isolation, data integrity, schema compatibility and necessary migration protections apply across instances. A recovery exception or loss of data requires an explicit decision for the exact target and risk. The Development/Test purpose alone grants no permission to lose data. See COMMON-AGENTS for the complete 8 December policy.

## Prior release and recovery evidence

# UX v24 · Web release and recovery · 6 December 2026

All three releases were Web-only. Keep each active API and its LEGACY v23 data in place. The three prior Web deployments remain eligible for rollback per Railway readback.

| Instance | Prior Web SHA | Railway deployment | Configuration snapshot | Full Web image |
| --- | --- | --- | --- | --- |
| Development/Test | `9b098cd1505ce782fd87983fb43ba4a512849f98` | `7ccbba99-85d1-48b0-8d6a-baa898b40c3a` | `b808c5e0-b0c0-4404-8748-5f2fdc199a9b` | `sha256:03de7ff2c6b87dac7945e24f508aa896027b0d57ef61899738e6f1a18cfc7ca7` |
| Commercial | `785d3c958e4508307bda2c51384b5c5c7fee1361` | `6797c470-32a8-4dc7-8b9e-86cb49e78a7b` | `39a8eb60-95d4-49d4-a29d-b14419ea7df1` | `sha256:756c6f86a96ea9b8b747b2aa5883d17c54506245d5f0d1c6df6154b7e0a47e21` |
| Client Production | `13c524828814c96efcdf08d3a1524c6ccb2b9e6b` | `e210f16f-1382-49b2-8c06-2a5d342fdf12` | `3deb840f-5823-4215-927a-75f875857d4d` | `sha256:58846854157a63029d44056c9feb2b385ac9e6d944d957027c45d52b047aad3d` |

For an authorized rollback, select the exact prior complete Web image in Railway and preserve the existing configuration, active API and LEGACY v23 data. Check branding and API routing, HTML, manifest, marker, service worker, bundle, CSS and direct and proxied readiness. Verify an existing session within the applicable rules. Reconcile an uncertain result by service, deployment ID and SHA before retrying or rolling back.

Normal PWA updates and rollback are separate observations. The automatic rollback handoff in an already-open Client PWA tab remains **NOT OBSERVED**. Client checks remain read-only under rule 14. The Release B pre-v23 recovery points remain historical at their verified cutoffs. [Canonical rollback procedure](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/RELEASE-ROLLBACK.md#ux-v24-web-rollback) · [Recovery points](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/BACKUP-RESTORE.md#release-b-v23-recovery-points)

The installed Update Manager build is `9b3086093ba55ac9ec7cccfd3d9a3f5bbe324c73` as recorded in the 4 December handover. The passive Web catalog covers eligible offers for the three instances. UX v24 contains TypeScript changes and used controlled Railway Web releases. Dynamic API + Web installation, Recovery Engine execution and automatic migrations are inactive. Release & Recovery Optimization remains suspended. `UPDATE-MANAGER-RECOVERY-HANDOVER-20261204.md` is retained in the local documentation commit `49b1f0aa6dbf490efad1b895a367136f919450c1`.

## Earlier Project Source preserved in full

# Release B v23 · Release and recovery · 1 December 2026

Each protected LEGACY v22 checkpoint was encrypted, downloaded independently from its official Drive folder, and restored into isolated PostgreSQL and private Storage. Restored counts were 64 datasets and 28 objects for Development/Test, 64 and 4 for Commercial, and 65 and 35 for Client Production. Client synthetic preflight separately checked 32 datasets and two objects. The actual Client archive covers the 12:53:44 Bucharest cutoff. [Verified recovery points](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/BACKUP-RESTORE.md#release-b-v23-recovery-points)

Before stopping an authorized API, verify the existing capture helper against the source schema, Windows custody, lab database and private bucket, Drive access and the effective deployment configuration. Apply drain, writer exclusion and signed PUT expiry where relevant. Reconcile unclear Railway responses without duplicate dispatch. Track online work and downtime separately. Reassess elapsed estimates without weakening guard or recovery deadlines. Diagnose PWA probes before retrying.

After COMMIT, keep the compatible v23 API and data. For eligible regressions, use the verified Web predecessor or the v23 API with `COMMUNICATIONS_READ_ONLY=true`. A hosted data restore requires separate exact-target authorization. [Maintenance, recovery and rollback](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/RELEASE-ROLLBACK.md)

## Earlier Project Source preserved in full

The dated records below retain their original scope. Use the release revision above for the accepted v23 baseline.

# Client Production v22 — 30 November 2026

Client checkpoint 03 is the v21 pre-migration cutoff at 01:05:03 Bucharest time. The independent AES-256 archive (SHA-256 01f631e3f594033e03142cd2ef5c3e79c5b37eca05daddc8b1b586f86231d5be) recovered 65/65 datasets and 33/33 private objects, including 32 photos and a zero-byte marker with the SHA-256 of the empty payload. A restore of this archive reproduces that cutoff. A current v22 checkpoint would require its own coordinated capture and independent restore. The seven-row QA recovery copy covers only that inventory.

Prepare all visible custodian forms, the encrypted Drive upload and independent download before maintenance. Record the authorized deadline and the effective deadline of the live guard. Retain functioning S3 keys while verifying writer coverage, drain, PUT expiry and transfers. For a rebuilt Railway image, bind its target, source SHA and deployment to the observed image, compare compiled API, shared contracts and lockfile, and verify runtime dependencies, TLS and schema compatibility. A single accepted digest difference covers only that image. Client held 61 locks for the atomic migration and 37 provider locks across the handoff. Reconcile uncertain COMMIT from a fresh connection without retrying. A confirmed v21 can reopen on verified v21. After COMMIT, preserve v22 data and use a compatible API reader and Web. [Canonical procedure](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/RELEASE-ROLLBACK.md#client-writer-guard-and-checkpoint-custody)

## Earlier Project Source preserved in full

# Commercial v22 photo activation — 29 November 2026

The independent Commercial archive `cff3e9df5cbeb22b8508db1a022e1ac6ec2dcbe9fb5ea0f2ccba0f12335a326b` restored PostgreSQL 17.6 LEGACY v22, ledger 1–22, all 64 datasets and 5/5 private objects (three originals, one conversation thumbnail and one linked staging object). After the issuer retired and the PUT window expired, the executor reconciled uploads, kept 59 relations protected and captured a consistent database snapshot plus object inventory, metadata, bytes and hashes. The isolated restore used the independently downloaded encrypted archive and verified object recovery, image decoding and denied anonymous access. For Client use its own writers, references, real photo bytes, Storage namespace, credentials, encrypted destination and custodian. Size the capture and restore window for its data and require target-specific authorization. [Complete reusable recovery procedure](https://github.com/BogdanCruceru/barrels-hub/blob/main/tools/recovery-v22/README.md)

## Earlier Project Source preserved in full

# Commercial v22 installed — 29 November 2026

One session-mode `pg.Client` with TLS `verify-full` owned BEGIN, 59 SHARE NOWAIT locks, the protected comparison against the independently verified checkpoint, the existing target/CA/owner/ledger/operator checks, eight prior service-role grants, canonical timeouts and advisory lock, `applySchemaMigrationV22(db, true)`, `verifySchemaMigrationV22`, fingerprint and ACL/RLS checks, and one COMMIT. `runValidatedMigration` opens a second connection and `migrateLegacyDevTestSchema` commits internally. On lost COMMIT acknowledgement keep maintenance, prove the previous transaction ended, and reconcile ledger, schema, ACL/RLS and all fingerprints using a new connection. Verified v21 permits the normal v21 API/Web. Verified v22 permits the compatible v22 API reader `apps/api/dist/main-conversation-photo-rollback.js` and v22 Web while retaining data and schema. An ambiguous result precludes replay. Only this customer-free Commercial window qualified for checkpoint reuse after protected equivalence, 64/64 datasets, verified independent recovery and empty Storage. Client Production requires target-specific verified backups and recovery of the real database and photo binaries. [Canonical release and recovery procedure](https://github.com/BogdanCruceru/barrels-hub/blob/main/docs/COMMERCIAL-V22-CLOSEOUT.md#single-executor-installation)

## Earlier Project Source preserved in full

# Commercial v22 close-out and permanent operating policy | 29 November 2026

# Commercial v22 attempt closed on 29 November 2026

**Disposition.** Commercial resumed v21. The v22 migration and application deployment were not executed. The preserved checkpoint passed independent recovery. Writer protection ended after the snapshot, so this checkpoint has no automatic eligibility for a future migration. This record closes the attempt.

## What happened

Times are UTC on 29 November. Romania was UTC+2.

| Time | Recorded event |
| --- | --- |
| 12:16:55.732–12:17:50.228 | Railway preview showed v21 at `f66bd2f7153c7bf8a10af218435c17aca49dd99d`. Deployment `3dcc0b72-b331-433e-a8b9-f4682b24be10` selected the historical branch head `e24a1e8c81245eeaf079917c59baa5cb4422b29b`. Cancellation during build left no replica and zero downtime from that attempt. |
| 12:23:32.241 | A single dispatch with explicit `commitSha` produced maintenance deployment `4b1436d1-9e00-4a03-8b0e-e22a94fd9f93`. Its actual SHA matched the v21 baseline. Future dispatch decisions must use the SHA reported by the created deployment. |
| 12:24:09.299 / 12:24:13.971 / 12:25:10.995 | The outgoing API received SIGTERM, logged `release_drain COMPLETE` with `pending=0` and `unresolved=0`, then its replica retired. The 610-second outstanding PUT interval expired at 12:35:20.995. |
| 13:04:49 / 13:11:31.087 | Writer exclusion was recorded and the checkpoint authorized. One live export captured the snapshot. The independent copy was verified at 13:33:06.828. |
| 13:37:17 / 13:45:22.970 | The first isolated comparison identified extension ownership differences. An earlier guard response timeout had been reconciled. The successor then reported a lost libpq connection. At 13:47:10 PostgreSQL showed zero protective locks and both prior backends absent. Work blocked migration. |
| 13:58:05.915 | The isolated PostgreSQL 17.6 restore with native extension initialization matched all 64 datasets and passed 1,510/1,510 checks with zero differences. The recovery report was issued at 13:59:29.491. |
| 14:23:59.593 / 14:24:10.573 | Railway rolled back the normal v21 API from `df5f98fe-6acf-4e12-b4ff-1c2611cfc62d`. Deployment `1dcd521d-04a1-441e-b7ff-2042705394fe` reached SUCCESS in 10.980 seconds. The maintenance deployment reached REMOVED at 14:26:27.570. |

The API and Web (`0028ee49-1891-4a1a-8471-a2e524b64ed9`) served the same v21 SHA. Direct and Web-proxied readiness returned HTTP 200. The API verified LEGACY 1–21 at startup with TLS `verify-full`, Push and Push delivery ON, photographs OFF, a 60-second drain and zero overlap. [Verified deployments](INSTANCE-REGISTRY.md#commercial-v21-service-recovery-on-29-november-2026)

## Recovery and operator handoffs

The retained independent archive is `Commercial-LEGACY-v21-20261129T113839Z`, SHA-256 `131e3d1f33d9f56a2d7bf70dac49f5ab043a7c8f96478f40a8aa75c84c0f09ee`. Storage inventory was empty. The correction reused this archive and preserved the first comparison. PostgreSQL initialized the extensions in a fresh, isolated database using a native session. Verification covered owner, schema and version for all five extensions before and after restore. The temporary role used for the privileged extension was confined to the isolated transaction. [Original verified PG17 procedure](PROCEDURA-OWNERSHIP-EXTENSII-PG17.md)

Work could inspect the providers. Local Codex supplied the Docker restore environment and local credential context. Work's access to Windows Credential Manager was denied (`0xC0000022`), and the direct Work–Codex channel returned `-32000`. File receipts and manual handoffs split responsibility for the live guard. The 33 transaction locks covered 26 Auth and seven Storage relations. A quiet sample of writers could not preserve exclusion after the holder's connection disappeared. The v21 ledger remained intact. The exact cause of the lost connection was not established.

The measured interval from the outgoing SIGTERM to normal Railway SUCCESS was **2 h 00 min 01 s**. The observed readiness interval from the first recorded HTTP 503 (12:24:32.295) to the first recorded direct HTTP 200 (14:24:30.082) was **1 h 59 min 58 s**. The PUT wait, delayed writer exclusion, independent-copy verification, ownership correction, cross-conversation handoffs and return to service all fell within this window. The live export took 27.387 s. The isolated restores took 0.282 s and 0.990 s to apply. From the successor alert to normal SUCCESS elapsed 38 min 48 s. These durations overlap.

## Proposed next attempt

Use one local Codex executor only after it demonstrates Railway reads and exact-SHA dispatch capability, a stable session-mode/direct PostgreSQL connection with verified TLS, local credential access, offline Docker recovery and access to the independent copy. Rehearse the existing guard and migrator interfaces before downtime. Prepare the return to v21 and a hard time limit in the same prompt.

For this customer-free Commercial instance, use the existing combination of native API drain, stopped workers, controlled direct operators/integrations and the verified 610-second PUT gate. Reconfirm that the Data API, Auth, Storage and privileged direct connections have the expected write exposure. Prefer one dedicated, session-pinned PostgreSQL connection that acquires the existing transaction locks before the snapshot and runs the compatible migration under those locks in the same transaction. PostgreSQL then aborts pending migration work if the connection drops before COMMIT. The independent snapshot reader and offline restore can run while the holder remains connected. Rehearse on the isolated copy that the existing migrator accepts that connection, preserves the outer transaction and does not release the locks or self-block. Observe backend/transaction identity and the complete lock set, and reconcile an uncertain COMMIT from the ledger before any retry. If the migrator requires a separate connection, use an existing, verified provider-side write block covering every remaining writer for the entire interval. If neither option can be demonstrated with existing capabilities, keep v21 online. A separate lock session monitored by polling alone leaves a race.

Retain the present checkpoint as recovery evidence. Any later migration requires an explicit target decision on checkpoint freshness, independently verified recovery coverage and continuous writer exclusion. A break invalidates the protected interval. Use the authorized return to normal when the gate fails and record the duration. [Permanent operating policy](../AGENTS.md#simplicity-first--proportionate-risk)

## Earlier Project Source preserved in full

# Common release and recovery — official Update Manager procedure, 2026-11-14

## Update Manager release and recovery close-out — 2026-11-18

The accepted Desktop build is `c7457dfa306d333f10793fc34141981e499a1292` on `codex/update-manager-evidence-progress-ux`. Start from an eligible profile and verify the exact project, environment, service, artifact, configured source, staged/concurrent changes, compatibility and applicable recovery and rollback evidence. Obtain explicit operator authorization. Refresh evidence after OK and before the first claim. When authentication or authorization expires, reopen or reconnect to observe the existing attempt and obtain fresh authorization before any newly authorized irreversible action. [Standard release procedure](https://github.com/BogdanCruceru/barrels-hub/blob/a0237181474255e1a1a2e0d5a9d162098256c5c6/docs/RELEASE-ROLLBACK.md#update-manager-standard-distribution-workflow)

Core-v5 SQLite with the API-v1 extension persists approval, claims, provider receipts and verified outcomes. Claims are committed before effects. An ambiguous operation remains UNKNOWN. Reopen Update Manager, select the same instance and inspect the existing operation with **Verifică rezultatul API** or the applicable Web result check. The progress reader only observes. Continue only from a documented, independently verified condition and an explicit approval. Never automatically repeat Stop, Remove or Dispatch, reset SQLite or roll back an uncertain operation. [Update Manager close-out](https://github.com/BogdanCruceru/barrels-hub/blob/a0237181474255e1a1a2e0d5a9d162098256c5c6/tools/update-manager-browser/README.md#technical-and-operational-close-out)

For the first Commercial API release, the original `f63ec923-6ac8-4047-b802-e3a8341ab87b` attempt retained `SIGNAL=UNKNOWN`. The audit appended `UNKNOWN_SUPERSEDED` after verifying a replacement baseline. The later attempt `3e55420c-9d36-4bf2-b0f7-7c8e67601268` used the exact old deployment and replica REMOVED, zero active entries and application drain COMPLETE/0/0 after one separately approved Remove. Numeric process exit remained unverified. That alternative proof was scoped to that attempt. The owner confirmed one dispatch, and the result was verified on the exact Commercial API deployment. [Verified retirement and continuation](https://github.com/BogdanCruceru/barrels-hub/blob/a0237181474255e1a1a2e0d5a9d162098256c5c6/docs/UPDATE-MANAGER-API-DURABLE-PROGRESS-20261117.md#commercial-g2-retirement-completed) · [Desktop delivery record](https://github.com/BogdanCruceru/barrels-hub/blob/a0237181474255e1a1a2e0d5a9d162098256c5c6/docs/UPDATE-MANAGER-API-DURABLE-PROGRESS-20261117.md#evidence-based-ux-desktop-delivery--2026-11-18)

Desktop rollback uses the retained previous launcher and shortcut for `7f6adf8d546b62b06e17ba208fdd206a295e34ef` with the current SQLite journal, DPAPI data and activation configuration. For hosted API or Web rollback, first reconcile unknown effects and recheck the prior compatible artifact, configuration, target and recovery evidence. Obtain separate approval. A provider rollback may restore older service settings and does not undo PostgreSQL writes, Storage changes or external Push effects. [Rollback procedure](https://github.com/BogdanCruceru/barrels-hub/blob/a0237181474255e1a1a2e0d5a9d162098256c5c6/docs/RELEASE-ROLLBACK.md#update-manager-rollback)

Commercial accepted the 17 November LEGACY v20 checkpoint only for its exact code-only API release. Archive integrity and 40/40 checksums were verified locally. Storage was empty at inventory. FULL RESTORE, Vault, role/ownership, restored authentication, Storage restoration and writes after the snapshot remained outside demonstrated coverage. Apply recovery policy per instance and each new release. [Commercial checkpoint](https://github.com/BogdanCruceru/barrels-hub/blob/a0237181474255e1a1a2e0d5a9d162098256c5c6/docs/BACKUP-RESTORE.md#commercial-v20-checkpoint--2026-11-17) · [Backup and recovery policy](https://github.com/BogdanCruceru/barrels-hub/blob/a0237181474255e1a1a2e0d5a9d162098256c5c6/docs/BACKUP-RESTORE.md)

The earlier dated record follows in full. Use the close-out above where deployment status, eligibility or workflow has since changed.

## Commercial iPhone recovery and reconciliation closeout — synchronized 2026-11-15

Source: `BogdanCruceru/barrels-hub`, `main`, [merged PR #2](https://github.com/BogdanCruceru/barrels-hub/pull/2), merge commit [`321b3277c7ab6bbf07303e2344d052d8b1ae8bde`](https://github.com/BogdanCruceru/barrels-hub/commit/321b3277c7ab6bbf07303e2344d052d8b1ae8bde). The relevant files read from `main` matched this immutable commit. The operation evidence is dated **2026-11-14**; this Project Sources revision is **2026-11-15**.

Canonical sources: the [release/recovery procedure](https://github.com/BogdanCruceru/barrels-hub/blob/321b3277c7ab6bbf07303e2344d052d8b1ae8bde/docs/RELEASE-ROLLBACK.md#e-instance-protection-and-recovery) and [official Commercial final record](https://github.com/BogdanCruceru/barrels-hub/blob/321b3277c7ab6bbf07303e2344d052d8b1ae8bde/docs/COMMERCIAL-IPHONE-WEB-PREPARATION.md). The existing development, validation, graphical installation and durable-operation reconciliation procedure below remains the shared workflow; this addendum updates the exact Commercial result and recovery exception.

| Commercial evidence | Recorded result |
| --- | --- |
| Web SHA | `1b91a58c6ec763222b8a13518cacca103efb5445` |
| Web deployment | `f72bc053-5d42-47b0-8aeb-bfb9dd6dc6dd`, **SUCCESS** |
| API baseline | `e24a1e8c81245eeaf079917c59baa5cb4422b29b`, **unchanged** |
| Update Manager | Operation `0c4abf54-72c2-42f3-9443-767e4a722203`, **VERIFIED_SUCCESS** |
| Dispatch / reconciliation | **1 dispatch and 1 matching reconciliation event**; no reinstallation, duplicate dispatch or rollback during final reconciliation |
| Physical iPhone acceptance | **PASS**, separately confirmed by the Product Owner for automatic input-zoom correction |
| Full Commercial PostgreSQL/Storage restoration | **NOT_TESTED** |

### Commercial-specific Web recovery policy

The Commercial exception `COMMERCIAL_IPHONE_WEB_ROLLBACK_V1` applies only to Web candidate `1b91a58c6ec763222b8a13518cacca103efb5445` from baseline `e24a1e8c81245eeaf079917c59baa5cb4422b29b`, with unchanged API, verified configuration/routing, no pending changes and verified Web rollback. The [exact operation](https://github.com/BogdanCruceru/barrels-hub/blob/321b3277c7ab6bbf07303e2344d052d8b1ae8bde/docs/COMMERCIAL-IPHONE-WEB-PREPARATION.md#final-reconciliation-and-iphone-acceptance--2026-11-14) reached VERIFIED_SUCCESS, separately from physical iPhone PASS. Full Commercial PostgreSQL/Storage restore remains NOT_TESTED. Neither this exception nor the Client exception makes another Commercial update eligible; revalidate current rollback availability before any separately authorized use.

Unsupported targets or changes stay blocked until approved support, compatibility and recovery evidence exist. Any alternative live procedure requires separate exact-target authorization and must preserve applicable safeguards. Retain earlier incidents and failed attempts as history; a later successful reconciliation does not retroactively authorize an earlier out-of-scope dispatch.

Web rollback is distinct from PostgreSQL/Storage recovery and may restore earlier service settings. It cannot undo data writes or establish a full restore PASS. Revalidate rollback availability, exact target and material configuration differences before separate authorization and execution; then verify connectivity, authentication, navigation and relevant logs. Neither this Commercial exception nor the Client iPhone exception transfers between instances.

### Final reconciliation and preserved history

The [official Commercial final record](https://github.com/BogdanCruceru/barrels-hub/blob/321b3277c7ab6bbf07303e2344d052d8b1ae8bde/docs/COMMERCIAL-IPHONE-WEB-PREPARATION.md) distinguishes operator-confirmed deployment/API status and physical acceptance from the source closeout's independent read-only SQLite observation at `2026-11-14T21:15:53.319Z`. The durable event records the outcome, receipt and evidence digest; it does not contain individual HTTP traces or physical-device acceptance. This synchronization reads published documentation and Project Sources only; it repeats no live authentication, reconciliation, provider inspection, application test or journal query.

The final check reconciled the existing operation without reinstallation, duplicate dispatch or rollback. The operator reported **Actualizare instalată și verificată**. A result-only reconciliation never authorizes a fresh dispatch; uncertainty remains tied to the durable operation until its mandatory result checks pass.

Before the final result, five Web configuration settings were saved through a separately authorized non-deploying configuration path. A later installation dispatch occurred outside that configuration-only authorization; the retained incident boundary is not erased or retroactively authorized by VERIFIED_SUCCESS. There was one dispatch, with no second installation during final reconciliation.

An earlier result-only attempt confirmed Web/API and public checks but received LOGIN HTTP 401 / HTTP_AUTH_REJECTED, leaving DISPATCH_RECORDED and zero reconciliation events at that earlier point. The final VERIFIED_SUCCESS supersedes that pending result; it does not establish the authentication failure's root cause, a credential change or an authentication-code fix. No credentials or raw authentication responses are included. Detailed source history remains at documentation commit `1889322ec6edaaf66e3d11d35aac6214572232d2`.

**Scope and historical precedence:** the final result supersedes earlier Commercial “unvalidated” or pending statements below **only for this exact iPhone Web operation**. Those statements, earlier deployment/backup/acceptance records and the complete previous source content remain retained with their original dates. Other Commercial releases still need their own evidence, recovery and exact-target authorization. Development/Test and Client Production records, bindings, rules and recovery limits are unchanged. Existing compatible permanent rules and the common distribution/reconciliation workflow remain in force.

---

## Earlier source revision — retained with original dates

The complete pre-sync content follows without removal or rewriting. Apply the scoped Commercial closeout above when interpreting older Commercial status statements.


**Cumulative Project Sources revision: 2026-11-14.** Official source: `BogdanCruceru/barrels-hub`, branch `main`, merge commit [`2adbc22e417fe15f135520d7dc5bece01bbf391e`](https://github.com/BogdanCruceru/barrels-hub/commit/2adbc22e417fe15f135520d7dc5bece01bbf391e), [merged PR #1](https://github.com/BogdanCruceru/barrels-hub/pull/1). This revision was prepared from the documents at that immutable commit.

The dated policy and operation records in this addendum supersede conflicting older distribution/status statements only within their stated scope. All pre-sync source content is retained unchanged below; its historical headings such as “current” or “latest” do not establish live state. This is a documentation synchronization, with no new infrastructure/application verification, deployment, credential change or SQLite-journal operation. Published documentation is distinct from updater code, Desktop installation and release authorization.

## Official procedure mirrored from docs/RELEASE-ROLLBACK.md

Source: [docs/RELEASE-ROLLBACK.md](https://github.com/BogdanCruceru/barrels-hub/blob/2adbc22e417fe15f135520d7dc5bece01bbf391e/docs/RELEASE-ROLLBACK.md). Read alongside [dated operation evidence and limitations](https://github.com/BogdanCruceru/barrels-hub/blob/2adbc22e417fe15f135520d7dc5bece01bbf391e/docs/PROJECT-CURRENT-STATE.md) and the [official instance bindings and protection](https://github.com/BogdanCruceru/barrels-hub/blob/2adbc22e417fe15f135520d7dc5bece01bbf391e/docs/INSTANCE-REGISTRY.md). For supported eligible updates, this procedure is the preferred standard; earlier manual-release/bootstrap records below remain historical or separately authorized alternatives with their safeguards.

## Update Manager standard distribution workflow

Product Owner policy, 2026-11-14: use Update Manager as the preferred distribution tool for updates that are actually supported and eligible for the selected instance. This procedure preserves existing executor, evidence, recovery and exact-target approval gates; it does not authorize a live operation. See [recorded successes and limitations](https://github.com/BogdanCruceru/barrels-hub/blob/2adbc22e417fe15f135520d7dc5bece01bbf391e/docs/PROJECT-CURRENT-STATE.md) and the [instance registry](https://github.com/BogdanCruceru/barrels-hub/blob/2adbc22e417fe15f135520d7dc5bece01bbf391e/docs/INSTANCE-REGISTRY.md).

### A. Development

Codex inspects the existing architecture and Git state, implements the approved change on an isolated branch, runs relevant tests and security review, and prepares the GitHub candidate identified by its full immutable SHA. Record scope, affected services and compatibility evidence. Check automatic deployment triggers before any separately authorized push; a branch name or local commit alone is not a release.

### B. Validation

Development/Test is the normal first validation instance. Update Manager verifies the exact instance and candidate, compatibility, current target configuration, pending changes and applicable recovery evidence. Missing, conflicting or unreadable mandatory evidence blocks installation.

Use GitHub Actions results only when the workflow and producer are approved, the evidence is authenticated and bound to the exact candidate and required inputs, and actual coverage matches the change. The existing [compatibility workflow](https://github.com/BogdanCruceru/barrels-hub/blob/2adbc22e417fe15f135520d7dc5bece01bbf391e/.github/workflows/devtest-web-compatibility.yml) is manually dispatched; its presence or a local PASS is not live compatibility evidence. Classes without required evidence and approved policy remain blocked. Do not generalize eligibility from another class or previous release.

### C. Installation

When an approved graphical version is installed and the target/change is eligible:

1. The operator opens Update Manager from the Desktop and selects the instance and update.
2. The operator chooses **Verifică și instalează**.
3. After the checks pass, the operator confirms the exact operation once.
4. Update Manager installs only the approved candidate and verifies the result automatically, retaining its separate backend preparation, authorization and execution gates.

Connection or masked sign-in prompts may be needed. Ordinary eligible installation does not require the operator to use PowerShell or Codex. The simplified local interface shows progress through verification, confirmation, installation and result verification; technical details and diagnostics are hidden initially. Its actual installed version must be verified separately.

### D. Reconciliation

Record VERIFIED_SUCCESS only after all mandatory checks for that exact operation pass. If evidence is incomplete or inconclusive, retain the existing operation in the durable journal. **Verifică rezultatul** resumes checking that operation without creating another operation or dispatching a new deployment.

Investigate the real cause of a blocker. Do not repeat a deployment to resolve uncertain verification. There is no automatic retry, redeploy or rollback without the separate authorization required for that action; preserve the existing journal and unresolved-operation safeguards.

### E. Instance protection and recovery

Development/Test, Client Production and Commercial retain separate deployments, PostgreSQL databases, Storage, credentials and domains. Revalidate exact project, environment and service IDs before an authorized action. Client Production contains real customer data and Storage; a Development/Test approval or waiver does not transfer to Client or Commercial.

The Client iPhone recovery exception applies only to Web candidate `2bdd69898676d6129fb0fd9cca08e9769fcc5f91` from baseline `155039f0f8dc0459cdfb87ae109901376e760b7f`: the reviewed CSS/test patch, unchanged API, verified native Web configuration/routing, no pending changes and provider-confirmed baseline Web rollback. It does not establish general Client eligibility. Complete Client PostgreSQL/Vault/Storage recovery remains uncertified; other changes retain their applicable backup and recovery gates.

A Web rollback is not a data restore and may restore earlier service configuration. Before proposing it, verify availability, target, compatibility and material configuration differences. Its execution needs separate exact-target authorization. After an authorized rollback, verify Web/API connectivity, authentication, navigation and relevant logs. A code rollback never substitutes for verified data recovery; destructive database operations require impact inspection, a verified backup, a reviewed recovery plan and exact-target approval.

Commercial has not been validated for live installation through Update Manager. Unsupported targets or changes stay blocked until approved support, compatibility and recovery evidence exist. Any alternative live procedure requires separate exact-target authorization and must preserve applicable safeguards.

### F. Operation and credentials

Use the existing local Windows-protected token/session mechanisms; never document secret values. Preserve the distinction between implemented, locally tested, deployed, VERIFIED_SUCCESS and Product Owner-accepted evidence. In particular, local simplified UI/progress commit `69828623394ac1667f747f2806f17e91c9b1a046` does not prove that version is installed or that a new operation passed.

The older [initial external-test deployment guide](https://github.com/BogdanCruceru/barrels-hub/blob/2adbc22e417fe15f135520d7dc5bece01bbf391e/docs/10-external-test-deployment.md) remains available for its historical/bootstrap scope. It does not replace this procedure for supported updates or authorize changes to existing instances.

## Dated operation records relevant to this procedure

- **Development/Test:** a separately authorized result-only check on 2026-11-12 reconciled existing operation `731d5ed2-e32c-4a66-8c35-8d0bcc6dc80e` to VERIFIED_SUCCESS. Web deployment `6295f3fd-6144-4455-a10b-a34a9009f9bc` ran `b11f5ff60486771beafc87734e4f55bef94d020d`; API remained `ef323e859a961782b859a0b871447852e2a8b648`. Scoped checks included authenticated smoke. Reconciliation did not dispatch another deployment.
- **Client Production:** the exact iPhone Web update reached VERIFIED_SUCCESS on 2026-11-14; Web SHA is `2bdd69898676d6129fb0fd9cca08e9769fcc5f91`, while API remained `155039f0f8dc0459cdfb87ae109901376e760b7f`. Ordinary LOGIN, `/api/v1/me`, public Web, health and authenticated smoke passed. The Product Owner separately accepted the fix physically on iPhone. The existing operation had one dispatch and one reconciliation event, without duplicate deployment or rollback.
- **Commercial:** live installation through Update Manager remains unvalidated; no general eligibility is inferred from the other instances.

These records come from the published documentation, not a fresh provider or journal check in this synchronization. In particular, the earlier 2026-11-09 DevTest Web SHA/deployment and its preceding rollback snapshot remain dated records; revalidate any future rollback target/configuration before separately authorized execution. The Client iPhone exception never grants a general Client release waiver or full data-recovery certification.

---

# Preserved pre-sync Project Source — historical content

The complete original source follows unchanged. Read dated records with the scoped precedence and evidence limits in the 2026-11-14 addendum above. Compatible permanent product, engineering and protection rules continue to apply.

# Common release, rollback and recovery

## Development/Test iPhone Web rollback boundary — 2026-11-09

The Web-only iPhone release runs f2b73e6992f38c5693dbb401bc4f339f3b630551, deployment 026bfd7e-917b-482b-a0aa-a10165a825b1; API remains ef323e859a961782b859a0b871447852e2a8b648. The preceding Web deployment 94b172b9-71c3-4aab-b375-26b8d82c613f is at ef323e859a961782b859a0b871447852e2a8b648. Railway marked it rollback-capable on 2026-11-09; retention and availability can change. Recheck the exact Development/Test target and rollback availability before any separately authorized action.

Railway rollback restores the earlier deployment snapshot, including variables and configuration; do not assume it preserves current settings. The prior Web-to-API reference used the API service ID and the current reference used its name; both were checked against the same Development/Test API and the Product Owner accepted this representation difference. Recheck relevant values and references without exposing secrets before any future rollback. A historical redeploy is not proof that current variables will be retained.

After an authorized Web-only rollback, verify SUCCESS and the intended Web SHA, the Web root and static assets, proxied API health, authorized authentication, navigation and relevant Web/API logs. A fresh login can create normal session/audit records. Open tabs and installed PWAs can retain older code; preserve unresolved operations and do not force reload or clear browser storage. A Web rollback is not a database rollback, authorizes no API deployment or schema change, and has not been executed for this release.

This addendum changes no Client Production or Commercial recovery boundary. See INSTANCE-DEVTEST.md and the pinned [release evidence](https://github.com/BogdanCruceru/barrels-hub/blob/bde947ac598ba3a8e9ce1ddbf86fec9e36dceded/docs/IOS-INPUT-ZOOM-DEVTEST-RELEASE-20261109.md).

## Recovery evidence boundary — 2026-11-06

Client Production has a protected v20 PostgreSQL archive and 20/20 Storage objects. An isolated PostgreSQL 17 restore succeeded only after excluding Supabase Vault; ownership was reassigned locally. Application login and full Supabase recovery have not been tested. Backup artifacts are sensitive and remain outside project sources. Code rollback is not database recovery. Older examples below are historical.

---
Historical material retained below; earlier current-state statements are superseded by the dated section above.


Shared rules only. Read the INSTANCE file for exact accepted source, target identity, activation facts and recovery scope. This document grants no operational authorization.

## Controlled release

1. Verify approved application/doc refs, expected parent/topology, clean working tree and explicit file inventory. Fetch/verify remote where authorized; stop on drift/unrelated work.
2. Verify exact logical instance/project/environment/services/source branches and DB/Storage identities within authorized scope. Never rely on a provider “production” label alone.
3. Assess schema/data risk and verified backup/recovery boundary before risky promotion. A historical backup is not automatically a current full-state recovery point.
4. Retain focused/regression/typecheck/build/transaction proof proportional to changed scope; inspect full/staged diff and secret scan. Review authorization, contracts and target-specific preservation.
5. Commit/push only when separately authorized. Stage explicit files. Fast-forward approved target only; normal exact-ref push; no force/rebase/reset. Documentation branch preservation is not permission to merge into a deployment branch.
6. Check automatic deployment triggers before push. Source branch and watch patterns differ by instance; docs-only does not universally mean no deployment. Do not manually redeploy a running automatic deployment.
7. Verify actual API/Web source SHAs, service-specific SUCCESS/SKIPPED, health, startup/logs, persistent PostgreSQL/schema and Web root/current JS. Services may deploy different SHAs legitimately. No schema proof from health alone.
8. Product Owner manual acceptance is separate from deployment SUCCESS and synthetic tests. Record precise tested scope, limits, runtime SHAs, schema/migration result and recovery evidence; close out affected permanent docs/Project Sources.

## Migration rules

Normal application startup may apply migrations; it is not a read-only DB inspection. The accepted LEGACY upgrade precedent is v16 → v17 provenance → additive v18 events/predecessor foundation. v17/v18 are separate migration transactions, not an all-or-nothing two-version unit.

Do not rewrite historical SQL, fabricate/delete ledger rows, skip security validation or run invented manual migration commands. Classify LEGACY/CLEAN provenance and effective baseline coverage correctly; do not impose LEGACY ledger shape on CLEAN. Existing deployed LEGACY acceptance does not certify a new managed CLEAN instance/provisioning path.

Compound Task/Request/event/audit/read-state/outbox writes must share the same transaction. Preserve optimistic versions, idempotency fingerprints, exact authority and concurrency constraints.

## Rollback and recovery

Code rollback != DB downgrade != restoring data. Prefer reviewed history-preserving git revert when compatibility is demonstrated and target-specific authorization exists. No routine DROP, column removal, ledger deletion or schema down-migration.

Old-code startup/read compatibility tested on a v18 clone is NOT exhaustive old-code write-path certification, particularly after follow-up chains exist. Never promise universally safe code-only rollback.

DB/Object Storage restore requires a separate explicit recovery decision, impact/loss assessment, verified isolated restore and cutover/session/outbox/worker plan. Restoring older state may discard newer business writes and resurrect stale sessions/jobs. Preserve evidence and stop; do not automatically overwrite live data.

Restore into a fresh isolated target first. Keep network/outbound workers, Push, cleanup and live object credentials disconnected while validating. Check ledger/provenance, tables, exact counts/fingerprints, FK/current-pointer/event/predecessor integrity, constraints/indexes/security, ownership/default privileges and sequences. Validate application startup/read and relevant workflows against isolated data before cutover.

## Backup scope and evidence

Database backup != Object Storage binary backup. A DB with attachment metadata is not recoverable with images unless required objects are separately covered. Explicit NO-STORAGE scope is different from complete provider Storage certification. INSTANCE files define current approved paths and limitations; no one instance's backups belong in COMMON.

Readable dump/catalog, SHA-256 integrity, encrypted archive test, isolated database restore, application parity and off-site availability/hash equality are distinct gates. Encrypted/off-site copy alone does not prove DB restore. Mounted Drive hash equality does not independently certify cloud synchronization or a Drive restore drill.

Protect backups outside Git; retain previous checkpoints. No secrets/archive passwords in manifests/chat/logs. Record only non-secret target/source/version/time/count/hash/scope/evidence. Use private interactive passwords and trusted TLS paths; no TLS bypass for convenience.

Backup frequency/retention/RPO/RTO/periodic drills are explicit operator decisions, not invented guarantees. A pre-upgrade checkpoint is a recovery boundary, not a post-acceptance v18 full-state backup.

## Documentation-only operations

Do not rerun expensive suites or backup drills without a review reason. Preserve documentation on dedicated non-deployment branches only when authorized; verify actual service source branches before push and observe deployment history afterwards. Keep application and documentation SHAs distinct. Update permanent current-state docs only in an authorized workflow; external consolidation does not silently alter repository history.

---

## 2026-10-22 addendum — Development/Test v20 and Work execution

Development/Test has been reported at schema **LEGACY v20**, with hosted Inbox route hotfix `b5510fba5ccca9dcc7120486a7cd9a0a7330ee34` (API only, Web not redeployed). v18-era recovery checkpoints documented above/INSTANCE-DEVTEST are historical and do **not** certify a v20 rollback or current data restore. A code rollback must be specifically compatible with v20 and the already generated persistent events; a previous v20 API version may restore availability but reintroduce the Inbox route defect. No backup/restore operation was executed for the local UX work.

Work may do authorized read-only assessment and local code/docs changes, but must inspect current Git/branch/remote/deployment sources before push or deployment, verify hidden autodeploy effects and obtain explicit target-specific authorization. Keep experimental `825d823` Web Push filter off hosted source and isolated from `9b60a23` UX changes unless intentionally reviewed. Last reported Railway UI deployment pause was 2026-10-20; recheck current project state when needed instead of extrapolating from public status pages.

For visual-only/local UX patches: allow a rollback via previous Git commit/branch, run focused plus relevant Web regressions, inspect real mobile viewport and primary-action reachability; no DB migration is implied. Physical mobile UX approval and hosted Product Owner acceptance remain distinct stages.

## Supabase usage monitoring — 2026-11-19

| Supabase organization | Instances covered by its Egress allowance |
| --- | --- |
| `BogdanCruceru's Org` | Development/Test and Client Production, in separate projects that share the allowance |
| `Report & Track` | Commercial, with a separate allowance |

1. **Before hosted tests or release.** Match the target instance to its Supabase organization and project ref. Record the billing-cycle dates, the organization's Egress usage and limit, and the remaining allowance or overage. For the project baseline, note the start and end of a representative period of ordinary activity and the Shared Pooler and Storage Egress for that period.
2. **During tests and release.** Prefer isolated tests for high-traffic scenarios. Repeat a hosted test only when it answers an outstanding question about the target or verifies a change. Close idle test sessions and extra tabs. During an authorized backup, restore or extended verification, monitor both Shared Pooler and Storage Egress for the affected project.
3. **After release.** Compare project traffic over intervals of the same duration and check whether the rate returns to baseline after the work ends. After a significant operation, check again about 24 hours later when the volume or trend warrants it. If the increase persists, investigate the project and traffic source before starting further intensive hosted tests.

Use the existing usage charts for routine checks. See the [18–19 November 2026 observations and Inbox optimization backlog](https://github.com/BogdanCruceru/barrels-hub/blob/0f9286521d652bcb96fef01113b8bcc00dc9a0e3/docs/06-mvp-backlog.md#backlog-tehnic-pentru-inbox).


## Accepted v21 baseline and recovery on 20 November 2026

Two encrypted v21 point-in-time backups from 20 November were read back from restricted, instance-specific Drive folders and restored on isolated PostgreSQL 17.6. Client recovered all 65 datasets and 32 photo binaries. Commercial recovered all 62 datasets with empty Storage. Each check included the full LEGACY ledger, all 24 application tables, grants, role memberships, RLS and sequence positions. [Archive verification and code rollback](https://github.com/BogdanCruceru/barrels-hub/blob/aa90cb7be8d0d6687e43883dd2d2b3dc485358b0/docs/RELEASE-ROLLBACK.md#v21-recovery-points-and-code-rollback)

Code rollback preserves schema v21, conversations and Inbox state. For Client use API `971121565b1d546c59e9eea0352837c4ce8284d7`, then Web `2bdd69898676d6129fb0fd9cca08e9769fcc5f91`. For Commercial use functional API `816c26e255e82881dbe5d0c4b035c97189b894e2`, then Web `1b91a58c6ec763222b8a13518cacca103efb5445`. Provider project reconstruction and external secret custody require separate evidence. See the Commercial operator record dated 29 November below. [Archive verification and code rollback](https://github.com/BogdanCruceru/barrels-hub/blob/aa90cb7be8d0d6687e43883dd2d2b3dc485358b0/docs/RELEASE-ROLLBACK.md#v21-recovery-points-and-code-rollback)

Before export the shared allowance showed 7.976 GB of 5 GB (12 November–12 December), and the Commercial organization showed 0.17 GB of 5 GB. One hosted dump per production instance was sufficient. No Development/Test dump or Storage binary download was needed. [Supabase monitoring](https://github.com/BogdanCruceru/barrels-hub/blob/aa90cb7be8d0d6687e43883dd2d2b3dc485358b0/docs/RELEASE-ROLLBACK.md#supabase-usage-monitoring)


## Development/Test v22 close-out — 26 November 2026

Development/Test v22 passed isolated post-release recovery from one consistent online PostgreSQL export. The encrypted archive SHA-256 is `0fbef227961913d36696613661c359b448d17414e743efae300f9c88933edd3f`. All 64 archived datasets, 4 sequences, permissions and role memberships matched. Independent Drive download remains unverified. Storage inventory and metadata are included. Binaries and thumbnails are outside the Development/Test exception's recovery scope. The previously restored v21 checkpoint was reused only for the second migration attempt under the Product Owner's explicit acceptance of potential post-checkpoint test-data loss. [Checkpoint record](https://github.com/BogdanCruceru/barrels-hub/blob/f4bcf5efcef2fb9b3cee216b54d500d7170da85d/docs/DEVTEST-CONSOLIDATED-V22.md)

After v22 migration keep the schema and new data. Run the verified compatible API via `main-conversation-photo-rollback.js` in verify mode, preferably with Web v22 for authorized access to published photos. For future Client and Commercial releases validate the target database profile, certificate, migrator and rollback separately. Each requires a complete PostgreSQL and Storage checkpoint, independent copy and verified restore. On each outgoing API verify 60 s drain and zero overlap, SIGTERM, COMPLETE with both counters zero, replica exit and absence of other writers. Respect the 610-second PUT expiry gate before a migration checkpoint. [Promotion and rollback](https://github.com/BogdanCruceru/barrels-hub/blob/f4bcf5efcef2fb9b3cee216b54d500d7170da85d/docs/RELEASE-ROLLBACK.md) · [Railway evidence](https://github.com/BogdanCruceru/barrels-hub/blob/f4bcf5efcef2fb9b3cee216b54d500d7170da85d/docs/RAILWAY-NATIVE-API-DRAIN.md)

Canonical merge [f4bcf5efcef2fb9b3cee216b54d500d7170da85d](https://github.com/BogdanCruceru/barrels-hub/commit/f4bcf5efcef2fb9b3cee216b54d500d7170da85d).

## Commercial operator record reviewed on 29 November 2026

For the Commercial v22 installation with photos disabled, the 31 October entry does not establish a current release blocker. Stop the dependent operation if current evidence identifies unauthorized access or if the operator cannot establish the necessary target authority or writer exclusion. The historical access JWT had a recorded expiry on 31 October. Renewal, OAuth revocation and PostgreSQL password disclosure remain unverified. The retained operator transcript requires restricted custody and secure redaction before sharing. A credential change or a change to the sole administrative access path requires separate authorization. Historical report prompts are superseded on this point.


## Release A — Mobile UX & PWA · 30 November 2026

Release A changed only Web. The rollback target is the previous complete image of the affected service. The verified previous Web deployments are `e6d12d42-2093-40ea-8f5a-3581d0815f2b` for Development/Test, `93cba257-d319-4a2d-b8cf-1697163da3a5` for Commercial and `5b516b59-01cb-48a8-9130-822600035d08` for Client. Recheck the target's image digest and configuration before an authorized rollback. Preserve the running v22 API and the database and allow the existing service-worker protocol to complete its safe handoff.

[Installed SHAs and Railway deployments](https://github.com/BogdanCruceru/barrels-hub/blob/dd96d77c50714b7419a2a8f5f4b9a0ab9763c651/docs/INSTANCE-REGISTRY.md#release-a-web-deployments) · [Technical and device verification](https://github.com/BogdanCruceru/barrels-hub/blob/dd96d77c50714b7419a2a8f5f4b9a0ab9763c651/docs/PROJECT-CURRENT-STATE.md#release-a-mobile-ux-and-pwa) · [Prior images](https://github.com/BogdanCruceru/barrels-hub/blob/dd96d77c50714b7419a2a8f5f4b9a0ab9763c651/docs/RELEASE-ROLLBACK.md#release-a-web-rollback)


## Backup operations on 30 November 2026

The official per-instance Google Drive backup folder names and verified Windows paths are maintained in the project source BACKUP-RESTORE.md (repository path docs/BACKUP-RESTORE.md). Use the entry for this instance. Private links and credentials belong in protected operator configuration. The same reference describes the interactive Windows password form and independent archive verification.
