# Project orientation: Barrel Hub and Report & Track

## Web Push · 17 decembrie 2026

Plafonul comun este de 20 de abonamente active neexpirate per cont. DEV Android 4/4 PASS confirmat de Product Owner. Commercial și Barrels au trecut verificările tehnice. Acceptarea fizică Push rămâne în așteptare pentru ambele. Consultați [politica](11-generic-web-push.md) și [registrul](INSTANCE-REGISTRY.md). Promovarea a preluat doar modificările Push. C+ rămâne exclusiv Commercial. Regula 14 se aplică în Barrels. [Raportul Push](PUSH-LIFECYCLE-20261217.md) distinge acceptarea Push de verificările anterioare de identitate.

## Railway · 17 decembrie 2026

[Registrul administrativ](RAILWAY-PROJECT-NAMES-20261217.md) identifică DEV, Commercial și Barrels după ID. Etichetele Railway nu modifică profilurile Web, domeniile sau acceptarea fizică de mai jos.

## Commercial C+ · acceptare fizică · 17 decembrie 2026

[Raportul tehnic Release A](RELEASE-A-COMMERCIAL-20261217.md) consemnează Web `10a07002` și API păstrat la `15b7d824`. Android 14/14 și iPhone 13/13. [Bilanțul din 17 decembrie](RELEASE-CLOSEOUT-20261217.md) documentează 45/45, arhitectura și profilurile. C+ este exclusiv Commercial. Excepția Barrels DEV privește doar identitatea de instalare. Client Production păstrează Barrels Hub implicit. [Registru tehnic](TECHNICAL-DEBT-20261217.md). [Plan de consolidare](RELEASE-AB-CLOSEOUT-PLAN-20261217.md).

## Barrels DEV · acceptare fizică · 17 decembrie 2026

[Dosarul Release B](RELEASE-B-DEVTEST-20261217.md) consemnează 18/18 pe Android și iPhone, Web `d405938c` și API păstrat la `2e0a47da`. Datele de mai jos sunt istorice.

## AI v3.1 și PWA Share Target · 13 decembrie 2026

Toate instanțele rulează AI v3.1 în disponibilitate generală și Web cu Share Target. Product Owner a acceptat în Client raportul de activitate și comparația locațiilor după hotfix. Rapoartele și măsurătorile din ziua de 13 decembrie sunt centralizate în [închiderea release-ului](RELEASE-CLOSEOUT-20261213.md). [Referințe din 13 decembrie](INSTANCE-REGISTRY.md#ai-v31-și-pwa-share-target--baseline-uri-13-decembrie-2026)

Folosește ordinea permanentă din AGENTS.md. H1, H2 și M1 se aplică la fiecare citire, expediere și continuare. Rule 15 păstrează disponibilitatea normală în limitele permisiunilor. Rule 14 guvernează verificările Client. Starea AI v2.2 și Rule 15 publicate prin PR #21 și #22 rămân în istoricul de mai jos.

## Rule 15 — No unauthorized restrictions · 13 decembrie 2026

Păstrează disponibilă funcționalitatea autorizată în limitele permisiunilor existente. O restricție nouă cere un risc demonstrat și aprobarea explicită a Product Owner, cu excepția controalelor indispensabile de securitate sau a obligațiilor legale aplicabile. Califică folosind restricții de laborator limitate la test și pregătește disponibilitatea generală conform mandatului. Într-un release, limitează la operațiunea afectată orice condiție juridică indispensabilă pentru activare și continuă în siguranță lucrările tehnice autorizate. [Regula canonică](../AGENTS.md#simplicity-first--proportionate-risk) · [Procedura de release](RELEASE-ROLLBACK.md#instalare-tehnică-și-activarea-prelucrării)

## AI v2.2 acceptat pe toate cele trei instanțe · 13 decembrie 2026

Product Owner a confirmat **59/59 verificări fizice**. Development/Test are 33/33, dintre care 17/17 AI v2.1 și 16/16 AI v2.2. Commercial are 12/12, 6/6 Android și 6/6 iPhone. Client Production are 14/14, 7/7 Android și 7/7 iPhone. Ultimele verificări Client acoperă interfața și navigarea conform Rule 14.

Punctul de plecare este perechea API/Web instalată în instanța exactă. Aplicația păstrează o singură bază de cod, cu deployment, PostgreSQL, Storage, secrete, domenii și plafoane separate. [Registrul instanțelor](INSTANCE-REGISTRY.md#ai-v22--baseline-uri-acceptate) · [Starea operațională](PROJECT-CURRENT-STATE.md#ai-v22-acceptat-pe-toate-cele-trei-instanțe--13-decembrie-2026)

### Trasabilitate AI v1.1–v2.2

| Checkpoint | SHA | Rezultat |
| --- | --- | --- |
| AI v1.1 | `1883bcbd52d040a17572d82df94f90335aa7b019` | [Feedback, Quality Analytics și Copy eligibil](AI-ASSISTANT-V11-FEEDBACK-COPY.md) |
| AI v1.2A | `86e046357eb92e4799065b886c79da4b28689dcd` | [Conversation Intelligence cu selecții autorizate și revalidate](REPORT-TRACK-AI-PHASE-3.md#ai-v12a--continuitate-operațională-locală--12-decembrie-2026) |
| AI v1.2B | `62e3ad24bcd5f03556bc68f9a4122725bfcf09d3` | [Saved Conversations private](AI-ASSISTANT-V12B-SAVED-CONVERSATIONS.md) |
| AI v2 | `d631f995969b33861a2f3c2634da986f72c0f8ca` | [Preferințe persistente și prezentare adaptată](AI-ASSISTANT-V2-PERSONALIZATION.md) |
| AI v2.1 | `8c9bd36c82d02d5880ef53a95f651d493c5fa90a` | [19 corecții de conversație și UX](AI-ASSISTANT-V21-DEVTEST-RELEASE.md) |
| AI v2.2 | `e3026fb4c227f96cbee99d0c6764ea8c8cd5d24c` | [Unified Chat și interfață mobilă compactă](AI-ASSISTANT-V22-LOCAL.md) |

Înregistrările documentare sunt `afe020657bfa351860d8307f7f4f5bd2820d18e4` pentru release-ul consolidat Development/Test, `09c3c3d` pentru AI v2.1, `ac79d694` pentru AI v2.2 Web, `79fab808` pentru Commercial și `e9aded80` pentru Client Production.

### Rule 13 — durate efective AI

| Operațiune | Durata raportată |
| --- | --- |
| AI v1.1 | 39 min |
| AI v1.2A | 33 min |
| AI v1.2B | 36 min |
| AI v2 local | 25 min |
| Release consolidat Development/Test | 44 min |
| AI v2.1 local | 28 min |
| Release AI v2.1 | 27 min |
| AI v2.2 local | aprox. 27 min |
| Release Web AI v2.2 | aprox. 22 min |
| Commercial AI v2.2 consolidat | 47 min 22 s |
| Client Production AI v2.2 protejat | 27 min 39 s |

Totalul istoric este de aproximativ **5 h 56 min**. Duratele sunt repere pentru execuția agentului. Separă etapele și dependențele externe când măsori sau faci o estimare nouă. [Rule 13](../AGENTS.md#simplicity-first--proportionate-risk)

### Continuous Improvement

Folosește indicatorii disponibili în limitele de confidențialitate pentru a prioritiza propozițiile neclare, răspunsurile nefinalizate și întârzierile observate. Păstrează o bază de comparație și folosește probe sintetice focalizate în Development/Test pentru orice candidat viitor. Urmărește acoperirea celor două fixture-uri lipsă, recuperarea externă Development/Test și handoff-ul PWA într-o filă veche când există dovezi eligibile. Validarea pe date reale rămâne un pas distinct sub autoritatea și regulile fiecărei instanțe.

Rămân consemnate cele două fixture-uri Web lipsă, copia externă independentă neconfirmată pentru checkpointul AI consolidat Development/Test și actualizarea automată neobservată într-o filă rămasă deschisă pe buildul anterior. Comercialul fără date eligibile și Client Production sub Rule 14 au scenarii rămase NOT TESTED. Acceptarea interfeței Client este distinctă de utilizarea operațională pe date reale. FINAL-05 rămâne CLOSED — NON-BLOCKING.

## Historical Commercial AI v1 · 12 December 2026

Commercial enabled the assistant on 12 December 2026 at `afbeb9be` with common 5 USD/day and 20 USD/month caps. GPT-6.2 Sol High uses Standard and `store=false`. Backend authorization and the qualified banded policy apply, with formal reports reserved for Executive. Data approval and user notice are required before real customer onboarding. [Commercial AI release](AI-ASSISTANT-COMMERCIAL-20261212.md)

## Historical Client Production AI v1 · 12 December 2026

The assistant is active in Client Production from 12 December 2026 at `a4e7e53c`. Active accounts inherit canonical backend permissions, with formal reports reserved for Executive. The dedicated OpenAI project uses GPT-6.2 Sol High, Standard and `store=false` with common caps of 5 USD/day and 50 USD/month. Client Rule 14 applies to further verification. Development/Test and Commercial have their own baselines. [Current AI release record](AI-ASSISTANT-CLIENT-PRODUCTION-20261212.md)

## UX v26 Manager Authority & Administration accepted

Start with the exact deployed instance, the current verified source and the scope of authorization. UX v26 is deployed on Development/Test, Commercial and Client Production. All three keep LEGACY v24 and ledger 1–24. Product Owner physical acceptance is 46/46 and local UX acceptance is 41/41 including the prototype. Client verification remains subject to [rule 14](../AGENTS.md#simplicity-first--proportionate-risk). [Baseline registry](INSTANCE-REGISTRY.md#ux-v26-accepted-baselines) · [Close-out](UX-V26-MANAGER-AUTHORITY-CLOSEOUT-20261210.md)

Evaluate roles, explicit location access, memberships and management scopes independently at each backend operation. UX v26 introduces scoped direct assignment, optional report routing, decentralized triage and redirection, checks current location access for RESOLVE and exposes an Executive-only editor for configuring the existing authorization model. The administrative authority summary describes specific effective grants. Preserve the existing policies for linked approvals, Informări, private attachments and other Task operations. [Authorization](03-roles-and-permissions.md#ux-v26--autoritate-managerială) · [System design](04-system-design.md#ux-v26--cereri-autoritate-și-administrare)

Reuse qualified recovery components and the four cutoff-specific records. Confirm recovery currency for each new sensitive operation. Commercial requires verified operational clean state after test acceptance, with the historical exception documented separately. The 10 December AI handover preserves the separate worktree and laboratory evidence. [Recovery](RECOVERY-LEGACY-V24.md) · [Commercial Clean](REPORT-TRACK-COMMERCIAL-CLEAN.md) · [AI handover](AI-ASSISTANT-UX-V26-HANDOVER-20261210.md)

The remaining sections provide historical evidence as of their stated dates.

## UX v25.1 Informări accepted on 8 December 2026

Product Owner accepted **16/16** physical checks, split **Android 8/8** and **iPhone 8/8**, with no observations. Development/Test passed 8/8, Commercial 4/4 with fixture limits, and Client Production 4/4 read-only under rule 14. UX v25 **56/56**, UX v24 **80/80** and Release B v23 **118/118** retain their separate historical scope. All three instances retain LEGACY v24, ledger 1–24, and their previous APIs.

The Web-only hotfix creates the FIRST draft before publication with or without files, starts a new draft identity on each entry to Informare nouă and confirms the validated recipient selection with one click. A changed selection keeps the draft and message and requires a new click on the updated list. Adding participants to an existing conversation retains the separate history-access confirmation. Development/Test demonstrated hosted publication and persistence for the 404/409 fixes, and verified the final control on the exact hosted Web build. The single-click publication and changed-recipient reconciliation were exercised in the integrated laboratory. Commercial live publication was **NOT TESTED** because there were no eligible recipients. Client Production live publication was **NOT TESTED** under rule 14. The Product Owner's read-only checks covered the existing session and UI. Automatic PWA handoff in an already-open session remains unobserved. Apply REG-01 through REG-03 to affected flows in proportion to their impact and keep Client Production verification read-only under rule 14. [Hotfix release record](UX-V25.1-INFORMARI-RELEASES-20261208.md) · [Installed baselines](INSTANCE-REGISTRY.md#ux-v251-informări-accepted-baselines) · [Regression rules](../AGENTS.md#focused-regression-testing--8-december-2026)

## Backup and recovery tools on GitHub

Use the archive custody scripts and the v23 recovery reader from reviewed Git revision `7f351400acb024c0ebb6ae334b3d070012827fc7`. Their Git dependencies travel with the checkout. The authorized operation supplies its own private Windows profile or manual custody, prepared runtime and protected checkpoint inputs. Keep the v23 reader evidence bound to the pre-v24 recovery profile. [Archive custody](../tools/archive-custody/README.md) · [Recovery reader](../tools/recovery-v23/README.md) · [Backup procedure](BACKUP-RESTORE.md)

## UX v25 accepted on 8 December 2026

All three instances run LEGACY v24, ledger 1–24. The Product Owner accepted 56/56 physical checks. UX v25 combines PERF-01, four direct Home actions, compatible historic navigation, private PDF attachments and direct attachment publication with confirmation and draft protections. Development/Test and Client use Barrels Hub. Commercial retains Report & Track. Apply rule 14 to Client checks. The close-out records the unconfirmed Staff, Commercial and PWA scenarios.

Reuse the environment-specific risk policy and verify DPAPI custody from the actual executor before downtime. For a v24 incident, retain the schema and data and use the exact compatible images when authorized. [Close-out](UX-V25-CLOSEOUT-20261208.md) · [Registry](INSTANCE-REGISTRY.md#ux-v25-accepted-baselines) · [Attachment model](UX-V25-ATTACHMENTS.md) · [Backup and custody](BACKUP-RESTORE.md#windows-archive-password-custody)

## UX v24 accepted on 6 December 2026

All three instances have closed NAV-01–NAV-08. Product Owner physical acceptance is **80/80** across Development/Test, Commercial and Client Production. At the UX v24 cutoff each instance used its LEGACY v23 API and database. See the [acceptance and limits](PROJECT-CURRENT-STATE.md#ux-v24-across-all-three-instances), [UX v24 deployments](INSTANCE-REGISTRY.md#ux-v24-accepted-baselines), [UX specification](05-ui-spec.md#ux-v24--navigație-și-inbox) and [Web recovery](RELEASE-ROLLBACK.md#ux-v24-web-rollback). The dated Release B v23 record below retains its separate physical and recovery evidence.

## Release B v23 accepted on 1 December 2026

Development/Test, Commercial and Client Production completed their separate LEGACY v23 promotions and Product Owner device checks, with **118/118 PASS** across the release stages. The three independent v22 checkpoints restored 193 datasets and 67 private objects in total. Informări stay outside Rapoarte. Voice remains deferred. [Current state](PROJECT-CURRENT-STATE.md#release-b-v23-across-all-three-instances) · [Installed baselines](INSTANCE-REGISTRY.md#release-b-v23-final-baseline)

Development/Test serves the compact chat Web release of 1 December with the 30 November PDF and notification-navigation API on LEGACY v23. The Product Owner accepted Android and iPhone for the original release (14/14 per platform), the PDF and notification-navigation patch (7/7 per platform), and Compact Mobile Chat (9/9 per platform). Development/Test Release B closed at **60/60 PASS**. Voice remains deferred. [Current state](PROJECT-CURRENT-STATE.md#release-b-in-developmenttest)

Report & Track Commercial installed Release B on 1 December on LEGACY v23. The independent pre-migration archive restored all 64 database datasets and four private objects. API and Web verification passed. The Product Owner closed Commercial physical acceptance at **36/36 PASS** across Release A, Informări and Compact Chat & PWA. Its maintenance policy applies while the instance has no active customers or users. [Commercial acceptance](COMMERCIAL-RELEASE-B-v23.md) · [Maintenance policy](INSTANCE-REGISTRY.md#commercial-maintenance-policy-on-1-december-2026)

## Release A on 30 November 2026

All three Web instances received the responsive deadline picker and platform-specific PWA installation. At the Release A cutoff all APIs were on LEGACY v22. Development/Test passed 8/8 on Android and iPhone. Commercial later passed 5/5 on each platform during v23 acceptance. Client Production confirmed the calendar, deadline selection and PWA on both devices in its v23 acceptance. [Release A verification](PROJECT-CURRENT-STATE.md#release-a-mobile-ux-and-pwa) · [Instance registry](INSTANCE-REGISTRY.md#release-a-web-deployments)

## Client Production Release B on 1 December 2026

Client Production runs LEGACY v23, ledger 1–23. API and Web serve `13c524828814c96efcdf08d3a1524c6ccb2b9e6b`. Push and photographs are enabled, with TLS `verify-full` and API drain/overlap 60/0. The independent v22 checkpoint restored all 65 PostgreSQL datasets and 35 private objects. Physical acceptance is 22/22. Automatic rollback handoff in an already-open PWA tab remains not observed. Apply rule 14 to all Client verification. [Release and recovery record](CLIENT-RELEASE-B-v23.md) · [Installed deployments](INSTANCE-REGISTRY.md#client-production-release-b-v23-on-1-december-2026)

## Commercial v22 on 29 November 2026

At the 29 November checkpoint, Commercial ran LEGACY v22 with photographs and Push enabled. The installed v22 source included the signed-photo-URL API fix. Its independent checkpoint restored all 64 PostgreSQL datasets and five private Storage objects, including the conversation thumbnail. [29 November service versions](INSTANCE-REGISTRY.md#commercial-v22-installation-on-29-november-2026) · [Private photo recovery](TASK-CONVERSATION-PHOTOS-V22.md#recuperarea-independentă-a-fotografiilor-commercial)

## Development/Test acceptance on 26 November 2026

Development/Test ran LEGACY v22 at the 26 November checkpoint. The Product Owner accepted the Task workflows and the installed PWA on physical devices. Use the [release record](PROJECT-CURRENT-STATE.md#developmenttest-v22-acceptance-on-26-november-2026), [instance registry](INSTANCE-REGISTRY.md#developmenttest-v22-on-26-november-2026) and [promotion and recovery procedure](RELEASE-ROLLBACK.md#v22-promotion-and-recovery). At that date, Client Production and Commercial each retained their separately accepted v21 baseline. Map the complete approved change set onto each target before seeking its own release approval.

## Application baseline on 20 November 2026

Development/Test, Client Production and Commercial have accepted v21 installations on their separate LEGACY v21 databases. Consult the [installed SHAs and feature settings](INSTANCE-REGISTRY.md#accepted-v21-installations-on-20-november-2026), [Task, Inbox and Push acceptance](PROJECT-CURRENT-STATE.md#accepted-task-workflows-on-20-november-2026) and [backup coverage and code rollback](RELEASE-ROLLBACK.md#v21-recovery-points-and-code-rollback). The Supabase monitoring procedure and proposed Inbox optimizations from PR #3 continue to apply. [Usage monitoring](RELEASE-ROLLBACK.md#supabase-usage-monitoring) · [Inbox backlog](06-mvp-backlog.md#backlog-tehnic-pentru-inbox)

## Environment-specific proportionate risk — 8 December 2026

Start with the exact target, real data and customer activity. Development/Test is for synthetic development and validation and permits authorized technical downtime. Reuse valid evidence and select the smallest sufficient checkpoint and checks for the actual risk. Commercial can follow a simplified procedure while the Product Owner confirms no customers or operational data. Reassess upon a change in use and preserve existing data until the exact loss or deletion is authorized. Client Production keeps rule 14, read-only operational checks and its mandatory target-specific recovery and migration gates.

Use an extra check only if it covers a concrete uncertainty and can affect the decision after considering the existing evidence, changes in conditions and a simpler sufficient option. Security, authorization, isolation, integrity and schema compatibility apply in all three instances. An exception for recovery or data loss requires an explicit, target-specific decision. [Permanent operating rules](../AGENTS.md#environment-specific-proportionate-risk--8-december-2026) · [Release and rollback](RELEASE-ROLLBACK.md#environment-specific-proportionate-risk--8-december-2026)

## Independent AI verification — 7 December 2026

Use Railway Cloud Agent selectively as a second opinion for Work's proposed solutions, Codex code, incidents, deployment/migration plans, UNKNOWN reconciliation and missed safeguards when the benefit justifies the cost and time. Follow the [permanent Independent AI Verification policy](../AGENTS.md#independent-ai-verification--railway-cloud-agent) and [dated evaluation with scores and limits](PROJECT-CURRENT-STATE.md#railway-cloud-agents-evaluation--7-december-2026).

The existing DevTest — AI Technical Diagnostic automation uses Run as Railway, APPROVE_EDITS and `enabled=false`; use only authorized, supervised manual requests. The accepted instructions support `MONITORING`, `INCIDENT_DIAGNOSIS`, `CODE_REVIEW` and `UPDATE_DIAGNOSIS`, with evidence-driven findings and checks appropriate to the objective rather than unrelated infrastructure surveys. For incident diagnosis, follow symptom → evidence → possible causes → probable cause → concrete checks → recommended remediation → validation → rollback, without performing changes. Never approve edits or treat its agreement as release evidence. Rule 14 and instance isolation remain mandatory; no automatic AI gate or remediation is added to Update Manager or Recovery Engine.

## Standard update distribution - 2026-11-14

Update Manager is the preferred standard for supported, eligible instance updates. Develop and review an isolated candidate, identify its exact GitHub SHA, validate the selected instance and applicable compatibility/configuration/recovery evidence, then use the approved graphical operator workflow with one exact-operation confirmation. Development/Test is the normal first validation target. Follow the [canonical release procedure](RELEASE-ROLLBACK.md#update-manager-standard-distribution-workflow); a blocked or unsupported operation is not automatically eligible for manual deployment.

Real Development/Test and the exact Client iPhone Web operation reached VERIFIED_SUCCESS; the Product Owner separately accepted the Client iPhone behavior. These exact-operation records do not prove general instance eligibility. The graphical launcher and local Windows-protected credential/session mechanisms are implemented in the Update Manager work. The simplified dashboard and automatic progress at local commit `69828623394ac1667f747f2806f17e91c9b1a046` are distinct from proof that this version is installed on the operator's Desktop.

Use GitHub Actions evidence only from approved workflows/producers, authenticated and bound to the exact candidate and required inputs, with coverage matching the change. Workflow availability and local tests alone do not make uncovered classes eligible. The exact Commercial iPhone update reached VERIFIED_SUCCESS on 2026-11-14, with separate Product Owner physical iPhone PASS. At that date the Commercial full restore was recorded as NOT_TESTED. The Client iPhone exception was limited to that release. Consult the dated v21 recovery record above for the later isolated restores and remaining provider limitations.

## Canonical guides and scope

- [Release, reconciliation and recovery boundaries](RELEASE-ROLLBACK.md)
- [Recorded Update Manager state and evidence limits](PROJECT-CURRENT-STATE.md)
- [Distinct instance bindings and eligibility](INSTANCE-REGISTRY.md)
- [Commercial iPhone final result, provenance and recovery limits](COMMERCIAL-IPHONE-WEB-PREPARATION.md)
- [Existing system design](04-system-design.md), [roles and permissions](03-roles-and-permissions.md), and [confirmed business decisions](09-business-decisions.md)

This focused policy integration comes from documentation commit `607e7213f7ade1e766a41e1d9092d5d4d267cf04`. The target main base for this integration, `bc80afd43c812eece810c6783eccfe8040e8cb5d`, did not contain these five canonical documents or the full Update Manager implementation. This documentation publication transfers no updater or application code and does not install a launcher. Existing guides and history are preserved; their initial-deployment instructions are not current release authority for existing instances. Recheck real source and target state before any separately authorized live action.

The Commercial closeout supplement is integrated from documentation commit `1889322ec6edaaf66e3d11d35aac6214572232d2` onto main base `2adbc22e417fe15f135520d7dc5bece01bbf391e`. Its dated result supersedes the earlier Commercial-unvalidated statement only for that exact operation. The original integration provenance above, other-instance records and implementation limits remain in place; no missing updater code or technical README is transferred.
