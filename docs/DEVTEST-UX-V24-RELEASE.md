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

HTML, JS, CSS, service worker, manifest și readiness direct/proxiat au returnat HTTP 200. HTML, bundle și worker au aceeași identitate de build. Workerul include asset-urile JavaScript și CSS servite. Logurile build/deploy și consola taburilor verificate au avut zero erori relevante în intervalul inspectat.

| Probă | Rezultat |
| --- | --- |
| NAV‑01 | PASS pentru Sugestii și informări, lista Informări, Inbox și Task Detail. Revenirea la Inbox a păstrat `read=ALL`. Revenirea dintr-o conversație Informări sintetică rămâne neexecutată. |
| NAV‑02 | PASS pentru cele șase iconițe Manager, secțiunea activă, Workload, valorile afișate în Inbox și bara mobilă emulată fără overflow. |
| NAV‑03 | PASS pentru logo → Acasă cu sesiunea păstrată. Logo din conversația Informări rămâne neexecutat. |
| NAV‑04 Inbox și Task Detail | NOT TESTED. Nu a existat un Task QA eligibil, rezolvat și în așteptarea verificării. |
| NAV‑05 | NOT TESTED pentru tranziția de citire. Inbox a afișat 0 conversații necitite, în acord cu interogarea agregată. Nu a existat o conversație sintetică necitită pentru contul disponibil. |
| NAV‑06 Inbox și Task Detail | NOT TESTED. Verificarea read-only și formularul au confirmat că Managerul conectat nu poate fi desemnat executant. Lipsesc două Taskuri sintetice independente eligibile și o sesiune Staff pentru a le pregăti. |
| Conversație de Task fără ciornă | PASS. Taskul QA istoric `BT-2026-0059` / `BH-2026-0070` a deschis și închis conversația fără avertisment suplimentar și a revenit la Inbox. |

Au fost folosite date sintetice existente pentru Task Detail și o ciornă netrimisă pentru PWA. Zero înregistrări QA create sau modificate. Verificarea găzduită are acceptarea tehnică Web și PWA, cu probele funcționale de mai sus în așteptarea unor fixture-uri potrivite.

## PWA și acceptare fizică

Marker anterior `128b409b-e087-4e5a-8dcf-fd8c79c5014b`. Marker nou `3a4a0d9b-ea39-476a-9cf3-91d47ca90f19`. Două taburi Chrome deja autentificate au rămas pe buildul vechi cât timp ciorna sintetică era prezentă. După golirea ei și revenirea Chrome în prim-plan, ambele taburi existente au afișat markerul nou și sesiunea autentificată. Predare automată găzduită PASS, inclusiv coordonarea celor două taburi. Navigarea pe noul build a trecut după predare.

Android și iPhone fizic rămân în așteptare. Deschide aplicația instalată și revino cu ea în prim-plan, după ce ai încheiat editările. Verifică sesiunea, Înapoi, bara inferioară, logo → Acasă, tastatura și safe-area. Verifică o notificare de test care deschide destinația corectă. La Manager verifică și Workload, Intervenție suplimentară restrânsă implicit în Inbox și Task Detail, apoi Confirmă și închide pe doi Taski QA independenți, unul din fiecare secțiune. La Staff verifică rolul și citește o Informare sintetică necitită, apoi compară lista, Inbox-ul și Acasă. Pentru aceste probe pregătește două Taskuri sintetice deja rezolvate, cu acțiune managerială disponibilă, și o conversație sintetică necitită. Taskul istoric `BT-2026-0059` este disponibil pentru proba de navigare și închiderea conversației goale. [Development/Test](https://barrelsweb-production.up.railway.app/)

## Revenire

Railway raportează disponibil pentru rollback deploymentul `afa15db3-3564-4545-91c5-ef7ee1e33847`, SHA `b2c6db1010b51fa8b1475f59a22beaae7b8c0be9`, digest `sha256:5555487126fb0c1cd05769364c54ea4a9004e15e6ecd65356f40861c55e15b83`. După autorizarea aplicabilă, restabilește imaginea Web completă cu HTML, asset-uri și worker. Verifică brandingul Barrels Hub, proxy-ul către API-ul activ, aceeași configurație de rețea și readiness direct/proxiat. Compatibilitatea imaginii vechi este dovedită de funcționarea anterioară cu același API și LEGACY v23. [Procedura Railway de identificare și instalare](https://docs.railway.com/integrations/api/manage-services#deploy-a-service)
