# Client Production: approved iPhone Web patch

## Scope and authority — 2026-11-13

The Product Owner approved a local Update Manager implementation for **only** candidate `2bdd69898676d6129fb0fd9cca08e9769fcc5f91`, selected through `candidate/client-web-ios-2bdd6989`, from Web/API baseline `155039f0f8dc0459cdfb87ae109901376e760b7f`. The approved recovery method is Web rollback. This is a target-specific exception, not the reusable DevTest policy or approval for other Client releases. The iPhone behavior was previously accepted physically in DevTest; this local work does not repeat or extend that acceptance.

| Identity | Required value |
| --- | --- |
| Project | `a8c01a79-56d9-4e44-a50b-b9f5d406b381` |
| Environment | `864f7470-3b98-467a-9f60-e0042c87df99` |
| Web service / baseline deployment | `e0d6b60a-98f9-443a-a48d-e12c2acf970e` / `9837981a-fa9b-4bac-8a1b-78d7e598b463` |
| API service / baseline deployment | `c0e77764-8416-4994-8c87-d42384cc60f8` / `538f3377-84e6-41e0-b1d6-b254f1b0ba5a` |

Fresh authenticated GitHub comparison must demonstrate exactly one child commit, no divergence, and the complete two-file inventory. The immutable blobs are `apps/web/src/styles.css` (`2ceec1e370b2e2728c0e8ff80e4cd608775aa7de`, +25/-0) and the added `apps/web/src/ios-input-zoom.browser.spec.ts` (`b85bad922a160835d1399fe78fde697cb86515be`, +204/-0). No API, contracts, schema, migrations, authentication, permissions, configuration or Storage behavior changes are admitted. Another SHA, baseline or inventory remains blocked.

## Fresh evidence, not declarations

The shared collector requires authenticated GitHub and Railway observations, the exact successful Web/API baselines, a complete empty staged patch, provider-reported rollback availability for the current Web baseline, and a public Web shell/asset probe bracketed by matching Railway observations. Evidence is fresh for at most 30 seconds and is recollected immediately before dispatch. Changing source, target, baselines, recovery identity, configuration, credentials or session invalidates the confirmation. Caller-supplied JSON cannot create trusted evidence.

Configuration is read through the existing Railway GraphQL transport. The graphical launcher uses the separate Client Project Token for this configuration read; it does not widen viewer OAuth scopes or reuse the DevTest configuration grant. The result validates repository/source branch `client/approval-safety-20261030`, native `DOCKERFILE` with `Dockerfile.web` or `/Dockerfile.web`, root `/` or an explicit absent override, cleared build/pre-deploy/legacy commands, Caddy startup or the unchanged Dockerfile CMD, healthcheck `/`, and explicit supported restart/timeout values. Native overrides must agree with effective service fields. The whole Web configuration is fingerprinted and must remain stable during review. No settings are written.

Rendered `API_PROXY_UPSTREAM` and `VITE_API_URL` are inspected privately against the fixed Client API and approved same-origin routes. A missing, redacted, foreign or unknown route blocks installation, as does a Dockerfile override. Variable values and raw provider responses are not returned to the dashboard or logged. Unknown settings, permissions, staged data or provider errors remain blocking; the local tests are not live configuration evidence. This preflight is not proof of the future runtime.

## Operator flow and credential isolation

1. Start the graphical **Update Manager Browser** launcher and connect the existing Railway viewer session. Select **Client Production** and the approved iPhone update.
2. Once, use the existing **Detalii tehnice și diagnostic → Accesul de instalare Client Production → Configurează sau înlocuiește tokenul**. Enter the environment-scoped Client Project Token in the local masked dialog. The reader validates its fixed project/environment before saving; provider permission failures remain blocking. No token is copied through a terminal or conversation.
3. **Verifică și instalează** refreshes evidence and presents one final confirmation of target, exact SHA, unchanged API and Web-only recovery. Deployment still requires a separate explicit authorization for this exact Client operation; the local implementation prompt did not authorize it.
4. The unchanged exact-SHA executor revalidates token identity and dispatches only the fixed Web service. The existing durable SQLite protocol fences duplicate operations. Automatic result collection checks the receipt, Web SHA, unchanged API, public health and authenticated `/api/v1/me` before reconciliation can succeed. There is no automatic retry or rollback.

The Client Project Token and renewable application refresh session use separate DPAPI CurrentUser files (`client-project-token.dat`, `client-session.dat`) outside repository and journal. They are separate from all DevTest and OAuth credentials. The existing masked login dialog asks for the **Client application** user/PIN only when required; the PIN is never saved. Unknown refresh/revocation results remain UNKNOWN and are not retried with a possibly rotated credential. Replacement, local removal and session revocation invalidate pending confirmations. Local token removal does not revoke it at Railway. Same-user malware and Windows profile compromise remain outside this protection.

Token setup/removal displays the **local Update Manager endpoint's HTTP status** and an allowlisted diagnostic code; this is not the Railway upstream HTTP status. `CREDENTIAL_VALIDATION_UNAVAILABLE` means validation could not finish and saving was not attempted. Rejection and wrong-target codes remain distinct. `CREDENTIAL_SAVE_FAILED` means identity validation passed but DPAPI encryption/atomic file saving was not confirmed; it does not identify an operating-system subcause or prove the file absent. Unknown response bodies, malformed success responses and transport failures receive fixed diagnostic codes, never raw bodies, tokens or exception text. No diagnostic retries a request, changes acceptance rules or writes to the release journal. These local changes cannot recover the earlier failed request's missing response or establish its cause.

Blocked Client preflight now displays the existing `configurationReasons` as allowlisted codes with plain-language explanations in the one-confirmation flow, its technical diagnostic and the existing read-only shared preflight. Reasons distinguish identity/baseline, API routing, staged data, incomplete/unreadable settings and specific configuration conflicts. Duplicate reasons are collapsed; unknown/malformed/missing reasons show a fixed unavailable explanation without exposing raw values. The generic configuration failure no longer recommends entering/replacing the token or implies that it is invalid. A new simplified check replaces its previous diagnostic; `UNKNOWN` settings and all original backend STOPs still block eligibility. This changes presentation only, adds no collection request and neither updates a credential nor authorizes deployment.

After restart the existing reconciliation protocol may corroborate **only this exact Client operation** using its receipt, fixed baselines, unchanged API and complete ordered Railway history prefix with exactly one matching later deployment. Missing or ambiguous history remains `RECONCILIATION_REQUIRED`; restarting never restores an install confirmation or sends another deployment.

## Recovery and limits

`CLIENT_IPHONE_WEB_ROLLBACK_V1` records the approved exemption from a new PostgreSQL backup/restore for this exact CSS/test patch. It keeps restore `NOT_TESTED`; no PostgreSQL, Vault, Storage or full Supabase recovery is certified. The historical [Client checkpoint limitations](BACKUP-RESTORE.md#client-production-v20-checkpoint-and-restore--2026-11-06) remain unchanged. A provider rollback flag is availability evidence, not a tested restore. Rolling back Web does not undo application writes or recover data.

A separately authorized rollback would restore the recorded Web baseline only after checking its configuration and current API compatibility; Railway rollback can restore older service configuration too. Do not roll back API, database or Storage under this exception. All other Client candidates retain the strict policy; Commercial is unchanged.

Implementation verification used mocked providers, synthetic credentials, temporary journals, isolated Windows vaults and browser fixtures. No real journal, credential, provider configuration, deployment or hosted data was changed. Real read-only preflight, Client credential permissions and post-deployment checks must be verified under their separate authorizations. Reverting the local implementation commit disables this path; it does not revert a deployment or its journal.
