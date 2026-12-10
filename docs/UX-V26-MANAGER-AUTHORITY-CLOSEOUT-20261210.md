# UX v26 — Manager Authority & Administration

Închiderea din 10 decembrie 2026 consemnează trei instanțe instalate și acceptate fizic de Product Owner, cu **46/46 PASS** și fără observații. Acceptarea UX locală separată este **41/41 PASS**, inclusiv prototipul Slice 3A. Toate instanțele au păstrat **PostgreSQL LEGACY v24, ledger exact 1–24**. Nu a fost necesară migrare. [SHA-uri, deploymenturi și fallbackuri](INSTANCE-REGISTRY.md#ux-v26-accepted-baselines)

| Instanță | Android | iPhone | Total | Domeniul probelor |
| --- | ---: | ---: | ---: | --- |
| Development/Test | 11/11 | 11/11 | 22/22 | Instanța de validare |
| Commercial | 7/7 | 7/7 | 14/14 | Fixture-uri QA autorizate, apoi cleanup |
| Client Production | 5/5 Chrome | 5/5 Safari | 10/10 | Acces anonim read-only, conform regulii 14 |

Data și ora exacte ale verificărilor fizice Client nu au fost completate. În Client Production, autentificarea de probă, reînnoirea sesiunii, operațiunile funcționale cu scrieri, emiterea URL-urilor semnate și livrarea Push de probă rămân **NOT TESTED LIVE UNDER RULE 14**. Dovezile tehnice sunt metadatele și resursele anonime verificate, agregatele PostgreSQL read-only, controalele pasive și probele izolate. [Regula 14](../AGENTS.md#simplicity-first--proportionate-risk)

## Specificație și dovezi

| Domeniu | Comportament acceptat | Dovadă |
| --- | --- | --- |
| MGR-01 și MGR-02 | Atribuire directă în aria autorizată. EM/LM obligatoriu cu executanți eligibili, DM opțional cu selecție implicită. Raportare normală în lipsa autorității aplicabile sau a executanților eligibili confirmați. | Slice 1, UX 7/7 |
| MGR-03 și MGR-04 | Raportare cu sau fără divizie, triaj descentralizat și redirecționare a problemelor neatribuite. Istoric, Inbox și Push conform eligibilității curente. | Slice 2, UX 10/10 |
| MGR-05 | Un singur rezultat al atribuirii sau redirecționării concurente. Reconciliere idempotentă, audit și outbox fără efecte logice duplicate. | Probe integrate PostgreSQL |
| MGR-06 | Mai multe responsabilități manageriale valide pe același cont, cu evaluare pe locație și divizie și revocare independentă. | Probe Slice 1–4, inclusiv Admin → autoritate operațională |
| RESOLVE | Controlul accesului curent la locație în tranzacția de rezolvare. | Slice 2.1, 42 teste PASS |
| MGR-07 și ADMIN-01–ADMIN-04 | Utilizatori, Locații și Divizii, editor unic, aceeași asociere din ambele perspective și rezumat backend al granturilor efective. | Prototip Slice 3A 12/12 și build Slice 3B 12/12 |

Slice 4 a calificat 15 grupe integrate pe buildurile reale și date sintetice, inclusiv configurare și revocare în aceeași sesiune, redirecționare, integritate, conflicte și retry. Cele 1.843 de execuții tehnice anterioare includ reluări. Sunt distincte de cele 41 acceptări UX și de cele 46 verificări fizice. REG-01, REG-02 și REG-03 păstrează verificarea alternativelor, operațiilor consecutive și persistenței. PERF-01 a păstrat un apel PostgreSQL pentru lista Cereri și două citiri pe seturi pentru ramura triaj Inbox în probele locale. [Autorizare](03-roles-and-permissions.md#ux-v26--autoritate-managerială) · [Interfețe](05-ui-spec.md#ux-v26--manager-authority--administration) · [Compatibilitate](RELEASE-ROLLBACK.md#ux-v26-release-fără-migrare)

## Recovery și durate observate

| Instanță | Execuție consemnată | Indisponibilitate API observată |
| --- | ---: | ---: |
| Development/Test | 69 min | 3 min 29 s |
| Commercial | 51 min, release tehnic | 3 min 49 s |
| Client Production | 22 min 23 s în intervalul protejat | 67 s |

Indisponibilitatea a fost măsurată prin eșantionare. Scopurile și limitele de timp ale celor trei operațiuni diferă. Client Production a folosit intervalul protejat 18:30–20:00 EET și a încheiat verificarea tehnică la 18:51:40 EET. Cele patru restore-uri independente includ checkpointul de pre-cleanup Commercial. [Cutoff-uri, dimensiuni și hashuri](BACKUP-RESTORE.md#ux-v26-legacy-v24-recovery-points) · [Procedură calificată](RECOVERY-LEGACY-V24.md)

## Commercial Clean și AI Assistant

Commercial a eliminat 80 de înregistrări QA UX v26 și două obiecte Storage asociate. **COMMERCIAL OPERATIONAL CLEAN STATE: VERIFIED.** Excepția istorică `QA_FOTO_180805` este inactivă și acceptată cu protecțiile de imutabilitate și audit păstrate. **FULL PHYSICAL QA PURGE: NOT PERFORMED.** [Inventar rezidual și politică](REPORT-TRACK-COMMERCIAL-CLEAN.md)

AI Assistant rămâne o dezvoltare separată. Handoverul fixează diferențele și controalele care trebuie păstrate înainte de integrare. [Handover](AI-ASSISTANT-UX-V26-HANDOVER-20261210.md)
