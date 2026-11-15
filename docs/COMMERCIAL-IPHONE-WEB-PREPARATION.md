# Commercial iPhone Web update - final result and evidence limits

## Final reconciliation and iPhone acceptance — 2026-11-14

**VERIFIED_SUCCESS applies only to this exact Report & Track Commercial iPhone update.** Deployment SUCCESS, technical reconciliation and physical iPhone acceptance are distinct evidence.

| Evidence | Recorded result | Provenance and limit |
| --- | --- | --- |
| Web deployment | `f72bc053-5d42-47b0-8aeb-bfb9dd6dc6dd`, SUCCESS; SHA `1b91a58c6ec763222b8a13518cacca103efb5445` | Operator-confirmed final deployment result; the source closeout independently matched the journal receipt and candidate. |
| API | `e24a1e8c81245eeaf079917c59baa5cb4422b29b`, unchanged | Operator-confirmed final result and recorded baseline; no API deployment or fresh runtime check is implied by this document. |
| Reconciliation | Operation `0c4abf54-72c2-42f3-9443-767e4a722203`, VERIFIED_SUCCESS | Source closeout independently read SQLite read-only: one dispatch and one matching reconciliation event, observed at `2026-11-14T21:15:53.319Z`. |
| Physical iPhone acceptance | PASS; automatic input zoom corrected | Product Owner confirmation, separate from the journal result and deployment status. |

The existing operation was reconciled without reinstallation, a duplicate dispatch or rollback during the final reconciliation. The operator reported the dashboard message **Actualizare instalată și verificată**. The durable event records the outcome, receipt and evidence digest, not individual HTTP traces or physical-device acceptance. The source documentation closeout left the journal byte-identical; this publication preparation does not repeat authentication, reconciliation, application tests or a journal query.

## Exact scope and instance separation

The approved Commercial baseline was `e24a1e8c81245eeaf079917c59baa5cb4422b29b`; the exact Web candidate is `1b91a58c6ec763222b8a13518cacca103efb5445`. The candidate changes only `apps/web/src/styles.css` and the associated `apps/web/src/ios-input-zoom.browser.spec.ts` regression. The CSS enforces the reviewed iPhone editable-field minimum size while preserving larger text and manual zoom. The retained WebKit iPhone, Android and desktop regression results are PASS; they were not rerun for this documentation integration.

This is not the Client candidate and does not establish equivalence of the rest of the applications. The [Commercial project/environment/service bindings](INSTANCE-REGISTRY.md#distinct-target-bindings) remain isolated from Client Production and Development/Test. No API, schema, data, Storage, permissions or credential change is certified by this Web-only result. Current deployment identity must be revalidated before any future authorized live action; these dated records are not a fresh infrastructure audit.

## Recovery boundary

The approved policy `COMMERCIAL_IPHONE_WEB_ROLLBACK_V1` is limited to the exact baseline/candidate pair above. Its recovery path was the verified baseline Web rollback. Availability and material configuration differences require revalidation before any future separately authorized use.

**Full Commercial PostgreSQL/Storage restoration remains NOT_TESTED.** Web rollback does not restore data, undo data writes or certify a database/Storage restore; it may restore earlier service configuration. The successful CSS update does not enable other Commercial releases or transfer Client/DevTest recovery approvals. Retain the [instance-specific recovery and rollback gates](RELEASE-ROLLBACK.md#e-instance-protection-and-recovery).

## Retained history and limits

Before the final result, five Web configuration settings were saved using the separately authorized non-deploying configuration path. A later installation dispatch occurred outside that configuration-only authorization. The source incident record retains that authorization boundary; a later result does not erase or retroactively authorize it. There was one dispatch, not a second installation during reconciliation.

An earlier result-only attempt confirmed Web/API and public checks but received LOGIN HTTP 401 / HTTP_AUTH_REJECTED, leaving DISPATCH_RECORDED with zero reconciliation events at that time. The final VERIFIED_SUCCESS supersedes that pending state. It does not establish the earlier authentication failure's root cause, a credential change or an authentication-code fix. Credentials and raw authentication responses are excluded from this record.

The detailed local preparation, configuration and incident history remains in source documentation commit `1889322ec6edaaf66e3d11d35aac6214572232d2`; this focused record preserves its relevant facts without transferring implementation-specific files missing from main.

## Publication and Project Sources

This documentation-only integration is based on `origin/main` at `2adbc22e417fe15f135520d7dc5bece01bbf391e` and draws the Commercial result from the six source documents changed in `1889322ec6edaaf66e3d11d35aac6214572232d2`. Existing main history, other-instance records and newer information are preserved. The source `tools/update-manager-browser/README.md` and updater code are absent from this main base and are not copied; relevant operator/reconciliation information is integrated into the existing [release procedure](RELEASE-ROLLBACK.md#update-manager-standard-distribution-workflow). The stale Commercial limitation in the main-based `AGENTS.md` is updated consistently.

GitHub publication and Project Sources synchronization remain **PENDING** and require their own authorization. After publication, synchronize the corresponding sources for `AGENTS.md`, `docs/AI-PROJECT-CONTEXT.md`, `docs/PROJECT-CURRENT-STATE.md`, `docs/INSTANCE-REGISTRY.md`, `docs/RELEASE-ROLLBACK.md` and this Commercial record. Preserve existing Project Source history; repository preparation alone is not proof of synchronization. No push, merge, deployment, hosted configuration change or journal mutation is part of this preparation.
