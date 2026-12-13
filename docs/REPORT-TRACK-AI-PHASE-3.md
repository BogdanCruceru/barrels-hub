# Report & Track AI · Phase 3 local

Baseline `0f34294`. Candidatul local implementează succesiv accesul operațional autorizat, rapoartele și prezentarea în panoul existent. Datele de lucru sunt sintetice și rămân în laboratorul PostgreSQL Docker. Înainte de orice utilizare a datelor reale se aprobă separat câmpurile, retenția și condițiile de confidențialitate. Responses păstrează `store=false`, iar jurnalele pentru monitorizarea abuzului pot fi păstrate implicit până la 30 de zile. Eligibilitatea și configurarea controalelor speciale de retenție se aprobă separat. [Controale de date OpenAI](https://developers.openai.com/api/docs/guides/your-data)

## Sinteză suplimentară în calificarea de calitate

Executorul [response-quality-evaluate](https://github.com/BogdanCruceru/barrels-hub/blob/e3026fb4c227f96cbee99d0c6764ea8c8cd5d24c/tools/ai-help/response-quality-evaluate.cjs) creează cohortele integral sintetice într-un motor PostgreSQL în memorie. PostgreSQL Docker rămâne sursa registrului persistent Phase 3, iar transportul rămâne pe Windows cu cheia protejată prin DPAPI CurrentUser. `inspect` măsoară selecția și traseul local fără credențiale sau consum. `execute` cere dovada soldului DevTest din ziua curentă și cheamă backendul numai pentru citirile atestate de executor. Rezervă cel mult 0,2324 USD pentru două ture, în limita autorizată de 0,50 USD. O probă incertă oprește lotul, iar comutatorul local revine la OFF. În aplicația obișnuită, configurația locală și markerul Docker singure nu atestă proveniența.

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

- Taskurile restante sunt atribuite, preluate, în lucru sau blocate. Indicatorul „Termen depășit” cere termen strict anterior momentului de referință și stare atribuit, preluat sau în lucru. Blocajele se numără separat și fac parte din restante. Pentru o selecție de taskuri blocate cu termen depășit, asistentul verifică data termenului direct și păstrează restul filtrelor selecției.
- Cererile nerezolvate sunt în stări neterminale. Rezolvat și închis sunt indicatori separați. Pentru taskuri, închiderea administrativă are indicator distinct.
- Durata de rezolvare raportează mediana orelor calendaristice între creare și marcajul valid de rezolvare. Afișează eșantionul și marcajele lipsă sau invalide. Eșantioanele mici nu susțin concluzii de tendință.
- Cohortele folosesc data creării, cu început inclus și sfârșit exclus în Europe/Bucharest. O continuare păstrează intervalul selectat și momentul de referință al cohortei. Stările se recitesc la momentul consultării. Când ultima zi este în curs, se afișează data inclusivă și ora până la care există observații. Perioada precedentă folosește același număr de zile locale și aliniază timpul observat din ultima zi. Pentru luni sau limite DST cu durate locale diferite, totalurile rămân descriptive. Baza zero permite diferență absolută, iar variația procentuală rămâne indisponibilă.
- Agregările consultă setul autorizat complet în aceeași tranzacție PostgreSQL read-only și repeatable read. Tabelele scurte pentru consultații afișează cel mult 10 rânduri dintr-o citire autorizată de maximum 1.000. Rapoartele pot afișa până la 10 grupuri pe dimensiune, cu totalurile calculate înainte de limitarea afișării.
- La taskuri se folosește divizia responsabilă, inclusiv grupul neatribuit. La cereri se prezintă distinct divizia de aprobare și cea de îndeplinire. O cerere eligibilă intră o singură dată în total.

## Interfață și acceptare locală

Panoul afișează întâi răspunsul, urmat de concluzii, acțiuni și indicatorii relevanți. Rapoartele păstrează tabelele în secțiuni expandabile. Distribuțiile ascund inițial rândurile cu zero în toate perioadele și au un control pentru afișarea completă. Linkurile provin din rute fixe ale aplicației și identificatori verificați. React afișează paragrafele, listele și accentuarea prin elemente semantice și tratează textul liber ca text.

Pe desktop, controlul de extindere păstrează conversația și ciorna. Pe mobil, panoul folosește înălțimea disponibilă și păstrează câmpul de scriere vizibil la redimensionare. Sugestiile Executive, Manager și Staff folosesc capabilitățile efective. Selectarea lor completează câmpul, iar utilizatorul decide dacă trimite întrebarea. Ghidurile rămân accesibile și cu generarea oprită.

Aplicația locală este pe [127.0.0.1:4189](http://127.0.0.1:4189/), cu API pe `127.0.0.1:4188`. Lansatorul privat Phase 3 afișează metoda sintetică de acces. Conturile recomandate pentru test sunt `ai-p3-exns` pentru rapoarte, `ai-p3-dno` pentru Workload și `ai-p3-a` pentru o experiență Staff. Generarea rămâne oprită după lotul automat. Activarea controlată a acceptării este un pas separat, în soldul Phase 3 păstrat.

Punctele Git pentru A, B și C permit revenire pe componentă. Copiile precedente ale API și Web se păstrează în dosarul privat al laboratorului. Revenirea aplicației se face cu generarea oprită, verificarea ascultării pe loopback și păstrarea ambelor registre. Planul de revenire păstrează rândurile de consum și datele sintetice în volum.

## Dovezi din laborator · 10 decembrie 2026

- Set sintetic cu 8 conturi suplimentare, 3 locații, 2 divizii, 8 taskuri și 13 cereri. Cele două conturi sintetice precedente au fost păstrate. Au trecut 17 verificări pe PostgreSQL, inclusiv domeniile celor opt roluri de fixture, previzualizarea de un singur rând, totalurile complete, baza zero, citirea fără marcare și registrul cu rollback.
- Setul de referință Executive a avut 5 taskuri și 10 cereri în decembrie, față de 2 taskuri și 2 cereri în noiembrie. Decembrie a cuprins 6 sesizări, 3 aprobări și 1 sugestie. Medianele de rezolvare au fost 72 și 24 de ore, fiecare cu un eșantion de un task. La reperul fix, 1 task era depășit și 1 blocat. Un termen egal cu reperul nu a fost numărat ca depășit.
- Lotul real inițial a trecut 8 din 10 criterii. Cele două formulări de Inbox și aprobări au necesitat o corecție a filtrelor personale. Proba punctuală a trecut ambele criterii pe backendul corectat, cu 2 aprobări autorizate pentru Executive și 1 acțiune plus 1 informare necitită în Inboxul Staff. Acoperirea verificată este de 10 criterii distincte.
- Cele 12 ture reale au produs 22 de cereri de numărare și 22 de cereri Responses, toate HTTP 200. Un GET Models HTTP 200 a confirmat modelul și a fost reutilizat la continuare. Consumul generărilor a fost 23.951 tokeni de intrare și 2.705 de ieșire, dintre care 952 de raționament. Latența mediană pe tură a fost 11,923 s, cu intervalul 4,311–23,630 s.
- Costul estimat al generărilor a fost 0,06637490 USD. Registrul a contabilizat 0,18612990 USD cu alocația conservatoare pentru numărări. Soldul Phase 3 a fost 4,81387010 USD. Soldurile laboratorului în ziua probei au fost 4,71538610 USD zilnic și 19,71538610 USD lunar. Toate tentativele au fost reconciliate. Cele 22 de rânduri Phase 2 au avut aceeași amprentă înainte și după.
- Capturile din buildul Web folosesc răspunsuri simulate, fără consum OpenAI suplimentar. Chrome a verificat lățimile de 320, 390 și 1280 px. WebKit a verificat emularea iPhone. Acceptarea fizică și evaluarea conversațională de către Product Owner rămân etape separate.

## Constatări din acceptarea Product Owner · 10 decembrie 2026

Pe baseline-ul `a7b0207`, cele două ture fără interpretare au avut HTTP 200 și utilizare reconciliată la fiecare din cei patru pași, inclusiv sinteza. Mesajul afișat putea proveni din decodarea sau validarea semantică a sintezei. Jurnalul nu păstrează corpul furnizorului, astfel că nu se poate identifica identificatorul sau regula exactă din turele istorice. În reproducerea simulată, `group_nord` trecea contractul JSON, dar nu aparținea listei de fapte recunoscute. Grupul apărea numai în tabelul local.

Acum sinteza primește totalurile grupurilor sub referințe temporare enumerate în schema strictă. Etichetele și linkurile rămân locale. Backendul validează direcțiile și fiecare pereche dintre o recomandare și faptele compatibile și păstrează în jurnal numai categoria redactată a validării. Pentru un răspuns respins, redă concluzia direct din datele autorizate când acestea o susțin. Pentru setul sintetic de sesizări, Nord are 4 din 5, iar Sud 1. Diferențele, procentele și limitele de eșantion provin din calculele backendului.

Contextul se moștenește când formularea continuă selecția sau o compară. Continuarea poate restrânge sau elimina filtre, iar schimbarea subiectului pornește o selecție nouă. Întrebările zilnice generale folosesc o singură funcție care reunește semnalele canonice din Taskuri, Cereri, Inbox și Workload, în funcție de acces. Recomandările trimit la exemple autorizate. Numerele pot descrie semnale suprapuse și nu se adună într-un total comun. Pe setul fix, 11.11–10.12.2026 se compară cu 12.10–10.11.2026, cu limita de observație aliniată.

Sesiunea manuală a înregistrat șase ture, toate reconciliate. Estimarea pentru generări este 0,03846370 USD, iar suma înregistrată cu alocațiile de numărare este 0,11831370 USD. Soldul acceptării este 1,88168630 USD și soldul total Phase 3 este 4,69555640 USD. Remedierea a folosit date sintetice și răspunsuri simulate. După acel punct, Product Owner a reluat acceptarea în sesiunea reconciliată mai jos.

## Închiderea locală a acceptării · 10 decembrie 2026

Candidatul Product Owner este `1d48f089f213bb106f6d74680a3ee1a192b6274c`. Executive a avut rezultate favorabile. Staff a trecut **6/6**, iar UX-03 a trecut **5/5**, inclusiv afișarea progresivă cu derulare manuală după poziționarea inițială. Autoritatea asupra rapoartelor Executive-only și consultarea Workload au fost confirmate tehnic pe date sintetice.

| Verificare | Rezultat |
| --- | --- |
| FINAL-01 · Executant | **PASS Product Owner.** Manager OPS Nord a văzut `BT-2026-0001` și `BT-2026-0002` blocate. Ambele au afișat executantul A în coloana „Executant”. Numele din tabel rămâne în aplicație. |
| FINAL-02 · Filtre conversaționale | **PASS Product Owner.** Continuarea despre termene depășite a păstrat filtrul Blocate, a inclus doar `BT-2026-0001` și a explicat intersecția. `BT-2026-0002`, cu termen viitor, a fost exclus. Testele au verificat și termenul egal cu reperul, taskul neblocat și selecția goală. |
| FINAL-03 · Linkuri interne | **PASS tehnic.** Chrome a deschis înregistrările autorizate din recomandări, tabele și surse. Anularea navigării a păstrat ciornele și conversația. PostgreSQL a refuzat identificatorii inaccesibili și inexistenți, inclusiv după revocare. |
| FINAL-04 · Perioade | **PASS tehnic.** Ferestrele civile de 7, 30 și 90 de zile, limitele DST și reperul observației au fost verificate. Pentru 11.11–10.12.2026 și 12.10–10.11.2026, afișarea include ultima zi și reperul de la 17:00 în Europe/Bucharest. |
| FINAL-05 · Ecran alb | **UNKNOWN / intermittent white screen.** În Chrome 158, șase navigări reci și calde au redat formularul React și au încărcat modulul și CSS-ul corect. În retestarea locală, o filă IAB cu documentul vechi a rămas nemontată când preview-ul a răspuns HTTP 200 cu `text/html` pentru vechile URL-uri JS și CSS. Chrome a încărcat aplicația din buildul curent în aceeași sesiune de retestare. Cauza incidentului intermitent din profilul Product Owner rămâne nedeterminată. La recurență se capturează Console, Network, marcajul buildului și starea service worker-ului. |

Generarea manuală este oprită. Registrul confirmă 37 de ture Phase 3, dintre care 25 manuale, toate reconciliate. Ultimele două ture de retestare au adăugat 0,03308150 USD contabilizați. Valoarea estimată a generărilor din acele ture a fost 0,01159650 USD. Cumulat, Phase 3 a contabilizat 0,65524730 USD, din care 0,46911740 USD pentru acceptarea manuală, cu alocațiile pentru numărare incluse. Soldurile sunt **4,34475270 USD Phase 3**, **1,53088260 USD acceptare manuală**, **4,24626870 USD zilnic** și **19,24626870 USD lunar**. Rezervări active sau incerte — 0. Cele 22 de rânduri Phase 2 au păstrat aceeași amprentă.

Acceptarea funcțională locală Phase 3 este încheiată. Validarea candidatului integrat cu UX v26 are dovezi și acceptare proprie. [Integrarea locală AI și UX v26](https://github.com/BogdanCruceru/barrels-hub/blob/e3026fb4c227f96cbee99d0c6764ea8c8cd5d24c/docs/AI-ASSISTANT-UX-V26-LOCAL-INTEGRATION-20261210.md)

## AI v1.2A · continuitate operațională locală · 12 decembrie 2026

Candidatul local pornește din checkpointul AI v1.1 `1883bcbd52d040a17572d82df94f90335aa7b019`. Saluturile și întrebările introductive primesc sugestii locale potrivite ecranului și capabilităților. Reperul prezentului, aria cerută, perioada, obiectivele și ordinea se interpretează separat. Întrebările eligibile care au nevoie de rutare folosesc contractul minimizat existent. Backendul validează planul și aplică filtrele explicite și autorizarea canonică.

- **Priorități.** Taskuri, Workload managerial și Inbox furnizează semnalele curente. Cele patru categorii arată separat taskurile întârziate, blocajele, nepreluarea și cererile ori deciziile cu acțiune în Inbox. Informările de decizie sunt excluse din numărul de acțiuni. Totalul taskurilor distincte deduplică semnalele suprapuse. Un indicator neverificat apare ca indisponibil. Pentru o singură divizie, atribuirea acțiunilor din Inbox rămâne neconfirmată.
- **Întârzieri.** Indicatorul canonic numără taskurile active neblocate cu termen în trecut. Cererea explicită pentru toate taskurile active cu termen trecut include și blocajele eligibile. La sortare, termenul cel mai vechi este primul, cu departajare după ID. Răspunsul declară când tabelul afișează numai primele 10 taskuri din total. Recomandarea explică reperul folosit și separă durata întârzierii de impactul operațional.
- **Selecția conversațională.** Web păstrează în memorie referințe semnate la grupurile de taskuri afișate, în limita istoricului temporar existent. O referință are maximum 10 ID-uri și expiră într-o oră. Backendul leagă semnătura de utilizator și versiunea contextului. Recitește aceleași ID-uri prin autorizarea canonică, cu identitatea și drepturile curente, și reverifică rezultatul înainte să îl trimită. Schimbarea subiectului pornește o citire nouă. O listă ambiguă, expirată sau incomplet autorizată necesită o clarificare. Rapoartele și cererile individuale păstrează mecanismele lor existente.
- **Compatibilitate.** Catalogul negociază referințele temporare pe aceeași rută. Un Web mai vechi primește forma existentă. Web-ul nou folosește selecțiile semnate numai dacă API-ul le oferă. La revenirea la un API anterior, rezultatele care depind de contractul nou sunt retrase, iar rezultatele compatibile urmează revalidarea existentă. Funcțiile AI v1.1, H1, H2, M1, limitele financiare și izolarea instanțelor rămân aplicabile.

Validarea locală folosește cele șase formulări din diagnostic, corectarea exactă oferită de Product Owner, parafraze și date sintetice. Se verifică revalidarea selecțiilor, ambiguitatea, revocarea accesului, compatibilitatea Web și interogarea ACL canonică executată pe PGlite. Saluturile, prioritățile clare, comparațiile din lista semnată și sortarea clară nu au expediat apeluri GPT în laborator. Testele au folosit transport simulat. Latența la datele reale rămâne de măsurat la o calificare autorizată.

AI v1.2A nu adaugă endpointuri, tabele, migrații sau stocare de conversații. Saved Conversations și Personalized Assistant rămân în afara acestei etape. Revenirea locală folosește `git revert <SHA-v1.2A>` pe ramura candidatului și buildurile Web/API ale sursei revenite. Registrul AI și schema existentă rămân aplicabile. Promovarea candidatului se face în release-ul consolidat, după aprobările separate pentru fiecare instanță.

Continuarea locală este documentată pe etape. [AI v1.2B · Saved Conversations](AI-ASSISTANT-V12B-SAVED-CONVERSATIONS.md) · [AI v2 · Personalized Assistant](AI-ASSISTANT-V2-PERSONALIZATION.md)
