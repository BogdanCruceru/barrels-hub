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
| NAV‑04 Inbox | NOT TESTED. `BT-2026-0060` este alocat și trebuie raportat ca rezolvat de Staff pentru a apărea formularul de verificare Manager. |
| NAV‑04 Task Detail | NOT TESTED. Aceeași condiție pentru `BT-2026-0061`. |
| NAV‑05 | NOT TESTED pentru citire și tranziția contoarelor. Informarea tehnică are un mesaj, iar cursorul destinatarului Staff este 0. De comparat badge-ul conversației, Inbox și cardul Acasă înainte și după deschiderea exactă a firului tehnic. |
| NAV‑06 Inbox | NOT TESTED. După raportarea de către Staff, verifică închiderea `BT-2026-0060` prin Inbox, cererea `BH-2026-0071`, istoricul și contorul de rezolvat. |
| NAV‑06 Task Detail | NOT TESTED. După raportarea de către Staff, verifică închiderea `BT-2026-0061` prin Task Detail, cererea `BH-2026-0072`, istoricul și contorul de rezolvat. |
| Conversație de Task fără ciornă | PASS la release. Taskul QA istoric `BT-2026-0059` / `BH-2026-0070` a deschis și închis conversația fără avertisment suplimentar și a revenit la Inbox. |

Verdict funcțional găzduit **PARTIAL**. Singura intervenție cerută Product Owner pentru reluarea probelor este autentificarea contului existent `Staff Barrels Pub` în tabul Development/Test separat. `Bogdan Cruceru` (`EXECUTIVE_MANAGER`) este contul de verificare managerială, iar `Staff Barrels Pub` (`STAFF`) este executantul eligibil în `Test Slice 1 / Sala de mese`.

## PWA

Marker anterior `128b409b-e087-4e5a-8dcf-fd8c79c5014b`. Marker nou `3a4a0d9b-ea39-476a-9cf3-91d47ca90f19`. Două taburi Chrome deja autentificate au rămas pe buildul vechi cât timp ciorna sintetică era prezentă. După golirea ei și revenirea Chrome în prim-plan, ambele taburi existente au afișat markerul nou și sesiunea autentificată. Predare automată găzduită PASS, inclusiv coordonarea celor două taburi. Navigarea pe noul build a trecut după predare.

## Date QA și acceptare fizică

Prin fluxurile aplicației Development/Test au fost create șase cereri cu șase taskuri alocate, plus trei conversații cu câte un mesaj și un singur destinatar. Verificarea read-only a confirmat perechile cerere–task, alocarea exactă către Staff și termenul comun 10 decembrie 2026 la 00:00, ora Bucureștiului. Toate taskurile sunt `ASSIGNED`, cu cererea `ASSIGNED` și fără decizie managerială. Cele trei conversații sunt necitite pentru Staff. Seturile Android și iPhone sunt create și rezervate. Pentru NAV‑04 și NAV‑06 mai trebuie ca Staff să marcheze taskurile rezolvate, cu o notă sintetică, astfel încât Managerul să le poată verifica.

| Set | Suprafață | Task | Cerere | Titlu exact |
| --- | --- | --- | --- | --- |
| Tehnic | Inbox | `BT-2026-0060` | `BH-2026-0071` | QA-UX24 Tehnic - Inbox |
| Tehnic | Task Detail | `BT-2026-0061` | `BH-2026-0072` | QA-UX24 Tehnic - Task Detail |
| Android | Inbox | `BT-2026-0062` | `BH-2026-0073` | QA-UX24 Android - Inbox |
| Android | Task Detail | `BT-2026-0063` | `BH-2026-0074` | QA-UX24 Android - Task Detail |
| iPhone | Inbox | `BT-2026-0064` | `BH-2026-0075` | QA-UX24 iPhone - Inbox |
| iPhone | Task Detail | `BT-2026-0065` | `BH-2026-0076` | QA-UX24 iPhone - Task Detail |

| Set | Conversație exactă | ID |
| --- | --- | --- |
| Tehnic | QA-UX24 Tehnic - Informări | `0eb607f6-faf5-4d83-862c-0decc81f040c` |
| Android | QA-UX24 Android - Informări și Push | `b8308d42-2dc2-47e8-b89a-cb73825be23e` |
| iPhone | QA-UX24 iPhone - Informări și Push | `2f738c35-affd-4989-adb9-177bb365059b` |

Pentru fiecare conversație, serviciul Push a înregistrat patru trimiteri `SENT` către subscripțiile active ale Staff, cu ruta exactă a firului. Android și iPhone au fost expediate în același minut, la 15:15 EET. Notificarea afișează mesajul generic „Mesaj nou”. Primirea și atingerea notificării pe telefoane rămân de confirmat fizic.

### Checklist Product Owner

1. Rulează mai întâi Android, apoi iPhone. În PWA instalată folosește `Staff Barrels Pub` pentru Informări și `Bogdan Cruceru` pentru verificarea taskurilor. Folosește pe fiecare telefon doar setul din tabelul său. [Development/Test](https://barrelsweb-production.up.railway.app/)
2. Ca Staff, notează contorul Informări din Inbox și cel de pe cardul Sugestii și informări de pe Acasă. Deschide notificarea de test cu destinație identificabilă pentru telefonul curent. Dacă notificările vechi sunt imposibil de deosebit, folosește un singur mesaj QA nou trimis de Manager în firul aceluiași telefon chiar înaintea probei și atinge noua notificare. Așteptat, se deschide titlul exact, dispare badge-ul de necitite al firului, iar contoarele scad cu o conversație. Firul celuilalt telefon rămâne disponibil.
3. Deschide din lista Informări firul de probă și apasă Înapoi. Așteptat, revii în aceeași listă. Redeschide același fir, apasă logo-ul și verifică Acasă cu sesiunea păstrată. Pe ecranul mobil verifică bara de jos, zona de siguranță a ecranului și revenirea după închiderea tastaturii.
4. După pregătirea rezolvărilor Staff, intră ca Manager. În Inbox deschide cardul exact al taskului rezervat Inbox. Intervenție suplimentară pornește restrânsă, se deschide la apăsare și se poate restrânge din nou fără trimiterea formularului. Apasă Confirmă și închide o dată. Așteptat, taskul iese din elementele de rezolvat, contorul scade cu unu și istoricul păstrează rezolvarea și confirmarea.
5. În Task Detail deschide al doilea task al telefonului și repetă proba de restrângere, deschidere și închidere. Așteptat, taskul rămâne `RESOLVED` cu decizia `CLOSED`, cererea trece în `CLOSED`, iar istoricul rămâne disponibil.

Acceptarea fizică Android și iPhone este în așteptarea confirmării Product Owner. Operațiunile acestei verificări au vizat exclusiv Development/Test.

## Revenire

Railway raportează disponibil pentru rollback deploymentul `afa15db3-3564-4545-91c5-ef7ee1e33847`, SHA `b2c6db1010b51fa8b1475f59a22beaae7b8c0be9`, digest `sha256:5555487126fb0c1cd05769364c54ea4a9004e15e6ecd65356f40861c55e15b83`. După autorizarea aplicabilă, restabilește imaginea Web completă cu HTML, asset-uri și worker. Verifică brandingul Barrels Hub, proxy-ul către API-ul activ, aceeași configurație de rețea și readiness direct/proxiat. Compatibilitatea imaginii vechi este dovedită de funcționarea anterioară cu același API și LEGACY v23. [Procedura Railway de identificare și instalare](https://docs.railway.com/integrations/api/manage-services#deploy-a-service)
