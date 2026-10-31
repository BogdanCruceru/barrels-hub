# Slice 5 — Report & Track Branding Profiles

**2026-09-10 — IMPLEMENTED / DEVELOPMENT/TEST PASS.** From shared base `88552330359abff6e9785b836dc1538d8d35461f`, original implementation `1b60d78e9f291c7c15fe5178f8124a617539d889` and export correction `bc9b126a1c20cff522aff1a37d2918fe67fd17a7` were promoted by fast-forward and normal push to `feature/task-deadline`. Product Owner supplied evidence records both Web and API SUCCESS at final application `bc9b126a1c20cff522aff1a37d2918fe67fd17a7`. The subsequent documentation close-out advances shared source only, not the deployed Web/API application SHA. See the [dated instance evidence](INSTANCE-REGISTRY.md#developmenttest-slice-5-close-out).

Hosted Web `VITE_BRAND_PROFILE` and API `BRAND_PROFILE` were both **NOT SET**: real missing-selector fallback to `barrel-hub` passed for both services, including API startup. The Product Owner manually confirmed unchanged Barrel Hub logo, OPERATIONS HUB, colors and layout, with no accidental Report & Track product branding. Development/Test remains LEGACY schema 17 with unchanged representative data; no migration, bootstrap or environment value change occurred. This proves the intended default compatibility path. The explicit `report-track` profile has local production build/test evidence; its hosted visual acceptance belongs to later isolated Commercial provisioning and is not a Slice 5 Development/Test failure.

## Product profiles and selection

One codebase; separate deployments, PostgreSQL databases, Object Storage, secrets and domains. Only `barrel-hub` and `report-track` are supported. No customer editor, tenant theme, uploaded customer logo, branding table or new dependency.

| Selector | Timing / consumer | Missing | Explicit invalid |
|---|---|---|---|
| `VITE_BRAND_PROFILE` | Web build: React, root `data-brand`, HTML, manifest, worker push and export fallbacks | `barrel-hub` | Build failure |
| `BRAND_PROFILE` | API startup validation; consumed only by XLSX filename generators | `barrel-hub` | Configuration failure before DB/worker lifecycle hooks |

These are non-secret public identifiers, accepting the exact strings above. Empty, whitespace, unsupported case and unknown values are invalid; no inferred selection from hostname, database, organization, branch or customer. The Web Docker build defaults its argument to `barrel-hub` and forwards the selection before Vite runs. It is not a Caddy runtime theme setting. Web and API selection must agree in a later authorized instance promotion; no new discovery endpoint or contract is added.

[Web profiles](../apps/web/src/branding.ts) are static typed presentation data. [API report branding](../apps/api/src/reporting/report-branding.ts) is an eager provider registered in ReportingModule. The real AppModule test rejects an invalid selector during construction, before ordinary lifecycle startup. Brand selection does not provision users or initialize a database. This candidate contains no CLEAN initializer or first-Administrator entrypoint.

No role, authorization, Location access, Membership, Management Scope, API target, database, Storage, migration, initialization, bootstrap or business data selection depends on branding. Technical `barrels` identifiers, auth headers/cookies, browser coordination keys, worker cache/grouping IDs, migration locks, buckets and `Barrels Pub` business data remain intact.

## Visible identity and limited styling

| Surface | Barrel Hub | Report & Track |
|---|---|---|
| Login / browser / full PWA / task push title | `Barrels Hub` | `Report & Track` |
| Session connection copy | `Barrel Hub` | `Report & Track` |
| Authenticated header | `OPERATIONS HUB`, existing compact logo | Existing Report & Track logo beside the signed-in user; no separate text label |
| Login supporting copy | `Taskuri, cereri și decizii într-un singur loc.` | `Report. Assign. Resolve. Verify.` |
| PWA short name | `Barrels` | `R&Track` |
| PWA description | `Platforma operațională Barrels` | Approved tagline |
| Export prefix | `barrel-hub` | `report-track` |

The full approved logo is used on the unchanged light Login/recovery panel. The 2026-09-12 header update uses a separate transparent PNG within a compact 64px box (56px at widths up to 719px) beside the signed-in user's name, with meaningful alternative text and no separate header label or tagline text. Barrel Hub's header is unchanged. Home wording, action order, setup guidance, routes, forms, PIN mechanics and authorization are unchanged. The long Romanian marketing positioning is not inserted into operational UI.

The existing stylesheet remains the default; a scoped `[data-brand="report-track"]` token/override layer changes identity presentation only. No cloned stylesheet or full redesign. Legacy rules, warm colors, assets and layout are retained. Report & Track uses a cool background, white panels, blue primary actions, navy header, restrained shadows and existing responsive structure. The three Home actions retain order/function and use navy, blue and dark green. Read/selected/editing and operational error/status distinctions remain visible.

| Approved token | Exact value |
|---|---|
| `--rt-navy` | `#063A78` |
| `--rt-navy-deep` | `#031E46` |
| `--rt-blue` | `#0B63CE` |
| `--rt-green` | `#00A94F` |
| `--rt-green-strong` | `#08753B` |
| `--rt-background` | `#F5F8FC` |
| `--rt-surface` | `#FFFFFF` |
| `--rt-border` | `#D9E3F0` |
| `--rt-text` | `#10233D` |
| `--rt-text-muted` | `#5E708A` |

No approved token value was adjusted. Bright green is a small positive accent, not a white-text button background. Dark green supports white text; Home card labels do not use reduced text opacity in Report & Track. Decorative cool borders use `--rt-border`; form-control boundaries use the darker approved muted token for contrast. Focus uses blue on light backgrounds and white on the dark header. Existing operational warning/error colors are not relabeled or normalized into brand colors.

Calculated contrast against white: navy 11.15:1, deep navy 16.43:1, blue 5.69:1, dark green 5.80:1 and muted text 5.05:1. Muted text against the cool background is 4.74:1. Bright green against white is 3.09:1, so it is not used for white-text action surfaces. These are token-pair calculations, not a claim of a complete rendered-page accessibility audit.

## Approved assets

The supplied master initially had the duplicated filename suffix `report-track-logo.png.png`. Only that filename was corrected to the approved path; its bytes are unchanged. Master: [report-track-logo.png](../apps/web/public/branding/report-track/report-track-logo.png), **1254 × 1254**, **1,134,641 bytes**, SHA-256:

`D06B34720DF858F66F2B4E8060547E8E4242252C8F3A845A9AAE24E93127BEEC`

The header-only [report-track-logo-transparent.png](../apps/web/public/branding/report-track/report-track-logo-transparent.png) derives from the separately supplied navy-background `Sigla Report&Track.png` (source SHA-256 `6BE492CEFA1C89A5387655DD312ED885D93364A9FECD2EC4D530AF03548EDFC0`). Local deterministic color/spatial masking and edge unmatting remove the background, retain the artwork and its shadows, and crop without resizing. No generative AI or redraw is used. The result is **980 × 1048, RGBA**, with 581,300 fully transparent pixels and zero RGB values beneath alpha zero; partial alpha preserves antialiasing and shadows. The supplied source, Login/recovery master and all icons remain unchanged. Visual acceptance is still required before promotion.

Icons were generated using existing local Pillow/Lanczos tooling, without a project dependency. Regular icons fit the full artwork on white without cropping/distortion. Maskable icons fit the entire source square inside the central circle of radius 40% of canvas size: artwork squares are 108 pixels at 192 and 289 pixels at 512. This conservative padding preserves all artwork through the common safe zone; small master lettering is necessarily reduced. Real-device legibility remains a visual acceptance item, not permission to redraw the approved artwork.

| File | Dimensions | Bytes | SHA-256 |
|---|---|---:|---|
| [Regular 192](../apps/web/public/branding/report-track/report-track-192x192.png) | 192 × 192 | 36,217 | `698DF7EC0DBF0AF707C777F006FCC08E297759E6AE8C9CEA08EA49DED4A062EE` |
| [Regular 512](../apps/web/public/branding/report-track/report-track-512x512.png) | 512 × 512 | 236,428 | `107BB40155D591D252DF9F856F05C2FD054F10EC63E95ECC786114998FC72381` |
| [Maskable 192](../apps/web/public/branding/report-track/report-track-maskable-192x192.png) | 192 × 192 | 13,723 | `12303517FCC719C55096FF4DC09D039BBA61347C79A23752F9191DC749554B39` |
| [Maskable 512](../apps/web/public/branding/report-track/report-track-maskable-512x512.png) | 512 × 512 | 86,388 | `67AD55F48A1F92681725C337A0FA025788570E6EB0E5D401497FA3435E52004D` |

All five legacy images remain at their original paths and bytes. Each profile's regular 192 image supplies favicon, Apple touch and push icon.

## HTML, PWA, push and exports

Build-time HTML sets title, favicon, Apple touch icon, theme color and the explicit root brand before rendering. The same validated selection is supplied to the separately compiled worker. Report & Track theme/background metadata follows navy-deep/cool-background; legacy metadata is unchanged.

There is one manifest and one worker. Manifest `id`, `scope`, `start_url` and `display` remain unchanged. The existing prompt-based worker update, revision-derived cache names, old-cache cleanup, safe notification click targets and API exclusion remain intact. Precache filtering excludes inactive brand artwork; files remain available in public output, without replacing legacy assets. No new runtime cache, offline navigation fallback or second worker is introduced.

Task push title/icon follows the Web profile. Request titles/bodies stay generic, and internal notification tags stay unchanged. API push payloads and delivery authorization are unchanged.

The API still emits its configured profile's XLSX filenames; report bytes/content generation, authorization, metadata, timestamps and query behavior are unchanged. Correction commit `bc9b126a1c20cff522aff1a37d2918fe67fd17a7` makes the active Web profile own the visible browser filename. After the existing report-specific parsing/sanitization, a safe matching-profile filename is preserved; a recognized opposite-product prefix uses the active profile's safe fallback. Prefix recognition is case-insensitive for filenames only; exact selector validation is unchanged. This does not modify the Blob or XLSX bytes.

| Active Web profile | Opposite received prefix | Task fallback | Request fallback |
|---|---|---|---|
| `report-track` | `barrel-hub-` | `report-track-taskuri.xlsx` | `report-track-requests.xlsx` |
| `barrel-hub` | `report-track-` | `barrel-hub-taskuri.xlsx` | `barrel-hub-requests.xlsx` |

Unknown non-brand filenames keep pre-Slice-5 behavior: Task accepts otherwise safe XLSX names; Request's strict recognized-prefix pattern uses its existing fallback. Task decoding, separator/control removal and extension checks remain unchanged; Request does not loosen its pattern. The mismatch check never trusts raw Content-Disposition. Selector mismatch remains an operational configuration error and promotion gate, but no longer exposes a recognized opposite-product prefix in the browser filename; it never selects another API/data target or changes the resolved Web profile. The correction is included in the accepted Development/Test application above; mismatch coverage remains local synthetic evidence.

## Local validation and remaining acceptance

Validation evidence is recorded in the [MVP test gate](MVP-TEST-GATE.md#report-and-track-slice-5-branding-gate). Local checks cover resolver/default/invalid behavior, production-component identity, semantic styling/scoping, contrast, HTML/manifest/icon dimensions, compiled-worker notifications, report filenames and invalid API startup ordering. No live database or Client Production is a test target; full API tests use fresh owned disposable PostgreSQL clusters and local PGlite fixtures.

CSS retains mobile structure and limits the logo width, including 320/360/390 constraints. Automated DOM/CSS assertions do not certify browser geometry or installed-app behavior. The accepted hosted Development/Test observations above prove the default Barrel Hub presentation, not an exact-width or installed-PWA matrix. During later isolated Report & Track hosted acceptance, the Product Owner must verify at 320, 360, 390 and desktop: no mandatory horizontal scroll, readable header/navigation, reachable primary actions, modest logo size, correct Login/recovery styling, unchanged workflows and both fresh-install/update PWA identity. Browser/OS manifest update timing is distinct from worker activation; do not promise immediate icon/name replacement on every installed device.

Development/Test is accepted as `barrel-hub` via missing selectors. The explicit `report-track` Web build and API filename behavior passed locally. Commercial Report & Track is **NOT yet deployed**; hosted visual acceptance belongs to its later isolated infrastructure/provisioning stage. This remaining commercial work does not invalidate Slice 5 Development/Test PASS. Any temporary hosted visual target requires separate isolated-instance authorization. Do not test branding by toggling Client Production.

The accepted tests and build matrix in the test gate are preserved, including 48 fresh synthetic export checks before promotion; no application suites were rerun for this documentation-only close-out. No database migration, bootstrap, contract change, new dependency or environment value change was introduced by Slice 5. No live database, Storage, Railway configuration or Client Production was accessed or changed during close-out; no manual deployment was performed. Its README/docs-only push is expected to skip both services, leaving application `bc9b126a1c20cff522aff1a37d2918fe67fd17a7` active; that skip is an expectation, not new runtime evidence. After close-out, manually refresh the mirrored context, instance architecture and Commercial Clean ChatGPT Project Sources. Synchronization is not automatic.
