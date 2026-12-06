# UX v24 — release Web Development/Test · 6 decembrie 2026

## Acceptare finală UX v24

**NAV-01–NAV-08 · 44/44 PASS fizic** confirmat de Product Owner, cu Android 22/22 și iPhone 22/22. Web final `bb54fa3e027689334461573e301315cb9e7aa626`, deployment `639b27a3-68e7-4703-aab0-eab52b998ca0`. API `66f6f45fb6240288b1c43e4f8a1d76a9a0a8d023`, deployment `7aef6566-0375-4653-9d29-4bf2aba20307`. LEGACY v23, ledger 1–23. Dovezile istorice de mai jos păstrează revizia pe care au fost obținute.

## Revizie și instalare

Product Owner a confirmat acceptarea manuală locală 9/9. NAV‑01–NAV‑06 și proba PWA locală cu două builduri au trecut. GitHub a primit candidatul exact `52dab7272bd0492a6bcd059e9f52bf032768604d` pe `codex/global-navigation-v24`. GitHub Actions nu a rulat pe această revizie. Ramura nu are workflow de push sau checks obligatorii, iar workflow-ul existent de compatibilitate este restrâns la referințe fixe și catalog. Pentru traseul nativ autorizat au fost reutilizate probele pentru SHA-ul aprobat și verificat buildul Railway pentru aceeași revizie.

| Reper | Valoare |
| --- | --- |
| Instanță | Development/Test · Railway `talented-wisdom`, environment furnizor `production` |
| IDs proiect, environment și Web | `a7e9f609-19e0-43c6-bb00-0f2b0f3e6941` · `d1e67287-4880-47c7-aae5-f98f48141298` · `424378c4-f2a9-48b1-a95c-620871339aa8` |
| Web anterior | `b2c6db1010b51fa8b1475f59a22beaae7b8c0be9` · deployment `afa15db3-3564-4545-91c5-ef7ee1e33847` |
| Web instalat | `52dab7272bd0492a6bcd059e9f52bf032768604d` · deployment `81a503b9-9065-4ab7-8067-624b8f381101` · SUCCESS |
| Digest Web activ | `sha256:ca445d3e60dbdc003fc559fd058701cfb08f367054d3894dc24cdc2ea640d095` |
| API neschimbat | `66f6f45fb6240288b1c43e4f8a1d76a9a0a8d023` · deployment `7aef6566-0375-4653-9d29-4bf2aba20307` · SUCCESS |
| Bază de date | LEGACY v23, ledger 1–23 verificat prin SELECT în Supabase Development/Test |
| Clasificare | WEB_ONLY, fără migrare |
| Execuție | Push la 14:30:50 EET. Deployment creat la 14:32:19.838 EET și SUCCESS la 14:33:08.292 EET. |
| Disponibilitate observată | 67 de eșantioane fără eșec la HTML, readiness direct și readiness prin Web, între 14:29:51 și 14:33:21 EET. Downtime observat 0 min. |

Railway a folosit `serviceInstanceDeployV2` cu SHA explicit și numai serviciul Web confirmat. Amprentele înainte și după coincid pentru configurația Web și API, manifestul de configurare Web și variabilele Web. Edge Rules, proxy-ul, profilul Barrels Hub, watch paths și autodeploy-ul Web au fost verificate. Executorul nu a aplicat staged changes. Deploymenturile și configurațiile API/Web din Commercial și Client Production au fost comparate înainte și după release și coincid. Update Manager și Recovery rămân la starea din preflight.

## Verificare găzduită

HTML, JS, CSS, service worker, manifest și readiness direct/proxiat au returnat HTTP 200 la release. HTML, bundle și worker au aceeași identitate de build. Workerul include asset-urile JavaScript și CSS servite. Logurile build/deploy și consola taburilor verificate au avut zero erori relevante în intervalul inspectat.

| Probă | Rezultat |
| --- | --- |
| NAV‑01 | PASS. Sugestii și informări, lista Informări, Inbox și Task Detail au trecut la release. Revenirea la Inbox a păstrat `read=ALL`. În verificarea funcțională găzduită, Înapoi din conversația `QA-UX24 Tehnic - Informări` a revenit la lista `/communications`, cu firul vizibil în listă. |
| NAV‑02 | PASS la release pentru cele șase iconițe Manager, secțiunea activă, Workload, valorile afișate în Inbox și bara mobilă emulată fără overflow. |
| NAV‑03 | PASS. Logo-ul din conversația `QA-UX24 Tehnic - Informări` a deschis Acasă cu sesiunea Manager păstrată. |
| NAV‑04 Inbox | PASS pe taskul sintetic din Inbox. Intervenție suplimentară a pornit restrânsă, a afișat instrucțiunea, divizia, executantul, termenul și acțiunea de trimitere când a fost extinsă. La restrângere, câmpurile au dispărut. |
| NAV‑04 Task Detail | PASS pe taskul sintetic din Detalii task. Aceleași câmpuri, aceeași stare inițială și aceeași revenire la starea restrânsă. Acțiunea de creare a fost inactivă cu formularul gol pe ambele suprafețe. |
| NAV‑05 | PASS. Staff a citit numai `QA-UX24 Tehnic - Informări`. Badge-ul firului a dispărut, iar Inbox, bara de navigare și Acasă au trecut de la 3 la 2 conversații necitite. Cursorul canonic al firului tehnic a trecut de la 0 la 1. Firele Android și iPhone au fiecare un mesaj, cu cursorul Staff la 0. |
| NAV‑06 Inbox | PASS pe taskul sintetic din Inbox. Managerul a confirmat la 15:37:40 EET. Contorul de rezolvat a trecut de la 6 la 5, iar Inbox a marcat notificarea de rezolvare drept citită și problema închisă. |
| NAV‑06 Task Detail | PASS pe taskul sintetic din Detalii task. Managerul a confirmat la 15:39:58 EET. Task Detail a păstrat nota Staff și a afișat confirmarea Managerului. La revenirea în Inbox, contorul a trecut de la 5 la 4, iar ambele confirmări tehnice erau vizibile. |
| Conversație de Task fără ciornă | PASS la release. Taskul QA istoric folosit în laboratorul Development/Test a deschis și închis conversația fără avertisment suplimentar și a revenit la Inbox. |

La prima etapă, verificarea funcțională găzduită a trecut. Cele două taskuri tehnice au aceeași stare canonică `RESOLVED` cu decizia managerială `CLOSED`, iar cererile sunt `CLOSED`. Pentru fiecare task, auditul păstrează o rezolvare `task.resolve` de la Staff, urmată de o singură confirmare `task.closed` de la Manager. Au rămas intacte notele de rezolvare și istoricul. Probele de deschidere și restrângere au lăsat zero taskuri de intervenție suplimentară.

## PWA

Marker anterior `128b409b-e087-4e5a-8dcf-fd8c79c5014b`. Marker nou `3a4a0d9b-ea39-476a-9cf3-91d47ca90f19`. Două taburi Chrome deja autentificate au rămas pe buildul vechi cât timp ciorna sintetică era prezentă. După golirea ei și revenirea Chrome în prim-plan, ambele taburi existente au afișat markerul nou și sesiunea autentificată. Predare automată găzduită PASS, inclusiv coordonarea celor două taburi. Navigarea pe noul build a trecut după predare.

## Date sintetice Development/Test

Echipa a creat șase cereri cu taskurile lor și trei conversații QA. Staff a rezolvat cele șase taskuri, iar Manager a închis cele două probe tehnice, una din Inbox și una din Detalii task. Seturile Android și iPhone au rămas separate înainte de acceptarea fizică. Istoricul, notele de rezolvare și dovezile canonice au fost verificate. Înregistrările exacte și identitățile conturilor QA se păstrează în evidența locală de execuție.

Product Owner a confirmat NAV-01–NAV-06 pe Android și iPhone. Operațiunile funcționale cu scrieri au avut loc exclusiv în Development/Test.

## NAV‑07 · Afișarea acțiunilor de citire în masă

Observația Product Owner a fost că Inbox afișa acțiunea **Marchează toate ca citite** și când selecția era goală. În Inbox și în Informări, NAV‑07 arată acțiunea numai când contorul canonic indică necitite eligibile, inclusiv în arhivă și pe Mute. Pentru Inbox, cardul Conversații rămâne vizibil în timpul revalidării. Informările operaționale își folosesc în continuare contorul separat. Confirmarea selecției, mesajele de rezultat și erorile rămân vizibile la revalidarea contoarelor.

Verificările locale au trecut. Typecheck Web și buildurile production/PWA au trecut pentru Barrels Hub și Report & Track. Cele 202 teste din 10 suite focalizate au trecut. Matricea locală cu date sintetice a trecut pe toate cele trei suprafețe în patru configurații Staff și Manager, desktop și mobil, Chromium și WebKit. Capturile confirmă că acțiunile ascunse nu rezervă spațiu. Candidatul păstrează API-ul LEGACY v23 și mecanismul de rollback Web.

### Deployment NAV‑07 și integritate

| Reper | Valoare |
| --- | --- |
| Baseline Web | `52dab7272bd0492a6bcd059e9f52bf032768604d` · `81a503b9-9065-4ab7-8067-624b8f381101` |
| Candidat și Web activ | `9b098cd1505ce782fd87983fb43ba4a512849f98` · `7ccbba99-85d1-48b0-8d6a-baa898b40c3a` · SUCCESS |
| Digest Web activ | `sha256:03de7ff2c6b87dac7945e24f508aa896027b0d57ef61899738e6f1a18cfc7ca7` |
| Execuție | Push normal pe `codex/global-navigation-v24`. GitHub a confirmat SHA-ul și zero rulări aplicabile. Railway a acceptat o instalare Web exactă la 16:27:59 EET și a raportat SUCCESS la 16:28:30 EET. |
| API și DB | API `66f6f45fb6240288b1c43e4f8a1d76a9a0a8d023`, deployment `7aef6566-0375-4653-9d29-4bf2aba20307`, SUCCESS. Schema LEGACY v23 și registrul 1–23 reconfirmate. |
| Configurație | WEB_ONLY. Amprente Web, API, variabile și manifest Web egale înainte și după. Proxy same-origin, profil Barrels Hub, Edge Rules, watch paths și lipsa declanșatorului automat confirmate. |
| Disponibilitate | 32 de eșantioane între 16:27:08 și 16:28:46 EET, toate sănătoase pentru HTML, readiness API direct și prin Web. Downtime observat 0. |
| Asset-uri | Marker PWA `853b6bd8-bcfe-4e95-bdc7-f3cf3251ca7e`. HTML, `/assets/index-CEQDKMn3.js`, `/assets/index-Bc5ROcQQ.css` și `/sw.js` HTTP 200. Workerul poartă același marker și ambele asset-uri. Manifest Barrels Hub cu `standalone`. |

În fereastra inspectată, logurile relevante au avut zero HTTP 5xx și zero erori de pornire. Caddy a raportat avertismentele de TLS intern și formatare. Telemetria HTTP a înregistrat și cereri întrerupte de clienți la navigare. Metadatele de control Railway au confirmat aceleași deploymenturi active pentru Commercial și Client Production de ambele părți ale rolloutului Development/Test.

### Acceptare găzduită NAV‑07

| Suprafață | Rezultat |
| --- | --- |
| A · Inbox, Conversații | PASS. Manager a văzut cardul și accesul la zero, fără acțiune. Mesajul sintetic a adus cardul și badge-ul principal la 1 și a afișat acțiunea. După o citire în masă confirmată de API, contorul a revenit la zero, iar acțiunea a dispărut. |
| B · Pagina Informări | PASS. Acțiunea a apărut la același mesaj și a dispărut după citire. Firul și mesajul au rămas în listă. Cursorul canonic Manager a trecut de la 1 la 2. |
| C · Inbox, Informări operaționale | PASS. Un mesaj de chat în taskul tehnic a generat exact o informare pentru Manager. Acțiunea a apărut la 1, a rămas dezactivată pe durata cererii și a dispărut la zero. Feedbackul confirmat a rămas vizibil. Contoarele Conversații și Acțiuni de făcut au rămas fiecare la 0 pe acest parcurs. |

Datele probei au constat dintr-un răspuns în firul tehnic de Informări și un mesaj de chat în taskul tehnic. Manager a confirmat singura informare operațională eligibilă. Taskul a rămas RESOLVED, iar firele și taskurile pentru acceptarea fizică au rămas separate de probele tehnice.

**PWA.** Sesiunile autentificate au rămas funcționale, inclusiv Manager pe interfața nouă. Cele două taburi Staff cu markerul anterior `3a4a0d9b-ea39-476a-9cf3-91d47ca90f19` au afișat mesajul de actualizare amânată. Trecerea automată la noul marker a rămas neconfirmată pe acele taburi în intervalul observat. Proba găzduită cu două taburi de la instalarea inițială este consemnată mai sus.

### Acceptare fizică NAV-07 și NAV-08

Product Owner a confirmat lotul NAV-07 și NAV-08 cu **8/8 pe Android** și **8/8 pe iPhone**. Au fost urmărite actualizarea aplicației, sesiunea, Inbox-ul compact, filtrele, contoarele, apariția acțiunilor la necitite și dispariția confirmării temporare. Rezultatul este inclus în cele 44/44 probe fizice UX v24.

### Revenire pentru NAV‑07

Railway confirmă că deploymentul Web `81a503b9-9065-4ab7-8067-624b8f381101`, snapshot `7b7a9106-4bd6-465e-b9bf-dab4fe2cee9a`, poate fi reactivat. Imaginea completă la `52dab7272bd0492a6bcd059e9f52bf032768604d` are digestul `sha256:ca445d3e60dbdc003fc559fd058701cfb08f367054d3894dc24cdc2ea640d095`. Revenirea se execută numai cu autorizarea aplicabilă și se verifică prin marker, asset-uri și readiness Web și API.

## NAV‑08 · Compactarea Inbox

Candidatul Web NAV‑08 a pornit de la NAV‑07 `9b098cd1505ce782fd87983fb43ba4a512849f98`. Compactarea folosește contoarele și acțiunile existente. [Specificația de afișare](05-ui-spec.md).

| Probă locală | Rezultat |
| --- | --- |
| Regresie focalizată | 139/139 teste din nouă suite. 14/14 scenarii Inbox din suita Chromium existentă. |
| Build | Typecheck Web și build production/PWA PASS pentru Barrels Hub și Report & Track. |
| Feedback pe build production | Avertismentul a rămas vizibil după opt secunde. Confirmarea la singular a dispărut, iar acțiunea a rămas ascunsă după revenirea la zero. |
| Matrice înainte/după | 24/24 pe date sintetice. Staff și Manager, ambele profiluri, Chromium desktop la 1366 px și WebKit mobil la 320 și 390 px, cu 0, 1 sau 3 acțiuni și elemente necitite. |
| Reducere măsurată | La zero, conținutul Inbox ocupă cu 168 CSS px mai puțin, dintre care 97 px până la finalul antetului Informări operaționale. Pentru 1 și 3 înregistrări, reducerea este de 69 CSS px pe mobil și 71 px pe desktop. |
| Scop | WEB_ONLY, fără modificare de API, contract, permisiuni, schemă sau mecanism PWA. |

### Deployment final Web NAV‑08 · 6 decembrie 2026

| Reper | Valoare |
| --- | --- |
| Baseline și revenire | Web `9b098cd1505ce782fd87983fb43ba4a512849f98`, deployment `7ccbba99-85d1-48b0-8d6a-baa898b40c3a`, snapshot `b808c5e0-b0c0-4404-8748-5f2fdc199a9b`, imagine completă `sha256:03de7ff2c6b87dac7945e24f508aa896027b0d57ef61899738e6f1a18cfc7ca7`. Railway confirmă disponibilitatea rollbackului. |
| Candidat, push și Web activ | `bb54fa3e027689334461573e301315cb9e7aa626`, push normal la 17:14:13 EET pe `codex/global-navigation-v24`, confirmat la citirea ramurii. Deployment `639b27a3-68e7-4703-aab0-eab52b998ca0` creat la 17:14:51 EET, SUCCESS la 17:15:29 EET. |
| Imagine Web instalată | `sha256:87391e46fb1b1fb1660dfbeed23e04f6266596627070640871fd14da9abbaad6`, snapshot `1ea9f0fa-f0b3-4d40-8d72-eafb83723537`. |
| API și DB | API `66f6f45fb6240288b1c43e4f8a1d76a9a0a8d023`, deployment `7aef6566-0375-4653-9d29-4bf2aba20307` SUCCESS. LEGACY v23 și ledger 1–23 reconfirmate prin SELECT înainte și după. |
| Procedură și configurație | WEB_ONLY, instalare unică Railway la SHA explicit, zero workflow-uri de push aplicabile. Amprente Web, API, variabile și manifest Web egale înainte și după. Barrels Hub, proxy same-origin, watch paths și Edge Rules păstrate. |
| Disponibilitate | 30 de eșantioane sănătoase între 17:14:11 și 17:15:44 EET. HTML și readiness API direct și prin Web au continuat să răspundă. Downtime observat 0. |
| Asset-uri servite | Marker `0551fa26-8374-4a79-a40b-23d88ce93c68`, bundle `/assets/index-Dm5ByKdr.js`, CSS `/assets/index-Swo-P-_E.css`, manifest Barrels Hub `standalone` și `/sw.js`, toate HTTP 200. Workerul poartă același marker și include bundle-ul și CSS-ul în precache. |

Rollbackul pregătit folosește imaginea Web completă NAV‑07. Configurația verificată a snapshotului coincide cu cea efectivă din release. API și schema rămân cele verificate. Deploymenturile din Commercial și Client Production coincid înainte și după pe metadatele Railway.

### Verificare găzduită NAV‑07 și NAV‑08

| Probă | Rezultat |
| --- | --- |
| NAV‑08, compactare și filtre | PASS pe sesiunea Manager, desktop și emulare la 400 px. Contorul `0 de rezolvat` a rămas. Antetul `Filtre` și-a afișat selecțiile doar la restrângere. Categoria `Sugestie` a ascuns cardul QA și a afișat explicația de filtru, cu contorul operațional la 1. La revenirea la `Toate`, cardul a reapărut. La zero, mesajele redundante au lipsit. |
| NAV‑07, Inbox Conversații | PASS 0 → 1 → 0. Cardul a păstrat accesul, a afișat `1 necitită`, iar acțiunea a apărut la mesaj și a dispărut după confirmare. Dialogul a păstrat selecția înghețată și încărcarea confirmării. Contorul operațional a rămas la 1. |
| NAV‑07, Informări | PASS 0 → 1 → 0. Acțiunea a reapărut la același mesaj și a dispărut după citire. Mesajul a rămas în fir, iar cursorul canonic Manager a trecut de la 2 la 3. |
| NAV‑07, Informări operaționale | PASS 0 → 1 → 0. O singură informare QA a reaprins acțiunea. Manager a confirmat-o la 17:21:20 EET. Conversații și Acțiuni de făcut au rămas la 0 pe acest parcurs. |
| NAV‑08, feedback și limite | PASS. Confirmarea Conversații era vizibilă la 4,7 s și dispăruse la 12 s de la clic. Mesajul `1 informare marcată ca citită.` era vizibil la 6,2 s și dispăruse la următoarea observație. Intervalul de 8 s și persistența rezultatelor neconfirmate au fost verificate pe buildul production exact în proba sintetică locală. Proba găzduită nu a injectat erori. |
| Loguri și sesiune | Sesiunea Manager a continuat după predare. Zero erori relevante în consola inspectată, logurile de build/deploy și eșantionul HTTP post-release. Caddy a raportat avertismentele cunoscute de TLS intern și formatare. |

### Predare PWA

| Reper | Rezultat |
| --- | --- |
| Detectare și activare | PASS. Chrome a primit workerul nou la 17:15:49 EET. Workerul `#457` a devenit activ și a controlat același tab Inbox, după workerul NAV‑07 `#456`. |
| Predare automată și sesiune | PASS. La revenirea în prim-plan, tabul Manager pregătit înainte de instalare a afișat «Aplicația a fost actualizată.» și a trecut de la markerul `853b6bd8-bcfe-4e95-bdc7-f3cf3251ca7e` la `0551fa26-8374-4a79-a40b-23d88ce93c68`. Ruta Inbox și sesiunea Manager au fost păstrate. |
| Amânarea anterioară | Tabul Staff vechi din browserul integrat a rămas pe markerul `3a4a0d9b-ea39-476a-9cf3-91d47ca90f19` cu mesajul de amânare, inclusiv când era singurul tab al originii disponibil înainte de probă. DOM-ul nu a arătat ciornă, upload, marcaj de operațiune incertă, formular ori câmp tehnic ascuns. Motivul intern exact, workerul activ și starea rezervărilor acelui tab nu au putut fi confirmate. Clasificare pentru release, limitare necritică a tabului vechi. |
| Protecția ciornelor | Mecanismul PWA este identic între SHA-urile instalate. Dovada protecției unei ciorne în Chrome rămâne proba găzduită de la instalarea inițială UX v24. Proba NAV‑08 a urmărit tabul pregătit fără operațiuni active. |

Proba Chrome a folosit revenirea normală în prim-plan. Datele browserului, ciornele și sesiunea au fost păstrate.

### Date sintetice NAV-08

Proba a adăugat un mesaj în firul tehnic și a verificat cursorul Manager 2 → 3 printr-o singură citire confirmată. Un mesaj din chatul de task a generat singura informare eligibilă pentru acțiunea operațională. Informarea a fost citită o singură dată. Taskul a rămas RESOLVED, iar firele dedicate celor două telefoane și-au păstrat starea pentru verificarea fizică. Dovezile detaliate ale înregistrărilor sunt păstrate local.

## Revenire pentru instalarea inițială UX v24

Railway raportează disponibil pentru rollback deploymentul `afa15db3-3564-4545-91c5-ef7ee1e33847`, SHA `b2c6db1010b51fa8b1475f59a22beaae7b8c0be9`, digest `sha256:5555487126fb0c1cd05769364c54ea4a9004e15e6ecd65356f40861c55e15b83`. După autorizarea aplicabilă, restabilește imaginea Web completă cu HTML, asset-uri și worker. Verifică brandingul Barrels Hub, proxy-ul către API-ul activ, aceeași configurație de rețea și readiness direct/proxiat. Compatibilitatea imaginii vechi este dovedită de funcționarea anterioară cu același API și LEGACY v23. [Procedura Railway de identificare și instalare](https://docs.railway.com/integrations/api/manage-services#deploy-a-service)
