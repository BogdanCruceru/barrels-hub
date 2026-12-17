# Report & Track Commercial · C+ · calificare locală

17 decembrie 2026 · exclusiv local · **acceptat vizual de Product Owner** pentru acces local, autentificare Executive Manager, Dark, Light, comutare, Logo 02 Reper și numele Report & Track. [Finalizarea PWA](COMMERCIAL-PWA-IDENTITY.md) consemnează verificarea accesului, probele suplimentare și limitele. Mai jos se păstrează calificarea inițială. Acceptarea fizică și orice promovare sunt etape separate. Nu există aprobare de publicare. Downtime produs de această etapă pe cele trei instanțe găzduite — zero.

## Acces și repornire

[Deschide aplicația locală](http://127.0.0.1:43172/) pe calculatorul de lucru. [Galeria comparativă](../data/evidence/comparison.html) se deschide ca fișier local, independent de server. Funcționează cu structura curentă a celor două worktree-uri. Capturile sunt în `data/evidence`, ignorate de Git și excluse din aplicație. Folosește o fereastră privată pentru fiecare rol. Prima accesare pornește în Dark. Butonul cu luna sau soarele schimbă paleta. Reîncarcă pagina pentru a verifica preferința.

În PowerShell, din worktree-ul de implementare, copiază PIN-ul sintetic al rolului ales direct în clipboard. Scrie numele utilizatorului în formular, lipește PIN-ul și golește clipboardul după autentificare. Comanda nu afișează PIN-ul. Aceste identități sunt exclusiv pentru laborator.

```powershell
Set-Location -LiteralPath 'C:\Users\barte\.codex\worktrees\commercial-cplus-implementation\barrels-hub'
node apps/web/test/cplus-fixtures.mjs --copy-pin executive.manager
```

Pentru Staff, folosește `staff.pub` și rulează separat `node apps/web/test/cplus-fixtures.mjs --copy-pin staff.pub`. Contul sintetic Executive se numește Ana Matei, iar Staff, Radu Marin. Oferă accesul numai pe loopback. Nu introduce date reale. Nicio comandă nu necesită chei de furnizor.

### Pornire cu buildul pregătit

Dacă pagina răspunde, serverul rulează deja. Într-un terminal din aceeași rădăcină, când portul este liber, rulează comanda de mai jos. Pornirea durează de regulă câteva secunde. Așteaptă mesajul `Synthetic local preview`.

```powershell
node apps/web/test/cplus-review.mjs 43172 --seed
```

### Repornire cu date sintetice noi

Închide filele sesiunii locale înainte de repornire. Fiecare lansare creează un director nou `data/review-*` și o cheie efemeră. Schimbările din sesiunea veche nu se transferă. Nicio bază anterioară nu se șterge. Oprirea de mai jos semnalizează doar procesul de review din acest worktree. Dacă portul rămâne ocupat, comanda se oprește fără să intervină asupra altui proces.

```powershell
node apps/web/test/cplus-review.mjs 43172 --stop
Start-Sleep -Seconds 3
if (Get-NetTCPConnection -LocalPort 43172 -State Listen -ErrorAction SilentlyContinue) { throw 'Port ocupat' }
node apps/web/test/cplus-review.mjs 43172 --seed
```

### Reconstrucție opțională

Pentru o reconstrucție oprește întâi sesiunea, folosește dependențele deja instalate local și un terminal PowerShell dedicat. Nu sunt necesare instalări globale. Comenzile pornesc din rădăcina de mai sus. La prima eroare oprește reconstrucția. Vite generează alt identificator PWA la fiecare build.

```powershell
$ErrorActionPreference = 'Stop'
$env:TEMP = "$PWD\data\tmp"
$env:TMP = $env:TEMP
node node_modules/typescript/bin/tsc -p packages/contracts/tsconfig.json
if ($LASTEXITCODE) { throw 'Contracts' }
Push-Location apps/api
try {
  node node_modules/@nestjs/cli/bin/nest.js build
  if ($LASTEXITCODE) { throw 'API' }
} finally { Pop-Location }
Push-Location apps/web
try {
  $env:VITE_BRAND_PROFILE = 'report-track'
  $env:VITE_API_URL = '/api/v1'
  node node_modules/typescript/bin/tsc -b
  if ($LASTEXITCODE) { throw 'TypeScript' }
  node node_modules/vite/bin/vite.js build
  if ($LASTEXITCODE) { throw 'Web' }
} finally { Pop-Location }
node apps/web/test/cplus-review.mjs 43172 --seed
```

## Origine, decizie și limite

| Reper | Commit Git integral |
| --- | --- |
| Design aprobat · 02 Reper | `503f2e9e7b0184157ffff74f7a877d5436b22997` |
| Arhitectură, funcții și plan · work/commercial-brand-design-lab | `51b94e2a5489afe792b0bd05c2c90983700b7fb1` |
| Commercial Web · metadate consultate în citire | `09784bc4a9beb73e12a7e8ac5c094b9e483bb748` |
| Commercial API · sursă inițială a worktree-ului | `15b7d8248f90f263287b12a4d5f9136f2ada17d6` |
| Ultimul commit Web calificat · work/commercial-cplus-implementation | `aa1c5ef7d0e662ca2d738a403862a2397b5bc3e5` |

Metadatele Commercial indicau succes pentru Web `60b3b484-ef9c-40fc-9285-0d238cd76510` și API `f0b1779e-9e71-485b-85c1-705f0ee81059`. API este descendent direct al Web. Cele șase diferențe aparțin remedierii AI din API. Web și contractele sunt identice la cele două surse. Nu s-au efectuat scrieri găzduite. Referințele celorlalte două instanțe sunt cele consemnate în registrul proiectului și verificate local în Git. Nu s-au accesat aplicațiile clienților. Înainte de orice lansare autorizată, reconfirmă atunci referințele, declanșatoarele automate și compatibilitatea.

Singurul profil care activează C+ este `report-track`. Lipsa selectorului păstrează `barrel-hub`. Valorile invalide rămân refuzate. Vite alege intrarea inertă pentru buildul Barrels Hub. Fișiere statice pot exista în public, dar antetul, CSS-ul compilat și lista precache Barrels Hub nu activează C+. Nicio înlocuire globală de imagini, scheme Ant Design, CSS, navigare sau rutare. Fără copierea aplicației laboratorului, bibliotecă nouă, fork permanent, acces la alt proiect, actualizare de skill sau schimbare de configurație globală.

O singură sesiune, un singur asistent și rutele existente. Componentele Commercial controlează prezentarea. Acasă citește Workload pentru Executive și managerii de locație/divizie. Rândurile, motivele și contoarele sunt limitate la setul autorizat. „Urmează” include termenele valide de azi de acum încolo, inclusiv blocaje. Categoriile se pot suprapune. Prioritatea folosește blocaj, întârziere și verificare, apoi primul rând. Pentru angajați se folosesc taskurile active proprii, întârzierea, termenul și ID-ul. Deschiderea reverifică lista. `verification` rămâne distinct de `review`. Indicatorul Inbox reflectă semnale, iar accesul la conversații și detalii folosește controalele existente. Preluarea și începerea rămân operații distincte. Nu se extind Management Scopes, rolurile sau accesul la locații.

## Comparația vizuală și funcțională

[Galeria](../data/evidence/comparison.html) conține cele 24 de perechi de referință — Executive, Staff și Login, Dark/Light, la 320, 390, 768 și 1440 px. Selectarea unei imagini o deschide la rezoluția originală. Designul aprobat include bara laboratorului. Aplicația reală folosește antetul operațional, marca Reper, valul decorativ, agenda, cele patru acțiuni și bara de navigare adaptivă. Antetul afișează numărul locațiilor accesibile. Se văd ore, stări, persoane și decizii din API. Numărul rândurilor și înălțimea panourilor pot varia. Prioritatea nu prezice livrarea. Inbox păstrează acțiunile și contoarele reale. În lipsa furnizorului AI apar ghidurile.

- [Executive Dark desktop](../data/evidence/commercial/dark-home-1440.png) · [Executive Light mobil](../data/evidence/commercial/light-home-390.png) · [Staff la 320 px](../data/evidence/commercial/light-staff-320.png) · [Login](../data/evidence/commercial/dark-login-390.png).
- [Inbox](../data/evidence/commercial/dark-inbox-390.png) · [Workload](../data/evidence/commercial/dark-work-390.png) · [Informări](../data/evidence/commercial/light-thread-390.png) · [Administrare](../data/evidence/commercial/dark-admin-320.png) · [Rapoarte](../data/evidence/commercial/dark-reports-390.png).
- Matricea finală include 18 ecrane × 2 teme × 4 dimensiuni, adică 144 de capturi Chrome din aplicația construită, conectată la API-ul local. Dimensiunile sunt 320×640, 390×844, 768×1024, 1440×900. Zero depășiri orizontale, zero erori JavaScript observate și patru acțiuni disponibile deasupra navigării pe Acasă. Am corectat cardul de verificare, contrastul blocajelor, grila de clarificare la 320 px și câmpurile de filtrare din administrare.
- [Măsurători](../data/evidence/commercial/checks.json) pentru 6.770 de mostre de text cu fundal uniform și culori RGB opace. Nicio abatere detectată la 4,5∶1 pentru text normal și 3∶1 pentru text mare. Controlul geometric a folosit 44 px pentru țintele active măsurate, inclusiv eticheta sau containerul de control. Algoritmul exclude gradienți, transparențe și elemente ascunse. Nu reprezintă certificare WCAG. S-au verificat diacritice, Escape, Tab, revenirea focusului, tema menținută la reîncărcare, blocarea navigării la schiță și refuzul stocării pentru preferință.
- [Cinci roluri](../data/evidence/roles.json) în sesiuni separate pe loopback. O solicitare de agendă la intrare, Workload pentru trei roluri și lista de taskuri pentru Staff și tehnic. De la clicul de autentificare până la filtre active, 292–450 ms într-o probă per rol. Se reutilizează revalidarea la 15 s cât pagina este vizibilă. Nu extrapola măsurătorile locale la producție.

### Protecția separată a instanțelor Barrels Hub

| Sursă de referință | Build candidat local | Rezultat |
| --- | --- | --- |
| Development/Test `c9927d79e4215616d2983e845c68196ecde9c445` | `barrel-hub` explicit | [68/68 identice](../data/evidence/controlled/dev-final/results.json) |
| Client Production `b7c985693b5d104fe18ed4701637bf0cb5d6e559` | `barrel-hub` explicit | [68/68 identice](../data/evidence/controlled/client-final/results.json) |
| Sursa comună `15b7d824` | Profil implicit | [68/68 identice](../data/evidence/controlled/base-final/results.json) |

Pentru fiecare referință, arhiva inițială și aceeași arhivă cu schimbările Web au fost construite local. În versiunile istorice a fost adaptată doar declarația profilului Commercial la forma disponibilă a tipului. S-au păstrat diferențele anterioare de antet, bordură Informări de 6/4 px, index și fixture. Comparație la ceas fix, cu răspunsuri HTTP sintetice, pentru Executive și Staff. S-au verificat capturi întregi, linkuri, butoane, etichete, stări disabled, titlu, logo, manifest și lista de cereri cu parametrii lor. Primele probe au arătat variații de rasterizare Chrome. Reluarea cu un singur fir de rasterizare, fără rasterizare parțială și două cadre identice consecutive a permis egalitate SHA-256 pe PNG întreg. Nicio mască sau toleranță de pixeli. Aceasta este probă locală pentru scenariile măsurate. Nu constituie test end-to-end pe instanțele clienților.

[Inventarul SHA-256](../data/evidence/sha256.json) include 595 de intrări pentru capturi, referințe, măsurători și galerie. SHA-256 al inventarului este `e9b399c9544d48518ffb47b4d2ef9e67e57f5c6e5d6ac6c296e5b001aeb68960`. Capturile automate auxiliare mai vechi nu intră în verdict.

## Teste, securitate și REG-01–03

**Web.** Typecheck TypeScript și build Vite/PWA reușite. Buildul final are 23 de intrări precache. Rularea completă inițială a înregistrat 1.432 teste trecute, trei eșecuri și 11 omise din 1.446. După reluările țintite există 1.435 verificări Web distincte trecute. Nu se însumează probele repetate. Două teste browser au depășit inițial limita de 5 s la optimizarea Vite. Rularea separată a întregului fișier a trecut 29/29. Așteptarea din JustificationInbox a eșuat identic și pe sursa neatinsă. Am verificat explicit al treilea argument existent, chitanța PWA a operației de citire. Ultima selecție de 120 teste a trecut integral. [Suita inițială](../data/web-full.log), [reproducerea pe referință](../data/receipt-original.log), [reluare browser](../data/workflow-recheck.log), [lot final](../data/final-web.log).

**Limite Web.** Nouă teste din `ios-input-zoom.browser.spec.ts` nu au putut porni, deoarece executabilul Playwright WebKit 2336 lipsește. Două teste comparative AI dependente de artefacte istorice Windows/Linux au rămas omise. Nu s-au instalat dependențe. În [Chrome cu emulare mobilă](../data/evidence/mobile.json), cele șase câmpuri măsurate aveau 16 px la fiecare lățime, iar popup-ul termenului a încăput și s-a închis cu Escape. [Proba cu insets emulate](../data/livecheck.log) a măsurat 29 px sus, 38 px jos și 22 px până la ultimul control pentru insets de 24/34 px. Regula iPhone existentă a rămas intactă.

**Integrare.** Serverul local servește Web de producție și modulele Nest compilate din sursa neschimbată, pe același origin. Preview-ul folosește PGlite nou, izolat. Testele PostgreSQL 17.11 au rulat separat în containere temporare din imagini deja locale, cu loopback și chei efemere. Rezultatul agregat este 315 probe PostgreSQL trecute, o expirare cu consecință asupra cleanup-ului suitei și 21 scenarii opționale de buget omise. Din primul lot cu 41 trecute, 8 probe de sesiune necesitau inițializarea schemei de test. Au trecut pe o bază nouă cu politica de test adecvată. Au mai trecut 10 probe Saved Conversations, 8 de PDF și 248 de verificări suplimentare, inclusiv 135 de decizii pentru aprobări asociate, 46 de Management Scopes, 14 de raportare și 5 de contoare Inbox. Containerele proprii au fost oprite. [Sesiuni](../data/pg-sessions.log), [salvări](../data/pg-saved.log), [documente](../data/pg-pdf.log), [lot suplimentar](../data/pg-extra.log).

- **REG-01** — cereri și mesaje simple prin API, documente și media mixte în teste cu PostgreSQL, qpdf real și stocare simulată. PDF-ul păstrat a fost comparat octet cu octet cu fixture-ul. S-au verificat permisiunile și durata de 60 s declarată pentru descărcare. Nu s-a testat expirarea efectivă a unui URL la un serviciu extern. Fără trimitere către furnizori AI sau Push.
- **REG-02** — [proba prin browser](../data/evidence/integration.json) include renunțarea la navigare, păstrarea schiței, abandonul confirmat, două sugestii cu schimbarea temei, resetarea câmpurilor, ID-uri distincte și recitire după autentificare nouă. [Fixture-ul de acces](../data/handoff.log) include două Informări cu drafturi distincte, două răspunsuri consecutive și reluări fără dublare. Selecția fișierelor, anularea și drafturile sunt acoperite și de teste montate. O secvență fizică completă cu și fără fișier în aceeași sesiune rămâne de acceptat.
- **REG-03** — alocări directe cu aceeași cheie retrimisă, preluare urmată de pornire, blocare și rezolvare, refuz 403 pentru Staff la administrare și export, citire de destinatar și recitire după autentificare nouă. Exportul XLSX real a avut două foi, 26 de coloane, filtrul BLOCKED și un singur rând corespunzător. Confirmarea rezolvării a persistat decizia CLOSED. A doua confirmare a primit 409. Testele de administrare și AI au verificat scope, acces, salvare și refuz în condițiile respective. Acoperirea este limitată la fluxurile enumerate.
- **Concurență** — testul istoric `work-requests.task-management.postgres.spec.ts` pentru ACKNOWLEDGE a expirat. Acesta suspendă `updateTask` după achiziția blocării de rând, apoi așteaptă închiderea aceluiași rând înainte de eliberare. Sursa API și testul au rămas neschimbate. [Proba independentă](../data/pg-race.log) a pus ambele cereri HTTP în așteptare la nivel PostgreSQL, cu închiderea administrativă prima. La deblocare, preluarea întârziată a primit 409. O sesiune nouă a recitit ADMIN_CLOSED. Proba confirmă rezultatul funcțional. Testul istoric necesită întreținere separată.
- **AI și securitate** — întrebarea sugerată a completat editorul fără cerere de generare, inclusiv cu disponibilitatea simulată prin catalog. O schiță existentă a fost păstrată. Preview-ul arată ghidurile, cu AI plătit dezactivat. Nicio cheie de furnizor, niciun cont real, nicio modificare de drepturi sau de API în produs. Rolurile și Membership rămân distincte de Management Scopes. Nicio schimbare de bază găzduită, migrare, contract, dependență sau infrastructură.
- **PWA** — [două builduri reale](../data/evidence/pwa.json) pe origin local efemer. Temă înainte de React, instalare, worker nou în așteptare pe schiță, activare coordonată după golire, Login offline și revenire B → A. S-a respectat intervalul de protecție al operațiilor. `id`, `start_url` și `scope` rămân `/`. Share Target rămâne POST multipart la `/share-target`. Testul în browser a importat o imagine sintetică prin worker și a anulat fără upload. [Dark](../data/evidence/share-dark.png) · [Light](../data/evidence/share-light.png). Pictograme Reper 192/512, normale și maskable opace, silueta în raza centrală de 40%. Workerul, coordonarea actualizării, Push, recuperarea, identificatorii de autentificare și protecțiile de scriere nu au fost rescrise.

### Acceptare fizică ulterioară

Numai în mediu autorizat separat pentru dispozitive. Adresa 127.0.0.1 este a calculatorului pe care rulează testul.

- [ ] iPhone Safari și standalone, Android Chrome și standalone. Verifică instalarea, numele, iconul maskable, deschiderea la rece, ambele teme, preferința, orientarea, safe areas, zoom la focus, tastatura și selectorul de termen.
- [ ] Executive, manager și Staff. Confirmă Home, contoarele, prioritatea, filtrarea și revenirea din detalii. Verifică VoiceOver/TalkBack, dimensiunea textului, Tab, Escape și focusul.
- [ ] Două cereri și două Informări consecutive, cu și fără foto/PDF în ordine inversată. Controlează destinatarul, citirea, mesajele, anularea, dublul clic, retry, descărcarea, expirarea și retragerea accesului. Verifică separat preluare, pornire, blocaj, reluare, verificare și aprobare.
- [ ] Push cu aplicația închisă și deschisă, sesiune expirată, utilizator schimbat, linkuri de revenire și draft protejat. Share Target din meniul Android. Pe iPhone verifică selectarea manuală a fișierelor. Meniul de distribuire către PWA nu este validat pe iOS.
- [ ] Actualizare cu două file, schiță și upload în curs, apoi revenire după salvare. Controlează rolurile de administrare, filtrele și Excel. AI cu furnizor real, costuri și notificări efective rămân în afara acestei autorizări.

## Reproducere, revenire și timp

Testele suplimentare sunt în `apps/web/test`, în afara `src` și `public`. Se folosesc Node, Chrome și Playwright existente. `cplus-browser.mjs` necesită instanța locală proaspăt inițializată. `cplus-integration.mjs` creează două cereri sintetice. `cplus-mobile.mjs` verifică importul și termenul. `cplus-pwa.mjs` folosește buildul A păstrat în `data/build-A` și buildul activ. `profile-reference.ps1` arhivează SHA-urile și aplică delta locală. `profile-parity.mjs` compară cele două serii. Nu suprascrie probele de acceptare când refaci testele. Folosește etichete și directoare noi. Rapoartele, capturile, scripturile temporare de diagnostic și bazele sintetice locale sunt independente de bundle.

**Revenire locală.** Oprește preview-ul folosind comanda de mai sus. Reperul anterior este `15b7d8248f90f263287b12a4d5f9136f2ada17d6`. Pentru a reveni cu istoric păstrat, verifică mai întâi că ramura de implementare este curată și HEAD este exact commitul din raportul de predare. Inspectează lista și aplică inversul pe o ramură locală temporară. Oprește la conflict sau la diferențe neprevăzute.

```powershell
$base = '15b7d8248f90f263287b12a4d5f9136f2ada17d6'
if ((git branch --show-current) -ne 'work/commercial-cplus-implementation' -or (git status --porcelain)) { throw 'Verifică sursa' }
git log --oneline "$base..HEAD"
$commits = @(git rev-list HEAD "^$base")
git switch -c codex/commercial-cplus-local-revert
if ($LASTEXITCODE) { throw 'Ramură indisponibilă' }
git revert --no-commit @commits
if ($LASTEXITCODE) { throw 'Oprește și inspectează' }
git diff --cached --exit-code $base
if ($LASTEXITCODE) { throw 'Diferențe față de bază' }
git commit -m 'Revert local Commercial C+ candidate'
```

Aceasta restabilește sursele. Buildurile ignorate rămân pe disc. Pentru a reda vechea prezentare, reconstruiește Web din sursa revenită. Launcherul de test C+ aparține ramurii C+ și se elimină odată cu revertul. Nu există rollback de baze sau de instanțe găzduite. Pentru revizuire, simpla oprire a preview-ului este suficientă.

### Durată măsurată în București

Start la 14:00:31. Estimarea inițială 4 h 25 min – 7 h 40 min, final estimat 18:25–21:40, plafon de monitorizare 460 min fără extensie. Tabelul măsoară intervalele între checkpointuri, nu efort exclusiv. Pregătirea temelor s-a suprapus capturilor de bază. Testele independente au putut rula în fundal în același worktree, cu un singur executor. Reutilizarea componentelor, a contractelor, a asseturilor aprobate și a instrumentelor deja instalate a redus timpul.

| Etapă | Estimat, minute | Interval măsurat | Checkpoint |
| --- | ---: | ---: | --- |
| 0 · Referințe | 20–35 | 9 min 32 s | 992b11a5 |
| 1 · Profil și Reper | 25–40 | 13 s după etapa 0, pregătire suprapusă | b18bd048 |
| 2 · Cadru | 25–45 | 2 min 33 s | 5f0488ad |
| 3 · Home și Workload | 30–50 | 8 min 50 s | c6b354f3 |
| 4 · Fluxuri | 45–75 | 3 min 45 s | fa585578 |
| 5 · Documente | 25–45 | 2 min 42 s | b6f7542a |
| 6 · AI | 20–35 | 2 min 28 s | fed05c04 |
| 7 · Administrare | 20–35 | 1 min 35 s | 9072e7a3 |
| 8 · Login și PWA | 25–45 | 1 min 56 s | 3be1b7cd |
| 9 · Calificare | 30–55 | 24 min 43 s până la ultimul commit Web, apoi verificarea independentă și documentarea | aa1c5ef7 |

Ultimul commit de documentare închide etapa 9. La 15:06:20 trecuseră 32 min 15 s din etapa finală, respectiv 1 h 05 min 49 s în total. Durata până la predare include și controlul documentelor și al stării Git. Calificarea a inclus stabilizarea randării, verificarea a două versiuni PWA, reluarea testelor de browser și izolarea problemei de sincronizare PostgreSQL.

## Inventarul integral al modificărilor

49 de fișiere Web și patru documente. Față de inventarul de implementare, singura ajustare suplimentară la teste montate este `JustificationInbox.mounted.spec.tsx` pentru verificarea chitanței deja obligatorii. Scripturile independente din `apps/web/test` asigură acces sintetic fără credențiale afișate, capturi și măsurători, probe pe bundle-uri de producție și comparații cu arhive Git. `cplus-review.mjs` lansează exclusiv mediul de test. Documentele actualizează profilul, limita de deployment și dovada locală.

- [`apps/web/public/branding/report-track/cplus/boot.css`](../apps/web/public/branding/report-track/cplus/boot.css)
- [`apps/web/public/branding/report-track/cplus/reper-192.png`](../apps/web/public/branding/report-track/cplus/reper-192.png)
- [`apps/web/public/branding/report-track/cplus/reper-512.png`](../apps/web/public/branding/report-track/cplus/reper-512.png)
- [`apps/web/public/branding/report-track/cplus/reper-dark.svg`](../apps/web/public/branding/report-track/cplus/reper-dark.svg)
- [`apps/web/public/branding/report-track/cplus/reper-light.svg`](../apps/web/public/branding/report-track/cplus/reper-light.svg)
- [`apps/web/public/branding/report-track/cplus/reper-maskable-192.png`](../apps/web/public/branding/report-track/cplus/reper-maskable-192.png)
- [`apps/web/public/branding/report-track/cplus/reper-maskable-512.png`](../apps/web/public/branding/report-track/cplus/reper-maskable-512.png)
- [`apps/web/public/branding/report-track/cplus/theme-init.js`](../apps/web/public/branding/report-track/cplus/theme-init.js)
- [`apps/web/src/AiHelpAssistant.tsx`](../apps/web/src/AiHelpAssistant.tsx)
- [`apps/web/src/AppShell.tsx`](../apps/web/src/AppShell.tsx)
- [`apps/web/src/BrandIdentity.tsx`](../apps/web/src/BrandIdentity.tsx)
- [`apps/web/src/HomePage.tsx`](../apps/web/src/HomePage.tsx)
- [`apps/web/src/JustificationInbox.mounted.spec.tsx`](../apps/web/src/JustificationInbox.mounted.spec.tsx)
- [`apps/web/src/LoginPage.tsx`](../apps/web/src/LoginPage.tsx)
- [`apps/web/src/RequestsPage.tsx`](../apps/web/src/RequestsPage.tsx)
- [`apps/web/src/TasksPage.tsx`](../apps/web/src/TasksPage.tsx)
- [`apps/web/src/attention-overview.tsx`](../apps/web/src/attention-overview.tsx)
- [`apps/web/src/branding.spec.tsx`](../apps/web/src/branding.spec.tsx)
- [`apps/web/src/branding.ts`](../apps/web/src/branding.ts)
- [`apps/web/src/commercial/CommandHome.tsx`](../apps/web/src/commercial/CommandHome.tsx)
- [`apps/web/src/commercial/CommercialShell.tsx`](../apps/web/src/commercial/CommercialShell.tsx)
- [`apps/web/src/commercial/Identity.tsx`](../apps/web/src/commercial/Identity.tsx)
- [`apps/web/src/commercial/ThemeProvider.tsx`](../apps/web/src/commercial/ThemeProvider.tsx)
- [`apps/web/src/commercial/ThemeSwitch.tsx`](../apps/web/src/commercial/ThemeSwitch.tsx)
- [`apps/web/src/commercial/access.css`](../apps/web/src/commercial/access.css)
- [`apps/web/src/commercial/admin.css`](../apps/web/src/commercial/admin.css)
- [`apps/web/src/commercial/agenda.spec.ts`](../apps/web/src/commercial/agenda.spec.ts)
- [`apps/web/src/commercial/agenda.ts`](../apps/web/src/commercial/agenda.ts)
- [`apps/web/src/commercial/assistant.css`](../apps/web/src/commercial/assistant.css)
- [`apps/web/src/commercial/communications.css`](../apps/web/src/commercial/communications.css)
- [`apps/web/src/commercial/entry.tsx`](../apps/web/src/commercial/entry.tsx)
- [`apps/web/src/commercial/home.css`](../apps/web/src/commercial/home.css)
- [`apps/web/src/commercial/operations.css`](../apps/web/src/commercial/operations.css)
- [`apps/web/src/commercial/shell.css`](../apps/web/src/commercial/shell.css)
- [`apps/web/src/commercial/theme.spec.ts`](../apps/web/src/commercial/theme.spec.ts)
- [`apps/web/src/commercial/theme.ts`](../apps/web/src/commercial/theme.ts)
- [`apps/web/src/commercial/tokens.css`](../apps/web/src/commercial/tokens.css)
- [`apps/web/src/legacy-presentation.ts`](../apps/web/src/legacy-presentation.ts)
- [`apps/web/src/main.tsx`](../apps/web/src/main.tsx)
- [`apps/web/src/share-target/ShareTargetPage.tsx`](../apps/web/src/share-target/ShareTargetPage.tsx)
- [`apps/web/test/cplus-browser.mjs`](../apps/web/test/cplus-browser.mjs)
- [`apps/web/test/cplus-fixtures.mjs`](../apps/web/test/cplus-fixtures.mjs)
- [`apps/web/test/cplus-integration.mjs`](../apps/web/test/cplus-integration.mjs)
- [`apps/web/test/cplus-mobile.mjs`](../apps/web/test/cplus-mobile.mjs)
- [`apps/web/test/cplus-pwa.mjs`](../apps/web/test/cplus-pwa.mjs)
- [`apps/web/test/cplus-review.mjs`](../apps/web/test/cplus-review.mjs)
- [`apps/web/test/profile-parity.mjs`](../apps/web/test/profile-parity.mjs)
- [`apps/web/test/profile-reference.ps1`](../apps/web/test/profile-reference.ps1)
- [`apps/web/vite.config.ts`](../apps/web/vite.config.ts)
- [`docs/AI-PROJECT-CONTEXT.md`](../docs/AI-PROJECT-CONTEXT.md)
- [`docs/BRANDING.md`](../docs/BRANDING.md)
- [`docs/COMMERCIAL-CPLUS-QUALIFICATION.md`](../docs/COMMERCIAL-CPLUS-QUALIFICATION.md)
- [`docs/INSTANCE-AND-BRANDING-ARCHITECTURE.md`](../docs/INSTANCE-AND-BRANDING-ARCHITECTURE.md)
