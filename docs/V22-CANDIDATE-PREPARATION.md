# Report & Track Commercial · pregătirea locală v22

26 noiembrie 2026. Branch local `release/commercial-v22-candidate`, părinte v21 `f66bd2f7153c7bf8a10af218435c17aca49dd99d`. API și Web se construiesc din același arbore. Această versiune este un checkpoint local de integrare, cu validare de transport restantă. Starea instalată și deciziile privind operațiunile live se verifică separat.

## Proveniență

| Sursă acceptată | Conținut preluat |
|---|---|
| `08aba1222c9f2c248fd26a8fd8251c47ddbce936` | Slice 0 — Inbox, polling, SQL |
| `9be87bdda24a5b6e9e2b2544bbcf6c0d432b636b` | Slice A — Task UX și Photo Viewer |
| `d0580e140f1b9bfc20d0b2a0e9d55030392bf62d` | Slice B — conversație, istoric, corectare atomică |
| `99e2a92a334babfe3b5378ba75852bfb1653352c` | Slice C — fotografii, schema v22 și reader de rollback |
| `38a6e71a6992c49e70ed36a147b9d0d6e52761b8` | Regresie fixture Task UX |
| `d551f2faf6e9f7d0afba71870e8d9093fad58d51` | Regresii Web, branding și recuperarea operațiunilor |
| `0bbbd6344396c188a5e5c825853979a85baf946d` | Operator Dev/Test, gate predeploy și probe |
| `8267ea4d7d505472776fb83e1d50564a22656ed8` | Corecția LEGACY ACL și preflight |
| `e854184dc0ff35b646d9709d5935d4961cd4e00b` | PWA — handoff, uploaduri și scrieri în curs |

Au fost aplicate diferențele executabile și de test din manifestul de 91 de căi, în ordine, cu integrare Git three-way. Coordonatorul de drain preexista pe v21. Commitul documentar `012c8ab9da91c2dfe985483535073a4bfa868e82` și marcajele experimentale din HTML au fost excluse. Canonul de orientare este PR #5, `f4bcf5efcef2fb9b3cee216b54d500d7170da85d`.

## Pregătirea operatorului

Entrypoint-ul din build este `apps/api/dist/database/migrate-commercial-v22.js`. Preflight-ul `apps/api/dist/database/preflight-v22.js` primește instanța explicită `commercial` și calea către CA-ul public aprobat. Verifică ruta proiectului, TLS, proveniența LEGACY, catalogul, ACL și inventarul administrativ. Într-o etapă autorizată, operatorul confruntă proprietarul din `pg_database` și inventarul de roluri cu dovada independentă a țintei. Pentru generare locală, argumentele sunt `--prepare-predeploy --ca-file <cale-CA-public> --expected-database-owner <rol-aprobat>`. Comanda rezultată fixează proprietarul în mediul copilului. Omiterea, diferența sau un rezultat de commit incert opresc procedura.

Copilul acceptă exclusiv `--execute-commercial-v22 --writers-excluded --ca-file <cale-CA-public>`, cu tripletul Railway aprobat, profil PostgreSQL LEGACY și mod maintenance/apply. Reface verificarea sub tranzacție, inclusiv eligibilitatea rolului postgres și ownership-ul obiectelor afectate. Sunt permise numai absența granturilor externe sau setul istoric complet, deținut de postgres și acordat service_role fără grant option. CLEAN păstrează ACL restrictiv. În fluxul v22, ledgerul consecutiv devine 1–22 o singură dată. Flagul writers-excluded este declarația operatorului și impune dovadă operațională independentă. Commercial verifică și aprobarea dedicată a copilului, poolerul de sesiune și verify-full.

## API, Web și rollback

API normal `apps/api/dist/main.js`, Web `apps/web/dist/`. API de revenire după migrare `apps/api/dist/main-conversation-photo-rollback.js`, pornit în mod normal cu schema verificată. Readerul fixează `API_SCHEMA_POLICY=verify` și `TASK_CONVERSATION_PHOTOS_ENABLED=false`. Păstrează textul, fotografiile publicate, controlul accesului și ledgerul v22. Accesul la obiecte deja publicate cere menținerea Storage autorizat și a capability generale de attachments. Înainte de migrare se poate reveni la imaginile v21 verificate pentru această instanță. După migrare se păstrează v22. Restore-ul complet este o decizie separată cu RPO explicit.

În modul verify-legacy-v22, workerul Push programează prima scanare după verificarea schemei și după ce API-ul ascultă. În proba locală din 29 noiembrie, browserul Report & Track a făcut login și refresh prin proxy-ul Web /api/v1 și a citit timeline-ul prin URL-ul absolut al API-ului pe a doua origine. Readerul de rollback a afișat mesajul sintetic și după reîncărcare. Pornirea pe v22 cere `COMMERCIAL_STARTUP_MODE=verify-legacy-v22`, `DATA_STORE=postgres` și `DATABASE_TLS_MODE=verify-full`, cu CA aprobat. Profilul de release păstrează ambele flaguri foto false. În absența Storage, API pornește astfel. În modul permis ulterior, endpointul trebuie să fie HTTPS și legat de proiectul Commercial. Rutina de mentenanță cere liveness la `/api/v1/health/live`; readiness va răspunde 503. Manifestul v21 observat anterior declară 60 s și overlap 0. Recuperarea administrativă independentă și dovezile privind incidentul din octombrie preced operațiunile dependente.

## Validarea care precede promovarea

Rezultatele detaliate ale execuției sunt în raportul local consolidat A–Q. Într-un runner local autorizat cu loopback între procese, verifică testele de locking cu două sesiuni PG17.6, HTTPS/TLS și HTTP drain cu proces real, runtime-ul de container și handoff PWA pe artefactele țintei. Refolosește exclusiv fixture-uri sintetice ori checkpoint-ul aceleiași instanțe autorizat separat. Confirmă ownership, ACL, RLS, ledger, intențiile de Push, idempotency și păstrarea datelor de rollback. O verificare locală completă precedă orice aprobare de publicare sau instalare.
