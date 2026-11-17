# Commercial API: remaining installation gates — 2026-11-17

**BLOCKED for installation.** This is preparation and bounded read-only evidence, not publication, recovery acceptance, executor activation, journal migration or installation authority. No application/Update Manager test suite or checkpoint export was repeated. The installed Update Manager remains `10a08d9820cc4d35de95bd66e088f2c0eb71c50f`.

## 1. Official SSH server identity — BLOCKED

The registered operator key already exists. An authenticated Railway GraphQL schema inspection found `sshPublicKeys` (the account/workspace's client keys) and `sshSignupInfo` (a signup key fingerprint before account binding). The provider's own field descriptions establish that neither is evidence of the relay server key. No signup code was requested and no signup/client-key fingerprint was treated as a server pin. The official documentation search returned the [SSH relay and connection procedure](https://docs.railway.com/cli/ssh), without an authenticated server fingerprint in the inspected material. An SSHFP lookup for the official hostname returned no type-44 answer and no DNSSEC-authenticated positive fingerprint. No untrusted SSH connection or keyscan was used as its own trust source, and no key/trust file was created or modified.

Missing proof: a current public host key plus SHA-256 fingerprint/algorithm bound to **ssh.railway.com, port 22**, delivered through an authenticated Railway support response or an official authenticated publication/host-CA chain. This is distinct from the operator key and from the deployment-instance UUID. Once supplied, compare the presented server key with that independently authenticated reference and retain only the verified pin in a restricted dedicated known-hosts file; keep StrictHostKeyChecking=yes, UpdateHostKeys=no and all current transport guards.

Prepared support message, **not sent**:

> We need to verify the SSH relay identity before a non-interactive connection to an existing Railway service. Please provide the current public host key, key algorithm and SHA-256 fingerprint for ssh.railway.com:22 through this authenticated ticket, or point us to an official verifiable host-key/host-CA publication. Please confirm its hostname/port binding, whether multiple relay keys are currently valid, and how rotations are authenticated. We already have a registered client key. We cannot use trust-on-first-use, accept-new or a fingerprint obtained only from the same unverified relay. No customer data or credentials are needed for this request.

Sending this request requires separate approval. After official evidence arrives: approximately **5–10 minutes** for verified local pin setup and the first read-only connection. Railway response time is unknown and is not included in active-work estimates.

## 2. Exact candidate publication — READY for push approval only

- Repository: BogdanCruceru/barrels-hub. Clean local worktree `commercial-begin-local-20261116`, branch `codex/commercial-begin-safe-logs-20261116`, HEAD `70ec476ccbc87f20f92b3692dec3d8181b0bf664`; direct parent `e24a1e8c81245eeaf079917c59baa5cb4422b29b`.
- The existing accepted 15-path inventory remains three runtime files, six tests and six documents. No Web, dependency, workflow, migration or hosted configuration file changes. The candidate and baseline Web tree IDs are identical. No application workflow exists in the candidate tree.
- The mandatory Update Manager ref **refs/heads/candidate/commercial-api-begin-70ec476 does not exist remotely**. A read-only ls-remote confirmed the existing `commercial/v20-tls-release-20261105` ref still points to the baseline. No branch or commit was published by this work.
- All six current Railway service-source branches were checked: DevTest API `codex/fix-begin-phase-safe-logs`, DevTest Web `codex/approval-no-self-20261030`, both Client services `client/approval-safety-20261030`, both Commercial services `commercial/v20-tls-release-20261105`. None follows the proposed new ref; no service had staged config. Source configuration fields are not substituted for active deployment identities.
- Fresh Commercial native provider reads returned zero API/Web repo triggers, no trigger pagination and a stable environment. The other services' earlier trigger audit is reused alongside current source bindings; recheck exact deployment-trigger state at the authorized push boundary rather than repeating application tests. Do not open a PR, change a tracked branch or alter a trigger as part of publication.

After explicit publication authorization, the one scoped command is:

```powershell
git -c push.followTags=false push --porcelain origin 70ec476ccbc87f20f92b3692dec3d8181b0bf664:refs/heads/candidate/commercial-api-begin-70ec476
```

Do not execute it from the documentation/Update Manager branch. Revalidate exact ref/trigger state immediately before it; conflicting remote ref means STOP, never force push. Verify the remote SHA and that no deployment appeared afterwards. Expected effect: only the new candidate ref and its reviewed Git objects; no Web update, service-source change, merge, tag or deployment. **5–10 minutes**, separate approval required. Withdrawing an unused candidate from eligibility is sufficient if rejected; no hosted rollback is needed for publication alone and no branch deletion is implied.

Suggested publication-only authorization:

> Aprob publicarea exclusivă a SHA-ului API Commercial 70ec476ccbc87f20f92b3692dec3d8181b0bf664 în refs/heads/candidate/commercial-api-begin-70ec476. Reverifică trigger-ele și ref-ul înainte, apoi confirmă SHA-ul remote și absența deploymenturilor. Fără merge, PR, tag, activare executor/jurnal, modificări găzduite sau instalare.

## 3. Recovery acceptance — decision and protected receipt pending

Reuse checkpoint `commercial-v20-20261117-102546Z-retry-67d35a24`, archive SHA-256 `31f3b6653bd6944483f50edb69f208c9f4b78ca854c178d5ed816fc57d5fd151`, export interval **12:28:08–12:28:38 Europe/Bucharest**. Archive/catalog/full decode, LEGACY v20, empty Storage correspondence and 40/40 checksums already passed; do not repeat the export or large tests. See [checkpoint evidence and the revised policy](BACKUP-RESTORE.md#commercial-v20-checkpoint--2026-11-17).

Prepared acceptance text, **not accepted by the preparation request**:

> Accept exclusiv pentru API Report & Track Commercial, baseline e24a1e8c81245eeaf079917c59baa5cb4422b29b → candidat 70ec476ccbc87f20f92b3692dec3d8181b0bf664, profilul COMMERCIAL_API_CODE_ONLY_CHECKPOINT_V1 și checkpointul commercial-v20-20261117-102546Z-retry-67d35a24, cu arhiva identificată prin SHA-256 31f3b6653bd6944483f50edb69f208c9f4b78ca854c178d5ed816fc57d5fd151. Release-ul este fără migrare. Accept limitele nedemonstrate privind FULL RESTORE, Vault/cheile sale, proprietatea/rolurile/ACL/RLS, autentificarea după restaurare și restaurarea Storage, precum și lipsa acoperirii scrierilor ulterioare snapshotului. Accept riscul pierderii sau compromiterii copiei locale, în lipsa unei copii independente și a criptării discului confirmate. Confirm evaluarea vechimii checkpointului pentru fereastra pe care o voi autoriza separat și că nu cunosc o obligație legală/contractuală incompatibilă cu acest profil. Acceptarea nu autorizează publicarea, activarea executorului/jurnalului, restaurarea datelor sau instalarea; acestea rămân operațiuni separate.

A known external-duty conflict, lost confidentiality/access controls, a mismatched archive or uncertain operation is not waived by this text. No 7z/Drive requirement or automatic Client/iPhone exception applies. A code rollback does not reverse data writes, external deliveries or loss after a live database restore.

After acceptance, generate the existing version-1 recovery receipt outside Git beside the archive; pin its own SHA-256 independently. Bind the exact profile/target/project/baseline/candidate/schema, accepted limits, actual reviewed custody and credential protection, checkpoint/review times and an explicitly selected expiry covering the authorized intervention. Do not invent reviewedAt, expiry/window or externalDutyConflict=false now. Set fullRestore=NOT_TESTED and NO_STORAGE only with the existing snapshot evidence and fresh current-zero evidence in native preflight. The protected original checkpoint files and 40-file checksum manifest remain unchanged; a later new receipt is a separately hashed authorization addendum. No executable accepted receipt was created by this preparation. **5–10 minutes** after the decision/window inputs.

## 4. Remaining operational evidence

At **12:48:14 Europe/Bucharest**, a bounded repeatable-read/read-only Supabase query reported zero reassignment rows, zero Push delivery rows/leases, zero attachments, zero other active write transactions and zero prepared transactions. One unpublished outbox row is the historical `push.cutover` marker from 16 September. The existing reader excludes the marker itself by the cutover time and lifecycle-event selector; it is not a pending external delivery. Nothing was deleted, marked published or replayed. These aggregate observations are not proof of in-memory accepted work, ReleaseState or future quiescence.

At **12:50:39**, native Railway read-only checks confirmed one RUNNING baseline instance at `e24a1e8c81245eeaf079917c59baa5cb4422b29b`, deployment `7b8d1ebb-a997-4ddb-9983-0dc8c510c8e8`, instance `577f833c-65c7-4f18-9019-3d8f7a451985`; **canRollback=true, canRedeploy=true** and an unredacted snapshot. Configuration verification passed; Web remained `1b91a58c6ec763222b8a13518cacca103efb5445`, deployment `f72bc053-5d42-47b0-8aeb-bfb9dd6dc6dd`. No rollback occurred. Availability/configuration must still be rechecked at the actual mutation boundaries, including after retirement of the old API.

Still missing: the real Commercial read-only SSH/procfs check, process PID/start identity, runtime schema/TLS/Push flags, stdout/signal permission inspection and bounded current uncertainty counters through the existing fixed transport. No signal is sent by that inspection. The later actual drain still requires COMPLETE, pending=0, unresolved=0 and natural EXITED before intentional old-deployment retirement. An empty SQL snapshot does not replace those conditions. **Approximately 5–10 minutes**, included in the activation/preflight estimate below, once SSH trust is resolved.

## 5. Local activation and journal — planned, NOT executed

The real journal still byte-matches the protected installation copy, with no WAL/SHM/rollback sidecars. Existing accepted evidence is core version 5, three VERIFIED_SUCCESS operations and no unresolved operation. The API extension and execution flag remain absent. Do not edit, reset or restore the real journal to manufacture readiness.

After separate local-activation authorization:

1. Start from the exact installed version and a fresh local operator session. Keep current DPAPI credentials and journal history. Reuse the verified coherent journal copy only if its hash/state still matches; if it changed, protect a current coherent local-state copy with the manager idle and verify sidecars/reader compatibility before migration. This is local journal protection, not another PostgreSQL backup.
2. While API execution is still disabled, use the existing **Pregătește jurnalul API** action and its explicit consent ENABLE_API_JOURNAL_V1. The implementation extends the same core-v5 SQLite connection transactionally with four API tables, refuses nonterminal existing work or conflicting partial extension and preserves all existing approvals/attempts/receipts. Verify integrity, old operation identities/counts and the valid API extension afterwards. Do not hand-edit SQLite.
3. Configure only the new local manager process with the existing operator identity path, independently verified known-hosts file and accepted recovery-receipt path/hash: UPDATE_MANAGER_API_SSH_IDENTITY, UPDATE_MANAGER_API_KNOWN_HOSTS, UPDATE_MANAGER_API_RECOVERY_RECEIPT and UPDATE_MANAGER_API_RECOVERY_SHA256. No Railway variables, secrets or Windows-wide environment change is required. Enable UPDATE_MANAGER_COMMERCIAL_API_LIVE=1 only under the separate local activation authorization. No setting was written by this plan.
4. Run the existing source/recovery/native preflight and stop at REVIEW_REQUIRED. GET prepare performs observation and creates an in-memory challenge; it does not create a release attempt or send SIGNAL/REMOVE/DISPATCH. Do not confirm maintenance and do not invoke install during local activation verification. Evidence expires after 30 seconds, so this is capability verification and must be refreshed for actual installation.
5. Require a separate exact-release authorization and users-notified/window-open confirmation before confirm/install. The existing journal records each SIGNAL/REMOVE/DISPATCH claim before transport, unique per attempt/kind, and its one-use permits prevent reissue. Restart or unknown result restores no approval and never continues automatically; preserve the record and diagnose/reconcile it. No automatic retry, redeploy or rollback is permitted.

The current local operator session expires after 15 minutes, independently of a maintenance window of at most 90 minutes. Begin future maintenance with a fresh local session. If it expires mid-operation, do not repeat install; reopen and reconcile the same record under the existing gates.

Local rollback before an API operation: close the opt-in manager process and relaunch without its execution flag, retaining the current journal and DPAPI files. The added extension is not removed and no older SQLite snapshot is restored. Once an API stage was claimed or an external effect is uncertain, keep its dispatch fences and use diagnosis/separate recovery authorization. **10–20 minutes** for local journal/configuration activation plus native preflight, after their authorization and the preceding prerequisites.

## Remaining approvals and estimate

| Remaining gate | Current result | Additional approval / evidence | Active estimate |
| --- | --- | --- | --- |
| Relay server identity | BLOCKED | Authorize sending prepared support request, or obtain an authenticated official key/host-CA response; then approve verified local pin setup | 5–10 min after response; provider delay unknown |
| Candidate publication | READY for approval only | Exact new-ref push authorization; execution-time trigger check | 5–10 min |
| Recovery acceptance/receipt | Pending decision | Exact Commercial profile/local-copy risks and window/expiry review; protected receipt/hash | 5–10 min |
| Local executor/journal and native preflight | Not activated | Separate local activation/migration authorization after SSH/source/recovery gates | 10–20 min including native inspection |
| Maintenance | Not authorized | Exact API-only release, users notified and window open; fresh evidence and existing STOP rules | Decision/scheduling time; no installation in this plan |

Estimated remaining active work to READY FOR INSTALLATION: **25–50 minutes**, plus provider-response and operator-approval/scheduling time. Publication and recovery decisions can progress independently while SSH is blocked. Preparation causes no Commercial downtime. The accepted API and Update Manager tests remain reused. No push, installation, backup creation, hosted configuration change, business-data mutation, SQLite write, executor activation, SSH signal, Stop/Remove, restart, deployment or rollback was performed by this preparation.
