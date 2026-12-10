# Report & Track AI · Phase 3 local

Baseline `0f34294`. Candidatul local implementează succesiv accesul operațional autorizat, rapoartele și prezentarea în panoul existent. Datele de lucru sunt sintetice și rămân în laboratorul PostgreSQL Docker. Înainte de orice utilizare a datelor reale se aprobă separat câmpurile, retenția și condițiile de confidențialitate. Responses păstrează `store=false`, iar jurnalele pentru monitorizarea abuzului pot fi păstrate implicit până la 30 de zile. Eligibilitatea și configurarea controalelor speciale de retenție se aprobă separat. [Controale de date OpenAI](https://developers.openai.com/api/docs/guides/your-data)

## Jurnal local Phase 3

Pentru a contabiliza separat cei 5 USD autorizați și până la patru pași externi într-o tură, schema locală adaugă `ai_help.phase3_attempts` în același volum persistent. Fiecare pas păstrează numai metadate de reconciliere. Cheltuiala zilnică și lunară a laboratorului include ambele tabele. Rezervarea Phase 3 nu se amestecă în plafonul sau rândurile Phase 2.

Dependențe de aplicare. PostgreSQL din `barrels_ai_help_devtest`, markerul `bh103.disposable_cluster=on`, tabela `ai_help.attempts`, comutatorul `ai_help.control` oprit și registrul reconciliat. Se verifică identitatea containerului, legarea pe loopback și volumul. Înainte de DDL se salvează și se verifică o copie a schemei AI și a registrului existent, în dosarul privat al laboratorului.

Schimbarea este aditivă, tranzacțională și limitată la schema locală AI. Alternativa unei etichete atribuite implicit rândurilor istorice ar necesita modificarea lor sau ar face ambiguă separarea plafoanelor. Riscurile urmărite sunt aplicarea pe o țintă greșită, ocuparea slotului de o cerere în desfășurare și o rezervare fără dovezi după restart. Probele se fac cu controlul oprit la pregătire și cu profilul Phase 3 verificat înainte de dispatch.

Pentru revenire se dezactivează generarea, se selectează buildul verificat anterior și se păstrează tabela Phase 3 pentru reconciliere. Candidatul Phase 2 folosește în continuare tabela sa originală. Copia de siguranță servește la recuperare verificată dacă apare o problemă de integritate. Nu este necesară ștergerea niciunui rând.

Tariful Standard verificat pentru input scurt la GPT‑6.2 Sol este 2 USD/milion input și 10 USD/milion output, cu scriere de cache la 12 ore de 5 USD/milion. Rezerva de 0,11620 USD acoperă 2.500 + 4.000 tokeni de intrare și alocația conservatoare pentru ambele numărări la 5 USD/milion, plus 1.024 + 4.096 tokeni de ieșire la 10 USD/milion, inclusiv raționamentul. Alocația pentru Count rămâne distinctă de costul confirmat al generării. [Tarifele oficiale](https://developers.openai.com/api/docs/pricing)

## Acces operațional și interpretare

| Instrument | Servicii canonice | Acces |
| --- | --- | --- |
| `read_operational`, Taskuri și detaliu | `WorkRequestsRepository.listReadableTasks`, `withReadableTaskSnapshot`, `WorkRequestsService.list/get` | Atribuire, autor al sesizării eligibile sau arie managerială activă, intersectate cu locațiile actorului. Detaliile respectă politica fiecărui obiect. |
| `read_operational`, Inbox, Workload și aprobări | `AttentionOverviewService.overview`, `TaskAttentionService.workload`, `WorkRequestsService.listInbox` | Proiecțiile personale și deciziile permise. Workload folosește motivele manageriale canonice și deduplică taskurile. |
| `read_operational`, locații și divizii | `readTaskFilterCatalog` | Locații active accesibile și opțiuni de divizie. Apartenența furnizează opțiuni de filtrare. Accesul la taskuri se verifică per obiect. |
| `read_report` | `ReportingService` și `RequestReportingService`, agregări PostgreSQL | Exclusiv Executive, pe locațiile autorizate. O locație sau o divizie indisponibilă primește același răspuns ca un selector inexistent. |

Cererile, sesizările, aprobările și sugestiile păstrează proiecțiile canonice. Pentru consultarea unei sesizări care are un task asociat, backendul verifică separat accesul la acel task. Inboxul păstrează starea de citire. Per tură, modelul poate cere o singură funcție. Backendul reface dovada de acces înainte de transmiterea faptelor și înainte de livrare. Continuările păstrează filtrele în memoria panoului și folosesc din nou identitatea verificată.

Prima cerere Responses alege citirea autorizată. A doua primește `function_call_output` cu `call_id` corelat, plus elementele de raționament criptate când sunt prezente. Ambele folosesc `gpt-6.2-sol`, High, Standard și `store=false`. Proiecția către model conține fapte numerice tipate, perioade și direcții calculate. Identificatorii interni, titlurile, descrierile, notele, conversațiile și atașamentele rămân în aplicație. Structured Outputs selectează ID-uri de fapte și acțiuni predefinite, verificate înainte de afișare. [Function Calling](https://developers.openai.com/api/docs/guides/function-calling) · [Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs)

## Definițiile rapoartelor

- Taskurile restante sunt atribuite, preluate, în lucru sau blocate. Termenul depășit cere termen strict anterior momentului de referință și stare atribuit, preluat sau în lucru. Blocajele se numără separat și fac parte din restante.
- Cererile nerezolvate sunt în stări neterminale. Rezolvat și închis sunt indicatori separați. Pentru taskuri, închiderea administrativă are indicator distinct.
- Durata de rezolvare raportează mediana orelor calendaristice între creare și marcajul valid de rezolvare. Afișează eșantionul și marcajele lipsă sau invalide. Eșantioanele mici nu susțin concluzii de tendință.
- Cohortele folosesc data creării, intervale de tip [început, sfârșit) în Europe/Bucharest și același moment de referință. Comparațiile folosesc zile locale complete în număr egal. Baza zero permite diferență absolută, iar variația procentuală rămâne indisponibilă.
- Agregările consultă setul autorizat complet în aceeași tranzacție PostgreSQL read-only și repeatable read. Tabelele scurte pentru consultații afișează cel mult 10 rânduri dintr-o citire autorizată de maximum 1.000. Rapoartele pot afișa până la 10 grupuri pe dimensiune, cu totalurile calculate înainte de limitarea afișării.
- La taskuri se folosește divizia responsabilă, inclusiv grupul neatribuit. La cereri se prezintă distinct divizia de aprobare și cea de îndeplinire. O cerere eligibilă intră o singură dată în total.

## Interfață și acceptare locală

Panoul afișează paragrafe, titluri, liste și accentuare prin elemente React, cu textul liber tratat ca text. Tabelele, indicatorii, recomandările și sursele folosesc câmpuri tipate. Linkurile provin din rute fixe ale aplicației și identificatori verificați. Derularea conversației, antetul și câmpul de scriere rămân în panoul existent.

Aplicația locală este pe [127.0.0.1:4189](http://127.0.0.1:4189/%69ndex.html), cu API pe `127.0.0.1:4188`. Lansatorul privat Phase 3 afișează metoda sintetică de acces. Conturile recomandate pentru test sunt `ai-p3-exns` pentru rapoarte, `ai-p3-dno` pentru Workload și `ai-p3-a` pentru o experiență Staff. Generarea rămâne oprită după lotul automat. Activarea controlată a acceptării este un pas separat, în soldul Phase 3 păstrat.

Punctele Git pentru A, B și C permit revenire pe componentă. Copiile precedente ale API și Web se păstrează în dosarul privat al laboratorului. Revenirea aplicației se face cu generarea oprită, verificarea ascultării pe loopback și păstrarea ambelor registre. Planul de revenire păstrează rândurile de consum și datele sintetice în volum.

## Dovezi din laborator · 10 decembrie 2026

- Set sintetic cu 8 conturi suplimentare, 3 locații, 2 divizii, 8 taskuri și 13 cereri. Cele două conturi sintetice precedente au fost păstrate. Au trecut 17 verificări pe PostgreSQL, inclusiv domeniile celor opt roluri de fixture, previzualizarea de un singur rând, totalurile complete, baza zero, citirea fără marcare și registrul cu rollback.
- Setul de referință Executive a avut 5 taskuri și 10 cereri în decembrie, față de 2 taskuri și 2 cereri în noiembrie. Decembrie a cuprins 6 sesizări, 3 aprobări și 1 sugestie. Medianele de rezolvare au fost 72 și 24 de ore, fiecare cu un eșantion de un task. La reperul fix, 1 task era depășit și 1 blocat. Un termen egal cu reperul nu a fost numărat ca depășit.
- Lotul real inițial a trecut 8 din 10 criterii. Cele două formulări de Inbox și aprobări au necesitat o corecție a filtrelor personale. Proba punctuală a trecut ambele criterii pe backendul corectat, cu 2 aprobări autorizate pentru Executive și 1 acțiune plus 1 informare necitită în Inboxul Staff. Acoperirea verificată este de 10 criterii distincte.
- Cele 12 ture reale au produs 22 de cereri de numărare și 22 de cereri Responses, toate HTTP 200. Un GET Models HTTP 200 a confirmat modelul și a fost reutilizat la continuare. Consumul generărilor a fost 23.951 tokeni de intrare și 2.705 de ieșire, dintre care 952 de raționament. Latența mediană pe tură a fost 11,923 s, cu intervalul 4,311–23,630 s.
- Costul estimat al generărilor a fost 0,06637490 USD. Registrul a contabilizat 0,18612990 USD cu alocația conservatoare pentru numărări. Soldul Phase 3 a fost 4,81387010 USD. Soldurile laboratorului în ziua probei au fost 4,71538610 USD zilnic și 19,71538610 USD lunar. Toate tentativele au fost reconciliate. Cele 22 de rânduri Phase 2 au avut aceeași amprentă înainte și după.
- Capturile din buildul Web folosesc răspunsuri simulate, fără consum OpenAI suplimentar. Chrome a verificat lățimile de 320, 390 și 1280 px. WebKit a verificat emularea iPhone. Acceptarea fizică și evaluarea conversațională de către Product Owner rămân etape separate.
