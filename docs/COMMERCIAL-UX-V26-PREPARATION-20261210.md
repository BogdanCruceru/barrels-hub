# UX v26 — pregătire Commercial, 2026-12-10

## Starea acceptată în Development/Test

**UX v26 — DEVELOPMENT/TEST FULLY ACCEPTED — 22/22 PASS.** Product Owner a confirmat Android 11/11 și iPhone 11/11, fără observații. Acceptările locale anterioare sunt 41/41, incluzând prototipul. Sursa acceptată este `bf0b346a54305fd3e0c5c183a7e4082c7f683040`. API Railway `39b4cdbe-c09d-4db0-841c-9687f3014e1f`, Web `ae0bf5d5-3504-4417-a126-f10c8a6c2ff1` și PWA `e25ddc75-22ba-4c8d-bed7-20e891f29018`. Checklistul fizic, inventarul QA, rezultatele de release și probele recovery rămân în dosarul local Development/Test.

## Baseline Commercial observat read-only

Product Owner a confirmat că Commercial nu are clienți activi sau date operaționale reale. Datele deja înregistrate fac parte din checkpointul de protecție. Identitatea Railway verificată este `report-track-commercial`, proiect `e46cb947-e96d-4fbe-8812-cefb98b64425`, mediu `05f0f479-ad4a-4594-a747-465f008784bb`. Supabase `iejwixsxkesqyfrwscdr`. Catalogul instanțelor rămâne punctul de referință pentru release. [Instance Registry](INSTANCE-REGISTRY.md)

| Serviciu | SHA activ | Deployment Railway | Digest imagine |
| --- | --- | --- | --- |
| API | `5aa5c87acbb42dfd24f5c31c686e3beb5d3ab9d2` | `410aeb22-8954-4d49-9a5a-97ebed606f3d` | `sha256:144f20292e4a3d15a6baa5d575bf0b1b9d8447af25b9a8f239211fc6f10191fe` |
| Web | `58a71d5ae941f9e99dde34bf97aadbe145b47d09` | `371b27e7-ca37-4f44-be3b-14b6ae62135e` | `sha256:f1525f65aeb1afc672551d984d14204c040a9fc26065216437e741ac436c0dce` |

Ambele servicii sunt configurate pe `commercial/v20-tls-release-20261105`. La preflight aveau câte o instanță sănătoasă, autodeploy oprit, zero triggere și zero schimbări staged. Health, liveness și readiness au răspuns HTTP 200 direct și prin Web. Manifestul și service workerul răspund HTTP 200, cu brandul Report & Track și PWA `0bbbd2ee-6dfc-4f3d-8f18-96b339ead50f`. Runtime-ul API folosește `verify-legacy-v24`, TLS `verify-full`, atașamente `pdf-v24`, conversații `photos-v22` și worker Push activ. Overlap 0 și drain nativ 60 s.

PostgreSQL 17.6 a raportat originea LEGACY și exact versiunile 1–24. Inventarul observat conține 28 tabele publice cu RLS activ, 68 seturi de date, 4 secvențe, 88 chei externe și 4 obiecte într-un bucket privat (5.161 bytes). Inventarul include 3 conturi, 1 Request și 1 Task. La citire, nu erau observate uploaduri în curs, tranzacții pregătite sau livrări Push în așteptare. Contorizarea aparține momentului preflightului și se reface la checkpoint în execuția autorizată.

## Candidat și fallback Commercial

Branchul local `codex/commercial-ux-v26` pornește din baseline-ul Web, copil direct al baseline-ului API. Diferența Web acoperă exclusiv fișiere Web. Commitul care include acest document reprezintă sursa locală comună a candidatului API/Web. Fallbackul API este `696a111d7da577d884c5c781778d4baabeaa44fe`. Include atribuirea directă, triajul, redirecționarea și remedierea RESOLVE. Candidatul include și Administrarea Slice 3B.

Din Development/Test s-au preluat funcțiile din `68629ca94f573d1aaf0e4204137573bc1674ec68`, `992c1e7f4b0fc1a85746bd3bb4f2b7c271d94ba7`, `fefb6a673523d2db937c74cacc7560bd9d204a62` și `bf0b346a54305fd3e0c5c183a7e4082c7f683040`. Punctele comune de cod au fost App, AppShell, repository-ul și serviciul Push. Au fost păstrate logo-ul de antet, mesajul Commercial de sesiune, pornirea workerului după listen și filtrarea evenimentelor suportate de worker. Ajustarea suplimentară din testul Clean Start conectează fixture-ul la editorul și providerul de catalog deja acceptate. Fluxurile operaționale păstrează autorizarea pe granturi complete și separate pe context.

**MIGRATION NOT REQUIRED.** API-ul și Web-ul păstrează compatibilitatea cu datele LEGACY v24. Startup-ul Commercial cu `verify-legacy-v24` validează într-o tranzacție PostgreSQL read-only. Definițiile de schemă, migrațiile, credențialele, Storage și configurația infrastructurii sunt cele existente.

## Calificare locală

Pe artefactele construite din sursele Commercial s-au verificat combinațiile Web anterior/API candidat, Web candidat/API anterior și Web/API candidat. Buildurile Web au folosit brandul Report & Track și proxy local. Matricea sintetică a verificat Administrare → granturi → atribuire și triaj, lipsa granturilor încrucișate, revocarea în aceeași sesiune, RESOLVE, menținerea confidențialității Informărilor și două publicări consecutive cu o singură apăsare. Au fost verificate în PostgreSQL real conflictele și starea persistentă, legăturile Task–Request, istoricul, atașamentele, auditul și outboxul. Candidatul și fallbackul citesc datele UX v26 în modul `PROBLEM_TRIAGE_READ_ONLY=true`. API-ul live anterior răspunde 404 în scenariul unui manager de divizie care ar trebui să păstreze accesul după rutare. Acesta este motivul pentru fallbackul specific.

Dovezi locale noi, în dosarul de pregătire Commercial. Typecheck și build API/Web. 253 teste Web focalizate, 292 teste în zece suite API focalizate, 19 cazuri de Administrare și atomicitate, o probă PERF-01 și trei teste Commercial startup/TLS. Fallbackul a trecut 186 teste API focalizate, cinci probe PostgreSQL și buildul exact. Matricea integrată conține 15 grupuri PASS. Livrarea externă Push și transportul obiectelor au fost simulate în laborator. Testul integrat folosește PostgreSQL real, API real și Chromium.

## Recovery și promovare ulterioară

Baza publicată pentru instrumentele de recovery este `7f351400acb024c0ebb6ae334b3d070012827fc7`. Manifestul local `devtest-recovery-tool-sha256.json` fixează exact fișierele care au calificat checkpointul real Development/Test. Adaptările locale sunt profilul strict `snapshotLegacyV24`, verificarea RLS cu `row_security=on` și rol fără bypass, păstrarea absenței istorice a `Content-Disposition` numai pentru profilul PDF verificat, tranziția nativă drain/stop/resume și verificarea read-only a pornirii celor două API-uri pe copia restaurată. DevTest a calificat 68/68 seturi, 43/43 obiecte, 4/4 secvențe, 88/88 chei externe, ACL/RLS/proprietari, copie criptată independentă Drive și DPAPI după restart Windows. Slotul local Commercial `legacy-archive-v1` a trecut verificarea de disponibilitate.

1. Reconfirmă identitățile, SHA-urile, digesturile, triggerele, staged, ledgerul, scriitorii și bucketul Commercial imediat înainte de operațiunea autorizată. Publică numai referințele exacte aprobate.
2. Capturează un singur checkpoint Commercial al bazei și obiectelor private. Folosește snapshot consistent, excluderea scriitorilor și verificarea obiectelor prin inventar, ETag, dimensiune și hash. Dovada de inactivitate se citește online. Dacă nu există o barieră online verificabilă pentru DB și uploaduri semnate, folosește stop/drain nativ al API-ului. Confirmă `COMPLETE`, fără scriitori sau rezultate incerte. Aplică doar durata reziduală a URL-urilor semnate, până la orizontul de siguranță dovedit. Redeschide API-ul exact după captură și validarea consistenței. Fără fereastră formală, build de mentenanță sau downtime pe durata validării copiei.
3. Verifică copia independentă criptată Commercial prin redescărcare și restore complet izolat. Reutilizează instrumentele calificate, cu legare explicită la Commercial și verificarea profilului Storage observat. Profilul pentru antet PDF absent rămâne legat de condițiile calificate. Baza și copiile Development/Test rămân separate. [Backup și restore](BACKUP-RESTORE.md)
4. Asigură o cale de rollback la SHA-ul fallback Commercial înainte de date UX v26. Dacă există un artefact compatibil imuabil și o rută de revenire verificată, folosește-le direct. Inventarul curent confirmă opțiunile de rollback numai pentru baseline-ul live. În lipsa unei rute echivalente verificate, califică o singură activare intermediară API a fallbackului, cu Web-ul existent.
5. Promovează API-ul candidat în `verify`. După readiness, confirmă TLS, schema/protocoalele, workerul, Storage privat, compatibilitatea cu Web-ul anterior și absența unei livrări incerte. Promovează apoi Web-ul exact, verifică PWA, sesiunea și Informările. Planifică o verificare fizică focalizată Android/iPhone pentru brand, actualizare, sesiune, un flux managerial și Informări.
6. După apariția datelor UX v26, folosește fallbackul compatibil sau modul protejat al candidatului pentru triaj, în limitele incidentului. Un rollback de cod păstrează datele și revocările curente. Un restore real necesită control separat și reconcilierea scrierilor ulterioare. Oprește promovarea la identitate incertă, schimbare de ledger, drain incomplet, diferență de inventar, eșec de restore sau readiness incert. [Release și rollback](RELEASE-ROLLBACK.md)

Stadiu Commercial la 2026-12-10. Candidat calificat local și preflight read-only efectuat. Publicarea, checkpointul de release, deploy-ul și acceptarea fizică Commercial necesită autoritatea următoarei etape. Checkoutul principal, main, Project Sources și dezvoltarea AI Assistant au rămas în afara modificărilor.
