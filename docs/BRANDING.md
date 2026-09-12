# Branding

**Status: Slice 5 implemented locally; Product Owner implementation review and hosted acceptance pending.** Two product profiles, approved Report & Track artwork and the limited modern SaaS palette are integrated. No instance was configured or deployed. See the [implementation and validation guide](SLICE-5-BRANDING-PROFILES.md).

## Approved commercial identity

Product name: **Report & Track**

Tagline: **Report. Assign. Resolve. Verify.**

Romanian commercial message:

> Problemele din locațiile tale nu se mai pierd în WhatsApp.
> Fiecare are responsabil, termen, dovadă și verificare.

## Existing customer identity

Existing customer brand: **Barrel Hub**. Preserve the exact currently implemented legacy presentation until the branding implementation is reviewed.

At the [recorded source observation](AI-PROJECT-CONTEXT.md), legacy presentation includes `Barrels Hub` for the login/browser/PWA name, `Barrel Hub` in session-unavailable copy, `Barrels` as the PWA short name, `Barrels Pub` logo/alternative text, `OPERATIONS HUB` and existing export filenames. Do not normalize these differences or replace shared assets as a documentation or global rename operation.

## Implemented product profiles

| Profile identity | Intended use | Default and status |
|---|---|---|
| `barrel-hub` | Existing legacy presentation | Default when selection is absent; existing presentation preserved |
| `report-track` | Commercial Report & Track presentation | Explicit per-deployment selection; source/assets implemented, hosted acceptance pending |

Web uses non-secret build-time `VITE_BRAND_PROFILE`; API uses non-secret startup `BRAND_PROFILE` only for report filenames. Both accept exactly `barrel-hub` or `report-track`. Absence defaults to `barrel-hub`; explicit empty, whitespace, wrong-case or unknown values fail. API validation occurs during provider construction before database/worker lifecycle hooks. No general white-label administration platform is approved.

The Web profile consistently controls application name, logo/alternative text, favicon/app icons, browser title, HTML/PWA metadata, brand colors, push presentation and branded export filenames. Preserve default behavior. Add organization-facing support identity only when a corresponding product surface is approved. Branding never changes data access or infrastructure targets.

Report & Track Organization tabs and Inbox management Stare/Categorie filters use white inactive buttons with navy text/borders and blue selected buttons with white text, plus hover and keyboard-focus feedback. Inbox options wrap on narrow screens. These styles are brand-scoped; Barrel Hub retains its existing colors. The Organization Locations view shows only active Locations for both profiles, preserving creation/editing and exposing no inactive cards, counts or reveal/reactivation controls.

## Assets and integration points

The selected Report & Track visual identity is supplied by the Product Owner. **Do not create, approximate or replace the selected logo.** Slice 5 preserves the [approved master](../apps/web/public/branding/report-track/report-track-logo.png) byte-for-byte and generates regular/maskable icons with existing local image tooling. Checksums, dimensions and the full palette are recorded in the [Slice 5 guide](SLICE-5-BRANDING-PROFILES.md#approved-assets).

Commercial assets are separate files under `apps/web/public/branding/report-track/`. Existing [legacy public assets](../apps/web/public/) remain intact at their original paths. Report & Track keeps the original full logo on the unchanged light Login/recovery panel. The authenticated header uses the [transparent PNG](../apps/web/public/branding/report-track/report-track-logo-transparent.png) beside the signed-in user's name, replacing the `REPORT & TRACK` text label. The profile's optional `logo.headerSrc` selects this header-only asset; other surfaces retain `logo.src`. The header logo preserves its aspect ratio within 64px on desktop and 56px at widths up to 719px, without a background or rounded square; Barrel Hub's header is unchanged.

Both profiles supply regular and maskable PNG app icons at 192 × 192 and 512 × 512. The regular 192 icon also serves favicon, Apple touch and push uses. Report & Track preserves the entire master aspect ratio on white; maskable artwork fits inside the common central safe circle. Its installed name is `Report & Track`, short name `R&Track`; Login supporting copy and manifest description use the approved tagline. The longer Romanian positioning remains marketing copy, not normal application UI.

| Surface | Current source |
|---|---|
| Login, recovery and header | [LoginPage](../apps/web/src/LoginPage.tsx), [App](../apps/web/src/App.tsx), [AppShell](../apps/web/src/AppShell.tsx) |
| Browser/PWA identity | [HTML](../apps/web/index.html), [manifest](../apps/web/src/pwa-manifest.ts), [Vite configuration](../apps/web/vite.config.ts) |
| Theme and layout | [styles.css](../apps/web/src/styles.css) |
| Push presentation | [push-payload.ts](../apps/web/src/push-payload.ts), [service worker](../apps/web/src/sw.ts) |
| Export naming | [Task XLSX](../apps/api/src/reporting/reporting-xlsx.service.ts), [Request XLSX](../apps/api/src/reporting/request-reporting-xlsx.service.ts), [Web filename handling](../apps/web/src/api.ts) |

The API emits its configured profile's filenames. After existing parsing/sanitization, Web Task and Request exports preserve safe matching-profile filenames and replace a recognized opposite-product prefix with the active Web profile's existing safe fallback. Download bytes are unchanged. Unknown non-brand names retain prior behavior: Task accepts an otherwise safe XLSX name; Request's strict filename pattern falls back. Selectors must still agree during promotion, but a mismatch no longer exposes the opposite product prefix in the browser filename. No profile is inferred from data or infrastructure. Verify all surfaces together, including installed-app updates. Do not rename storage buckets, authentication identifiers, package names or migration locks for presentation reasons. See [instance architecture](INSTANCE-AND-BRANDING-ARCHITECTURE.md).
