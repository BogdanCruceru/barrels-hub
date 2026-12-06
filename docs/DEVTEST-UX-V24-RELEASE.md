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

## Revenire

Railway raportează disponibil pentru rollback deploymentul `afa15db3-3564-4545-91c5-ef7ee1e33847`, SHA `b2c6db1010b51fa8b1475f59a22beaae7b8c0be9`, digest `sha256:5555487126fb0c1cd05769364c54ea4a9004e15e6ecd65356f40861c55e15b83`. După autorizarea aplicabilă, restabilește imaginea Web completă cu HTML, asset-uri și worker. Verifică brandingul Barrels Hub, proxy-ul către API-ul activ, aceeași configurație de rețea și readiness direct/proxiat. Compatibilitatea imaginii vechi este dovedită de funcționarea anterioară cu același API și LEGACY v23. [Procedura Railway de identificare și instalare](https://docs.railway.com/integrations/api/manage-services#deploy-a-service)
