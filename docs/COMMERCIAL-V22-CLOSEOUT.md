# Commercial v22 release on 29 November 2026

Use the Commercial entry in the [official backup locations](BACKUP-RESTORE.md#official-backup-locations) for future checkpoints.

## Single-executor installation

In a separate protected window on 29 November, local Codex installed the approved Commercial candidate. The independent archive `131e3d1f33d9f56a2d7bf70dac49f5ab043a7c8f96478f40a8aa75c84c0f09ee` matched all 64 datasets, 614 logical columns, four sequences, 1,176 effective privilege checks and the empty Storage inventory under the new guard. Two previously dropped Auth columns explained the only physical numbering differences.

After a 610-second minimum PUT wait, one PostgreSQL transaction held SHARE locks on 26 Auth, seven Storage and 24 public application tables, plus Realtime subscriptions and Vault secrets. Its PID and transaction identity stayed constant through the verified DDL and COMMIT. A fresh connection confirmed LEGACY 1–22 and the expected ACL changes. Only the ledger changed among the 64 datasets. [Installed deployment IDs and digests](INSTANCE-REGISTRY.md#commercial-v22-installation-on-29-november-2026)

### Writer exclusion, migration and recovery

Local Codex prepared Railway, PostgreSQL and the recovery evidence online, then ran the complete window from one prompt. The v21 API drained on SIGTERM, reported COMPLETE with zero pending or unresolved operations and retired its replica. After 616.011 seconds for outstanding PUTs, a session-mode `pg.Client` using TLS `verify-full` acquired all 59 SHARE NOWAIT locks. The same backend held them from checkpoint comparison through DDL and final verification.

The executor retained `validateCommercialV22Migration`, `assertApprovedProductionCa`, the expected database owner, `classifySchema` at LEGACY v21, `verifyProductionV22Operator` and the exact eight historical service-role grants. Within the caller's BEGIN it applied the canonical timeouts and v22 advisory lock, ran `applySchemaMigrationV22(db, true)`, and checked ledger 1–22, `verifySchemaMigrationV22`, ACL/RLS, dataset fingerprints and lock continuity before its single COMMIT. `runValidatedMigration` opens another connection. `migrateLegacyDevTestSchema` commits internally. Both wrappers release control over the guarded transaction.

If the COMMIT acknowledgement is lost, keep maintenance active. From a fresh connection establish that the former transaction ended, then compare ledger, schema, ACL/RLS and all fingerprints before reopening. The rehearsal showed both outcomes. A disconnect before server COMMIT left v21 and 64/64 original fingerprints. Loss of acknowledgement after server COMMIT left verified v22. An ambiguous result keeps the service in maintenance without replaying the migration. In the live window a new connection confirmed v22 3.503 seconds after COMMIT. [Recovery by verified schema](RELEASE-ROLLBACK.md)

Checkpoint reuse was authorized for this Commercial window because it had no active client, Storage was empty and the independently restored archive (1,510/1,510 PASS) matched the protected current state in full. The comparison included sequence state, logical columns, owners, grants, roles, RLS, extensions, Storage objects and multipart uploads. Incomplete equivalence or loss of protection ends eligibility. Client Production requires separate authorization, target-specific verified backups and recovery covering real database records and photo binaries.

### Acceptance and elapsed time

PostgreSQL 17.6 was LEGACY v22. Push and delivery were ON, photos and attachments OFF. All four Push subscriptions survived. Of 64 datasets, only `public.schema_migrations` changed, by the addition of version 22. Both readiness routes returned HTTP 200. Instructor independently confirmed Railway SUCCESS for API and Web at `6e1999e24e91611fb7051b8e064646bc13bc393a`. Technical acceptance covered these checks and the served PWA assets. Manual end-user acceptance, physical Push delivery and Safari installation remain unverified.

| Measured interval | Elapsed |
| --- | --- |
| Earlier window, outgoing SIGTERM to normal Railway SUCCESS | 2 h 00 min 01 s |
| Successful window, outgoing SIGTERM to HTTP 200 direct and through Web | 13 min 22.599 s |
| Online preparation before SIGTERM | 16 min 59.165 s |
| Protected transaction through COMMIT | 16.884 s |
| Complete release including verification and report | 34 min 5.899 s |

The recorded downtime fell by about 1 h 46 min 38 s. Online preparation and reuse of the restored checkpoint under continuous protection removed work from the maintenance window. One executor eliminated the manual handoffs. The successful window required zero manual interventions, new backups, live restores or rollbacks.

## Commercial v22 attempt closed on 29 November 2026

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
