# Commercial iPhone Web candidate — local preparation, 2026-11-14

## Candidate and verified local scope

Commercial baseline: `e24a1e8c81245eeaf079917c59baa5cb4422b29b`. The operator supplied this as the active Web/API SHA, staged zero and Web rollback available. This task verified the local source and did not repeat a hosted check; those supplied observations are not fresh deployment/configuration evidence.

The isolated candidate is `1b91a58c6ec763222b8a13518cacca103efb5445`, a single direct child of that Commercial baseline, on local branch `codex/commercial-web-ios-zoom-20261114`, worktree `.commercial-web-ios-candidate-20261114`. Its complete diff contains only:

| File | Change | Candidate Git blob |
| --- | --- | --- |
| `apps/web/src/styles.css` | +25/-0, WebKit editable-field minimum font size; larger inherited text remains larger | `bd325e418974875a4d1e2ec5a248c4cb89e35ecc` |
| `apps/web/src/ios-input-zoom.browser.spec.ts` | +204/-0, existing synthetic browser regression | `b85bad922a160835d1399fe78fde697cb86515be` |

The added CSS is byte-identical to the accepted iPhone correction; it was absent from the Commercial baseline. The browser test blob is identical to the accepted test. The resulting stylesheet retains the other Commercial styles; no branding asset/configuration, React behavior, API, contracts, database, migration, permissions, authentication or Storage behavior changed. Client candidate `2bdd69898676d6129fb0fd9cca08e9769fcc5f91` is a comparison source, **never the Commercial release target**. Manual viewport zoom remains enabled.

## Exact Commercial policy and local integration

The Product Owner approved **COMMERCIAL_IPHONE_WEB_ROLLBACK_V1** only for baseline `e24a1e8c81245eeaf079917c59baa5cb4422b29b` and candidate `1b91a58c6ec763222b8a13518cacca103efb5445`. This is a separate Commercial approval, not inheritance of Client or DevTest exemptions. No other Commercial update is enabled. PostgreSQL/Storage restore remains **NOT_TESTED**; a successful Web rollback cannot undo writes or certify full-state recovery.

The fixed identities remain project `e46cb947-e96d-4fbe-8812-cefb98b64425`, environment `05f0f479-ad4a-4594-a747-465f008784bb`, Web `a1c2b06e-bf2a-4ed2-bf83-d741bcd991c1`, API `bd5c00ad-aaef-4c6f-b81b-9842d07dcd1d`.

The graphical launcher locally configures the existing **Verifică și instalează** flow for this selection. The shared confirmation, exact-SHA transport, one-dispatch fencing, version-5 journal and bounded reconciliation are reused; no schema or second executor is added. An existing pending Commercial operation blocks another installation and is recovered after restart. Cancellation before confirmation creates no operation or dispatch. No hosted action is authorized by this local integration.

Eligibility requires all of the following authenticated evidence:

- Private GitHub repository identity, stable authorized ref `refs/heads/candidate/commercial-web-ios-1b91a58`, exact commit, full comparison, one direct child and the exact two-file inventory/blobs above. The candidate is still local/unpublished; a configured ref is not publication evidence.
- Fresh, scoped Railway Web/API SUCCESS deployments at the exact Commercial baseline, with distinct deployment IDs. Both IDs are collected from Railway, not invented or copied from Client. API remains unchanged.
- Two matching authenticated configuration samples: source repo/Commercial branch, root `/`, Dockerfile.web with proven Dockerfile selection, no extra build/pre-deploy command, Caddy start, healthcheck `/` / 60 seconds and restart ON_FAILURE / 3. The existing staged validator must demonstrate EMPTY; null/empty patch is distinct from missing or unknown data. Native DOCKERFILE is never treated as generally equivalent to RAILPACK. A legacy file is usable only before 2026-12-01 with explicit active-deployment-bound resolved manifest evidence; no default or guessed fallback establishes it.
- Approved API route: the fixed Commercial HTTPS endpoint authenticated as a domain of the approved API service, or an authenticated private-network endpoint bound to the exact active Commercial API service instance/snapshot, explicit valid PORT and matching scoped targetPort. A railway.internal suffix alone is insufficient. **The Client missing-PORT exception is not available to Commercial.** Missing/contradictory route or configuration evidence blocks installation and is shown in the existing main/technical diagnostic. Configuration and route evidence enter the confirmation fingerprint; drift invalidates approval.
- Authenticated Web history reporting rollback to that baseline, fresh public TLS/shell/assets smoke and a stable Railway reread. Provider rollback availability is not a performed rollback; consider that Railway rollback can restore the previous service configuration.

The environment-scoped Commercial Project Token is introduced once through the existing masked local dialog, checked against the fixed project/environment before saving and again before an intention/dispatch. Its Windows-user DPAPI file is `CredentialVault/commercial-project-token.dat`, separate from viewer OAuth, DevTest/Client credentials, repository and SQLite. Replacement/removal invalidates pending confirmations; local removal does not revoke the token in Railway. No live credential was created/read/changed during this task.

Post-deployment reconciliation still requires the exact recorded Web deployment and SHA, SUCCESS, unchanged API deployment/SHA, correlated health/public smoke and authenticated `/api/v1/me`. Commercial uses normal LOGIN through its own fixed Web host; username/PIN and bearer are transient, with no copied Client session. Missing authentication or other mandatory proof retains RECONCILIATION_REQUIRED, without a deployment retry or automatic rollback. Rollback execution requires separate target-specific authorization.

General backups and existing [PostgreSQL/Storage recovery limitations](BACKUP-RESTORE.md) remain unchanged. Historical database-only evidence is not a current full-state backup or certified restore. This local exception does not alter either other instance's policy.

## Validation and publication boundary

Local Commercial contracts/Web typecheck, the production build with `VITE_BRAND_PROFILE=report-track` and existing branding tests passed in the candidate preparation. The unchanged original browser regression now passes **3/3**: iPhone WebKit, Android Chrome and desktop Chrome. Only the test environment was repaired: the official Playwright WebKit/winldd archives were extracted with Windows ZIP support into an isolated test folder after the Node installer stalled. No test was weakened and the candidate SHA/diff remain unchanged. The reusable test-only browser copy remains in `.commercial-iphone-test-env/browsers`; set `PLAYWRIGHT_BROWSERS_PATH` to that absolute directory when rerunning this regression. It is not an application dependency or a tracked release file. The CSS addition and test blob match the previously accepted iPhone correction; this does not imply equivalence of the rest of Commercial and Client applications.

Update Manager validation uses mocked provider/HTTPS calls, local browsers, synthetic credentials and temporary journals. It covers exact eligibility, missing/forged/expired/conflicting evidence, credential isolation, cancellation, dispatch fencing, restart, DEPLOYING to SUCCESS, timeouts/failure, changed API, authentication and bounded reconciliation. These tests establish local behavior, not current Commercial configuration or hosted release readiness. No live calls, push, deployment or real journal mutation were performed.

The candidate tree contains no GitHub Actions workflow; no workflow was added to it. The recorded Commercial deployment branch is `commercial/v20-tls-release-20261105`, distinct from the intended candidate ref. This is historical source evidence, not a fresh guarantee about Railway autodeploy. **Future publication remains gated** on an authenticated current check of the source branches/autodeploy settings for affected services and a separate exact push authorization; no deployment branch may be advanced. Do not infer that a branch-only push is safe from its name alone.

Local rollback is to stop using the unpublished candidate or revert the integration commit through normal reviewed Git history. No hosted rollback, restore, migration or journal repair is needed for this local preparation. Use the [standard Update Manager distribution workflow](RELEASE-ROLLBACK.md#update-manager-standard-distribution-workflow); a blocked Commercial operation is not permission for manual deployment.
