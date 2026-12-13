# Automatic Web updates

## Share Target WebAPK handoff · 13 December 2026

An installed Android WebAPK can update native Share Target registration on a separate schedule from the Web shell and service worker. Pending imports and open destination drafts use the existing safe update gate. Review the [activation and compatibility notes](PWA-SHARE-TARGET.md#compatibilitate-și-activare-android) and [Web fallback](RELEASE-ROLLBACK.md#revenire-ai-v31-și-share-target).

## UX v24 normal update handoff

| Instance | Observed handoff | Limits |
| --- | --- | --- |
| Development/Test | Hosted automatic handoff PASS. The initial UX v24 release protected a synthetic draft and updated two Chrome tabs once safe. At NAV-08, native Chrome Manager picked up build `0551fa26-8374-4a79-a40b-23d88ce93c68`, with Inbox and session retained. | An older Staff tab in the in-app browser deferred the update. The internal cause was unconfirmed. Android and iPhone physical acceptance passed. |
| Commercial | Automatic handoff PASS in the in-app browser. Build `9b6e3e64-6eca-4849-b3dd-0b4e53637a04` retained Inbox and the Administrator session. | Native Chrome **NOT OBSERVED**. Worker `activated` was not inspected separately in DevTools. Simplified physical acceptance passed with the recorded fixture limits. |
| Client Production | Automatic handoff PASS in the in-app browser. Build `82433218-8979-4d01-b598-a29fd2ab9674` retained Home and the existing session and displayed the update notice. | Worker `activated` was not inspected separately in DevTools. Physical read-only acceptance passed under rule 14. |

The observations cover normal Web updates. Automatic rollback handoff in an already-open Client PWA tab remains **NOT OBSERVED** from Release B. [Release records and acceptance](PROJECT-CURRENT-STATE.md#ux-v24-across-all-three-instances) · [Web recovery](RELEASE-ROLLBACK.md#ux-v24-web-rollback)

## Client Production Release B v23 physical acceptance

The Product Owner confirmed update, session continuity and normal reopen on Android and iPhone. Automatic rollback handoff in an already-open Client PWA tab remains **NOT OBSERVED**. Preserve drafts and active operations during any separately authorized rollback. Check the restored full Web image, worker, assets and session once reopening is safe. [Client evidence](CLIENT-RELEASE-B-v23.md#physical-acceptance)

## Compact chat update on Development/Test · 1 December 2026

In a controlled Chrome window on the hosted origin, the old worker controlled build `5d4de9ae-01c1-4837-a23a-66969e3d4250`. The candidate waited with synthetic text in the login form. Clearing the field allowed automatic reload on the same route and the controlling worker reported `6fad3992-f2e1-49e2-8404-b87e0d951283`. An existing authenticated Chrome profile separately loaded the protected conversation list on that build. [Release verification](PROJECT-CURRENT-STATE.md#compact-mobile-chat-on-1-december-2026)

## Release A installation and update observation

The home page offers native installation when the browser provides an install event. Otherwise it gives instructions for the current platform. On iPhone, use Share and Add to Home Screen. On supported macOS Safari, use File and Add to Dock. Supported Chrome and Edge versions expose their own installation control or menu. The invitation is hidden in standalone mode. Installation uses the instance's manifest and branding.

In Development/Test, the signed-in Chrome profile transitioned from hosted build `206224a6-662a-45ea-bcb9-3fbe8969af64` to `90f627ea-82a7-4bbd-afa0-b925e71ae3d7`. The update notice appeared, navigation and session were preserved, and the new install control was available. The Product Owner accepted Release A on physical Android and iPhone, 8/8.

Commercial served build `4176cd2c-1a8f-4bee-af09-0d4a650e8229` and Client served `b5d2fae1-b607-49a9-9aeb-46f0debcdda3`. Each shell, JavaScript bundle and service worker carried the same instance build ID. The anonymous test windows on these two targets did not record an in-place tab transition during observation. Device acceptance was recorded during each instance's later v23 close-out. [Release A verification](PROJECT-CURRENT-STATE.md#release-a-mobile-ux-and-pwa)

## Development/Test installation

On 26 November 2026 the isolated GitHub branch `codex/pwa-safe-auto-update` and the Development/Test Web image were verified at `e854184dc0ff35b646d9709d5935d4961cd4e00b`. Railway project `talented-wisdom`, Web service `424378c4-f2a9-48b1-a95c-620871339aa8`. Deployment `e6d12d42-2093-40ea-8f5a-3581d0815f2b` reached SUCCESS at 16:42:21 Bucharest after 39.671 seconds. The image digest is `sha256:6f6336d929075bf6cb1155d40fdc7fcea2db6ea96369e3c9769be47389e9c90d`.

The HTML, JavaScript asset `/assets/index-Cx1tOd2O.js` and worker all returned HTTP 200. Their build ID is `206224a6-662a-45ea-bcb9-3fbe8969af64`. The worker precache includes the active asset. A Chrome window with the existing STAFF session displayed the success notice and then cleared it. A separate browser observed the baseline bundle, the waiting update and the replacement bundle after reopening. A direct query after activation returned the exact build ID from the registered worker. This fresh test document had no controlling worker at the time of that query. Over 6.5 seconds it showed zero reloads, zero page errors and no historical update prompt. The same-origin API readiness check passed, including the v22 conversation-photo protocol. Railway showed both replicas online and no pending operations. API deployment `55c2f1ce-9d3b-4b63-80e4-10ff5c8e5459` remained at `8267ea4d7d505472776fb83e1d50564a22656ed8`.

Railway reported that the prior Web deployment `654bbb72-38bf-4a16-8e22-ab08243e06da` could be rolled back after replacement. Its digest is `sha256:61cb21dc6e1fb38ad0280bf9029b94eb627f6dcf183245c6bce9b402895f20c5`. Use its full Web image for a material regression and check both the served shell and the worker after safe client reopening. This release made no API, PostgreSQL or Storage changes.

The Product Owner accepted all twelve v22 functional checks, including HEIC, background Push and photo correction. For this Web release the Product Owner also confirmed six checks on each installed physical PWA (Android 6/6, iPhone 6/6). On both phones the old update prompt disappeared, the session stayed signed in, Inbox opened, the app resumed from the background, Push arrived and tapping it opened the correct destination. Physical acceptance is complete at 12/12. The hosted handoff observed on 30 November is recorded above. The local two-build handoff passed.

## Scope and previous behavior

Local Web candidate based on Development/Test v22 `8267ea4d7d505472776fb83e1d50564a22656ed8`. The installed Slice 0 and v22 clients intentionally suppress automatic reload. Their confirmation button activates the worker and the “prepared” component remains mounted in the old document. Dismissing that component acknowledges its display in that window. The old client has no durable receipt proving which bundle executed. Browser reproduction can distinguish these states. The sequence of OS suspension, relaunch and notices on any individual phone requires observation on the device.

## Update lifecycle

Vite assigns a new public ID to each production build, including a rebuild of the same Git commit. The HTML, JavaScript and service worker share this ID. Publish the complete Web image and retain the exact prior image for rollback. The worker fetches the build's shell, checks the ID and the JS/CSS entrypoints, then prepares the static cache. Each build has its own cache. The installed worker serves its own shell for app navigations, excludes API routes, and retains old hashed assets while windows may depend on them. On an activation without open windows it can remove predecessor static caches. Continuous use across many releases can therefore increase device cache usage.

The client checks at startup, on returning to the app and on reconnect. A continuously visible page also checks at four-hour intervals. These checks use the service worker registration. A failed download retries after 5, 30 and 120 seconds. With a waiting worker, local retries back off from 2 to 60 seconds. A long deferral produces a nonmodal status message. The browser controls execution while suspended.

Every responding window checks its drafts and pending operations, then takes a short input and network fence. A browser-managed window lock lets the worker cross-check the votes against still-open participating documents. A missing acknowledgement vetoes the attempt. The worker checks its window list again before activating. Each window rechecks its local work and the existing origin-wide reassignment recovery gate before reloading its current URL. An expired fence releases automatically. The per-tab source/target pair prevents repeated reloads into a mismatched shell. Browsers missing the required coordination capabilities use the natural worker lifecycle.

The visible page verifies the controller's build against its executing code and HTML before claiming a non-sensitive receipt in IndexedDB. One window announces **Aplicația a fost actualizată.** for about five seconds. Reopening another window or returning to a previously announced build does not repeat the notice. A fresh install is silent. Application sessions, user settings, recovery records and the Push registration retain their existing storage and origin.

Editors and unfinished operations defer navigation. A transport failure on a write with an idempotency key can be cleared by success for the same operation or an authoritative terminal receipt. An ambiguous write without a matching receipt stays protected for the lifetime of the document. A normal later opening uses the app's existing durable recovery. A generic success on some other request never clears an uncertain write.

## Compatibility, promotion and rollback

- **Slice 0 → installed v22.** Both builds use the historical update UI. Worker activation can leave the previous JavaScript running until the application is opened again.
- **Installed v22 → first automatic build.** Allow the old windows to finish their work. Old JavaScript cannot attest that all windows are safe. After all legacy windows naturally close, the browser can activate the prepared worker. On a subsequent opening the new page verifies its identity. An already running legacy window may require a final close and reopen after saving. No cache clearing or logout is part of the procedure.
- **Two automatic builds.** Once all windows can participate and become safe, they switch without a button. A suspended window can defer completion until the browser resumes it.
- **Initial Development/Test promotion plan (26 November).** After separate approval, verify the exact Web SHA and image, prior Web image, target and deployment triggers. Install only Web in Development/Test. On physical Android and iPhone keep an existing session, edit a synthetic draft, suspend and resume, complete the draft, and verify one notice, the same route/session, and authorized Push delivery and navigation with the app in the background.
- **Web rollback.** Restore the prior complete Web image. For the first release that is Web `8267ea4d7d505472776fb83e1d50564a22656ed8`. Let legacy activation complete after safe closure of open clients. For two participating builds the normal handoff also supports returning to an earlier image. Keep the existing v22 API, database, photos and Push settings.

## Local reproduction

Build production Web distributions for Slice 0 (`08aba122`), the installed v22 baseline (`8267ea4d`) and three separate builds of the candidate. Set `VITE_API_URL=/api/v1`. Provide the local Playwright module and Chrome executable used by the repository's existing browser tests through `BH_BROWSER_PLAYWRIGHT_MODULE` and `BH_BROWSER_EXECUTABLE`. From the repository root run:

```
node apps/web/scripts/test-pwa-updates.mjs <slice0-dist> <v22-dist> <A-dist> <B-dist> <C-dist>
```

The fixture binds to loopback and uses only synthetic data. It records timestamps for worker detection, installation, activation, loading the hashed module and showing the notice. Its synthetic Push dispatch exercises Chrome's service worker delivery and notification display without a vendor Push network. Results from installed phones are recorded under [Development/Test installation](#developmenttest-installation).

## Evidence collected on 26 November 2026

Chrome 158 on Windows passed the five-distribution test in 68.476 seconds between the first document event and the last assertion. The existing v22 prepared notice was reproduced with the old JavaScript still loaded. Two automatic builds completed consecutively. A frozen editor, a silent second window, an actual selected photo, a lost write response, a held upload PUT, and an edit started between the initial vote and activation all deferred the handoff. Rejecting the activation call once and returning HTTP 503 once for a required asset both left the older app usable. The test recovered without an update button. Both windows loaded the expected hashed module once. An old asset returned 404 from the new distribution and 200 through the worker cache. The synthetic session and Chrome Push registration survived, and a locally delivered Push event displayed a notification. Both the modern-image and legacy-v22 Web rollbacks passed.

| Loopback transition | Detection | Successful preparation | Activating to activated | Activated to new page |
| --- | ---: | ---: | ---: | ---: |
| A → B, two windows with deliberate vetoes | 11 ms | 29 ms | 1,002 ms | 107 and 110 ms |
| B → C, one interrupted download | 10 ms | 29 ms after retry | 1,015 ms | 105 ms |
| C → previously seen A | 10 ms | 30 ms | 1,005 ms | 63 ms |

For A → B the time from prepared to starting activation was 29.796 seconds, including the intentional safety and failure cases. B → C retried after 5.007 seconds. These local timings describe the test machine. They do not estimate a suspended phone's wake-up delay.

The 186 focused Web tests and 66 branding tests passed. Typecheck and production builds for both brand profiles passed. Pixel 7 and iPhone 13 emulation in Chromium preserved typed input and resumed the update when the login form was cleared. The later physical PWA checks are recorded in the installation entry above.
