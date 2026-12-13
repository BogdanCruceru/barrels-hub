# Barrels Hub AI Assistant in Client Production

This record preserves the AI v1 release and its own recovery evidence. See the [subsequent AI v2.2 release](AI-ASSISTANT-V22-CLIENT-PRODUCTION-RELEASE.md) for the installed baseline and current fallback.

Client Production enabled the assistant on **12 December 2026 at 15:41:33 EET**. Active, authenticated accounts can use it within their authorized scope. Formal reports require the Executive role. [Barrels Hub](https://hub.foodstation.ro/)

## Installed versions

| Environment | Service | Source | Deployment |
| --- | --- | --- | --- |
| Client Production | API | `a4e7e53c471e34fec3e0076456bf1365f1176f6e` | `74c7d6d7-1277-4dd7-9c49-f72cdea9e8f5` |
| Client Production | Web | `a4e7e53c471e34fec3e0076456bf1365f1176f6e` | `9d87d78b-3770-4477-994c-ac3386e9c81d` |
| Development/Test | API | `ee4f75b850b8c0df4c96537578f05cf700e8ecb7` | `d2078927-d762-49fa-94c5-411d44dbd131` |
| Development/Test | Web | `d7cfc3282c395a68d73ae43dab97ac7a4714b0e0` | `d35cedd9-ee89-426a-a6e8-4f6716ef86be` |

The Client release ports the accepted DevTest changes onto the Client baseline `deda110a861dbb46115435090d527bb86e252859`. Commercial was on its previously accepted UX v26 baseline at the Client release cutoff. [Later Commercial AI release](AI-ASSISTANT-COMMERCIAL-20261212.md) [Baseline registry](INSTANCE-REGISTRY.md#ux-v26-accepted-baselines)

## Authorization, data and cost

- Client Production runs GPT-6.2 Sol with High reasoning, Standard service tier and `store=false` on the Responses API. The dedicated project is **Barrels Hub AI - Production** in the **Cursuri Suport Vital** organization. The API key and registry URL are sealed in the Client API service.
- The backend checks the active principal and canonical authorization. Names, identifiers, exact dates, descriptions, attachments and chat text stay in the application. Routing uses categorical signals. Eligible synthesis uses banded counts and authorized comparisons for stable, complete location cohorts and closed creation months. A band must remain valid after removing any single contributor. Selections outside the policy use local analysis. The backend validates model output against the authorized snapshot.
- Product Owner confirmed the client's written approval for the purpose, minimized aggregates, OpenAI, the DPA, Global transfers, retention and user notice. The parties hold the contractual documentation. The standard provider regime may retain abuse-monitoring content for up to 30 days, subject to its stated exceptions. [OpenAI DPA](https://openai.com/policies/data-processing-addendum/) · [OpenAI data controls](https://developers.openai.com/api/docs/guides/your-data)
- The Client ledger applies a shared **5 USD per UTC day and 50 USD per UTC calendar month**. Reservations are atomic and outstanding commitments count against the limits. An uncertain request retains its reservation and requires reconciliation. The switch is `ai_help.control.enabled`, managed through the dedicated operator role. The Production project's starting Usage was **0 requests, 0 tokens and 0 USD** for December at verification. The existing Development/Test shared caps remain **5 USD/day and 20 USD/month**.

## Ledger, recovery and rollback

Production remains PostgreSQL 17.6 LEGACY v24 with ledger 1–24. The private `ai_help` schema uses revision 1 and the Client all-active admission migration. The rollout applied both qualified SQL files with AI OFF. The dedicated runtime role has RLS, cannot change the switch and has no access to the operational source tables. Its connection validates the same approved CA and hostname as the app. API startup stays in `verify`.

The protected PostgreSQL and Storage checkpoint was captured at **15:09:40 EET**. The private archive was downloaded independently and matched **23,870,241 bytes** and SHA-256 `a2603ec230cd81cad41522b75f38a03bc19ecf816b2537a32297e21b7735f253`. Isolated restore confirmed **69/69 datasets** and **45/45 Storage objects**. The Client baseline and final candidate started in `verify`; the fallback also started with the new ledger installed and AI OFF. Temporary recovery resources were removed after verification. [Checkpoint procedure](RECOVERY-LEGACY-V24.md) · [Backup evidence](BACKUP-RESTORE.md#client-production-ai-checkpoint--12-december-2026)

At material incident, switch generation OFF and reconcile outstanding reservations. Use the retained `deda110a` deployment pair, API `a3f33c50-82da-40e5-b6cd-fb6696676b93` and Web `a669457b-3ca7-407e-b3af-4e973691fc03`. Keep `ai_help`, its reservations and usage history. Verify both services, the Caddy proxy and the service worker after rollback.

## Verification and acceptance

Scoped code checks covered the hosted binding, TLS, disclosure, reservations and the isolated migration with both shared caps. The independent reviews cleared the security delta and the Client CA correction. API and Web builds passed. Hosted readiness returned HTTP 200 on the direct API and the Web proxy. Web shell, manifest, worker and versioned assets returned HTTP 200, and a missing asset returned 404. The assistant catalog rejects an anonymous caller with HTTP 401 on both routes.

The checkpoint stop-to-recovery interval was **77 seconds**. The sampled non-200 readings spanned about **56 seconds**. API and Web were each deployed once at the final SHA. Client verification complied with Rule 14. It used zero paid generations, zero QA records and zero trial logins. The OpenAI model metadata check returned HTTP 200. The supplier runtime check used the verified configuration and dedicated TLS connection, with container-side SSH unavailable for the operator identity. The first operational conversation and acceptance remain with an authorized Client user.
