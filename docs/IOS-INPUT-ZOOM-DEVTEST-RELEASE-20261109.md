# Development/Test iPhone input-focus zoom release - 2026-11-09

## Release and scope

- Railway project `talented-wisdom` (`a7e9f609-19e0-43c6-bb00-0f2b0f3e6941`), environment `production` (`d1e67287-4880-47c7-aae5-f98f48141298`), is logical Development/Test. Its provider environment name does not identify Client Production.
- Web `@barrels/web`: branch `codex/approval-no-self-20261030`, SHA `f2b73e6992f38c5693dbb401bc4f339f3b630551`, deployment `026bfd7e-917b-482b-a0aa-a10165a825b1`, SUCCESS. API `@barrels/api` was not redeployed and remains at `ef323e859a961782b859a0b871447852e2a8b648`, deployment `c6533ca0-b50c-483d-9dee-a1c47fd2bf47`.
- The Web SHA has the API SHA as its direct parent. Its entire code diff is `apps/web/src/styles.css` and the new `apps/web/src/ios-input-zoom.browser.spec.ts`. This documentation commit directly follows the deployed Web source `f2b73e6992f38c5693dbb401bc4f339f3b630551` and does not deploy the application. The separate documentation checkpoint `d190af07db721444d2b5ded641e42c5492ae55be` and the earlier iPhone documentation commit `8ffbecb183bc374d5b819ac8bd7bda44151cecde` are not ancestors of this branch. The checkpoint contains newer Client Production and Commercial evidence absent from this base; reconcile it before replacing newer consolidated documentation or Project Sources. The original worktree's pre-existing changes remain separate.
- No API code, schema, migration, permissions, Railway settings, variables or infrastructure were changed for this release. No database administration or schema operation was performed. The existing authenticated-session check was authorized to produce normal session/audit effects; no claim is made that database rows were byte-for-byte unchanged.
- Client Production and Commercial were outside the operation and are confirmed unchanged by the Product Owner; they were not independently re-inspected during this documentation task. The earlier Development/Test LEGACY v20 ledger observation is dated 2026-11-05 and was not re-queried here.

## Cause and correction

Editable controls could inherit text below 16 CSS pixels, including authentication fields: the shared label size is 0.86rem, approximately 13.76px with a 16px root. iOS can automatically zoom on focus of such fields. The Web CSS adds an iOS WebKit feature-scoped minimum for relevant native editable inputs, textareas and selects, including the Ant Design picker and searchable select. A 16px fallback and `max(16px, 1em)` retain larger inherited sizes in the checked fixtures. No application logic or navigation changed.

The viewport does not disable pinch zoom with `user-scalable=no` or `maximum-scale=1`. The physical acceptance supplied below concerns focus-triggered automatic zoom; it is not a separate physical pinch-zoom certification. Implementation: [CSS at the deployed commit](https://github.com/BogdanCruceru/barrels-hub/blob/f2b73e6992f38c5693dbb401bc4f339f3b630551/apps/web/src/styles.css); [browser regression fixture](https://github.com/BogdanCruceru/barrels-hub/blob/f2b73e6992f38c5693dbb401bc4f339f3b630551/apps/web/src/ios-input-zoom.browser.spec.ts).

## Verification and acceptance

- Local evidence for the deployed commit: 138 focused regressions PASS, 32 browser checks PASS, Web typecheck PASS and production/PWA build PASS. Browser coverage includes Chromium Android and desktop emulation. In the local desktop WebKit fixture, the iOS-only feature rule had to be activated for cascade testing; this is not a native iPhone browser run.
- The Product Owner confirms physical iPhone Safari PASS and installed PWA PASS: focusing text fields no longer automatically enlarges the page. This is acceptance of the specific reported focus-zoom behavior, not blanket acceptance of unrelated workflows or devices.
- Post-deployment: Railway reported Web and API online, Web root, referenced JavaScript and CSS, and Web-proxied `/api/v1/health/live` returned HTTP 200. The login form loaded, an existing authenticated DevTest session remained usable, and navigation Home -> Tasks -> Home worked. A fresh login was not performed.
- Web deployment logs showed no errors. Three nonblocking Caddy warnings concerned configuration formatting and HTTP/2 and HTTP/3 on the internal non-TLS listener. API deployment/configuration remained unchanged. A browser showed a PWA update available; no forced activation, storage clearing or automatic reload was performed.

## Web rollback boundary

The preceding Web deployment `94b172b9-71c3-4aab-b375-26b8d82c613f` is at `ef323e859a961782b859a0b871447852e2a8b648`. Railway marked it rollback-capable during the 2026-11-09 verification; the flag and image retention can change and must be rechecked immediately before any separately authorized rollback. No rollback has been executed.

A Railway rollback restores the prior deployment's snapshot, including variables and configuration. Three reviewed Web variables matched exactly; the Web-to-API reference used the API service ID in the prior snapshot and the service name in current configuration. The references were checked against the same Development/Test API and the Product Owner accepted that representation difference. Recheck target and relevant variables before any future rollback; historical redeploy can also use original variables and is not proof that current settings are preserved.

After an authorized Web-only rollback, verify SUCCESS and the expected Web SHA, root and static assets, and the Web-proxied API health endpoint. Use an authorized DevTest account to check authentication and read-only navigation, and review relevant Web/API logs. A fresh login can create normal session/audit records. Installed PWAs and open tabs can retain older code; preserve unresolved operations and do not clear IndexedDB/sessionStorage or force reload. A Web rollback does not roll back the database or authorize API deployment or schema changes.

## Documentation and source synchronization

The [instance registry](INSTANCE-REGISTRY.md), [current state](PROJECT-CURRENT-STATE.md), [orientation](AI-PROJECT-CONTEXT.md) and [rollback guide](RELEASE-ROLLBACK.md) retain earlier dated records. This documentation-only commit is not a deployment. ChatGPT Project Sources are separate copies: a controlled refresh is required for mirrored changed documents, and is not performed or verified by this local commit.
