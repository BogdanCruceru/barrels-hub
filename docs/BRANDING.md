# Branding

**17 December 2026 · local candidate.** [Barrels DEV](DEVTEST-PWA-IDENTITY.md) changes only the installed name and icons on explicit Development/Test Web builds. The following Slice 5 record describes the historical baseline.

**Status: Slice 5 IMPLEMENTED / DEVELOPMENT/TEST PASS, 2026-09-10.** Web and API are SUCCESS at application `bc9b126a1c20cff522aff1a37d2918fe67fd17a7`; both selectors were absent, proving the hosted `barrel-hub` fallback. The Product Owner visually confirmed unchanged legacy artwork, OPERATIONS HUB, colors and layout, with no accidental Report & Track branding. The explicit Report & Track profile remains locally validated; its hosted visual acceptance belongs to later isolated Commercial provisioning. See the [implementation guide](SLICE-5-BRANDING-PROFILES.md) and [dated evidence](INSTANCE-REGISTRY.md#developmenttest-slice-5-close-out).

## Approved commercial identity

Product name: **Report & Track**

Tagline: **Report. Assign. Resolve. Verify.**

Romanian commercial message:

> Problemele din locațiile tale nu se mai pierd în WhatsApp.
> Fiecare are responsabil, termen, dovadă și verificare.

## Existing customer identity

Existing customer brand: **Barrel Hub**. Preserve the exact legacy presentation by default. Slice 5 Development/Test acceptance does not authorize a Client Production release or certify its current runtime state.

At the [recorded source observation](AI-PROJECT-CONTEXT.md), legacy presentation includes `Barrels Hub` for the login/browser/PWA name, `Barrel Hub` in session-unavailable copy, `Barrels` as the PWA short name, `Barrels Pub` logo/alternative text, `OPERATIONS HUB` and existing export filenames. Do not normalize these differences or replace shared assets as a documentation or global rename operation.

## Implemented product profiles

| Profile identity | Intended use | Default and status |
|---|---|---|
| `barrel-hub` | Existing legacy presentation | Default when selection is absent; existing presentation preserved |
| `report-track` | Commercial Report & Track presentation | Source/assets and explicit local build/tests PASS; hosted instance NOT yet deployed, visual acceptance deferred to isolated Commercial provisioning |

Web uses non-secret build-time `VITE_BRAND_PROFILE`; API uses non-secret startup `BRAND_PROFILE` only for report filenames. Both runtime profiles remain `barrel-hub` or `report-track`. Only the Web build also accepts `barrel-hub-dev`, which resolves to `barrel-hub` plus Development/Test installation metadata. Absence defaults to `barrel-hub`; explicit empty, whitespace, wrong-case or unknown values fail. API validation occurs during provider construction before database/worker lifecycle hooks. No general white-label administration platform is approved.

A future isolated Report & Track instance must explicitly set both `VITE_BRAND_PROFILE=report-track` and `BRAND_PROFILE=report-track`, reviewed together during authorized provisioning. Development/Test exercised genuine absence of both selectors; no environment values were changed for this promotion.

The Web profile consistently controls application name, logo/alternative text, favicon/app icons, browser title, HTML/PWA metadata, brand colors, push presentation and branded export filenames. Preserve default behavior. Add organization-facing support identity only when a corresponding product surface is approved. Branding never changes data access or infrastructure targets.

## Assets and integration points

The selected Report & Track visual identity is supplied by the Product Owner. **Do not create, approximate or replace the selected logo.** Slice 5 preserves the [approved master](../apps/web/public/branding/report-track/report-track-logo.png) byte-for-byte and generates regular/maskable icons with existing local image tooling. Checksums, dimensions and the full palette are recorded in the [Slice 5 guide](SLICE-5-BRANDING-PROFILES.md#approved-assets).

Commercial assets are separate files under `apps/web/public/branding/report-track/`. Existing [legacy public assets](../apps/web/public/) remain intact at their original paths. Report & Track uses the full logo on a light Login/recovery panel and a text-only compact header, `REPORT & TRACK`.

Both profiles supply regular and maskable PNG app icons at 192 × 192 and 512 × 512. The regular 192 icon also serves favicon, Apple touch and push uses. The DEV installation overrides only Apple touch and the manifest icons and names. Report & Track preserves the entire master aspect ratio on white; maskable artwork fits inside the common central safe circle. Its installed name is `Report & Track`, short name `R&Track`; Login supporting copy and manifest description use the approved tagline. The longer Romanian positioning remains marketing copy, not normal application UI.

| Surface | Current source |
|---|---|
| Login, recovery and header | [LoginPage](../apps/web/src/LoginPage.tsx), [App](../apps/web/src/App.tsx), [AppShell](../apps/web/src/AppShell.tsx) |
| Browser/PWA identity | [HTML](../apps/web/index.html), [manifest](../apps/web/src/pwa-manifest.ts), [Vite configuration](../apps/web/vite.config.ts) |
| Theme and layout | [styles.css](../apps/web/src/styles.css) |
| Push presentation | [push-payload.ts](../apps/web/src/push-payload.ts), [service worker](../apps/web/src/sw.ts) |
| Export naming | [Task XLSX](../apps/api/src/reporting/reporting-xlsx.service.ts), [Request XLSX](../apps/api/src/reporting/request-reporting-xlsx.service.ts), [Web filename handling](../apps/web/src/api.ts) |

The API emits its configured profile's filenames. Correction `bc9b126a1c20cff522aff1a37d2918fe67fd17a7` makes Web Task and Request exports preserve safe matching-profile filenames and replace a recognized opposite-product prefix with the active Web profile's existing safe fallback after existing parsing/sanitization. Download bytes are unchanged. Unknown non-brand names retain prior behavior: Task accepts an otherwise safe XLSX name; Request's strict filename pattern falls back. Selectors must still agree during promotion, but a mismatch no longer exposes the opposite product prefix in the browser filename. No profile is inferred from data or infrastructure. Verify all surfaces together, including installed-app updates. Do not rename storage buckets, authentication identifiers, package names or migration locks for presentation reasons. See [instance architecture](INSTANCE-AND-BRANDING-ARCHITECTURE.md).
