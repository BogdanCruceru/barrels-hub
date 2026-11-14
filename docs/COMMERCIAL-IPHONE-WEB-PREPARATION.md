# Commercial iPhone Web candidate — local preparation, 2026-11-14

## Candidate and verified local scope

Commercial baseline: `e24a1e8c81245eeaf079917c59baa5cb4422b29b`. The operator supplied this as the active Web/API SHA, staged zero and Web rollback available. This task verified the local source and did not repeat a hosted check; those supplied observations are not fresh deployment/configuration evidence.

The isolated candidate is `1b91a58c6ec763222b8a13518cacca103efb5445`, a single direct child of that Commercial baseline, on local branch `codex/commercial-web-ios-zoom-20261114`, worktree `.commercial-web-ios-candidate-20261114`. Its complete diff contains only:

| File | Change | Candidate Git blob |
| --- | --- | --- |
| `apps/web/src/styles.css` | +25/-0, WebKit editable-field minimum font size; larger inherited text remains larger | `bd325e418974875a4d1e2ec5a248c4cb89e35ecc` |
| `apps/web/src/ios-input-zoom.browser.spec.ts` | +204/-0, existing synthetic browser regression | `b85bad922a160835d1399fe78fde697cb86515be` |

The added CSS is byte-identical to the accepted iPhone correction; it was absent from the Commercial baseline. The browser test blob is identical to the accepted test. The resulting stylesheet retains the other Commercial styles; no branding asset/configuration, React behavior, API, contracts, database, migration, permissions, authentication or Storage behavior changed. Client candidate `2bdd69898676d6129fb0fd9cca08e9769fcc5f91` is a comparison source, **never the Commercial release target**. Manual viewport zoom remains enabled.

## Update Manager preparation only

The fixed read-only Commercial identities remain project `e46cb947-e96d-4fbe-8812-cefb98b64425`, environment `05f0f479-ad4a-4594-a747-465f008784bb`, Web `a1c2b06e-bf2a-4ed2-bf83-d741bcd991c1`, API `bd5c00ad-aaef-4c6f-b81b-9842d07dcd1d`.

Discovery now names only this candidate through selection `commercial-web-ios-1b91a58` and intended remote ref `refs/heads/candidate/commercial-web-ios-1b91a58`. Neither ref configuration nor a local commit proves publication or release approval. Nothing was pushed. The graphical main view exposes Commercial with **Verifică actualizarea**, forwarding to the existing authenticated planning flow. It cannot open an install confirmation, collect a Commercial credential or create an intention/dispatch.

The existing GitHub reader is reused through a separate **read-only** Commercial wrapper: private repository identity, stable authorized ref, exact commit, authenticated complete comparison, exactly one child, exact two-file inventory/blobs and fresh target-bound Railway Web/API baselines are mandatory. Wrong API, Client SHA, missing/expired/untrusted proof or another diff cannot establish the patch. Only a private in-process proof can produce `VERIFIED_EXACT_CSS_TEST_PATCH`; it never establishes deployment eligibility. The summary stays `BLOCKED`, `authorizedToDeploy=false`, with `COMMERCIAL_RECOVERY_APPROVAL_REQUIRED`, `COMMERCIAL_RELEASE_EVIDENCE_REQUIRED` and `REAL_EXECUTOR_DISABLED`.

The executable target allowlist, executor, confirmation boundary, credentials, journal/schema, reconciliation and DevTest/Client policies are unchanged. Commercial remains excluded from the executable Web-only target type and mutation routes. Their existing components can be reused after a separate exact-target policy/enablement approval; this implementation deliberately does not enroll Commercial in execution, credential/session or reconciliation collection.

## Proportional recovery proposal — not an approved exception

For this immutable CSS/test-only child, compatible Web rollback is the proportionate proposed recovery mechanism: there is no new API/data contract or write behavior to undo. Do not require a new PostgreSQL restore per CSS version automatically. This proposal needs **separate Commercial approval**; it does not inherit `CLIENT_IPHONE_WEB_ROLLBACK_V1`, DevTest exemptions or the Client private-route/missing-PORT fallback.

Before live enrollment/install, obtain fresh authenticated Commercial identity and baseline/deployment evidence, the entire native/effective Web configuration and API route, empty staged changes, and the exact baseline Web rollback with configuration implications. Retain one explicit exact-operation confirmation, durable one-dispatch fencing, unchanged API and correlated public/health/authenticated smoke, followed by reconciliation. Web rollback can restore old service configuration and never undoes application writes. Any rollback execution needs its own exact-target authorization.

General backups and existing [PostgreSQL/Storage recovery limitations](BACKUP-RESTORE.md) remain. Historical pre-v20 database-only evidence is not a current full-state backup or certified restore. This local CSS preparation certifies neither PostgreSQL/Vault/Storage recovery nor a hosted configuration or health check.

## Validation and publication boundary

Local Commercial contracts/Web typecheck and the production build with `VITE_BRAND_PROFILE=report-track` passed; generated HTML retains Report & Track. The existing branding tests passed (57 tests). The iPhone/Android/desktop browser suite could not run: the previous local WebKit copy lacks its executable. A new, isolated official Playwright WebKit download reached 100% but extraction did not finish or progress; the installer was stopped without another attempt. No cause beyond that observed environment limitation is asserted, and no WebKit/browser PASS is claimed. The approved browser test remains unchanged in the candidate.

Update Manager tests use mocked GitHub/Railway, local Chrome and temporary journals only. These prove local admission/presentation fences, not real Commercial compatibility or release readiness. Complete the blocked browser regression before treating the candidate's local validation as complete; physical DevTest/Client acceptance does not constitute Commercial deployment acceptance.

The candidate tree contains no GitHub Actions workflow; no workflow was added to it. The recorded Commercial deployment branch is `commercial/v20-tls-release-20261105`, distinct from the intended candidate ref. This is historical source evidence, not a fresh guarantee about Railway autodeploy. **Future publication remains gated** on an authenticated current check of the source branches/autodeploy settings for affected services and a separate exact push authorization; no deployment branch may be advanced. Do not infer that a branch-only push is safe from its name alone.

Local rollback is to stop using the unpublished candidate or revert the integration commit through normal reviewed Git history. No hosted rollback, restore, migration or journal repair is needed for this local preparation. Use the [standard Update Manager distribution workflow](RELEASE-ROLLBACK.md#update-manager-standard-distribution-workflow); a blocked Commercial operation is not permission for manual deployment.
