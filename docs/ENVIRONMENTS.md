# Logical environment registry

Never select a target using the word “production” alone. Verify project, service, database identity and explicit authorization together. No live variable values were inspected for this document.

| Logical environment | Identity / purpose | Safety boundary |
|---|---|---|
| LOCAL | `C:\Dev\barrels-hub`; Web development server + API; PGlite default, optional local PostgreSQL | Developer/test data only. `compose.yaml` is a persistent local convenience service, **not automatically disposable**. |
| DEVELOPMENT/TEST | Railway project `talented-wisdom`, environment named **`production`**, `@barrels/api`, `@barrels/web` | This is logically Development/Test, not Client Production. DB and object-store access still require task-specific authorization. |
| CLIENT PRODUCTION | `https://hub.foodstation.ro`, separate active environment/database | PROTECTED. Explicit Client Production release/maintenance authorization required. Historical Slice 3 evidence is not live evidence; the dated Client Owners session-stability validation below is a later user-supplied production record. |

Development/Test public addresses previously supplied in the approved project context: Web `https://barrelsweb-production.up.railway.app/`; API `https://barrelsapi-production.up.railway.app/api/v1`. They are health/navigation references, never restore destinations. Slice 3 performs no live HTTP or provider operations.

## Local start

From repository root with the declared Node/pnpm toolchain and installed dependencies:

```powershell
pnpm install --frozen-lockfile
$env:NODE_ENV = 'development'
pnpm dev
```

This is a local-only example, not an instruction to change Railway `NODE_ENV`. Demo users remain off unless explicitly enabled for local testing. Provision identities separately where appropriate; no production PINs or default credential values belong in this guide.

Web defaults to port 5173; API to 3000 with `/api/v1`. `PORT` takes precedence over `API_PORT`. PGlite path is relative to the API process working directory; do not assume root `data/` when using pnpm's package working directory. PostgreSQL requires explicit data-store configuration and a protected connection string. See [variables](ENVIRONMENT-VARIABLES.md).

## Disposable versus local persistent

The [restore helper](../scripts/disposable-restore-drill.cjs) creates its own fresh local containers, labeled by run ID, with ephemeral data and loopback-only randomly assigned ports. It never adopts `compose.yaml`, `DATABASE_URL`, a supplied dump or a live DB URL. Local trust authentication is confined to that short-lived drill; do not copy it into live infrastructure.

The test harness additionally requires test-named URLs; role bootstrap requires a local cluster explicitly marked `bh103.disposable_cluster=on`. A localhost tunnel is not proof that a real database is disposable. Only provision that marker on owned test clusters.

## Deployment evidence

### Accepted Client Production v18 + Slice C — recorded 2026-10-04

Previously verified Client-only target: Railway `barrels-hub-owners` / `production`, Web `barrels-hub-owners-web`, API `barrels-hub-owners-api`, public Client domain `https://hub.foodstation.ro`, source branch `owners-release`. Accepted Web/API source SHA `c1ac7aa100aa8e67ae652fdf8326316dbb03bf1c`: both automatic deployments SUCCESS; API health, Web root/current JS HTTP 200; persistent PostgreSQL, schema v18 after normal v16→v17→v18 startup. Client branding, renewable auth and same-origin `/api/v1` routing retained; no CLEAN/provider/bootstrap activation. Product Owner manual acceptance PASS. Deployment IDs and recovery boundary are in [current state](PROJECT-CURRENT-STATE.md) and [backup/restore](BACKUP-RESTORE.md).

This documentation-only task does not access any live environment, change variables/configuration, push `owners-release` or deploy. Development/Test and other instances remain separate; this record is not authorization for future operations.

At the Slice 3 base: user-confirmed API SUCCESS / PostgreSQL connected / v16 ready; Web SKIPPED for the test-only Slice 2 commit. See [current state](PROJECT-CURRENT-STATE.md). No Railway variables, watch paths, provider backup policies, live renewable-session flags or storage activation were re-read. Unknown live state must stay unknown, not inferred from repository defaults.

## Client Owners session-stability validation — 2026-09-17

User-supplied production evidence for `https://hub.foodstation.ro` records a renewable-session stability PASS after changing the Web build API base to `/api/v1` and redeploying Web. The API and Web renewable modes remained enabled; the existing Client Owners internal proxy target remained instance-specific. After a 15-minute access-token expiry, same-host `POST /api/v1/auth/refresh` returned HTTP 200, followed by successful `GET /api/v1/me`; authenticated Tasks, Inbox, notification summary and subsequent refreshes also succeeded.

Client schema remained v16 and no migration was required. This repository documentation commit records the supplied evidence; it does not itself access or modify Client Production. See the detailed [renewable-session incident and rollback record](12-renewable-web-auth-dormant.md#client-owners--incident-și-validare-production-2026-09-17).
