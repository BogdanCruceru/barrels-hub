# Safe operational troubleshooting

Always start with [logical environment](ENVIRONMENTS.md), source/deployed SHA and authorization for the diagnostic action. Redact tokens, cookies, signed URLs, personal payloads and database credentials. No real Task write or export is a health test. A proposed fix below still requires separate change approval.

| Symptom | Evidence / likely cause | Safe test | Authorized fix / verification |
|---|---|---|---|
| API does not start | Exit/startup log and deployed SHA; missing validated config, dependency load or DB issue | Read targeted startup errors, not environment dumps | Correct confirmed config/dependency through review; confirm startup and health |
| PostgreSQL connection failure | `DATA_STORE`, expected target identity, redacted connection error | Authorized network/certificate check; do not try random credentials | Correct networking/credentials/TLS; startup must report PostgreSQL connected |
| Health 200 but DB concern | Health reflects storage mode, not a fresh SELECT | Read startup logs; separately authorize a DB connectivity probe if needed | Confirm connection/error recovery; do not infer it from 200 alone |
| Schema mismatch | Startup invariant error or incompatible code SHA | Inspect migration implementation and approved checkpoint; no ledger writes | Stop rollout, assess code/schema/backup compatibility; do not delete marker rows |
| Railway deployment failed | Correct project/service source SHA and build/startup logs | Read failure stage; do not manually redeploy while auto-deploy is running | Repair through reviewed change; confirm exact deployed SHA and successful status |
| Web/API mismatch | Web build asset, deployed API SHA, expected skip/watch-path behavior | Read HTML/main JS status; verify API base/proxy configuration names | Coordinate compatible versions; API_PROXY_UPSTREAM is runtime, VITE_* is build-time |
| Login/session issue | 401 versus 403 versus 503, API/Web legacy/renewable mode, safe error code | Existing normal session only; never extract credentials/JWT to chat | 401 may require login; 403 is capability denial; 503 is dependency failure, not revocation proof. Verify renewable origin/proxy/key policy before activation |
| Missing environment setting | Safe validation error, variable **name**, phase | Compare [inventory](ENVIRONMENT-VARIABLES.md) with authorized configuration privately | Set correct component/phase; do not enable demos or weaken JWT to bypass validation |
| Attachment unavailable | Feature flag, sanitized storage/processing error, target authorization | Read metadata/error classification; no real uploads/deletes | Confirm S3 endpoint/region/credentials privately, bucket privacy, Sharp/libvips packaging; verify separately authorized synthetic upload in isolation |
| Push missing/repeating | Worker flag, cutover/dedup/lease state, safe provider error category | Targeted logs; don't trigger an event intentionally without authorization | Correct subscription/VAPID/config or retry issue; do not broadly replay/delete outbox rows |
| pg_dump failure | Exit status, client/server version, disk/permission errors | Read redacted stderr, file size and archive catalog | Preserve failed artifact separately, correct cause and take new timestamped backup; do not bless partial files |
| pg_restore failure | Version/role/extension/ownership mismatch, constraint error | Isolated target only, exit-on-error; inspect trusted archive metadata | Discard only the owned failed disposable target, fix recovery plan, restore into a fresh target; never add --clean against live data |
| Restore passes but images absent | DB metadata exists, object archive missing | Compare expected object manifest in isolated storage | Separate object recovery/reconciliation; DB restore cannot reconstruct bytes |
| Cross-root harness fails | Missing dedicated fresh role cluster/marker, roles already present | Read [test gate](MVP-TEST-GATE.md); inspect only owned disposable resources | Provision fresh cluster with dedicated variable; do not skip assertion or reset shared roles |

Read-only Git checks and release escalation: [release/rollback](RELEASE-ROLLBACK.md). Recovery details and cleanup boundaries: [backup/restore](BACKUP-RESTORE.md).
