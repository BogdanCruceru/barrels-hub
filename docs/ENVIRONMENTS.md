# Logical environment registry

Never select a target using the word “production” alone. Verify project, service, database identity and explicit authorization together. No live variable values were inspected for this document.

Start with [project orientation](AI-PROJECT-CONTEXT.md). [Instance architecture](INSTANCE-AND-BRANDING-ARCHITECTURE.md) records the approved isolation strategy; [INSTANCE-REGISTRY.md](INSTANCE-REGISTRY.md) distinguishes verified deployment evidence from `UNVERIFIED` current values. The existing identities and deployment evidence below are historical context, not a new live verification.

| Logical environment | Identity / purpose | Safety boundary |
|---|---|---|
| LOCAL | `C:\Dev\barrels-hub`; Web development server + API; PGlite default, optional local PostgreSQL | Developer/test data only. `compose.yaml` is a persistent local convenience service, **not automatically disposable**. |
| DEVELOPMENT/TEST | Railway project `talented-wisdom`, environment named **`production`**, `@barrels/api`, `@barrels/web` | This is logically Development/Test, not Client Production. DB and object-store access still require task-specific authorization. |
| EXISTING CLIENT PRODUCTION | Historically documented at `https://hub.foodstation.ro`, separate client environment/database; current state UNVERIFIED | PROTECTED. Explicit Client Production release/maintenance authorization required. Not accessed or runtime-validated by Slice 3 or this documentation task. |
| REPORT & TRACK COMMERCIAL — planned | Separate Commercial Clean presentation instance; Supabase project NOT YET CREATED / NOT YET INITIALIZED in supplied Slice 6A close-out evidence | Independent deployment, PostgreSQL, Object Storage, secrets and domain. Never reuse or expose client data. See [clean baseline](REPORT-TRACK-COMMERCIAL-CLEAN.md). |
| FUTURE CUSTOMER PRODUCTION — planned | One independently provisioned instance per future customer; no existing resources asserted | Independent deployment/data/storage/secrets/domain and explicit per-instance promotion. No permanent customer-specific code fork. |

These logical classifications are independent of provider environment labels and process `NODE_ENV`. Development/Test, Existing Client Production, Commercial and future customer instances must stay separate. A shared source change reaches an instance only through its explicitly authorized promotion/deployment; inspect automatic deployment triggers before pushing. Planned rows are architecture requirements, not permission to provision resources.

Development/Test public addresses previously supplied in the approved project context: Web `https://barrelsweb-production.up.railway.app/`; API `https://barrelsapi-production.up.railway.app/api/v1`. They are health/navigation references, never restore destinations. Slice 3 performs no live HTTP or provider operations.

## Product profile selection

[Slice 5](SLICE-5-BRANDING-PROFILES.md) is **IMPLEMENTED / DEVELOPMENT/TEST PASS**. Web build-time `VITE_BRAND_PROFILE` and API startup `BRAND_PROFILE` (report filenames only) are non-secret exact selectors: `barrel-hub` or `report-track`; absent defaults to `barrel-hub`, explicitly invalid values fail. Product Owner supplied verification on 2026-09-10 records Web and API SUCCESS at `bc9b126a1c20cff522aff1a37d2918fe67fd17a7`, both selectors absent, and unchanged visible Barrel Hub presentation. LEGACY schema v17 and representative data remained unchanged, with no migration, bootstrap or environment value changes. See the [dated record](INSTANCE-REGISTRY.md#developmenttest-slice-5-close-out).

Existing Client Production retains its legacy intent; this acceptance neither upgrades nor verifies that target. Future isolated Report & Track instances must explicitly set both `VITE_BRAND_PROFILE=report-track` and `BRAND_PROFILE=report-track`, reviewed together during provisioning. The profile is locally validated, but no hosted Report & Track instance is yet deployed; its visual acceptance belongs to that later stage. A Web selection requires a new reviewed build; changing a Caddy runtime variable cannot rebrand existing static files. Do not configure or deploy an instance without separate authorization.

## Managed CLEAN policy and Development/Test boundary

The [Slice 6A candidate](MANAGED-SUPABASE-CLEAN.md) is implemented, disposable security/regression tested and **DEVELOPMENT/TEST LEGACY COMPATIBILITY / HOSTED RUNTIME PASS**. Product Owner supplied independent evidence for application `f4531224ce9e8fb4cfda5cebc94b0bb10086fb62` records API SUCCESS, PostgreSQL connected, schema v17 ready and successful Nest startup. `DATABASE_PROVIDER_PROFILE` was **NOT SET** on the Development/Test API. Keep it absent there: this existing LEGACY target did not select `supabase-clean-v1` or execute CLEAN initialization/bootstrap. Web skipped the application commit and remained active/unchanged. Independent database checks confirmed LEGACY origin, schema 17, 17 ledger rows, one v17 row, unchanged representative counts and zero First Administrator bootstrap audits. See the [dated evidence](INSTANCE-REGISTRY.md#developmenttest-slice-6a-close-out).

`DATABASE_PROVIDER_PROFILE` is **NON-SECRET** and selects only verification policy; it is separate from branding and connection configuration. Explicit managed mode requires the exact `supabase-clean-v1` value and matching initializer/bootstrap binding `providerProfile`. It must not be enabled on Development/Test as a conversion. The future Commercial Supabase project is **NOT YET CREATED / NOT YET INITIALIZED**, and this acceptance is **NOT REAL SUPABASE CERTIFIED**. Separately authorized project creation, read-only fingerprint comparison with STOP on mismatch, dedicated-role provisioning approval, read-only role verification and explicit CLEAN initialization authorization remain required. No live settings were inspected or changed by this documentation task.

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

At the Slice 3 base: user-confirmed API SUCCESS / PostgreSQL connected / v16 ready; Web SKIPPED for the test-only Slice 2 commit. See [current state](PROJECT-CURRENT-STATE.md). No Railway variables, watch paths, provider backup policies, live renewable-session flags or storage activation were re-read. Unknown live state must stay unknown, not inferred from repository defaults.

The later separate manual-stabilization closeout and its differences from earlier pending sign-off/backup records are identified in [project orientation](AI-PROJECT-CONTEXT.md). Earlier dated evidence above is preserved. Neither a historical application SHA nor a documentation commit establishes today's deployed SHA or schema for any instance.
