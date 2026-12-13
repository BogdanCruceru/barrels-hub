# Report & Track AI Assistant in Commercial

This record preserves the AI v1 release and its own recovery evidence. See the [subsequent AI v2.2 release](AI-ASSISTANT-V22-COMMERCIAL-RELEASE.md) for the installed baseline and current fallback.

Report & Track Commercial enabled the assistant on **12 December 2026 at 20:05:06 EET**. It is available to active, authenticated accounts within their canonical permissions. Formal reports require the Executive role. [Open Report & Track](https://report-track-web-production.up.railway.app/)

## Installed versions

| Environment | API source and deployment | Web source and deployment | Shared limits |
| --- | --- | --- | --- |
| Report & Track Commercial | `afbeb9be99d7f1d6b6909ca6af6f001c5a161ebd` · `74b2a7b4-ee7c-49c7-8311-0f5fac4891e7` | `afbeb9be99d7f1d6b6909ca6af6f001c5a161ebd` · `e5f61990-9477-4ad3-8dcf-020963b5d1fb` | 5 USD per UTC day and 20 USD per UTC calendar month |
| Client Production | `a4e7e53c471e34fec3e0076456bf1365f1176f6e` · `74c7d6d7-1277-4dd7-9c49-f72cdea9e8f5` | `a4e7e53c471e34fec3e0076456bf1365f1176f6e` · `9d87d78b-3770-4477-994c-ac3386e9c81d` | 5 USD/day and 50 USD/month |
| Development/Test | `ee4f75b850b8c0df4c96537578f05cf700e8ecb7` · `d2078927-d762-49fa-94c5-411d44dbd131` | `d7cfc3282c395a68d73ae43dab97ac7a4714b0e0` · `d35cedd9-ee89-426a-a6e8-4f6716ef86be` | 5 USD/day and 20 USD/month |

The Commercial source advances `codex/commercial-ux-v26` from `ac182a3ddf51ae191ec8caf76da4b6d0f455be99`. The release ports the qualified assistant and its banded disclosure policy onto the Commercial baseline, preserving Report & Track branding and the dedicated service and Storage settings. Read-only checks confirmed the established Development/Test and Client Production deployment pairs. [Instance registry](INSTANCE-REGISTRY.md#ai-assistant-release-on-12-december-2026)

## Authorization, disclosure and spend

- Commercial uses GPT-6.2 Sol with High reasoning, Standard service tier and `store=false` on the Responses API. **Report & Track AI - Commercial** is the dedicated Global project in **Cursuri Suport Vital**. Its restricted service-account key allows model metadata reads and Responses writes, has no expiry and has a 20 USD monthly hard limit. The project has no separate configured spend limit. The organization hard limit is 50 USD. The key and ledger URL are sealed in the Commercial API. An authenticated model metadata GET returned HTTP 200 without generation. [OpenAI spend limits](https://developers.openai.com/api/docs/guides/spend-limits)
- The backend rechecks active status, scope and authorization throughout the turn. Provider requests use categorical signals, approved guides and eligible bands for complete location cohorts and closed creation months. A band has to hold after removal of any single contributor. Free-text prompts, exact counts, dates, names, identifiers, attachments and private conversation content stay in the application. Ineligible selections use local handling. The backend validates results and rechecks the authorized snapshot for continuing conversations.
- Commercial Clean verification matched the retained inactive synthetic history. It identified one permanent operator, zero active locations, no active customers and no new operational records. Before introducing real customer data, confirm the applicable processing authority, permitted aggregation and confidentiality policy, DPA, Global transfers, retention and user notice. Keep generation off for that data until these conditions are recorded. Standard abuse-monitoring retention may apply with `store=false`. [Commercial Clean policy](REPORT-TRACK-COMMERCIAL-CLEAN.md) · [OpenAI DPA](https://openai.com/policies/data-processing-addendum/) · [OpenAI data controls](https://developers.openai.com/api/docs/guides/your-data)
- The instance shares the daily and monthly limits across all accounts. Admission reserves each authorized turn atomically, including counting and generation. Uncertain requests retain their commitments across period boundaries until reconciled. The 20-attempt user qualification cap does not apply to hosted normal use.

## Recovery and rollback

PostgreSQL 17.6 remains LEGACY v24 with ledger 1–24. The qualified `hosted-schema-v1.sql` and `hosted-commercial-v1.sql` were applied additively with AI OFF. The dedicated runtime role has TLS `verify-full` against the approved CA, RLS and no access to the operational source tables. It cannot change the switch or delete ledger history. API startup stayed in `verify`.

The checkpoint was captured at **19:46:50 EET**. Its independent private Drive download matched **110,960 bytes** and SHA-256 `d223f96137be1852dedf9cfa3e15f14cd52c41c5cea7b4f94d0206e1fae97c17`. An isolated restore verified **68/68 datasets and 4/4 Storage objects**, RLS, and both API builds in schema-verify mode. The preceding API started with the new ledger installed and AI OFF. The temporary isolated recovery containers and internal network were removed after verification. Checkpoint stop-to-recovery took **64.592 seconds**. The first failing sample and the first healthy sample were about **52 seconds** apart. [Backup evidence](BACKUP-RESTORE.md#commercial-ai-checkpoint--12-december-2026)

At a material incident, switch OFF through the dedicated `ai_help_operator` and reconcile any outstanding reservations. Restore the `ac182a3d` deployment pair using API `3a16b689-cf43-49ab-9422-ad81044e45fb` and Web `d9f62a1e-8828-4686-979c-65c386619163`. Preserve the database, private ledger, commitments and history. Recheck direct and proxied readiness and the service worker. [Release and rollback](RELEASE-ROLLBACK.md)

## Verification and acceptance

- Build passed for contracts, API and Web. Targeted results were 51 API, 80 Web and 5 PostgreSQL tests passed, with 2 Web cases skipped. The focused review covered the Commercial identity, approved CA, minimization, runtime privileges and shared budget gates.
- API and Web each rolled out once. Direct and Caddy health returned HTTP 200, and the assistant catalog returned HTTP 401 anonymously on both paths. The Report & Track shell, manifest, worker and versioned assets returned HTTP 200, and a missing asset returned 404. Deployment logs contained no detected startup or AI-ledger errors or credential patterns.
- One hosted guidance turn produced a validated response in 6.052 seconds. Counting and generation returned HTTP 200. Generation used 494 input and 179 output tokens, including 48 reasoning tokens. The model cost estimate was **0.002778 USD**. The ledger booked **0.005248 USD** including the conservative counting allowance, with zero unresolved reservations after the verification.
- The operational turn in the empty active scope asked for clarification and incurred no provider call. Hosted synthesis over an eligible populated cohort remains unexercised in Commercial. The inherited policy and isolated tests supply technical coverage. The Product Owner accepted the check on their device. The device model was unspecified. FINAL-05 remains closed and non-blocking.

## Approved roadmap

- AI v1 is the operational and managerial assistant.
- AI v1.1 is Feedback & Quality Analytics.
- AI v1.2 is Conversation Intelligence.
- AI v2 is Personalized Assistant.
