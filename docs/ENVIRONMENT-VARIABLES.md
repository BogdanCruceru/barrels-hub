# Environment-variable inventory and safe policy records

Derived from tracked code/config at the [base checkpoint](PROJECT-CURRENT-STATE.md). No live Railway/Supabase variable values were read by repository inspection. Dated user-supplied validation records may include non-secret policy values; secret contents are never recorded. No tracked `.env.example`/`.env.template` or pre-existing operational scripts were found. Do not open local `.env` files to populate this inventory.

R = runtime; B = build; T = test/operations process. “Public” means non-secret configuration, not necessarily something to publish. URLs, paths and user allowlists can still be sensitive operational information. All actual secret values belong in protected operator/hosting configuration, never Web builds, Git, command transcripts or chats.

## API and Web

| Name | Component / phase | Requirement | Classification | Purpose |
|---|---|---|---|---|
| `DATA_STORE` | API R | Optional, defaults to PGlite | Public | Select PostgreSQL/PGlite/memory; memory is nonpersistent |
| `DATABASE_URL` | API R | Required for PostgreSQL | Secret | Application DB credentials/target; never reused as a disposable test URL |
| `PGLITE_DATA_DIR` | API R | Optional | Public/path | Persistent local database directory, relative to process cwd if not absolute |
| `NODE_ENV` | API R / Docker | Explicit local dev/test for local fallback; Docker API sets production | Public | JWT/demo/renewable security behavior; logical Development/Test does not imply development mode |
| `JWT_SECRET` | API R | Required outside explicit development/test | Secret | Legacy JWT signing, minimum 32 UTF-8 bytes, no exterior whitespace/control characters; no known development fallback outside dev/test |
| `DEMO_USERS_ENABLED` | API R | Optional, disabled by default | Public | Explicit local demo provisioning, rejected outside development/test |
| `PORT` | API/Web R | Optional locally; hosting supplies it | Public | Listener port; API precedence over API_PORT; Caddy serving port |
| `API_PORT` | API R | Optional | Public | API fallback port |
| `WEB_ORIGIN` | API R | Required appropriately for deployment | Public | CORS origins; not renewable refresh origin policy |
| `BLOCKAGE_INITIAL_REVIEW_HOURS` | API R | Optional | Public | Positive elapsed-hour interval for initial blockage reevaluation |
| `VITE_API_URL` | Web B | Set correctly for the deployment; normally `/api/v1` with the same-origin customer proxy | Public | Web API base URL; embedded into the bundle |
| `VITE_AUTH_RENEWABLE_SESSIONS_MODE` | Web B | Optional, dormant default | Public | Explicit enabled/pilot selection; unknown values use legacy |
| `API_PROXY_UPSTREAM` | Caddy R | Required for configured API proxy | Public/internal target | Same-origin forwarding to that instance's internal API service; not a browser secret |

Sources: [main](../apps/api/src/main.ts), [DatabaseService](../apps/api/src/database/database.service.ts), [JWT config](../apps/api/src/auth/auth.module.ts), [identity](../apps/api/src/auth/identity.service.ts), [Web API](../apps/web/src/api.ts), [Docker Web](../Dockerfile.web), [Caddy](../Caddyfile).

For customer instances using the same-origin Web proxy architecture, `VITE_API_URL` should normally be `/api/v1`, and `API_PROXY_UPSTREAM` should point to that instance's internal Railway API service. Do not copy an internal Railway hostname from Client Owners into another instance; each instance has its own service target. `VITE_API_URL` and `VITE_AUTH_RENEWABLE_SESSIONS_MODE` are browser/build-time values. `API_PROXY_UPSTREAM` is runtime Web-proxy configuration.

## Renewable sessions — separate activation, not enabled by this slice

All below are API runtime settings. Missing/disabled activation does not require active-session secrets; an enabled/pilot deployment must satisfy [SessionActivation](../apps/api/src/auth/session.activation.ts) and [SessionConfig](../apps/api/src/auth/session.config.ts). Do not independently rotate one key without a session compatibility/revocation plan.

| Name | Requirement | Classification | Purpose |
|---|---|---|---|
| `AUTH_RENEWABLE_SESSIONS_MODE` | Optional, disabled default | Public | API disabled/pilot/enabled mode |
| `AUTH_RENEWABLE_PILOT_USER_IDS` | Required in pilot | Sensitive non-secret identifiers | Explicit UUID allowlist; never wildcard; do not list actual IDs here |
| `AUTH_RENEWABLE_ALLOWED_ORIGINS` | Required when active | Public | Exact credentialed refresh/logout origins |
| `AUTH_RENEWABLE_ACCESS_JWT_SECRET` | Required when active | Secret | Canonical base64url signing key, minimum decoded length checked |
| `AUTH_RENEWABLE_ACCESS_TTL_SECONDS` | Required when active | Public | Positive short access-token lifetime |
| `AUTH_REFRESH_HMAC_KEYS_JSON` | Required when active | Secret | Versioned canonical base64url HMAC keys; retain required old versions during rotation |
| `AUTH_REFRESH_HMAC_CURRENT_KEY_VERSION` | Required when active | Public | Select current key version |
| `AUTH_REFRESH_IDLE_TTL_SECONDS` | Required when active | Public | Idle session expiration |
| `AUTH_REFRESH_ABSOLUTE_TTL_SECONDS` | Required when active | Public | Absolute lifetime, not below idle TTL |
| `AUTH_REFRESH_GRACE_SECONDS` | Required when active | Public | Refresh concurrency grace, not above idle TTL |
| `AUTH_SESSION_MAX_ACTIVE_FAMILIES` | Required when active | Public | Per-user active-family bound |
| `AUTH_SESSION_HISTORY_RETENTION_DAYS` | Optional | Public | Optional history-cleanup policy input; not proof of a scheduled production cleanup job |
| `AUTH_SESSION_CLEANUP_BATCH_SIZE` | Optional | Public | Optional cleanup batch input |

See [renewable session behavior and the Client Owners validation](12-renewable-web-auth-dormant.md). API and Web mode must be coordinated. The repository records names and safe policy values only; actual secret contents are never documented.

### Validated Client Owners policy — 2026-09-17

The following non-secret values were validated for Client Owners at `https://hub.foodstation.ro`:

| Variable | Validated value |
|---|---|
| `VITE_API_URL` | `/api/v1` |
| `VITE_AUTH_RENEWABLE_SESSIONS_MODE` | `enabled` |
| `AUTH_RENEWABLE_SESSIONS_MODE` | `enabled` |
| `AUTH_RENEWABLE_ACCESS_TTL_SECONDS` | `900` |
| `AUTH_REFRESH_IDLE_TTL_SECONDS` | `604800` |
| `AUTH_REFRESH_ABSOLUTE_TTL_SECONDS` | `2592000` |
| `AUTH_REFRESH_GRACE_SECONDS` | `30` |
| `AUTH_SESSION_MAX_ACTIVE_FAMILIES` | `10` |
| `AUTH_RENEWABLE_ALLOWED_ORIGINS` | `https://hub.foodstation.ro` |
| `AUTH_REFRESH_HMAC_CURRENT_KEY_VERSION` | `1` |

`AUTH_RENEWABLE_ACCESS_JWT_SECRET` and `AUTH_REFRESH_HMAC_KEYS_JSON` are instance-specific secrets. Their contents belong only in protected environment-secret storage, must never be committed to Git, and must not be copied between customer instances unless a documented key-rotation or recovery procedure explicitly requires it. `API_PROXY_UPSTREAM` is also instance-specific infrastructure configuration and must not be copied blindly; the Client Owners value is recorded in the dated incident record, not as a cross-instance default.

## Attachments and push

| Name | Component / phase | Requirement | Classification | Purpose |
|---|---|---|---|---|
| `ATTACHMENTS_ENABLED` | API/worker R | Optional, disabled default | Public | Load S3 and Sharp processing/cleanup runtime |
| `SUPABASE_STORAGE_S3_ENDPOINT` | API R | Required with attachments | Public endpoint | Validated Supabase Storage S3 endpoint, not PostgreSQL URL |
| `SUPABASE_STORAGE_S3_REGION` | API R | Required with attachments | Public | S3 region |
| `SUPABASE_STORAGE_S3_ACCESS_KEY_ID` | API R | Required with attachments | Secret credential identifier | Explicit S3 credential; not browser anon/service-role auth |
| `SUPABASE_STORAGE_S3_SECRET_ACCESS_KEY` | API R | Required with attachments | Secret | Explicit S3 secret |
| `WEB_PUSH_ENABLED` | API R | Optional, disabled default | Public | Subscription/public-key availability |
| `WEB_PUSH_DELIVERY_ENABLED` | API/worker R | Optional, disabled default | Public | Delivery/scanning worker switch |
| `VAPID_PUBLIC_KEY` | API R → Web | Required for push | Public | Subscription encryption application-server key |
| `VAPID_PRIVATE_KEY` | API R | Required for delivery | Secret | VAPID signing key, server only |
| `VAPID_SUBJECT` | API R | Required for delivery | Public contact | Valid sender contact URI; use a non-personal approved contact |
| `PUSH_DELIVERY_BATCH_SIZE` | worker R | Optional | Public | Delivery batch limit |
| `PUSH_DELIVERY_LEASE_SECONDS` | worker R | Optional | Public | Claim lease duration |
| `PUSH_MAX_ATTEMPTS` | worker R | Optional | Public | Retry bound |
| `PUSH_RETRY_BASE_SECONDS` | worker R | Optional | Public | Backoff base |
| `PUSH_RETRY_MAX_SECONDS` | worker R | Optional | Public | Backoff ceiling |
| `PUSH_SCAN_INTERVAL_SECONDS` | worker R | Optional | Public | Scan cadence |
| `PUSH_TTL_SECONDS` | worker R | Optional | Public | Provider TTL |

Sources: [attachment configuration](../apps/api/src/attachments/attachments.config.ts), [S3 adapter](../apps/api/src/attachments/supabase-object-storage.adapter.ts), [push config](../apps/api/src/push/push-delivery.config.ts), [sender](../apps/api/src/push/web-push.sender.ts).

## Build/local tooling and tests

| Names | Component / phase | Requirement / classification / purpose |
|---|---|---|
| `SHARP_FORCE_GLOBAL_LIBVIPS` | API Docker B | Docker build setting, public; forces compiled HEIC-capable libvips path |
| `POSTGRES_DB`, `POSTGRES_USER` | Docker local T | Non-secret local initialization names; do not copy a live target into test commands |
| `POSTGRES_PASSWORD` | Docker local T | Secret for password-authenticated local services; do not copy compose convenience credentials into docs/live hosts |
| `POSTGRES_HOST_AUTH_METHOD` | Disposable Docker T | Public but security-critical; helper uses temporary loopback-only trust, never a live recommendation |
| `BH103_POSTGRES_URL` | API T | Secret-capable URL; session/processing and fallback test roots |
| `BH103_V9_POSTGRES_URL` | API T | Disposable v9 attachment root |
| `BH103_CLEAN_START_POSTGRES_URL` | API T | Disposable full clean-start root |
| `BH103_V12_POSTGRES_URL`, `BH103_V13_POSTGRES_URL`, `BH103_V14_POSTGRES_URL`, `BH103_V15_POSTGRES_URL`, `BH103_V16_POSTGRES_URL` | API T | Disposable version-specific roots |
| `BH103_ADMIN_ATOMIC_POSTGRES_URL` | API T | Disposable Admin User atomicity root |
| `BH103_LINKED_APPROVALS_POSTGRES_URL` | API T | Disposable linked approval root |
| `BH103_REQUEST_REPORT_POSTGRES_URL` | API T | Disposable Request reporting root |
| `BH103_TASK_READ_POSTGRES_URL` | API T | Disposable Task visibility root |
| `BH104_REQUEST_AUTH_POSTGRES_URL` | API T | Disposable Request authorization root |
| `BH103_ROLE_BOOTSTRAP_POSTGRES_URL` | API T | **Required fresh separate disposable cluster** for real cross-root harness regression; not the shared migration cluster |
| `BH103_V11_ALLOW_REMOTE_POSTGRES_TEST` | API T | Security-sensitive opt-in in v11 fixture; keep unset for standard local gate |
| `BH103_HEIC_SAMPLE_PATH`, `BH103_IPHONE_HEIC_PATH` | API T | External local fixtures; optional two pre-existing HEIC skips without them |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_PROFILE` | Adapter test T | Ambient credential-chain rejection tests only; not substitutes for explicit Supabase S3 settings |

All `BH*POSTGRES_URL` values are target-sensitive and may contain credentials; inventory records names only. [Gate procedure](MVP-TEST-GATE.md) deliberately uses credential-free loopback URLs for owned disposable containers. Test `ConfigService` object keys are not necessarily live deployment settings. Library-provided environment variables are not an exhaustive application configuration API.

Backup tooling uses standard libpq names `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, `PGPASSWORD` or protected `PGPASSFILE`, `PGSSLMODE`, and where required `PGSSLROOTCERT`. These are operations-process settings, not new Barrel Hub runtime features. `PGPASSWORD`/passfile contents are secrets; never echo them. Docker CLI may read `DOCKER_HOST`/`DOCKER_CONTEXT`; the restore helper rejects a host override and requires a local socket context.
