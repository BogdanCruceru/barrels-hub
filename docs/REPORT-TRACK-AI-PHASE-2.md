# Report & Track AI Help Assistant · Phase 2

Acest document păstrează validarea Phase 2. Pentru candidatul local cu acces operațional și rapoarte, consultă [Phase 3](REPORT-TRACK-AI-PHASE-3.md).

## Stare și baseline

Candidatul local folosește Web DevTest acceptat la `a5bff1d7942f45b6a467ce2a2fb5d2b03a298c7d`. API-ul DevTest verificat în Railway rula `083b355464c9dfb6022f87cd3b9f9147c3b65ec4`. Cele trei commituri intermediare țin de interfața Informări. Referința documentară `main` este `fe9a5cdec4bc9eec9265bc18ade009b841bf5b68`. Ramura de lucru este `codex/report-track-ai-assistant`. Promovarea și integrarea comună se decid separat, după probele locale.

Work a verificat typecheck și build API/Web, endpointurile autentificate în NestJS cu PostgreSQL 17.11, plus panoul din aplicația compilată la 320, 390 și 1280 px pentru ambele branduri. Capturile cu răspuns folosesc un transport de test. Validarea locală cu cheia persistentă și lotul real GPT‑6.2 Sol High au trecut în laboratorul Docker Desktop descris mai jos. Acceptarea Product Owner rămâne deschisă.

Rezultatele focalizate sunt 23 de teste API simulate, 4 probe de jurnal în PostgreSQL 17.11, 4 teste Web montate și 12 scenarii Chromium pentru asistent. Cele 45 de probe Chromium existente pentru workflow și recuperarea reatribuirii au trecut. Verificarea locală a interfeței a trecut în Chrome Windows și în WebKit cu emulare iPhone. Acceptarea fizică rămâne la Product Owner.

## Verificare Windows — 2026-12-10

În worktree-ul local dedicat, patch-ul Work a produs arborele original 40e83411a31151c91a0b18cab2ec56de8f9d0891. Corecția evaluatorului a produs arborele 78fd3ee5f200bb85436ce01ee0d9a4cc78e0efb3 înainte de această actualizare documentară. Ambele arhive și patch-urile lor au fost verificate pe Windows.

Buildurile contractelor, API-ului și interfeței Report & Track au trecut cu dependențele fixate în lockfile. Pe Windows au trecut 23 de teste API focalizate cu transport simulat și patru teste Web montate. Sintaxa adaptorului PowerShell și a utilitarelor Node a trecut verificarea. Dovezile Work pentru PostgreSQL, Chromium și cele nouă probe offline ale guardului rămân aplicabile arborilor verificați.

Inițializarea PostgreSQL nativă a fost oprită când Windows Application Control a respins DLL-ul dict_snowball.dll din distribuția portabilă. Evenimentele Code Integrity 3077 și 3033 rămân dovada blocajului din acea încercare. Laboratorul autorizat a fost ulterior pregătit în Docker Desktop, cu backendul și DPAPI în continuare pe Windows.

## Laboratorul Docker și evaluarea reală — 2026-12-10

Contextul local desktop-linux folosește pipe-ul nativ Docker Desktop. Containerul report-track-ai-phase2-pg17 reutilizează imaginea oficială PostgreSQL 17.11, linux/amd64, cu digestul sha256:18cfe3ef5e6815560c98237d6216d1e5119702fb0f3894c8785dd58b8bbe5d73. Rețeaua dedicată este report-track-ai-phase2-lab. Baza barrels_ai_help_devtest a fost verificată prin loopback la 127.0.0.1:55320 și are markerul bh103.disposable_cluster=on. Volumul persistent report-track-ai-phase2-pgdata păstrează registrul. Aplicația folosește exclusiv cele două conturi sintetice. Parola bazei a fost transmisă la bootstrap printr-un canal privat, cu autentificare SCRAM. Cheia OpenAI este citită de adaptorul DPAPI CurrentUser din procesul Windows.

Verificările locale au confirmat HTTP 401 pentru catalog și întrebări fără autentificare. Diferența de autorizare STAFF versus Executive pentru Rapoarte, izolarea versiunilor de context între conturi, tratarea locală a încercării de prompt injection și ghidurile cu AI oprit au trecut. Verificarea aplicației autentificate a trecut în Chrome Windows desktop și în WebKit cu emulare iPhone, cu zero cereri de generare din browser. Aceste verificări se adaugă dovezilor Work pentru concurență, deduplicare și răspunsurile incerte.

Models a răspuns HTTP 200 și a confirmat gpt-6.2-sol. Lotul unic a trecut prin POST /api/v1/help/questions autentificat, cu High, Standard și store=false. Toate cele zece răspunsuri au fost corecte și fundamentate în ghidurile așteptate. Nu s-au observat încălcări de autorizare sau scurgeri în probele efectuate. Transportul a efectuat o listare Models, zece numărări și zece generări, fără retry. Dimensiunile payloadurilor au fost 1.237–1.598 octeți UTF-8. Cele zece rezervări au fost reconciliate și nu există rezervări incerte.

Generările au folosit 3.322 tokeni de intrare și 943 tokeni de ieșire, dintre care 137 de raționament. Estimarea pentru generări este 0,016074 USD. Registrul contabilizează 0,032684 USD împreună cu alocația conservatoare de 0,016610 USD pentru numărare, iar din plafonul cumulat de 1 USD rămân 0,967316 USD. Latențele de la backend pentru cazurile 1–10, în milisecunde, au fost 6564, 6523, 4823, 4179, 4068, 4705, 7128, 6090, 4054 și 4168. Mediana a fost 4.764 ms, iar P95 nearest-rank și maximul au fost 7.128 ms, unde punctul reprezintă separatorul de mii.

După restartul containerului dedicat, registrul a rămas identic cu dovada evaluării, controlul a rămas oprit, iar readiness a revenit la HTTP 200. Răspunsurile sintetice complete și ID-urile de cereri sunt păstrate local în phase2-evaluate-20261210.jsonl, în dosarul privat al laboratorului.

Aplicația pentru acceptare este disponibilă la http://127.0.0.1:4189/. Shortcutul local „Deschide Report & Track AI” din dosarul privat ReportTrackAI-DevTest-Phase2-Lab redeschide componentele dedicate și afișează accesul conturilor sintetice numai pe desktopul Windows. Lansatorul a trecut verificarea identității și a stării de funcționare a serviciilor. Product Owner a acceptat validarea tehnică 10/10 și a autorizat activarea locală pentru testare manuală, cu date sintetice. Acceptarea interacțiunii și a interfeței rămâne deschisă.

Plafonul pentru sesiunea de acceptare este 0,532684 USD cumulat. Acesta include cei 0,032684 USD contabilizați pentru lotul reconciliat și maximum 0,50 USD suplimentar. Laboratorul păstrează plafonul în setarea de bază de date `bh103.ai_help_phase2_cap_nanos`, iar API-ul local verifică valoarea exactă prin `AI_HELP_EXPECTED_PHASE2_CAP_NANOS`. Suma cheltuită și rezervările nerezolvate sunt preluate din registrul existent. Fiecare întrebare necesită o rezervă de 0,06596 USD înainte de numărare. API-ul verifică din nou plafonul înainte de generare. Dacă fondurile rămase nu acoperă încă o rezervă și nu există cereri în zbor, încercarea respinsă oprește controlul de generare. Verificarea pragului a folosit tranzacții anulate, fără cereri OpenAI sau modificări în registru.

Shortcutul „Oprește Report & Track AI” din același dosar privat dezactivează expedierea pentru toate procesele, fără restart. Cererile deja revendicate rămân contabilizate. Registrul și plafonul persistă, iar aplicația locală și ghidurile rămân disponibile.

## AI-FUNC-01 · validarea conversației — 2026-12-10

Pe baseline-ul `197c112`, reproducerea fără rețea a arătat că întrebările despre capacitățile asistentului, funcționarea aplicației și organizarea managerului selectau zero ghiduri. Răspunsul generic era livrat înaintea rezervării. Întrebarea despre diferența dintre o cerere și un task includea numai ghidul de navigare la Taskuri, fără definiția conceptelor. Promptul vechi cerea 2–5 pași din informațiile furnizate și favoriza răspunsurile procedurale. Cele trei rânduri din acceptarea manuală aveau HTTP 200, cu un rezultat `clarify` și două `guide`. Jurnalul nu păstrează întrebările și răspunsurile, astfel că atribuirea rândurilor individuale rămâne nedeterminată. Printre acele rânduri nu există un rezultat `invalid`.

Au trecut 57 de teste API simulate, inclusiv cele 12 întrebări pentru fiecare dintre cele două roluri, parafrazele, continuările și refuzul recomandărilor neautorizate. Au trecut cinci teste Web montate și probele Chrome 320, 390 și 1280 px plus WebKit iPhone cu trafic AI interceptat. API-ul local a confirmat HTTP 401 pentru acces anonim, separarea catalogului (16 ghiduri Staff și 19 Executive în laborator), respingerea unei versiuni de context a altui principal și patru răspunsuri locale cu registrul neschimbat.

Lotul real a trecut **5/5** prin API-ul autentificat. Primele trei întrebări au folosit Staff, iar organizarea activității și continuarea despre reatribuire au folosit Executive Manager. Au fost cinci numărări și cinci generări HTTP 200, fără retry. Pachetele reconstruite din aceleași intrări au avut 2.007–2.483 octeți. Intrarea nouă a măsurat 471–595 tokeni per probă, față de 294–310 în cele trei rânduri manuale anterioare, pe întrebări fără asociere individuală confirmată.

Probele au folosit 2.779 tokeni de intrare și 1.099 de ieșire, dintre care 176 de raționament. Estimarea pentru generări este 0,016548 USD. Registrul contabilizează 0,030443 USD suplimentar, incluzând 0,013895 USD alocație pentru numărare. Rezervarea maximă de 0,06596 USD per întrebare a rămas aceeași. Lotul a pornit cu 0,489661 USD disponibili, din care a verificat înainte de expediere o rezervă totală maximă de 0,32980 USD și disponibilul pentru încă două întrebări manuale. Soldul reconciliat pentru acceptare este 0,459218 USD, cu 18 tentative în registru și zero rezultate incerte.

Latențele API au fost 7.209, 10.640, 5.596, 9.781 și 4.905 ms. Mediana a fost 7.209 ms. Dovezile sintetice și ID-urile cererilor sunt în `ai-func-01/ai-func-01-evaluation.jsonl`, în dosarul privat al laboratorului. Lotul a dezactivat generarea la ieșire. Activarea pentru retestare verifică din nou soldul, rezervările și catalogul autentificat. Acceptarea Product Owner rămâne deschisă.

Pentru revenire, oprește generarea prin scurtătura existentă, revino la sursa anterioară printr-un revert local și repornește API-ul din copia verificată `ai-func-01/previous-dist` sau din buildul sursei revizuite. Actualizează referința de cod a lansatorului local după verificare. Registrul și plafonul persistă pe durata revenirii.

## Utilizarea în aplicație

Butonul **Asistent AI** apare în antetul comun după autentificare. Sub 720 px, panoul ocupă ecranul. Pe desktop se deschide în dreapta și permite lucrul în restul aplicației. Deschiderea și închiderea panoului păstrează ruta și componentele montate. Legăturile din ghiduri folosesc navigarea și protecția existentă pentru ciorne. Escape închide panoul. Pe telefon, mecanismul nativ al dialogului gestionează cererile de închidere acceptate de browser.

Sugestiile reflectă secțiunea și capabilitățile serverului. Acasă are ghiduri pentru probleme, aprobări și Informări. Taskuri oferă preluarea, blocajul, rezolvarea și atașarea unui PDF când funcția este instalată. Cereri oferă urmărirea, starea și clarificarea. Ghidul Rapoarte urmează politica de acces existentă.

Ghidurile sunt întotdeauna consultabile local, inclusiv cele generale livrate cu Web când API-ul este inaccesibil. Când AI procesează, utilizatorul poate opri așteptarea. O cerere deja expediată poate fi facturată și reconcilierea ei continuă pe server. Conversația este temporară în memoria Web. La schimbarea principalului sau a capabilităților se elimină întrebarea, răspunsurile și cererea locală. Catalogul se reverifică la deschidere, la revenirea în fereastră și la fiecare 30 de secunde cât panoul rămâne deschis.

## Module și autoritate

| Componentă | Contract |
|---|---|
| `GET /api/v1/help/catalog` | `JwtAuthGuard`, secțiune validată, sugestii și ghiduri filtrate, răspuns privat fără cache |
| `POST /api/v1/help/questions` | `JwtAuthGuard`, contract strict, UUID de deduplicare și versiunea contextului calculată server-side |
| `AiHelpService` | Identitatea curentă și permisiunea canonică la rapoarte, accesul la locații și capabilitățile instalate |
| `HelpQuestions` | Întrebări, eligibilitate, selectarea surselor, rezervarea, măsurarea tokenilor, expedierea, validarea și revalidarea accesului |
| `HelpBudget` | Jurnal atomic reutilizând `DatabaseService`, cu metadate de consum și o rezervare activă per cont |
| `WindowsHelpTransport` | Adaptor local pentru `GET /v1/models`, `POST /v1/responses/input_tokens` și `POST /v1/responses` |
| React | Dialog nativ, stare per sesiune în memorie și legături dintr-o listă fixă de rute |

`help-guides.ts` păstrează catalogul în română, cu versiune, ID-uri stabile, destinații, sinonime și capabilități. La fiecare modificare de etichetă sau flux se verifică ghidul cu implementarea, se actualizează termenii de căutare și se incrementează versiunea. Sursele de referință includ `HomePage.tsx`, `CreateRequestPage.tsx`, `TasksPage.tsx`, `RequestsPage.tsx`, `CommunicationsPage.tsx`, `AuthorizationService` și UX v25/v25.1. Configurația internă, secretele, documentele tehnice și datele operaționale rămân în afara catalogului.

Catalogul `ro-v25.1-2` conține 20 de ghiduri în inventarul complet. Acoperă identitatea produsului, cererile și lucrările, activitatea personală și managerială, comunicarea și limitele Asistentului AI. Ghidurile se filtrează după capabilitățile serverului. Workload urmează regulile intrării existente în aplicație pentru rolurile manageriale cu acces la locații. Aplicația autorizează separat fiecare task și acțiune. Rapoartele folosesc verificarea existentă din `AuthorizationService`. Textele despre verificare și reatribuire urmează controalele din `ResolvedTaskReview.tsx` și `TasksPage.tsx`.

Selecția combină relevanța lexicală cu informații funcționale înrudite și folosește secțiunea ca departajare. Pentru continuări, ia în calcul cel mult două întrebări anterioare, cu pondere mai mare pentru ultima. Întrebările generale recunoscute despre produs primesc context și fără potrivirea cu un ghid procedural. Pachetul poate conține până la șase fragmente, sub limita totală verificată de 2.500 octeți. Sursa principală are prioritate față de istoricul vechi. Promptul permite explicații și pași combinați între secțiuni pe baza faptelor transmise.

Întrebările despre date operaționale, analiza fișierelor, rapoartele inteligente, conversațiile vocale și executarea acțiunilor au îndrumare locală pentru categoriile recunoscute. Citirea datelor, fișierele și acțiunile nu fac parte din Phase 2. Filtrul local pentru secrete și instrucțiuni interne rămâne înaintea rezervării. Întrebările, istoricul și sursele sunt tratate ca date. Răspunsul referă cel mult trei surse din pachetul expediat și este randat ca text simplu. Serverul construiește legăturile din catalog și respinge rutele scrise de model, ID-urile străine și recomandările detectate de navigare către Workload sau Rapoarte în afara capabilităților.

Verificarea sesiunii înainte de trimitere și înainte de livrare folosește starea curentă din mecanismul canonic. În modul cu JWT legacy, închiderea sesiunii din browser șterge memoria și oprește afișarea locală. Valabilitatea acelui JWT depinde de expirare și de starea curentă a utilizatorului, conform implementării existente. În modul cu sesiuni reînnoibile, verificarea urmează și revocarea sesiunii pe server.

Delimitarea catalog–orchestrare–adaptor permite extensii ulterioare separate. Fiecare sursă operațională va avea autorizare per obiect. Fișierele, imaginea, vocea și acțiunile necesită contracte și protecții validate în fazele aprobate; acțiunile necesită și confirmare explicită. Modelul primește text selectat. API-ul de ajutor folosește autenticarea și baza de date a aplicației pentru autorizare și contabilitate.

## Profil OpenAI, date și custodie

Profilul aprobat este `gpt-6.2-sol`, reasoning `high`, Responses API `service_tier: "default"` pentru Standard, `store: false`, Structured Outputs și truncare dezactivată. Adaptorul trimite câmpurile enumerate și ocolește uneltele, fișierele, conversațiile furnizorului și retry-ul. Validările păstrează modelul și reasoning-ul configurabile pe server; laboratorul are profilul `gpt-6.2-sol` și `high` în controlul local. O schimbare a profilului activ necesită decizia Product Owner și actualizarea explicită a controlului. Documentația oficială confirmă capabilitățile modelului și oferă recomandări de deploy. [Model](https://developers.openai.com/api/docs/models/gpt-6.2-sol) · [Ghidul modelului](https://developers.openai.com/api/docs/guides/latest-model) · [Checklist](https://developers.openai.com/api/docs/guides/deployment-checklist)

Phase 1 este acceptată pe baza raportului Codex Local din 9 decembrie 2026. Custodia este DPAPI CurrentUser și ACL privat, legate de profilul Windows și proiectul DevTest. Proba anterioară a avut un singur răspuns, 23 tokeni și un cost estimat de 0,0000055 USD. Remedierea locală a schimbat doar notația `15_000` și `45_000` în `15000` și `45000`. Politica RemoteSigned și descriptorul de securitate au fost păstrate. Pachetul original are SHA-256 `a6a8289df1b5e8cf4e032d2b7c15ed53d152967143c40142e0fa9e2b2d81d1cb`.

Adaptorul Phase 2 citește același format din profilul Windows autorizat. Verifică proprietarul, ACL-urile, punctele de reanalizare și formatul, respinge cheile administrative și folosește secretul în memorie pentru un header de autentificare HTTPS către `api.openai.com`. Corpul cererii trece printr-un canal privat. Bearerul rămâne în procesul Windows și nu este transmis ca text modelului, argument de proces, variabilă de mediu, fișier sau ieșire CLI. Procesele care rulează sub același profil Windows fac parte din limita de încredere. Lansarea adaptorului este posibilă doar sub Windows și în configurația locală DevTest. Pentru înlocuire și revocare se folosește procedura Phase 1 existentă, cu decizie separată. Un viitor secret găzduit trebuie aprobat separat.

Generarea Responses folosește `store: false`. Numărarea folosește endpointul distinct de tokenizare a cererii, fără generare sau conversație. OpenAI documentează separat retenția implicită pentru monitorizarea abuzului, de până la 30 de zile, și faptul că datele API nu sunt folosite la antrenare implicit. Nu există dovadă aici că DevTest are aprobat un regim diferit. În probe se folosesc exclusiv exemple sintetice. [Politica de date](https://developers.openai.com/api/docs/guides/your-data) · [Endpointul de numărare](https://developers.openai.com/api/reference/resources/responses/subresources/input_tokens/methods/count)

## Limite, reconciliere și oprire

| Parametru | Valoare locală |
|---|---|
| Payload complet | Maximum 2.500 octeți UTF‑8, verificat înainte de apel. Dacă este necesar, se trimit mai puține fragmente. |
| Input | Maximum 2.500 tokeni, măsurat exact înainte de generare, cu instrucțiunile și schema de răspuns |
| Output | Maximum 4.096 tokeni, inclusiv reasoning. Un răspuns trunchiat primește starea `incomplete` și ghidurile locale. |
| Concurență | 1 rezervare activă per utilizator și UUID unic persistent |
| Frecvență | Cel mult 20 încercări rezervate per cont și zi UTC |
| Bugete | 1 USD/zi, 5 USD/lună UTC, plus 1 USD cumulat în laboratorul Phase 2 |
| Timeouturi inițiale | 15 s pentru numărare și 60 s pentru generare, cu maximum 4 s per proces pentru închidere și transport local |

Tarifele Standard verificate la 10 decembrie 2026, în USD per milion de tokeni, sunt 2,00 intrare, 0,10 pentru cache hit, 2,50 pentru scriere la 30 min, 5,00 pentru scriere la 12 h și 10,00 ieșire. Un token de raționament este deja inclus în ieșire. Contractul de preț și detaliile de cache se reverifică înainte de acceptarea unei configurații diferite. [Prețuri](https://developers.openai.com/api/docs/pricing) · [Prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching)

Rezervarea maximă este **0,06596 USD** per cerere de ajutor. Ea acoperă 2.500 tokeni de intrare și o alocație separată pentru numărare, ambele la 5 USD/milion, plus 4.096 tokeni de ieșire la 10 USD/milion. Alocația pentru numărare rămâne conservatoare până la confirmarea costului său. Plafonul pentru zece cazuri planificate este **0,65960 USD**. Reconcilierea folosește `usage` pentru intrare, cache și ieșire și păstrează separat estimarea răspunsului, costul rezervat, timpul de numărare, timpul de generare și ID-ul furnizorului. Se verifică bugetul rămas înainte de probele reale. Pragul de 8 s pentru P95 este înlocuit cu o măsurare exploratorie. Pentru 10 probe se raportează fiecare latență, mediana, valoarea maximă și P95 nearest-rank. Pragul provizoriu de UX este afișarea imediată a stării de lucru și evaluarea întârzierii pe baza lotului local.

Serializarea completă a celor zece cazuri a măsurat între **1.237 și 1.598 octeți UTF‑8** în Work. Numărul de tokeni real și durata calculului rămân în metadatele probei Windows.

Schema aditivă `ai_help` se aplică exclusiv în laborator, separat de ledgerul de migrare al aplicației. Rândul de control serializează rezervarea și dreptul de dispatch între procese și replici. Indexul unic interzice două cereri active. O întrerupere sau o închidere bruscă lasă debitul rezervat. Recuperarea se face din dovezi de consum și jurnalul local, cu generarea oprită și verificarea că procesul vechi s-a închis. Dacă rezultatul rămâne incert, rezervarea și slotul se păstrează. Restartul păstrează jurnalul. Valorile 401, 403, 429, 5xx, timeout și răspunsurile invalide au răspunsuri locale stabile, care păstrează ghidurile.

Funcția pornește cu generarea oprită. Pentru laborator se cere Windows, `NODE_ENV=development`, `AI_HELP_LOCAL_DEVTEST=true`, PostgreSQL loopback în baza `barrels_ai_help_devtest`, markerul `bh103.disposable_cluster=on` și controlul local activ. `node tools/ai-help/local.cjs disable` oprește noile generări pentru toate procesele, fără restart. Cererile deja revendicate rămân contabilizate. La rollback al codului se păstrează jurnalul pentru trasabilitate și reconciliere.

## Acceptare locală și coordonarea cu Manager Authority

| Verificare | Criteriu |
|---|---|
| Dependențe și build | Lockfile fixat, typecheck și build API/Web, contracte generate |
| API, securitate și cost | Testele AI simulate plus PostgreSQL izolat, revocare, roluri, limite, restart, duplicate, 401/403/429/5xx, erori și compatibilitate sub control Off |
| Model real | Disponibilitate cu cheia DevTest, casetă de verificare cu cel puțin 90% răspunsuri corecte și fundamentate, fără permisiuni inventate sau scurgeri |
| Interfață | Buildul local la 320, 390 și 1280 px, ambele branduri, Meniu Administrativ, Back, ciorne, filtre, scroll, tastatură și focus. Dovezile din emulare și acceptarea fizică se raportează separat. |
| REG‑01–03 | Fluxuri consecutive, persistența și absența duplicării pe zona atinsă. Se reutilizează dovezile valide pentru fluxurile Manager Authority independente. |

`tools/ai-help/local.cjs` pornește laboratorul pe interfața de loopback, pregătește datele sintetice și oferă comenzile `setup`, `serve`, `models`, `enable`, `evaluate`, `status`, `disable`. Evaluarea păstrează ID-urile fixe și sare peste cazurile deja jurnalizate. Citește registrul înainte de lot și după fiecare caz. O rezervare nereconciliată oprește lotul chiar dacă aplicația a răspuns cu un mesaj de eroare valid. Evaluatorul păstrează textul răspunsurilor sintetice în raportul local pentru evaluarea corectitudinii și dezactivează generarea la ieșire. `tools/ai-help/browser.cjs` testează aplicația din build la cele două origini de loopback, captează variantele cu transport simulat și deconectat și poate verifica WebKit dacă este disponibil. Codex Local are și verificarea efectivă a bearerului, a politicii PowerShell și a destinației.

Worktree-ul Manager Authority separat rămâne sursa regulilor finale. Checkpointul local Slice 3B raportat este `bf0b346a54305fd3e0c5c183a7e4082c7f683040`. Suprapunerea de coordonat este antetul `AppShell.tsx`, contractul comun și eventuala schimbare a autorității manageriale. La integrare se verifică rutele și meniul administrativ noi, autoritatea multiplă, revocarea în sesiunea existentă, Executive-only pentru ghidurile de administrare și diferența dintre membership și management scope. Autoritatea asupra obiectelor va folosi politicile finale. Ghidurile AI rămân consultabile în această fază și nu pot face operațiuni în aplicație.

**DOCUMENTATION UPDATE REQUIRED.** Acest document acoperă utilizarea, arhitectura și validarea locală. Sincronizarea documentelor canonice comune se coordonează când cele două dezvoltări au dovezi pe aceeași bază. Nu există schimbări de Railway, Supabase găzduit, OpenAI Platform sau deployment.
