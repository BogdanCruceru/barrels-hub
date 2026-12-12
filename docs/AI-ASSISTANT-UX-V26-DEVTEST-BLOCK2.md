# Planul Blocului 2 · Development/Test AI Assistant și UX v26

Documentul consemnează release-ul Development/Test, activarea utilizării normale și planul anterior al calificării Blocului 2.

## Starea release-ului · 11 decembrie 2026

**Development/Test este disponibil cu AI ON pentru toate conturile active și autentificate.** [Dovada găzduită a sintezei operaționale](#dovada-găzduită-a-sintezei-operaționale) include versiunea curentă și rezultatele rolloutului. Tabelul păstrează dovezile instalării inițiale a Blocului 2.

| Dovadă | Rezultat |
| --- | --- |
| Sursă | `4e590b19ad04457490a37c18c81f98afe52af850`, arbore `ba53de91e062e52edd601111053112245ac03718`. Promovare fast-forward către `codex/task-ux-chat`. Declanșatoarele automate API și Web au fost verificate OFF înainte de promovare. |
| API înaintea activării pentru utilizare normală | Railway `bbae1c42-95a4-4751-a441-5388a581dd49`, imagine `sha256:0097e9bdd7047af0fd3ca17046d9616d377776f6862d2c83c633dfd4112fc004`. Readiness direct și prin proxy HTTP 200. Catalog anonim HTTP 401. Staff și Manager au primit HTTP 200 prin Web și direct, cu 17 și 19 ghiduri, respectiv, în preflightul cu AI OFF. |
| Web | Railway `9dbf928d-65b8-4b1b-88c9-6e01bb502985`, imagine `sha256:6fd349603a084e6b3bed8841a3ad3850c620571097195734a6d94cdbef74ff26`. Build PWA `6105a6ec-08cc-4869-8ae8-987a6fd46e78`, scope `/`. Ruta principală și login HTTP 200, MIME și cache verificate pentru JavaScript/CSS, resurse statice inexistente HTTP 404. |
| Checkpoint | `Development-Test-LEGACY-v24-pre-AI-Block2-20261211T101028Z.7z`, 7.928.849 octeți, SHA-256 `3b56525533cf67f301618a7187e12f200cf37f770be4641a5b1a5a053721a123`. Snapshot la 12:17:42 EET. Copia descărcată independent din stocarea privată are același SHA-256. Restore izolat verificat cu 68 de seturi de date, 45 de obiecte, RLS și readiness pentru candidat și fallback. |
| Schema | LEGACY v24, ledger 1–24, plus `ai_help` revizia 1. Controlul a fost OFF la instalarea inițială. Citirea post-instalare a găsit zero rânduri în ambele tabele de tentative găzduite. |
| Registru | Rolul `ai_help_runtime` a fost autentificat la același PostgreSQL primar cu TLS verificat. Rolul operator poate comuta generarea. Conexiunea folosește certificatul CA verificat al poolerului și `sslmode=verify-full`. URL-ul dedicat și cheia OpenAI au fost sigilate în API DevTest, iar Railway CLI a returnat valori nule la verificare. |

În prima fereastră de checkpoint, replica API a fost oprită, iar Railway a păstrat statusul `SUCCESS` al deploymentului. Executorul a revenit la imaginea inițială după citirea dovezii de drenare. Captura a reușit în a doua fereastră, după verificarea distinctă a replicii și a deploymentului. Limita inferioară măsurată a indisponibilității API în cele două ferestre este 4 minute și 11 secunde.

Revenirile DevTest documentate în Railway sunt API `39b4cdbe-c09d-4db0-841c-9687f3014e1f` și Web `ae0bf5d5-3504-4417-a126-f10c8a6c2ff1`, din revizia `bf0b346a54305fd3e0c5c183a7e4082c7f683040`. Fallbackul AI calificat `1c96c495fa6eeeacf344ddd50787ae4901222c1d` se folosește cu generarea OFF și cu schema aditivă și registrul păstrate.

### Utilizarea normală în Development/Test

La activarea inițială pentru cele două conturi sintetice, API `769c346c-dec1-4ace-bae7-3bc7e54fea5d` a rulat `50591bc44f5bd98e3afcf58132d303553214aac0`, cu imaginea `sha256:c0c77b1c8fff1c71a3fdb36fc560e8077abc081092c6c8fdf74ac3f18e8939e0`. Replica precedentă a fost retrasă. Readiness direct și prin Web au răspuns HTTP 200. Web a rămas la `9dbf928d-65b8-4b1b-88c9-6e01bb502985`. Migrarea aditivă a fost aplicată cu AI OFF și a păstrat LEGACY v24 și registrul `ai_help`.

Proba reală a întors un ghid valid al produsului, HTTP 200, în 9,363 s. Numărarea și generarea au întors HTTP 200. GPT-6.2 Sol High, Standard, `store=false`. Registrul are 474 tokeni de intrare și 301 de ieșire, inclusiv 104 de reasoning. Estimarea răspunsului este 0,00395800 USD. Expunerea contabilizată, inclusiv numărarea, este 0,00632800 USD.

UUID `d4a6d5ab-21be-4e1e-b462-1453e4462776`. Referințe OpenAI `req_cdf1da56224a41bfb471133429e1e8cf` și `req_d4cb2693b0fc471fac813561d15e5be9`. Registrul confirmă o tură `normal`, zero ture `qualification` și zero rezervări nereconciliate. Asistentul a rămas cu AI ON după recitirea ambelor cataloage. Pentru calificarea Blocului 2, rapoartele Executive găzduite și acceptarea fizică au rămas netestate.

Product Owner a autorizat utilizarea normală pentru `ux26qa1210.worker` și `ux26qa1210.manager` din setul verificat QA UX26 1210. Rapoartele formale rămân Executive-only. Preflightul cu AI OFF a verificat sesiuni regenerabile, aria sintetică, catalogul și conectarea replicii API la registru.

La reconciliere, OpenAI Usage a confirmat 89 de generări GPT-6.2 Sol în proiectul dedicat, față de 85 de referințe distincte în jurnalul local. Diferența acoperă 2.054 tokeni de intrare și 866 de ieșire. Costul exportat de furnizor, 0,30002680 USD, a fost adăugat integral la expunerea conservatoare locală. Soldul Phase 3 astfel verificat este de cel puțin 4,04472590 USD. Pentru luna UTC deschisă, calculul reține 1,05375810 USD drept expunere istorică între cheile proiectului, inclusiv suprapunerea posibilă.

Utilizarea normală are plafoane comune de 5 USD pe zi UTC și 20 USD pe lună UTC, cu același registru PostgreSQL. Limita de 20 de tentative pe utilizator și zi UTC se aplică laboratorului local de calificare. În DevTest găzduit, o tură deschisă blochează o a doua rezervare simultană pentru același utilizator până la reconciliere. Registrul adună istoricul găzduit și rezervele deschise, inclusiv cele rămase dintr-o perioadă anterioară. La schimbarea perioadei UTC include conservator și turele închise în noua perioadă. Cota de 0,99556 USD a calificării Blocului 2 își păstrează cele două subplafoane aprobate. Migrarea marchează încercările existente drept calificare și rezervările noi găzduite drept utilizare normală.

În etapa celor două conturi, registrul privat păstra UUID-urile și versiunile canonice de catalog ale celor două conturi. O schimbare a rolurilor, locațiilor, apartenențelor sau ariilor manageriale invalidează versiunea curentă de catalog. Restabilirea exactă a accesului aprobat restabilește eligibilitatea când AI este ON. O versiune nouă cere verificarea setului sintetic și aprobare cu AI OFF. Backendul verifică admiterea și bugetul înainte de rezervare și din nou înainte de fiecare expediere, inclusiv numărarea tokenilor. Politica PostgreSQL limitează inserarea runtime-ului la UUID-urile aprobate. Un apel care trece în altă zi UTC pierde admiterea din acea tură. Un rezultat incert păstrează rezerva și se reconciliază cu dovezile furnizorului.

Operatorul comută `ai_help.control.enabled` sub rolul `ai_help_operator`, limitat la instanța `devtest-ogjorcenpvkrknjvarve`. La oprire verifică OFF în registru și `generationEnabled=false` în catalog. Pentru revenirea la API-ul anterior, oprește întâi generarea și păstrează schema aditivă, scope-ul și istoricul. Verifică readiness și catalogul după revenire. [Migrarea utilizării normale](../apps/api/src/ai-help/hosted-normal-use-v1.sql)

Acest flux păstrează intrarea obișnuită a aplicației și autentificarea canonică. Configurația se aplică întâi cu AI OFF și se verifică împreună cu revizia API care o folosește. Rolloutul folosește exclusiv API-ul Development/Test. [Barrels Hub Development/Test](https://barrelsweb-production.up.railway.app/)

### Accesul conturilor active · Development/Test

La extinderea la toate conturile active, Development/Test a rulat commitul `d0d8afb1a2b780787c51204b5ab647baa9cb459d` în API Railway `b1c43996-3d5f-4054-aab7-db0b9455ba40`, imagine `sha256:0f823bcb90b0436ba0041881450f1dfd26acac562263750e969d4111566dcbcb`. Sursa a fost promovată fast-forward pe `codex/task-ux-chat`. Web a servit deploymentul `9dbf928d-65b8-4b1b-88c9-6e01bb502985` din `4e590b19`.

Chatul este disponibil oricărui cont activ cu sesiune validă, inclusiv conturilor create ulterior. API-ul recitește identitatea și aria canonică la fiecare tură și înainte de expediere. Rapoartele formale rămân rezervate rolului Executive. Locațiile, permisiunile individuale și Management Scope continuă să delimiteze datele folosite pentru fiecare răspuns.

OpenAI primește semnale de intenție cu valori prestabilite pentru întrebările operaționale. Pentru ghiduri primește și textul static din documentația produsului. Întrebările și istoricul lor în clar, referințele interne și datele operaționale la nivel de rând rămân în aplicație. Pentru sinteză se aplică [politica DevTest privind agregările fictive](#sinteza-devtest-pe-agregări-fictive) și [politica lotului sintetic atestat](#sinteză-controlată-și-obiectiv-conversațional--12-decembrie-2026). Backendul calculează și prezintă indicatorii, comparațiile și recomandările pe baza datelor pentru care utilizatorul are acces. GPT-6.2 Sol High continuă să clasifice intenția și să formuleze ghidurile cu Standard și `store=false`.

Migrarea a fost aplicată pe primarul PostgreSQL DevTest verificat, cu AI OFF și zero rezervări nereconciliate. Am confirmat schema LEGACY v24, admiterea canonică, rolul runtime privat și politica RLS restrictivă. Registrul avea aceeași tură înainte și după activare. Expunerea la verificare era de 0,00632800 USD în ziua UTC și 1,06008610 USD în luna UTC, cu istoricul inclus. Plafoanele comune rămân 5 USD pe zi UTC și 20 USD pe lună UTC. [Migrarea pentru conturi active](../apps/api/src/ai-help/hosted-active-accounts-v1.sql)

Review-ul independent focalizat a dat PASS pe commitul instalat. Au trecut 12 teste focalizate, patru probe PostgreSQL sintetice, verificarea TypeScript și buildul API. În DevTest, readiness direct și prin Web au întors HTTP 200, iar catalogul anonim HTTP 401. Contul sintetic Technical, cu rolurile Staff și Division Manager, a primit HTTP 200, activarea a devenit vizibilă în catalog și rapoartele formale au rămas indisponibile contului. Costul verificării de rollout a fost 0 USD. Calificarea anterioară furnizează dovada de generare OpenAI.

Operatorul folosește `Switch-DevTestAI-ActiveAccounts.ps1 -Action Stop` pentru oprire și `-Action Status` pentru citire. Pentru rollback, oprește generarea și revino la API `769c346c-dec1-4ace-bae7-3bc7e54fea5d` din `50591bc4`, cu migrarea și registrul păstrate. API-ul anterior refuză generarea cu configurația nouă de admitere. [Deschide Development/Test](https://barrelsweb-production.up.railway.app/)

### Stabilitatea conversației și timpul de răspuns în Development/Test

La `d0d8afb1`, întrebarea sintetică „Ce necesită atenția mea astăzi?” a primit HTTP 200 în 4,467 s. Revalidarea a răspuns HTTP 200 în 0,333 s și a exclus rezultatul. HMAC-ul a trecut în reproducerea locală. Amprenta includea ordinea cheilor filtrelor din construcția răspunsului, iar contractul JSON reordona aceleași filtre la revalidare. API-ul folosește acum forma validată a filtrelor în calculul amprentei. Recipisa păstrează legarea de utilizator, `contextVersion`, momentele de referință, filtre și dovezi.

Revalidarea M1 citește datele canonice și recitește identitatea și contextul înainte de verdict. O retragere confirmată elimină rezultatul. O întrerupere sau epuizarea timpului lotului ascunde conversația până la o verificare reușită. Browserul păstrează conversația suspendată în memoria componentei, blochează continuarea și nu afișează rezultate neverificate la redeschidere. Intervalul de 30 s, termenul clientului de 8 s, lotul de cel mult 12 rezultate și valabilitatea de o oră a recipisei rămân cele aprobate pentru M1. Un lot care depășește 4 s între citiri primește un răspuns de indisponibilitate, iar următorul focus sau poll îl poate reverifica. Reîncărcarea completă a paginii începe o conversație nouă.

Backendul stabilea deja integral selecția pentru întrebările cu intenția explicită de priorități de astăzi. Fluxul găzduit păstrează rezervarea, calculele și verificarea finală, iar numărarea și rutarea la furnizor sunt omise pentru această selecție. Consultările găzduite folosesc două citiri ale rezultatului în loc de trei și verifică în continuare dovada și accesul după decontare. Fluxurile care apelează modelul păstrează numărarea, admiterea H1 și GPT-6.2 Sol High, Standard, Responses API și `store=false`. Afișarea progresivă pornește cu până la 40 de caractere, respectă cuvintele și ajunge la maximum 1,280 s pentru afișarea completă după validare, față de 2,240 s.

Benchmarkul comparativ a folosit HTTP pe loopback, PostgreSQL sintetic prin PGlite și transport OpenAI simulat. Timpii sunt exemplare după încălzire, iar unitatea de măsură este milisecunda. Semnăturile textului, indicatorilor și prezentării au coincis pentru toate cazurile.

| Caz | HTTP înainte | HTTP după | Interogări în fixture înainte → după |
| --- | ---: | ---: | ---: |
| Ghid | 100,02 | 104,89 | 17 → 17 |
| Taskuri | 112,34 | 117,83 | 36 → 30 |
| Cereri | 110,87 | 113,86 | 36 → 30 |
| Priorități de astăzi | 109,13 | 14,93 | 45 → 28 |
| Raport comparativ | 112,99 | 111,31 | 33 → 28 |
| Continuare de raport | 123,89 | 113,28 | 33 → 28 |

Pentru priorități, numărarea și rutarea măsurate în DevTest înaintea remedierii au durat 0,466 s și 2,147 s, inclusiv admiterea și transportul. În fixture, rezervarea a fost 0,44 → 0,41 ms, selecția locală 0,53 → 0,43 ms, iar citirile locale cu agregare și dovadă 7,24 → 4,30 ms. Timpii etapelor cuprind operațiuni care se suprapun. Diferențele de câteva milisecunde pentru celelalte întrebări nu stabilesc o accelerare în DevTest.

În comparație cu laboratorul Phase 3, DevTest folosește modelul pentru intenție și ghiduri. Backendul găzduit realizează sinteza operațională, inclusiv prioritizarea recomandărilor bazate pe fapte. Laboratorul sintetic păstrează selecția și interpretările suplimentare ale modelului în etapa de sinteză. Compromisul găzduit protejează datele și agregările reale. Remedierea curentă păstrează funcțiile, rezultatele și datele permise arhitecturii găzduite. Nivelul de reasoning rămâne High până la o comparație separată de latență și calitate care justifică o schimbare.

#### Dovada rolloutului și a retestării în Development/Test

Commitul `fdd4c4cf74b3d5e28b02421392e493db77df61b4` a fost promovat fast-forward pe `codex/task-ux-chat` și instalat exclusiv în Development/Test. API `97f252e3-15ea-4c09-a9bf-6e5eed9a1a4c`, imagine `sha256:a360741eff16064ef33065c13e0c4c58ded1d2da0ca792a16a9d68a1b9fd604e`. Web `baf40c1e-36e7-43ff-aabf-d7d5d80c64be`, imagine `sha256:8c19fbe5b18b62904a4e07e70e1aeda66487dd6ba429c632e5676f7f6eb7d750`. Replicile anterioare au fost retrase. Readiness direct și prin proxy a răspuns HTTP 200, catalogul anonim HTTP 401 și un asset inexistent HTTP 404. Site-ul a servit buildul PWA `97a5953d-cf89-4918-87e4-1725f1934cda` și tipurile MIME așteptate pentru bundle, CSS, worker și manifest.

| Măsurătoare | Înainte | După |
| --- | ---: | ---: |
| Priorități de astăzi, HTTP real DevTest | 4,467 s | 1,362 s |
| Primul text în proba DOM cu HTTP fix de 240 ms | 240 ms | 240 ms |
| Prima frază completă, aceeași probă DOM | 272 ms | 240 ms |
| Afișare completă, aceeași probă DOM | 2,480 s | 1,520 s |

Contul sintetic a primit și o continuare în 5,907 s. M1 a confirmat ambele răspunsuri imediat și la 30,784 s, 60,798 s și 93,956 s de la verificarea inițială a perechii. Revalidarea a răspuns HTTP 200 la fiecare verificare. Situația a fost reprodusă și verificată prin sesiune sintetică, cu timpi DOM măsurați separat. Ghidul real anterior rămâne reper la 9,363 s HTTP, cu 2,323 s pentru numărare, 6,366 s pentru generare și 104 tokeni de reasoning. Stadiile de furnizor includ admiterea și transportul.

Au trecut 14 teste API focalizate, 22 teste Web, două probe DOM pereche, TypeScript și buildurile. Review-ul independent a confirmat commitul instalat și menținerea controalelor M1 și H1. Codul este în [serviciul de revalidare](../apps/api/src/ai-help/help.service.ts), [amprenta operațională](../apps/api/src/ai-help/operational-data.ts), [fluxul operațional](../apps/api/src/ai-help/operational-questions.ts) și [panoul Web](../apps/web/src/AiHelpAssistant.tsx). Testele relevante sunt [API](../apps/api/src/ai-help/help-revalidation.spec.ts) și [Web](../apps/web/src/AiHelpAssistant.mounted.spec.tsx).

Cele trei ture sintetice au fost reconciliate. Cele patru apeluri OpenAI au însumat 0,010037 USD în registru, dintre care 0,004378 USD pentru reproducerea inițială, 0 USD pentru prioritățile după remediere și 0,005659 USD pentru continuare. Controlul a rămas AI ON pentru toate conturile active. Registrul a raportat zero rezervări nereconciliate și plafoane comune de 5 USD pe zi UTC și 20 USD pe lună UTC. Serviciile rulează cu schema LEGACY v24, aceleași secrete sigilate și același registru persistent.

Revenirea folosește perechea API `b1c43996-3d5f-4054-aab7-db0b9455ba40` și Web `9dbf928d-65b8-4b1b-88c9-6e01bb502985`. Oprește generarea pentru revenire, verifică readiness și catalogul, apoi aplică decizia operatorului privind generarea. Pentru retestare, închide filele Development/Test, redeschide aplicația și începe cu „Ce necesită atenția mea astăzi?” urmată de „Poți detalia?”. [Deschide Development/Test](https://barrelsweb-production.up.railway.app/)

### Calitatea conversației manageriale în Development/Test

Pe baza `fdd4c4cf`, continuarea „Poți detalia?” păstra filtrele, dar folosea aceeași prezentare a faptelor și aceeași ordine a recomandărilor. Intenția de comparație activa implicit axa temporală chiar și pentru locuri. Formularea „ultima lună” era tratată ca interval nerezolvat. Aceste comportamente au fost reproduse cu fixture-uri sintetice.

O detaliere fără selectoare noi păstrează selecția ultimei ture. API-ul recitește taskurile în aria canonică, prezintă titlul, executantul, termenul, starea și întârzierea disponibilă și oferă linkuri interne pentru rândurile vizibile. Detalierea rapoartelor pe grupuri adaugă ponderi când cohorta este completă. Recomandările folosesc taskuri concrete și enunță o singură dată acțiunile care se referă la același rând. Tabelul și detaliile pe care se bazează recomandările participă la dovada M1. O schimbare a selecției sau a datelor vizibile este reverificată canonic.

Comparația locațiilor grupează activitatea în intervalul solicitat. Diferențele dintre volumele locațiilor sunt vizibile în răspuns, iar toate valorile afișabile rămân în tabelele existente. O comparație temporală explicită poate fi analizată și împreună cu dimensiunea locație. „Ultima lună cu luna precedentă” folosește ultimele 30 de zile locale și cele 30 de zile echivalente anterioare, cu limitele exacte în răspuns. Duratele explicit diferite primesc o clarificare despre interval. Rapoartele formale păstrează restricția Executive.

Față de Phase 3 locală, DevTest folosește GPT-6.2 Sol High pentru interpretarea intențiilor și ghiduri, iar backendul formulează concluziile operaționale din dovezile canonice. Pentru selecțiile deja determinate de context, detalierea și prioritățile folosesc direct aceleași citiri autorizate. Datele necesare pentru sinteza liberă a modelului rămân locale. Îmbunătățirea folosește clasamente, ponderi, comparații și recomandări legate de dovezi, păstrând semnalele controlate de rutare și configurația High, Standard și `store=false`. Dacă este necesară ulterior sinteza modelului pe dovezi suplimentare, o extindere minimă ar fi o proiecție semantică explicit aprobată și revizuită a intențiilor și motivelor de analiză, limitată la câmpuri fără valori operaționale sau identificatori.

Verificarea focalizată a acoperit răspunsurile și continuitatea, ambele axe, intervalele echivalente, etichete lungi, recomandările și revalidarea după schimbarea datelor. Contractul Web existent interpretează același format de tabele și surse. [Rutare](../apps/api/src/ai-help/operational-questions.ts) · [Citire canonică](../apps/api/src/ai-help/operational-data.ts) · [Prezentare](../apps/api/src/ai-help/operational-presentation.ts)

#### Dovada activării în Development/Test

API Railway `d3d152dd-372c-4aba-8f57-685ffc28fc62` a rulat commitul `6c6347d6e7770c50bb86ab582b3f84578f7f2dc5`, imagine `sha256:b30c1a2ef52971df0b875536242fd04ea78a629a09370c9f03d7fb38af12dac9`. Promovarea a fost fast-forward pe `codex/task-ux-chat`. Web `baf40c1e-36e7-43ff-aabf-d7d5d80c64be` și buildul PWA `97a5953d-cf89-4918-87e4-1725f1934cda` sunt cele din `fdd4c4cf`. Readiness direct și prin Web au întors HTTP 200, iar catalogul anonim HTTP 401. Rolloutul a vizat API-ul și a reutilizat schema LEGACY v24, registrul și secretele existente.

Review-ul independent a confirmat commitul instalat și frontiera datelor. Au trecut 64 de teste focalizate, TypeScript și buildul API. Comparațiile și cazurile de acces Executive au fost verificate pe fixture-uri sintetice. În Development/Test, contul sintetic a primit prioritățile în 1,480 s și o detaliere cu text diferit și o selecție identică în 1,163 s. Tabelul a conținut un task eligibil și câmpurile de detaliu. M1 a confirmat ambele răspunsuri în 0,778 s. Registrul a decontat ambele ture cu 0 USD, zero expediere OpenAI și zero rezervări nereconciliate la recitire. AI este ON pentru toate conturile active, cu plafoanele comune existente.

Revenirea reinstalează numai API-ul `97f252e3-15ea-4c09-a9bf-6e5eed9a1a4c` din `fdd4c4cf`, imagine `sha256:a360741eff16064ef33065c13e0c4c58ded1d2da0ca792a16a9d68a1b9fd604e`. Verifică readiness și catalogul după revenire. Pentru retestare, începe o conversație nouă cu „Ce necesită atenția mea astăzi?”, urmată de „Poți detalia?”. Un cont Executive poate verifica „Compară activitatea locațiilor” și „Compară activitatea din ultima lună cu luna precedentă”. [Deschide Development/Test](https://barrelsweb-production.up.railway.app/)

### Priorități și recomandări în conversația managerială

Acceptarea manuală a versiunii `6c6347d` a trecut patru din șase cazuri. Cererea de prioritizare pe locații era clasificată drept inventar de locații. O recomandare după un raport putea porni o selecție separată, iar expresia de scop putea fi tratată ca nume de locație.

Planul existent distinge scopul analitic de sursa citită. Poate propune enumerare, consultare, comparație, prioritizare, explicație, recomandare sau tendință. Backendul rezolvă selectorii în aria canonică, aplică filtrele explicite și validează planul înainte de citire. O continuare analitică folosește selecția și ancora raportului anterior până la o schimbare explicită. Pentru detalii sunt disponibile aceleași câmpuri de task și aceleași linkuri autorizate.

Prioritatea pe locații sau divizii folosește taskurile active vizibile. Ordinea este dată de numărul de termene trecute, apoi de blocaje și de scadențele rămase în ziua curentă. Semnalele se pot suprapune, iar egalitățile sunt păstrate. Raportul Executive de tendință compară timpul median de rezolvare pentru taskurile finalizate în fiecare interval observat. O comparație pe grupuri cere intervale locale echivalente și cel puțin trei măsurători în fiecare interval. Răspunsul indică valorile, acoperirea și limitele dovezii. Recomandările de după un raport folosesc termenele, blocajele și cererile nerezolvate din selecția respectivă.

GPT-6.2 Sol High primește semnale și filtre categoriale pentru rutare în Development/Test. Dovada, cifrele, etichetele, perioadele exacte și legăturile concrete rămân în backend. În laboratorul sintetic Phase 3, pasul de sinteză a putut folosi o proiecție numerică. Pentru sinteză similară în DevTest ar fi necesară aprobarea explicită a unei proiecții cu grupuri anonime, intervale echivalente, numărători cu denominatori, mediane cu eșantionul și acoperirea lor, plus tipurile verificate de acțiuni. Pragurile pentru grupuri mici și verificarea concluziilor ar trebui stabilite odată cu proiecția.

Controalele existente includ Executive-only pentru rapoarte, dovada M1 verificată pe sursele canonice, rezervarea înainte de expediere, Standard, `store=false`, registrul persistent și comutatorul central. API-ul de revenire este `6c6347d`, deployment `d3d152dd-372c-4aba-8f57-685ffc28fc62`. [Plan și verificare](../apps/api/src/ai-help/operational-questions.ts) · [Dovezi autorizate](../apps/api/src/ai-help/operational-data.ts) · [Comparația operațională](../apps/api/src/ai-help/operational-reporting.ts)

#### Rollout managerial și retestare · 12 decembrie 2026

API `57e2c9e0-a362-4ade-825f-2d2687f26bd9` a servit commitul `6e59214b29a67168b3f9e8650f786aa1adb1efda`, imagine `sha256:1266af26c7d722519891159dfaef194595f5d4689031cd8b9d4bf5b642dc6796`. Branch-ul `codex/task-ux-chat` a avansat fast-forward de la `6c6347d`. Web servește `fdd4c4cf` din deploymentul `baf40c1e-36e7-43ff-aabf-d7d5d80c64be`. API-ul pornește în mod normal, cu verificarea schemei LEGACY v24. Fallbackul `6c6347d` este disponibil pentru rollback în Railway.

Au trecut 96 de teste focalizate, verificarea TypeScript și buildul API. Review-ul a urmărit selecția canonică, restricția Executive, proiecția trimisă către model, validarea planului și dovada M1. Testele de analiză au folosit date sintetice și transport simulat. Readiness direct și prin proxy a returnat HTTP 200, iar catalogul anonim HTTP 401. Contul sintetic din setul Tehnic a confirmat autentificarea și catalogul cu HTTP 200, generarea și M1 active, rapoartele Executive indisponibile contului, apoi logout HTTP 204.

Controlul a confirmat AI ON pentru toate conturile active. Plafoanele comune sunt 5 USD pe zi UTC și 20 USD pe lună UTC. Registrul avea 19 ture de utilizare normală și zero rezervări nereconciliate la recitire. Verificarea găzduită a costat 0 USD și s-a încheiat după citirea catalogului.

Pentru retestarea Product Owner, începe cu „Care locație necesită cea mai mare atenție și de ce?” și verifică dovada din termene, blocaje și scadențe. În calitate de Executive, lansează „Compară activitatea locațiilor” și continuă în aceeași conversație cu „Ce recomandări ai pentru îmbunătățirea activității?”. Testează și „Unde s-a îmbunătățit activitatea?” pentru comparația dintre mediane, acoperire și intervale. [Deschide Development/Test](https://barrelsweb-production.up.railway.app/)

### Calitatea răspunsurilor și sinteza pe sursă verificată

Baza `6e59214` a trecut patru din patru retestări manuale. Pe o comparație sintetică, aceeași frază despre șapte termene depășite și patru blocaje apărea la prioritizare, explicație și recomandare. Pe aceeași selecție, comparația arată acum și semnalul de intervenție, prioritizarea indică Sudul cu cinci termene depășite și trei blocaje din douăsprezece taskuri, explicația arată criteriul, iar recomandarea pornește de la cel mai vechi termen din grup. Nordul are volumul mai mare. Perioadele, numitorii, sursele și linkurile autorizate rămân disponibile.

Ultima întrebare operațională verificată în conversație este folosită de backend pentru a distinge obiectivul continuării. Browserul păstrează contextul în sesiunea conversației. Autorizarea, selectorii și recitirea M1 folosesc aceleași controale canonice. Pentru aplicația găzduită, exportul către model rămâne limitat la semnalele controlate de rutare. Calculele, etichetele, perioadele exacte și formularea operațională au loc în backend.

Pentru sinteza suplimentară, executorul Windows construiește o sursă PostgreSQL sintetică izolată în memorie și atestă citirea concretă. Admiterea există înaintea numărării și generării, inclusiv în gardul H1 de la fiecare expediere. Configurația obișnuită a aplicației păstrează sinteza închisă în lipsa autorității de proveniență. Mecanismul reutilizează Function Calling și Structured Outputs din Phase 3. Proiecția folosește tipuri de indicatori, valori agregate, referințe numerice temporare, duratele intervalelor și acoperirea eșantioanelor. Grupurile sub trei elemente și medianele fără trei măsurători în fiecare interval rămân locale. Aceeași proiecție este verificată înainte de numărare și de generare. Backendul validează direcțiile, referințele și acțiunile, apoi rezolvă local cifrele, denumirile și linkurile. Un eșec de sinteză păstrează rezultatul factual atunci când autorizarea este încă valabilă. Expedierea incertă rămâne rezervată.

O politică pentru date reale ar cere aprobarea separată a sursei, scopului, câmpurilor, pragurilor pentru combinații rare și retenției. Interfața de admitere și validarea faptelor pot fi reutilizate pentru o astfel de decizie. Cele două trasee păstrează modelul GPT-6.2 Sol High, Standard, `store=false`, registrul persistent și limitele existente. [Proiecția și schema](../apps/api/src/ai-help/operational-provider.ts) · [Admiterea citirii](../apps/api/src/ai-help/operational-questions.ts) · [Executor sintetic](../tools/ai-help/response-quality-evaluate.cjs)

Revenirea folosește perechea Web `fdd4c4cf` și API `6e59214`. În rollout, API-ul compatibil precede Web. La revenire, pornește Web-ul anterior înainte de API, apoi reîncarcă aplicația pentru preluarea versiunii compatibile. Folosește același registru și verifică readiness, catalogul și starea controlului.

#### Dovezile calificării și rolloutului · 12 decembrie 2026

Sursa de calificare a conținut 84 de rânduri generate în memorie, cu amprenta fixture `204d912773fca5cffe8b1d706349322b9bfd737a62935ff608bb3cc439675672`. Prima probă a decontat rutarea, iar validatorul nativ a oprit numărarea pentru sinteză înainte de expediere. Corecția de precedență PowerShell a trecut cinci cazuri offline. Review-ul independent a confirmat candidatul final și păstrarea frontierei autorizate.

Cele două ture reale GPT-6.2 Sol High au încheiat toate cele patru etape cu HTTP 200 și sinteză acceptată. Ele au durat 17,273 s și 15,100 s. Citirea și prezentarea locală ale aceleiași dovezi au durat 16 ms și 10 ms în laborator. Sintezele au referințele `req_c52895cf4c2d4c7293b94fed275d204b` și `req_df1c702f8b8d4cb7b78f3dc33c6d2b9c`. Intrarea a avut aceeași amprentă la numărare și la generare în fiecare tură. Amprentele sunt `7200abef7397ebcc220badf76d494d19a6f74acb59950688fe046126c5a9eb13` și `feb08f7476a714e5fa15a4adacee9aee9d6ab7d7655bd48c14651e5338721718`.

Registrul laboratorului a decontat trei tentative cu 0,036037 USD, inclusiv prima rutare. Costul estimat al generărilor este 0,021482 USD, pentru 2.911 tokeni de intrare și 1.566 de ieșire, inclusiv 1.102 de raționament. API-ul local anterior a revenit cu HTTP 200 și control OFF. Ultima ajustare de prezentare a fost verificată offline pe cele două răspunsuri reale, cu aceeași sursă și aceeași validare. Comparația a arătat 28 de taskuri în Nord și 15 în Sud. Recomandarea a folosit cele trei blocaje și cele cinci termene depășite din Sud și a indicat două acțiuni concrete.

Au trecut 116 teste API focalizate, apoi 86 de regresii API pe ultima prezentare. Web a avut 23 de teste trecute și două condiționale neactivate. Au trecut verificările TypeScript și buildurile API/Web. Probele de protecție au verificat refuzul sintezei fără proveniență, suprimarea eșantioanelor mici, egressul minimizat în ambele etape și revalidarea înainte de afișare.

Commitul `6be896513cdf04f87d531fb61d17c21b2e7fe911` a fost publicat fast-forward pe `codex/task-ux-chat`. API `531b7708-298d-47ad-b6f5-d88a99ba9121` servește imaginea `sha256:3de1ee8603aa5e43f250e4d98f0776e8f08e7529ab44ec5cc2f09c809246e282`. Web `f3f3fa15-c3a6-415e-a0ac-07c5d2f09b8b` servește imaginea `sha256:56d50d5d03aea0d3502b970fc2da419899b6238240814c1a82e5030677720ca9` și PWA `a5b9277a-005f-4506-8a78-2d504bacce7d`. Readiness direct și prin proxy a dat HTTP 200, iar catalogul anonim HTTP 401. Fallbackurile sunt API `57e2c9e0-a362-4ade-825f-2d2687f26bd9` din `6e59214` și Web `baf40c1e-36e7-43ff-aabf-d7d5d80c64be` din `fdd4c4cf`.

Contul sintetic din setul Tehnic a primit prioritățile în 1,405 s și detalierea în 1,057 s, cu aceeași selecție și text nou. Revalidarea M1 a confirmat ambele în 0,563 s. Fiecare tură a fost decontată cu zero etape OpenAI. AI este ON pentru toate conturile active. Registrul găzduit păstrează plafoanele comune de 5 USD pe zi UTC și 20 USD pe lună UTC și a arătat zero rezervări nereconciliate după verificare. [Deschide Development/Test](https://barrelsweb-production.up.railway.app/)

### Sinteză controlată și obiectiv conversațional · 12 decembrie 2026

Versiunea `6be8965` rămâne punctul de revenire pentru API și Web. Asistentul păstrează în conversația curentă scopul analitic al răspunsului verificat. Schimbarea exclusivă a perioadei, locației sau diviziei reexecută citirea canonică pe filtrul nou și păstrează scopul. O comandă analitică nouă poate schimba scopul. Browserul negociază suportul prin catalog și păstrează contextul în memorie. Clienții anteriori pot folosi același API. O schimbare izolată de filtru folosește traseul local fără o expediere suplimentară la OpenAI.

Pentru sinteza găzduită este eligibil exclusiv lotul de 24 de taskuri fictive aprobat pentru cele două locații QA. Cele două intervale au câte 12 taskuri. Un cont Manager QA citește lotul prin permisiunile canonice. Taskurile au fost atribuite contului Worker eligibil în perechile existente și au părinții și ciclurile obligatorii. Lotul nu acordă acces la rapoarte formale. Manifestul publicat conține numai amprente SHA-256. Identitățile, planul exact și evidența de instalare rămân în custodia locală.

| Clasă | Politică aplicată |
|---|---|
| A · Indicatori operaționali generali | Pentru o citire Taskuri integral atestată, modelul poate primi scopul categorial, totaluri, numărători de stare și semnale despre termene și blocaje. Grupurile sintetice cu suport suficient au referințe valabile numai în tură. Ratele și medianele rămân condiționate de sursa și eșantionul verificat. |
| B · Indicatori care pot dezvălui activitatea unei persoane | Selecțiile cu date reale sunt procesate în backend. Pentru lotul sintetic, grupurile sub trei și semnalele fără suport rămân locale. Numele, etichetele de locații și divizii, ID-urile, întrebările, textele, fișierele, persoanele și linkurile concrete nu intră în proiecție. |
| C · Proveniență sau autoritate neconfirmată | Agregările rămân în backend. Un rând străin, modificat, un inventar incomplet sau o altă instanță împiedică admiterea sintezei. |

Identitatea DevTest, baza și serviciul limitează atestarea. Citirea canonică atestă fiecare contribuție înainte de formarea proiecției. Numărarea și generarea sunt legate de aceeași proiecție. H1 reverifică citirea și proveniența înainte de fiecare expediere, iar M1 include amprenta contribuțiilor atestate și retrage rezultatul la schimbarea acestora. Backendul validează referințele, interpretările și acțiunile GPT. Backendul completează cifrele exacte, etichetele și linkurile autorizate. O sinteză neeligibilă sau nevalidă păstrează prezentarea factuală cât timp citirea rămâne autorizată. O expediere incertă rămâne în registru pentru reconciliere.

Transportul păstrează GPT-6.2 Sol High, Standard, `store=false`, legarea la proiectul existent și endpointul global. Documentația API descrie jurnalizarea standard a abuzurilor de până la 30 de zile, distinctă de stocarea răspunsului. DPA trebuie să acopere contractul aplicabil, iar operatorul trebuie să confirme scopul, temeiul, autoritatea, măsurile și garanțiile de transfer pentru orice date cu caracter personal. Consimțământul pentru lotul fictiv nu acoperă datele unui client. Nu se folosește pragul numeric ca dovadă de anonimizare. [OpenAI Data Controls](https://developers.openai.com/api/docs/guides/your-data) · [DPA OpenAI](https://openai.com/policies/data-processing-addendum/) · [GDPR](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng)

Revenirea folosește mai întâi Web `f3f3fa15-c3a6-415e-a0ac-07c5d2f09b8b`, apoi API `531b7708-298d-47ad-b6f5-d88a99ba9121`. Reîncarcă aplicația pentru preluarea versiunii compatibile. Folosește același registru și verifică readiness, catalogul și AI ON. Lotul QA este marcat și rămâne în aria existentă. Revenirea aplicației nu cere restore sau migrare.

#### Calificarea și rolloutul lotului sintetic

Commitul `94ab5f4547b3f581efcc7b848745e79825eb7c92` a avansat fast-forward branch-ul `codex/task-ux-chat`. API `3bc46ad4-d681-4848-ab19-0dc530b4efa5` rulează imaginea `sha256:4f4106809313f522b9aab74ffe8a17f53df25f939202ae7803570046d549353a`. Web `1e40ba80-7e6b-42a8-b14b-d3f8bdc103bc` rulează imaginea `sha256:411b5d66f8b563386795e0e3e5040891bdade692ff502dee3f03a1ac7760083d`, cu PWA `79489d29-1832-4e63-894b-84339a2b7219`. Readiness direct și prin proxy a returnat HTTP 200, catalogul anonim HTTP 401 și revalidarea M1 a celor două răspunsuri HTTP 200 în 430 ms. AI este ON pentru toate conturile active. Registrul are zero rezervări nereconciliate, cu limitele comune de 5 USD pe zi UTC și 20 USD pe lună UTC.

Pe aceeași citire canonică, 2–7 decembrie 2026 a avut 12 taskuri, patru întârzieri și trei blocaje. Baseline-ul a afișat totalul în 5,613 s și a oferit recomandările generale în secțiunea secundară. Candidatul a pus prima acțiune în răspuns după 11,253 s. GPT a ales grupa QA cu trei întârzieri și două blocaje din șase taskuri și a recomandat confirmarea următoarei livrări și clarificarea blocajelor. Faptele și cifrele exacte au fost completate local după validare. Cele două tabele ale selecției au rămas disponibile.

La „Dar pentru luna precedentă?”, baseline-ul a răspuns din nou cu totalul în 3,095 s. Candidatul a păstrat obiectivul de recomandare pentru 1–30 noiembrie 2026 și a indicat cealaltă grupă QA, cu patru întârzieri și un blocaj din șase taskuri, în 1,022 s. Tura a fost locală, cu zero etape OpenAI. Citirea comparativă a folosit aceleași permisiuni și același lot atestat.

Sinteza reală a trecut cu HTTP 200, validare `accepted`, 532 tokeni de intrare și 449 de ieșire, dintre care 352 de raționament. Referința este `req_ff22781169494abab1eb42e036fdedac`. Verificarea completă a decontat estimativ 0,023018 USD, din care 0,009875 USD pe baseline și 0,013143 USD pe candidat. Prima întrebare de baseline a primit clarificare înainte de rezervare și a avut cost zero. Costurile și timpii sunt exemplare pentru cazurile verificate în această sesiune.

Review-ul independent a dat GO pe SHA-ul instalat după includerea amprentei de proveniență în dovada M1. Au trecut 118 teste API focalizate, inclusiv regresiile SQL de raportare, și 100 de teste API pe ultima ajustare. Web a avut 23 de teste trecute și două condiționale neactivate. Au trecut buildurile API/Web și verificarea TypeScript. Sinteza găzduită demonstrată este cea pentru Taskuri pe lotul sintetic. Datele operaționale reale sau neconfirmate rămân în backend. Rapoartele formale rămân Executive-only, iar proba a folosit contul Manager QA. [Aplicația Development/Test](https://barrelsweb-production.up.railway.app/)

### Deciziile Product Owner pentru release-urile următoare

Actualizarea AI pentru Commercial este amânată. Pentru Client Production, direcția aprobată este o singură livrare a asistentului funcțional, după verificarea securității, confidențialității și condițiilor de promovare ale instanței. Admiterea va folosi autorizarea canonică și limitele persistente aprobate pentru client.

Product Owner a comunicat proiectul OpenAI `Barrels Hub AI - Production` din organizația Cursuri Suport Vital și contul de serviciu `barrels-hub-ai-production`. Configurația declarată are rezidență Global, limită lunară de 50 USD, expirare Never și permisiuni Restricted, Responses Write, List models Read. Custodia rămâne la Product Owner până la configurarea autorizată prin formularul securizat. Aceste informații sunt decizii și configurație declarată pentru un release viitor.

### Planul anterior al calificării Blocului 2

## Preflight și configurație

1. Confirmă branchul de promovare, declanșatoarele automate și identificatorii exacți Railway pentru proiect, mediu, API și Web, domeniul și originea browserului, instanța PostgreSQL și domeniul proiectului OpenAI. Verifică sursa și destinația înaintea oricărui write. Folosește exclusiv fixture-uri și conturi sintetice cu arii verificate.
2. Confirmă că pool-ul aplicației și pool-ul registrului citesc aceeași bază aceluiași primar PostgreSQL. Fă readback pentru LEGACY v24, ledger 1–24, identitatea instanței și rolurile. Verifică monitorizarea, disponibilitatea de revenire și drenarea scriitorilor înaintea ferestrei. O replică de citire introdusă între autorizare și registru blochează activarea.
3. Pornește și migrează cu generarea OFF. Configurează secretul DevTest numai prin mecanismul de secrete backend autorizat, cu rol de cont de serviciu dedicat și izolat. Reutilizează proiectul OpenAI după reconcilierea istoricului, permisiunilor de proiect și disponibilității GPT-6.2 Sol. Păstrează GPT-6.2 Sol High, Standard, `store=false`, destinația HTTPS fixă și TLS validat. Aplică protecțiile TLS și topologia existente pentru conexiunile PostgreSQL.

| Configurație | Verificare |
| --- | --- |
| `NODE_ENV`, `DATA_STORE`, `API_SCHEMA_POLICY` | Linux production, PostgreSQL, verify la pornire. |
| `DATABASE_URL`, `AI_HELP_LEDGER_DATABASE_URL` | Aceeași bază și același endpoint primar. Contul registrului folosește un rol restrâns separat. |
| `AI_HELP_HOSTED_DEVTEST`, `ai_help.control.enabled` | Opt-in al backendului și comutator independent al operatorului. Inițial OFF. Verifică readbackul după orice tranziție. |
| `AI_HELP_HOSTED_ENVIRONMENT_ID`, `RAILWAY_ENVIRONMENT_ID` | Identitatea aprobată și identitatea efectivă coincid. |
| `AI_HELP_HOSTED_DATABASE`, `AI_HELP_HOSTED_INSTANCE` | Baza și legătura instanței corespund registrului. |
| `AI_HELP_OPENAI_API_KEY`, `AI_HELP_OPENAI_PROJECT`, `AI_HELP_OPENAI_ORGANIZATION` | Secrete backend și identitatea proiectului de consum. |
| `JWT_SECRET`, sesiuni regenerabile | Recipise M1 cu separare de scop și cheia existentă, comună replicilor din aceeași instanță. Confirmă compatibilitatea sesiunilor și originea exactă. |

## Checkpoint, migrare și rollout

- În fereastra autorizată, confirmă oprirea scriitorilor. Capturează checkpointul LEGACY v24 cu instrumentele Recovery publicate și restaurează-l într-o destinație izolată, aprobată pentru acele date. Compară identitatea, conținutul, proprietarii, permisiunile, constrângerile, RLS și markerii bazei și ai obiectelor. Dacă schema AI există, compară și catalogul, istoricul și consumul `ai_help`. Verifică checkpointul și revenirea înainte de promovare. [Recovery Tools publicate](https://github.com/BogdanCruceru/barrels-hub/tree/03ec6955771d2a341ddc5b6f105bff07f15c7fc1/tools/recovery-v23)
- Validează rolurile de migrare, runtime și operator, apartenențele, granturile implicite și drepturile efective. `PUBLIC` și rolurile browser rămân în afara ACL. Runtime și operator folosesc drepturi minime fără superuser sau bypass RLS. Aplică o singură dată migrarea dedicată prin `psql -X` după verificarea bazei, a instanței și a rolurilor transmise drept parametri. Confirmă revizia AI 1, ledgerul aplicației 1–24 și controlul OFF. [Migrarea ai_help](../apps/api/src/ai-help/hosted-schema-v1.sql)
- Promovează numai sursa aprobată și construiește imaginile din commitul exact. Pornește întâi API în modul verify. Verifică readiness, rutele canonice, regresiile de acces, catalogul și M1, cu AI OFF. Publică apoi Web din același candidat și verifică proxy, MIME, cache, SPA, 404 static și service worker pentru brandul DevTest. Confirmă exact build ID-ul servit. Verifică rollbackul separat pentru Web și API ca pereche.

## Buget efectiv înainte de activare

Laboratorul a raportat 22 încercări Phase 2, 37 Phase 3, dintre care 25 manuale, cu zero rezervări deschise și generarea OFF. La verificarea din 11 decembrie 2026 soldurile locale au fost Phase 3 **4,34475270 USD**, acceptare manuală **1,53088260 USD**, zi UTC **5,00000000 USD** și lună UTC **19,24626870 USD**. Expunerea cunoscută Phase 3 este **0,65524730 USD**, dintre care **0,46911740 USD** manual. Soldul lunii indică **0,75373130 USD** angajați în perioada locală, incluzând istoricul anterior al aceluiași proiect. Verifică în mandatul viitor perioada și Usage direct în proiect. O rezervare incertă rămâne integral angajată până la reconciliere. Deduplică registrul local, registrul găzduit și Usage după referințele cererilor. Un registru găzduit gol nu acordă încă 5 USD independenți de consumul existent.

| Fereastră | Ture maxime | Apeluri maxime | Rezervare maximă |
| --- | ---: | ---: | ---: |
| Evaluare automată găzduită | 4 operaționale și 1 ghid | 18 | 0,53076000 USD |
| Acceptare fizică sintetică | 4 operaționale | 16 | 0,46480000 USD |
| Total propus | 9 | 34 | 0,99556000 USD |

O tură operațională rezervă cel mult 116.200.000 nano-USD, două numărări și până la două generări. Un ghid rezervă 65.960.000 nano-USD, o numărare și o generare. Zece ture operaționale rezervă 1,162 USD. Nu transfera automat diferențe între ferestre. Folosește minimul dintre alocarea ferestrei, plafonul cumulat de 1 USD din mandat, soldul Phase 3 de 5 USD după istoric, soldul manual aplicabil, plafoanele UTC zilnic și lunar și disponibilitatea verificată a proiectului. Verifică 20 de tentative pe utilizator pe zi. Plafonul brut local din registru rămâne 5 USD.

## Executor găzduit și acceptare fizică

Folosește un singur executor Node pentru HTTPS către backendul DevTest aprobat printr-un acces privat autentificat. Autentifică cele trei identități sintetice din vaultul de test, citește `GET /api/v1/help/catalog` și transmite fiecare tură o singură dată la `POST /api/v1/help/questions` cu un `requestId` unic și `contextVersion` curent. Pentru operațional include `operational:true` și opțiunea de revalidare. Runtime Linux execută fluxul Responses și scrie singur evidența de consum. Executorul local Windows rămâne limitat la laborator. Citește jurnalul găzduit cu rolul operator pentru fiecare ID, fără a exporta credențiale, corpuri brute sau detalii de reasoning.

Înainte de ON, verifică exclusivitatea rutei de generare prin ingressul privat descris mai jos. În evaluarea automată, executorul folosește lista fixă de UUID-uri și sesiunile sintetice aprobate, cu o singură tură în curs. Înaintea fiecărei ture verifică starea controlului, soldul reconciliat și disponibilitatea plafonului. Înregistrează UUID-ul și rezerva maximă înainte de expediere.

| Tură taxabilă | Identitate și criteriu |
| --- | --- |
| Ghid conversațional | Staff. Un ghid valid al aplicației. Contractul cu reasoning și mesaj se dovedește întâi simulat și, dacă structura reală conține mai mulți itemi, prin rezultatul valid și registrele redactate. |
| Taskuri proprii | Staff. Doar taskurile sintetice proprii din aria permisă. |
| Priorități operaționale | Manager. Agregate, acces și acțiuni conforme cu Management Scope, cu un caz sintetic în afara ariei exclus. |
| Raport cu acces parțial | Executive. Doar locațiile active autorizate din total și distribuție. |
| Raport comparativ | Executive. Două perioade echivalente, valori verificate, interpretare validată și `answered`. `incomplete` rămâne eșec pentru acest caz. |

Înaintea lotului rulează numai probele simulate sau în citire cu AI OFF. Verifică identitatea, izolarea, catalogul, intervalele și rolurile, inclusiv refuzul unui cont în afara listei permise. Verifică zero rezervări nereconciliate înainte de ON. Capturează numai statusurile, referințele, modelul, tokenii reali, latența, costul și verdictul.

### Admiterea celor patru ture fizice

1. **Verifică exclusivitatea cu AI OFF.** Inventariază ruta obișnuită, accesul direct la serviciu, aliasurile publice și private, replicile și normalizarea rutelor la fiecare proxy. Verifică la destinația exactă că `POST /api/v1/help/questions` și formele echivalente ale rutei trec exclusiv prin ingressul privat aprobat, iar probele oprite înaintea acestuia nu ajung la handler. Folosește respingerea verificată la marginea rețelei și evidența rutării. Un refuz dat numai de comutatorul AI este insuficient. Ingressul privat transmite exclusiv către backendul DevTest aprobat. Orice rută concurentă sau dovadă insuficientă menține AI OFF.
2. **Pregătește exact patru sloturi înaintea ferestrei.** Înregistrează pentru fiecare slot dispozitivul Android sau iPhone, UUID-ul contului sintetic și ID-ul familiei sesiunii regenerabile aprobate. Notează fereastra și repartizarea în mandatul unic. La fiecare cerere validează sesiunea activă și rolul prin autentificarea canonică, inclusiv familia verificată prin `AuthService.authenticateToken`. Asociază dispozitivul prin canalul privat verificat și asocierea pregătită cu sesiunea. Câmpurile din cerere și User-Agent sunt sub controlul clientului. O sesiune diferită, expirată sau revocată nu poate ocupa un slot.
3. **Pregătește registrul temporar pe executorul unic.** Folosește [utilitarul de admitere](../tools/ai-help/block2-physical-admission.cjs) cu un runtime Node aprobat care oferă `node:sqlite`. Confirmă pe țintă directorul privat, ACL-ul, volumul local persistent și lipsa accesului concurent din alte gazde. Păstrează același fișier la restart. Apelează o singură dată `createPhysicalWindow(file, { id, opensAt, closesAt, slots })` cu o cale absolută, timpi epoch în milisecunde și patru intrări `{ device, userId, sessionId }`. Încărcarea folosește `openPhysicalWindow(file, id)`. Un fișier absent, înlocuit, inaccesibil sau cu identitate neașteptată după pregătire oprește fereastra. Nu reprovisiona pentru a recupera sloturi.
4. **Activează după reconcilierea evaluării automate.** Verifică OFF și absența rezervărilor deschise, confirmă soldul aplicabil și pregătirea browserelor, apoi apelează `gate.arm()` o singură dată în fereastra mandatului. Reconciliază admiterea locală și comutatorul independent înainte de activare. La restart citește `gate.status()` și controlul înainte de a accepta trafic. Un UUID în curs fără dovadă definitivă declanșează oprirea și păstrarea rezervei.
5. **Admite înainte de forward.** După autentificare, confirmă ruta canonică, `operational === true`, starea ON, eligibilitatea și soldul efectiv reconciliat în nano-USD, conform tuturor limitelor din tabel. Transmite către `gate.admit({ device, userId, sessionId, requestId, method, path, operational, remainingNanos })` identitatea verificată și UUID-ul original din corp. Dacă întoarce o recipisă, înaintează o singură dată corpul neschimbat, după COMMIT. Refuză local orice admitere respinsă sau cu eroare. Tranzacția scrie UUID-ul și rezerva întreagă de **116.200.000 nano-USD** împreună. Unicitatea UUID-ului include variantele de majuscule, iar indexul permite un singur slot în curs. Fiecare slot ocupat rămâne consumat inclusiv după restart sau după un cost mai mic. Rezervarea brută cumulată a celor patru sloturi este maximum **464.800.000 nano-USD**.
6. **Validează răspunsul și registrul înainte de următorul slot.** Compară UUID-ul din răspuns cu șirul primit de la telefon. Citește UUID-ul PostgreSQL în forma canonică, starea, costul și numărul etapelor din registrul existent. Închide slotul cu `gate.settle({ requestId, responseId, ledgerId, state, chargedNanos })` numai după dovada stării `settled`, costului complet și a maximum patru apeluri. Livrează răspunsul cu UUID-ul original intact. La timeout, nepotrivire, restart incert sau eroare de citire, execută `gate.stop()` și oprește AI prin controlul independent. Reține UUID-ul și rezerva, interzice admiterea următoare și reconciliază în citire. Cererea înaintată nu se retrimite automat.
7. **Încheie în același mandat.** Product Owner verifică Android/iPhone, autentificarea, ciorna, refreshul, redeschiderea, update-ul și revalidarea pe fixture-uri. La încheiere, expirare, cotă epuizată sau anomalie, închide admiterea și confirmă independent `ai_help.control.enabled=false` și catalogul. Drenează, reconciliază fiecare UUID cu registrul și Usage, blochează ingressul privat și păstrează dovada redactată. Confirmă refuzul admiterii după restart și păstrează registrul persistent.

Calificarea locală a utilitarului folosește SQLite pe disc, patru sloturi sintetice și două procese separate. Testele acoperă izolarea sloturilor, UUID-ul original, quota fixă, deduplicarea, concurența, expirarea și persistența la restart. Legarea sesiunii și dovezile de exclusivitate ale ingressului rămân verificări obligatorii ale executorului pe ținta găzduită. [API Node SQLite](https://nodejs.org/api/sqlite.html) · [Tranzacții SQLite](https://www.sqlite.org/lang_transaction.html)

### FINAL-05

**UNKNOWN — INVESTIGATION CLOSED — RESIDUAL RISK ACCEPTED — NON-BLOCKING.** Product Owner a închis investigația incidentului istoric White Screen. Păstrează corecția Caddy și verificările standard de rollout, cache, service worker și revenire PWA.

## Reconciliere și opriri materiale

- Pentru timeout, răspuns incert, restart după marcaj, diferență de model, sumă sau autorizare, oprește lotul și generarea. Păstrează rândul, costul cunoscut și rezerva posibilă. Fără retry automat. Reia numai când dovada confirmă starea și mandatul continuă să acopere acțiunea.
- Cu controlul OFF, rolul operator citește jurnalul și Usage. Folosește `ai_help.reconcile_attempt(request_id, 'not_sent', evidence_ref)` exclusiv cu dovadă de neexpediere. Pentru expediere posibilă folosește `provider_reconciled` numai după confirmare independentă, cu referință `req_` sau `audit_` și costul complet în nano-USD. Verifică auditul și soldurile din aceeași instanță. În caz de incertitudine păstrează rezerva și OFF.
- Oprește și raportează la drift al sursei sau țintei, declanșator de deploy necontrolat, acces la date reale sau alt client, restore neverificat, pierderea izolării, rol sau ACL discrepant, identitate/pool neconfirmat, schema ori ledger incorecte, readiness ori fallback defectuos, buget neconcludent, stare OFF neverificabilă sau rezultat funcțional material nereușit.

## Fallback local calificat și mandat

Perechea de revenire folosește API și Web din `1c96c495fa6eeeacf344ddd50787ae4901222c1d`, arbore `cccd697f435186cdd820adf0edf848eda6a61e82`. Include corecția Caddy și revalidarea M1. API rămâne OFF. Verifică eticheta de revizie și digestul fiecărei imagini înainte de execuție. Valorile de calificare locală sunt următoarele.

| Artefact | Identificator local calificat |
| --- | --- |
| API Linux | `sha256:deb9464fd4fec84ccfd2e95f235ad1c85d3ceec73d2fe773efd52e6cc981ab2f` |
| Web Report & Track | `sha256:1e905ba39741ba9a5c799327a577569c180c9e23d58d78e8cb45a40a2d603345` |
| Web Barrels Hub | `sha256:2a29e880e8973199a708f6ef10c6f5ab824e816c847efec13b8ca2475a378b7d` |

La revenire oprește AI, verifică drenarea, instalează ambele imagini exacte cu configurația compatibilă și păstrează baza, migrarea aditivă, sesiunile și registrul. Confirmă readiness, 404 static, compatibilitatea LEGACY v24, revizia 1, istoricul și rezervările. Verifică actualizarea și revenirea PWA pe buildul efectiv. Păstrează fila deschisă cât timp are o ciornă. După încheierea lucrului, închide toate filele aplicației și redeschide ruta principală pentru a lăsa workerul să se activeze prin ciclul nativ. Verifică reapariția sesiunii și buildul așteptat. Transferul automat în fila deschisă a rămas amânat în proba sintetică de 35 s cu sesiuni regenerabile. Un Web mai vechi fără M1 poate servi exclusiv cu AI OFF până la o calificare explicită. Pentru un restore anterior, reconciliază perioada lipsă cu Usage și auditul înainte de rearmare. Un restore ambiguu menține AI OFF.

Mandatul unic viitor identifică exact candidatul, branchul și ținta, aprobă promovarea, configurarea OpenAI/Railway, checkpointul și restore-ul de calificare, rolurile și migrarea aditivă, deploymentul API/Web, activarea limitată, lotul, reconcilierea, fereastra fizică și fallbackul condiționat. Include ferestrele, bugetele, identitățile sintetice și condițiile de oprire de mai sus. Blocul 1 produce calificarea locală și planul.


## Sinteza DevTest pe agregări fictive

Product Owner a confirmat la 12 decembrie 2026 că datele operaționale din Development/Test au fost introduse de el pentru testare și că sursa nu include date din Client Production. Mandatul acoperă agregările operaționale fictive, în aria canonică, cu excluderea datelor personale reale și a informațiilor confidențiale ale terților. Traseul este legat de instanța DevTest existentă și aplică rolurile și locațiile din baza de date. Rapoartele formale rămân Executive-only.

O proiecție eligibilă acoperă o locație întreagă și o lună calendaristică de creare închisă, după o zi de stabilizare. Înainte de snapshotul citirii se verifică vizibilitatea scriitorilor, absența tranzacțiilor anterioare închiderii și absența tranzacțiilor pregătite. Citirea dovedește că toate rândurile eligibile au ultima actualizare înaintea închiderii. După o scriere post-închidere, cohorta integrală rămâne locală. În vizualizarea Taskuri, autoritatea la nivel de locație este verificată prin predicatul canonic în aceeași tranzacție ca citirea. Filtrele personale, grupările, ferestrele parțiale, cererile accesibile numai personal și cohortele a căror componență sau stabilitate nu poate fi dovedită rămân locale.

Proiecția are o partiție fixă per domeniu, între taskuri rezolvate și restul sau între cereri nerezolvate și restul. Intervalul emis acoperă valorile după eliminarea oricărui contributor. Un denominator este eligibil doar când și complementul respectă controlul. Numele, ID-urile, datele exacte, textul liber, detaliile, rangurile și legăturile rămân în backend. Modelul alege dovezi și acțiuni din categoriile permise. Backendul validează perechile acțiune–dovadă și direcțiile, recitește aria autorizată și afișează valorile exacte autorizate. O întrebare despre justificare poate folosi aceeași dovadă semnată, după revalidare.

Sinteza păstrează GPT-6.2 Sol High, Standard, `store=false`, numărarea înainte de expediere, registrul persistent și limitele de 5 USD/zi și 20 USD/lună. Configurația API Global folosește politica standard a furnizorului. `store=false` nu elimină jurnalizarea standard a abuzurilor de până la 30 de zile. DPA descrie condițiile aplicabile prelucrării datelor personale ale clientului și face parte din condițiile aplicabile conform acordului de servicii. Autorizația curentă privește agregările fictive DevTest. [Acordul de servicii OpenAI](https://openai.com/policies/services-agreement/) · [DPA OpenAI](https://openai.com/policies/data-processing-addendum/) · [Controalele datelor](https://developers.openai.com/api/docs/guides/your-data)

O importare sau o rescriere administrativă a perioadelor istorice schimbă proveniența evaluată aici și necesită revalidarea mandatului sursei înainte de continuarea sintezei. [Proiecția](../apps/api/src/ai-help/operational-disclosure.ts) · [Citirea rapoartelor](../apps/api/src/ai-help/operational-reporting.ts) · [Validarea răspunsului](../apps/api/src/ai-help/operational-provider.ts)


### Dovada găzduită a sintezei operaționale

În 12 decembrie 2026, `d7cfc3282c395a68d73ae43dab97ac7a4714b0e0` a avansat fast-forward `codex/task-ux-chat`. API `0c9fe887-965b-4a99-987a-29cbe7396540` și Web `d35cedd9-ee89-426a-a6e8-4f6716ef86be` au rulat acest SHA la validarea sintezei în Development/Test. Readiness direct și prin proxy a returnat HTTP 200, catalogul anonim HTTP 401, iar fila autentificată a afișat PWA `fa843d15-604d-48d6-b478-19db7f810d88`. AI a rămas ON pentru conturile active. Schema, registrul și plafoanele comune de 5 USD/zi și 20 USD/lună au fost reutilizate.

Contul obișnuit Product Owner a cerut recomandări pentru taskurile din octombrie 2026. GPT-6.2 Sol High a selectat analiza rezultatelor taskurilor rezolvate. În browser, răspunsul a început cu acea recomandare, a inclus indicatorul exact autorizat și a afișat perioada și dovezile raportului. Reproducerea locală a prezentatorului `94ab5f4` pe aceeași selecție a început cu mesajul generic despre absența urgenței. Prima expediere pe baseline a fost respinsă de verificarea automată înainte de trimitere. Registrul confirmă zero expediere și zero cost pentru acea tentativă.

| Tură | Rezultat verificat în aplicație | Latență backend | Cost în registru |
| --- | --- | ---: | ---: |
| Recomandare pentru octombrie | Sinteză acceptată și recomandare bazată pe rezolvări | 9,468 s | 0,009189 USD |
| Justificarea recomandării | Același indicator și aceeași perioadă, cu text nou | 0,511 s | 0 USD |
| Schimbarea perioadei în noiembrie | Perioada nouă și obiectivul de recomandare păstrate | 0,543 s | 0 USD |

Numărarea și generarea pentru rutare, respectiv pentru sinteză, au returnat HTTP 200. Rutarea a folosit 564 tokeni de intrare și 94 de ieșire. Sinteza a folosit 383 tokeni de intrare și 162 de ieșire, dintre care 106 de reasoning. H2 a acceptat sinteza. Referința cererii de sinteză este `req_bd9f06ddd4d14d9283924a834a680c82`. Cele două continuări nu au avut etape OpenAI. Citirea de la 11:06:44 UTC arată zero rezervări nereconciliate, 0,105656 USD decontați în ziua UTC și 1,21006210 USD în luna UTC.

Review-ul independent a dat GO pentru controlul revizuit și cohorta matură probată. Au trecut 203 teste API focalizate, inclusiv 23 reverificate după ultimul control al tranzacțiilor, și 23 de teste Web. Două teste Web au fost omise de suita existentă. Buildurile API și Web au trecut. Acceptarea manuală este disponibilă în aplicație. [Deschide Development/Test](https://barrelsweb-production.up.railway.app/)

Revenirea revine la `94ab5f4`, mai întâi cu Web `1e40ba80-7e6b-42a8-b14b-d3f8bdc103bc`, apoi cu API `3bc46ad4-d681-4848-ab19-0dc530b4efa5`. Același registru păstrează consumul și rezervările.


#### Corecția limitei de tentative · 12 decembrie 2026

La 13:11, ora României, utilizarea normală a contului Product Owner a fost blocată înainte de rezervare de contorul vechi de 20 de tentative pe utilizator și zi UTC. Cinci dintre cele 20 de ture aveau cost zero. Registrul confirmă 0,105656 USD decontați în ziua UTC, 1,21006210 USD în luna UTC și zero rezervări deschise. Rezervarea operațională de 0,1162 USD încăpea în ambele plafoane comune.

Commitul `ee4f75b850b8c0df4c96537578f05cf700e8ecb7` păstrează contorul în laboratorul local și aplică plafoanele comune la utilizarea normală găzduită. A avansat fast-forward `codex/task-ux-chat`. API-ul DevTest `d2078927-d762-49fa-94c5-411d44dbd131` rulează noul commit. Web rămâne pe artefactul `d35cedd9-ee89-426a-a6e8-4f6716ef86be`. Readiness direct și prin proxy a returnat HTTP 200, iar catalogul anonim HTTP 401.

La 13:23, aceeași identitate a primit a 21-a consultare normală, cu răspuns în aplicație, zero etape OpenAI și 0 USD. Citirea ulterioară a confirmat AI ON pentru toate conturile active, zero rezervări nereconciliate și aceleași valori de consum. Cele patru teste focalizate, verificarea TypeScript și buildul API au trecut. Fallbackul API este `d7cfc328`, deployment `0c9fe887-965b-4a99-987a-29cbe7396540`, cu același registru. [Admiterea rezervării](../apps/api/src/ai-help/help-budget.ts)
