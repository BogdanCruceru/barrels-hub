# Branding

**Status: commercial identity and profile concept approved; configuration and approved asset integration pending.** No final commercial colors, logo or icons are defined by this document.

## Approved commercial identity

Product name: **Report & Track**

Tagline: **Report. Assign. Resolve. Verify.**

Romanian commercial message:

> Problemele din locațiile tale nu se mai pierd în WhatsApp.
> Fiecare are responsabil, termen, dovadă și verificare.

## Existing customer identity

Existing customer brand: **Barrel Hub**. Preserve the exact currently implemented legacy presentation until the branding implementation is reviewed.

At the [recorded source observation](AI-PROJECT-CONTEXT.md), legacy presentation includes `Barrels Hub` for the login/browser/PWA name, `Barrel Hub` in session-unavailable copy, `Barrels` as the PWA short name, `Barrels Pub` logo/alternative text, `OPERATIONS HUB` and existing export filenames. Do not normalize these differences or replace shared assets as a documentation or global rename operation.

## Intended profiles

| Profile identity | Intended use | Default and status |
|---|---|---|
| `barrel-hub` | Existing legacy presentation | Required default when future brand configuration is missing |
| `report-track` | Commercial Report & Track presentation | Explicit per-deployment selection; pending implementation and approved assets |

These are intended profile identifiers, not environment variables or a currently implemented selector. Unknown configured profiles should produce a clear validation failure rather than silently choosing another identity. Keep the mechanism small; no general white-label administration platform is approved.

The profile should consistently control application name, logo/alternative text, favicon/app icons, browser title, HTML/PWA metadata, brand colors, push presentation and branded export filenames. Preserve default behavior. Add organization-facing support identity only when a corresponding product surface is approved. Branding never changes data access or infrastructure targets.

## Assets and integration points

The selected Report & Track visual identity is supplied by the Product Owner. **Do not create, approximate or replace the selected logo.** Final approved logo, icon variants and color values remain pending approved asset integration.

Intended commercial asset directory: `apps/web/public/branding/report-track/` relative to the repository root. It does not exist as a completed asset package yet. Keep existing [legacy public assets](../apps/web/public/) intact.

The existing integration uses a PNG logo, PNG app icons at 192 × 192 and 512 × 512, and separate maskable variants at both sizes. The 192 × 192 icon also serves favicon, Apple touch and push uses. Request approved source artwork (SVG or sufficiently sized transparent PNG) and icon variants for these surfaces. Dedicated favicon/Apple assets can be added during reviewed integration; do not fabricate them now.

| Surface | Current source |
|---|---|
| Login, recovery and header | [LoginPage](../apps/web/src/LoginPage.tsx), [App](../apps/web/src/App.tsx), [AppShell](../apps/web/src/AppShell.tsx) |
| Browser/PWA identity | [HTML](../apps/web/index.html), [manifest](../apps/web/src/pwa-manifest.ts), [Vite configuration](../apps/web/vite.config.ts) |
| Theme and layout | [styles.css](../apps/web/src/styles.css) |
| Push presentation | [push-payload.ts](../apps/web/src/push-payload.ts), [service worker](../apps/web/src/sw.ts) |
| Export naming | [Task XLSX](../apps/api/src/reporting/reporting-xlsx.service.ts), [Request XLSX](../apps/api/src/reporting/request-reporting-xlsx.service.ts), [Web filename handling](../apps/web/src/api.ts) |

The Web Request export parser currently recognizes the legacy filename prefix; changing only the API filename is insufficient. Likewise, changing only React text leaves HTML/PWA/push identity unchanged. Verify all surfaces together, including installed-app updates. Do not rename storage buckets, authentication identifiers, package names or migration locks for presentation reasons. See [instance architecture](INSTANCE-AND-BRANDING-ARCHITECTURE.md).
