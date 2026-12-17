# Branding

**Local C+ candidate · 17 December 2026.** The Commercial Web profile now uses Reper 02 and two themes. The three hosted instances retain their previous releases. See the [local qualification and rollback record](COMMERCIAL-CPLUS-QUALIFICATION.md) and [historical Slice 5 guide](SLICE-5-BRANDING-PROFILES.md).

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
| `report-track` | Report & Track Commercial exclusively | Explicit build selection, Reper 02 and C+ Dark/Light, local candidate |

Web uses non-secret build-time `VITE_BRAND_PROFILE`; API uses non-secret startup `BRAND_PROFILE` only for report filenames. Both accept exactly `barrel-hub` or `report-track`. Absence defaults to `barrel-hub`; explicit empty, whitespace, wrong-case or unknown values fail. API validation occurs during provider construction before database/worker lifecycle hooks. No general white-label administration platform is approved.

The Web profile consistently controls application name, logo/alternative text, favicon/app icons, browser title, HTML/PWA metadata, brand colors, push presentation and branded export filenames. Preserve default behavior. Add organization-facing support identity only when a corresponding product surface is approved. Branding never changes data access or infrastructure targets.

Commercial uses locally persisted Dark and Light modes. The deployment selects the brand. The user can change only the palette. Filters, tabs, notification cards, actions and administrative surfaces follow the active Commercial tokens. Only the Commercial provider supplies Ant Design with these tokens. The existing Barrels Hub profile retains its original shared styles and controls.

## Assets and integration points

The approved C+ mark is **02 Reper**. The two SVGs and the icon derivatives live in [cplus](../apps/web/public/branding/report-track/cplus/). Earlier [Slice 5 artwork](SLICE-5-BRANDING-PROFILES.md#approved-assets) stays available at its original URLs for previous builds.

Only the explicit Commercial build injects the synchronous `theme-init.js` and `boot.css` before React. Missing, invalid or unreadable `report-track.theme.v1` selects Dark. If writes fail, the current page can still change mode. The switch leaves the existing session, forms and pending operations mounted.

Both profiles supply regular and maskable PNGs at 192 × 192 and 512 × 512. The regular 192 icon supplies favicon and push presentation. Apple touch uses the regular 192 icon for Barrels Hub and the opaque maskable 192 icon for Commercial. Commercial also includes a monochrome 512 icon. See [visual acceptance and PWA verification](COMMERCIAL-PWA-IDENTITY.md). The Reper maskable icons have an opaque background with the foreground inside the central safe circle. Installed name `Report & Track`, short name `R&Track`, manifest identity, scope, start URL and Share Target remain stable.

| Surface | Current source |
|---|---|
| Login, recovery and header | [LoginPage](../apps/web/src/LoginPage.tsx), [App](../apps/web/src/App.tsx), [AppShell](../apps/web/src/AppShell.tsx) |
| Browser/PWA identity | [HTML](../apps/web/index.html), [manifest](../apps/web/src/pwa-manifest.ts), [Vite configuration](../apps/web/vite.config.ts) |
| Theme and layout | [Shared baseline](../apps/web/src/styles.css), [Commercial entry](../apps/web/src/commercial/entry.tsx), [Commercial tokens](../apps/web/src/commercial/tokens.css) |
| Push presentation | [push-payload.ts](../apps/web/src/push-payload.ts), [service worker](../apps/web/src/sw.ts) |
| Export naming | [Task XLSX](../apps/api/src/reporting/reporting-xlsx.service.ts), [Request XLSX](../apps/api/src/reporting/request-reporting-xlsx.service.ts), [Web filename handling](../apps/web/src/api.ts) |

The API emits its configured profile's filenames. After existing parsing/sanitization, Web Task and Request exports preserve safe matching-profile filenames and replace a recognized opposite-product prefix with the active Web profile's existing safe fallback. Download bytes are unchanged. Unknown non-brand names retain prior behavior: Task accepts an otherwise safe XLSX name; Request's strict filename pattern falls back. Selectors must still agree during promotion, but a mismatch no longer exposes the opposite product prefix in the browser filename. No profile is inferred from data or infrastructure. Verify all surfaces together, including installed-app updates. Do not rename storage buckets, authentication identifiers, package names or migration locks for presentation reasons. See [instance architecture](INSTANCE-AND-BRANDING-ARCHITECTURE.md).
