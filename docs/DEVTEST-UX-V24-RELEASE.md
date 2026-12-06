# UX v24 — release Web Development/Test · 6 decembrie 2026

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
| NAV‑04 Inbox | PASS pe `BT-2026-0060`. Intervenție suplimentară a pornit restrânsă, a afișat instrucțiunea, divizia, executantul, termenul și acțiunea de trimitere când a fost extinsă. La restrângere, câmpurile au dispărut. |
| NAV‑04 Task Detail | PASS pe `BT-2026-0061`. Aceleași câmpuri, aceeași stare inițială și aceeași revenire la starea restrânsă. Acțiunea de creare a fost inactivă cu formularul gol pe ambele suprafețe. |
| NAV‑05 | PASS. Staff a citit numai `QA-UX24 Tehnic - Informări`. Badge-ul firului a dispărut, iar Inbox, bara de navigare și Acasă au trecut de la 3 la 2 conversații necitite. Cursorul canonic al firului tehnic a trecut de la 0 la 1. Firele Android și iPhone au fiecare un mesaj, cu cursorul Staff la 0. |
| NAV‑06 Inbox | PASS pe `BT-2026-0060` / `BH-2026-0071`. Managerul a confirmat la 15:37:40 EET. Contorul de rezolvat a trecut de la 6 la 5, iar Inbox a marcat notificarea de rezolvare drept citită și problema închisă. |
| NAV‑06 Task Detail | PASS pe `BT-2026-0061` / `BH-2026-0072`. Managerul a confirmat la 15:39:58 EET. Task Detail a păstrat nota Staff și a afișat confirmarea Managerului. La revenirea în Inbox, contorul a trecut de la 5 la 4, iar ambele confirmări tehnice erau vizibile. |
| Conversație de Task fără ciornă | PASS la release. Taskul QA istoric `BT-2026-0059` / `BH-2026-0070` a deschis și închis conversația fără avertisment suplimentar și a revenit la Inbox. |

**DEVTEST UX v24 — FUNCTIONALLY VERIFIED & READY FOR PHYSICAL ACCEPTANCE.** Cele două taskuri tehnice au aceeași stare canonică `RESOLVED` cu decizia managerială `CLOSED`, iar cererile sunt `CLOSED`. Pentru fiecare task, auditul păstrează o rezolvare `task.resolve` de la Staff, urmată de o singură confirmare `task.closed` de la Manager. Au rămas intacte notele de rezolvare și istoricul. Probele de deschidere și restrângere au lăsat zero taskuri de intervenție suplimentară.

## PWA

Marker anterior `128b409b-e087-4e5a-8dcf-fd8c79c5014b`. Marker nou `3a4a0d9b-ea39-476a-9cf3-91d47ca90f19`. Două taburi Chrome deja autentificate au rămas pe buildul vechi cât timp ciorna sintetică era prezentă. După golirea ei și revenirea Chrome în prim-plan, ambele taburi existente au afișat markerul nou și sesiunea autentificată. Predare automată găzduită PASS, inclusiv coordonarea celor două taburi. Navigarea pe noul build a trecut după predare.

## Date QA și acceptare fizică

Prin fluxurile aplicației Development/Test au fost create șase cereri cu șase taskuri, plus trei conversații cu câte un mesaj și un singur destinatar. `Staff Barrels Pub` (`STAFF`) a raportat rezolvarea celor șase taskuri din `Test Slice 1 / Sala de mese`. `Bogdan Cruceru` (`EXECUTIVE_MANAGER`) a confirmat numai cele două taskuri tehnice.

**Android și iPhone sunt pregătite.** Cele patru taskuri rezervate și cererile asociate sunt `RESOLVED`. Fiecare are o notă de rezolvare și o intrare de audit Staff. Decizia Managerului este încă necompletată. Cele două conversații rezervate sunt necitite, câte una pentru fiecare telefon.

| Set | Suprafață | Task | Cerere | Titlu exact | UUID task | Stare |
| --- | --- | --- | --- | --- | --- | --- |
| Tehnic | Inbox | `BT-2026-0060` | `BH-2026-0071` | QA-UX24 Tehnic - Inbox | `bf77f1e0-5097-4d27-a537-d212a3b60c70` | `RESOLVED`, decizie și cerere `CLOSED` |
| Tehnic | Task Detail | `BT-2026-0061` | `BH-2026-0072` | QA-UX24 Tehnic - Task Detail | `6f2369e1-87a5-4749-a2c0-5610daaeb4c6` | `RESOLVED`, decizie și cerere `CLOSED` |
| Android | Inbox | `BT-2026-0062` | `BH-2026-0073` | QA-UX24 Android - Inbox | `a2602da0-8717-422e-9660-ba1d80119c42` | `RESOLVED`, în așteptarea verificării Manager |
| Android | Task Detail | `BT-2026-0063` | `BH-2026-0074` | QA-UX24 Android - Task Detail | `d84bfc88-acea-4b2d-9913-900dd9217c00` | `RESOLVED`, în așteptarea verificării Manager |
| iPhone | Inbox | `BT-2026-0064` | `BH-2026-0075` | QA-UX24 iPhone - Inbox | `7ac39e43-714a-4f5f-ad21-2d57e2cd5769` | `RESOLVED`, în așteptarea verificării Manager |
| iPhone | Task Detail | `BT-2026-0065` | `BH-2026-0076` | QA-UX24 iPhone - Task Detail | `57accd98-e6f5-47c6-abf8-277d7cf1c4d9` | `RESOLVED`, în așteptarea verificării Manager |

| Set | Conversație exactă | ID | Stare Staff |
| --- | --- | --- | --- |
| Tehnic | QA-UX24 Tehnic - Informări | `0eb607f6-faf5-4d83-862c-0decc81f040c` | Citită |
| Android | QA-UX24 Android - Informări și Push | `b8308d42-2dc2-47e8-b89a-cb73825be23e` | Necitită |
| iPhone | QA-UX24 iPhone - Informări și Push | `2f738c35-affd-4989-adb9-177bb365059b` | Necitită |

Serviciul Push a înregistrat patru trimiteri `SENT` pentru fiecare conversație, cu ruta exactă a firului și destinatarul Staff. Notificările Android și iPhone au fost expediate în același minut, la 15:15 EET, și afișează mesajul generic „Mesaj nou”. Primirea și atingerea notificării pe telefoane se verifică la acceptarea fizică.

### Checklist Product Owner

1. Rulează mai întâi Android, apoi iPhone, în PWA instalată. Pe fiecare telefon folosește numai setul lui. Autentifică rolul Staff cu `Staff Barrels Pub` pentru Informări și rolul Manager cu `Bogdan Cruceru` pentru taskuri. [Development/Test](https://barrelsweb-production.up.railway.app/)
2. Ca Staff, notează contorul Informări în Inbox, pe iconița Inbox și pe Acasă. Atinge notificarea firului rezervat telefonului curent. Dacă notificările vechi sunt indistincte, folosește o notificare declanșată de un singur mesaj QA nou trimis de Manager în firul aceluiași telefon chiar înainte de probă. Așteptat, se deschide titlul exact, dispare badge-ul firului și contoarele scad cu o conversație. Firul celuilalt telefon rămâne disponibil.
3. Deschide firul de probă din lista Informări și apasă Înapoi. Așteptat, revii în listă. Redeschide același fir și apasă logo-ul. Așteptat, revii la Acasă cu sesiunea păstrată. Pe ecranul mobil verifică bara de jos, zona de siguranță a ecranului și revenirea după închiderea tastaturii. Cu Manager verifică și intrarea Workload.
4. Ca Manager, în Inbox deschide cardul exact al taskului rezervat Inbox. Intervenție suplimentară pornește restrânsă, se deschide și se restrânge din nou fără trimiterea formularului. Apasă o dată Confirmă și închide. Așteptat, taskul iese din Acțiuni de făcut, contorul scade cu unu și rezolvarea și confirmarea rămân vizibile în istoricul Inbox.
5. În Task Detail deschide al doilea task al telefonului și repetă proba de expandare, restrângere și închidere. Așteptat, taskul rămâne `RESOLVED` cu decizia `CLOSED`, cererea trece în `CLOSED`, nota de rezolvare și confirmarea rămân vizibile, iar contorul Inbox scade cu încă unu.

Product Owner a confirmat NAV‑01–NAV‑06 pe Android și iPhone fizice, cu PWA PASS în limitele probelor deja consemnate. Starea datelor QA și pașii de mai sus descriu predarea înaintea acceptării fizice. Operațiunile de acceptare găzduită au vizat exclusiv Development/Test.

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

Datele probei au constat dintr-un răspuns în firul `QA-UX24 Tehnic - Informări` (`0eb607f6-faf5-4d83-862c-0decc81f040c`, mesaj `437a6264-64a4-4664-acbb-581dec170e4e`) și un mesaj de chat în taskul existent `BT-2026-0061` (`6f2369e1-87a5-4749-a2c0-5610daaeb4c6`, mesaj `73dbea4a-07f9-45b9-8bec-418737b1c056`). Notificarea `ce9753c3-a258-4243-9c4d-5fe2a5c900b5` era singura necitită eligibilă și a fost confirmată canonic la 16:40:04 EET. Taskul a rămas `RESOLVED`. Firele Android și iPhone, taskurile lor și datele operaționale reale au fost păstrate.

**PWA.** Sesiunile autentificate au rămas funcționale, inclusiv Manager pe interfața nouă. Cele două taburi Staff cu markerul anterior `3a4a0d9b-ea39-476a-9cf3-91d47ca90f19` au afișat mesajul de actualizare amânată. Trecerea automată la noul marker a rămas neconfirmată pe acele taburi în intervalul observat. Proba găzduită cu două taburi de la instalarea inițială este consemnată mai sus.

### Checklist fizic NAV‑07

| Telefon | Fir de Informări | Chat pentru informarea operațională |
| --- | --- | --- |
| Android | **QA-UX24 Android - Informări și Push** · `b8308d42-2dc2-47e8-b89a-cb73825be23e` | **QA-UX24 Android - Task Detail** · `BT-2026-0063` · `d84bfc88-acea-4b2d-9913-900dd9217c00` |
| iPhone | **QA-UX24 iPhone - Informări și Push** · `2f738c35-affd-4989-adb9-177bb365059b` | **QA-UX24 iPhone - Task Detail** · `BT-2026-0065` · `57accd98-e6f5-47c6-abf8-277d7cf1c4d9` |

1. În PWA Development/Test, verifică Informări și cardul Conversații ca `Staff Barrels Pub`. La zero necitite eligibile, acțiunea lipsește, iar cardul și contorul rămân. Ca `Bogdan Cruceru`, verifică și starea zero în Informări operaționale.
2. Ca Manager, trimite un singur mesaj sintetic în firul telefonului curent. Ca Staff, așteaptă 1 necitită și acțiunea de citire în ambele suprafețe. Citește firul QA, apoi verifică revenirea la zero și dispariția acțiunii. Acțiunile în masă se folosesc numai când selecția conține exclusiv date QA.
3. Ca Staff, trimite un singur mesaj sintetic în conversația taskului rezervat telefonului curent. Ca Manager, verifică informarea din Inbox, apariția acțiunii operaționale, apoi citește informarea QA. Contorul operațional revine la zero și își ascunde acțiunea. Contoarele pentru Conversații și Acțiuni de făcut își păstrează valorile.

Acceptarea fizică NAV‑07 așteaptă confirmarea Product Owner.

### Revenire pentru NAV‑07

Railway confirmă că deploymentul Web `81a503b9-9065-4ab7-8067-624b8f381101`, snapshot `7b7a9106-4bd6-465e-b9bf-dab4fe2cee9a`, poate fi reactivat. Imaginea completă la `52dab7272bd0492a6bcd059e9f52bf032768604d` are digestul `sha256:ca445d3e60dbdc003fc559fd058701cfb08f367054d3894dc24cdc2ea640d095`. Revenirea se execută numai cu autorizarea aplicabilă și se verifică prin marker, asset-uri și readiness Web și API.

## NAV‑08 · Compactarea Inbox

Candidatul Web local pornește de la NAV‑07 activ `9b098cd1505ce782fd87983fb43ba4a512849f98`. Development/Test servește în continuare NAV‑07. Compactarea folosește contoarele și acțiunile existente. [Specificația de afișare](05-ui-spec.md).

| Probă locală | Rezultat |
| --- | --- |
| Regresie focalizată | 139/139 teste din nouă suite. 14/14 scenarii Inbox din suita Chromium existentă. |
| Build | Typecheck Web și build production/PWA PASS pentru Barrels Hub și Report & Track. |
| Feedback pe build production | Avertismentul a rămas vizibil după opt secunde. Confirmarea la singular a dispărut, iar acțiunea a rămas ascunsă după revenirea la zero. |
| Matrice înainte/după | 24/24 pe date sintetice. Staff și Manager, ambele profiluri, Chromium desktop la 1366 px și WebKit mobil la 320 și 390 px, cu 0, 1 sau 3 acțiuni și elemente necitite. |
| Reducere măsurată | La zero, conținutul Inbox ocupă cu 168 CSS px mai puțin, dintre care 97 px până la finalul antetului Informări operaționale. Pentru 1 și 3 înregistrări, reducerea este de 69 CSS px pe mobil și 71 px pe desktop. |
| Scop | WEB_ONLY, fără modificare de API, contract, permisiuni, schemă sau mecanism PWA. |

## Revenire pentru instalarea inițială UX v24

Railway raportează disponibil pentru rollback deploymentul `afa15db3-3564-4545-91c5-ef7ee1e33847`, SHA `b2c6db1010b51fa8b1475f59a22beaae7b8c0be9`, digest `sha256:5555487126fb0c1cd05769364c54ea4a9004e15e6ecd65356f40861c55e15b83`. După autorizarea aplicabilă, restabilește imaginea Web completă cu HTML, asset-uri și worker. Verifică brandingul Barrels Hub, proxy-ul către API-ul activ, aceeași configurație de rețea și readiness direct/proxiat. Compatibilitatea imaginii vechi este dovedită de funcționarea anterioară cu același API și LEGACY v23. [Procedura Railway de identificare și instalare](https://docs.railway.com/integrations/api/manage-services#deploy-a-service)
