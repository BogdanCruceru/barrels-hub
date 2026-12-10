# UX v26 · Commercial și pregătirea Client Production · 10 decembrie 2026

## Închiderea operațională Commercial

- **COMMERCIAL PHYSICAL ACCEPTANCE: 14/14 PASS.**
- **COMMERCIAL UX v26 QA CLEANUP: PASS.**
- **COMMERCIAL OPERATIONAL CLEAN STATE: VERIFIED — HISTORICAL QA EXCEPTION ACCEPTED.**
- **COMMERCIAL FULL PHYSICAL QA PURGE: NOT PERFORMED.**

Product Owner a acceptat păstrarea lotului sintetic `QA_FOTO_180805` în starea inactivă verificată anterior. Inventarul rezidual rămâne în evidența curățării Commercial, împreună cu auditul, relațiile inactive și fotografiile publicate protejate de baza de date. O bază reconstruită pentru acest lot ar adăuga risc și complexitate fără beneficiu pentru release-ul UX v26. **Commercial Provisioning & Demo Reset** este o dezvoltare separată pentru o instanță demonstrativă curată, fără dependență de release-ul Client. În această etapă, închiderea se bazează pe dovezile existente și decizia Product Owner.

Sursele acceptate fizic sunt Development/Test Web și API `bf0b346a54305fd3e0c5c183a7e4082c7f683040` cu 22/22 și Commercial Web și API `ac182a3ddf51ae191ec8caf76da4b6d0f455be99` cu 14/14. Totalul de 36/36 se referă la acele două instanțe. Acceptarea locală de 41/41 include prototipul.

## Baseline verificat Client Production

La 17:23–17:34 EET, Railway a confirmat proiectul `barrels-hub-owners` (`a8c01a79-56d9-4e44-a50b-b9f5d406b381`) și mediul `production` (`864f7470-3b98-467a-9f60-e0042c87df99`). Ambele servicii sunt conectate la `BogdanCruceru/barrels-hub`, branch sursă `client/approval-safety-20261030`, cu autodeploy oprit, zero triggere și zero operațiuni Railway în așteptare la citire.

| Serviciu | ID serviciu | Deployment activ | Sursă |
| --- | --- | --- | --- |
| API | `c0e77764-8416-4994-8c87-d42384cc60f8` | `fc6d6749-c755-4d50-bff8-1aa7cf88bc97` | `ff9762e5bde3d376f12ddaf4666e99f67e190a56` |
| Web | `e0d6b60a-98f9-443a-a48d-e12c2acf970e` | `d1b16085-3c0c-4be0-ad1a-14026bfc2c5f` | `a0e12758275815e94f435f07719c9c760d3e26ff` |

Digest API `sha256:4afa86e3735ce1d80283991d83a19aa42e20016ffbc26dad4fcf16c6b173e559`. Digest Web `sha256:c2ddd95e4e111fb30f2caaecdb392512c8e93c8bad6eb88cea98a509080e0384`. Ambele deploymenturi erau `SUCCESS`, cu câte o replică `RUNNING` și opțiunile providerului de rollback și redeploy disponibile.

Supabase `hvpvodjhmmqklrgshwsw` găzduiește PostgreSQL 17.6 în UE. Tranzacția read-only a confirmat LEGACY v24, ledger continuu 1–24, RLS activ pe tabelele publice și un singur bucket privat cu 45 de obiecte la momentul citirii. Stratul TLS folosește `verify-full`. API-ul rulează `normal/verify`, drain 60 s și overlap 0 s. Sesiunea regenerabilă este activă pe Web și API. Atașamentele, conversațiile și Push sunt active. Contoarele agregate au arătat zero Push în așteptare sau procesare și 205 livrări în ultimele șapte zile. Health, live și ready au răspuns 200 direct și prin proxy. Pagina publică, manifestul și workerul au confirmat Barrels Hub și același marker PWA.

## Reconciliere și calificare locală

Branch-ul `codex/client-ux-v26` pornește din Web-ul verificat live, al cărui părinte este API-ul verificat live. API fallback `303fbb03c4f55bb065232f4c7690af380b58d749` portează Slice 1, Slice 2 și remedierea RESOLVE. Commitul candidat deasupra fallbackului adaugă Slice 3B. Păstrează Dockerfile-urile Client, verificarea qpdf, startupul, protecțiile sesiunii, brandingul, PWA și fișierele Informări UX v25.1. Un singur fișier de test pentru Administrare folosește fixture-ul echivalent validat în Commercial. Codul executabil pentru funcțiile portate coincide cu sursa acceptată Development/Test.

Buildurile și typecheck-ul candidatului au trecut. PostgreSQL izolat, buildurile Web și API și browserul sintetic au verificat 15 grupe integrate, cinci probe fallback și 20 de probe API focalizate, inclusiv lista Cereri într-un singur apel SQL. Testele Web focalizate au trecut după configurarea Web Storage pentru Node și actualizarea fixture-ului. Patru probe suplimentare cu sesiunea regenerabilă activă au verificat perechile candidat, fallback și UX v25.1, cu rotație persistentă și familii păstrate. Dovezile Push și Storage au folosit transport sintetic. Nicio probă QA nu a folosit datele Client.

**MIGRATION NOT REQUIRED.** LEGACY v24 și ledgerul rămân suficiente. Fallbackul păstrează datele Admin, ruta, istoricul, atașamentele și confirmările deja persistate. Modul `PROBLEM_TRIAGE_READ_ONLY=true` poate opri noua rutare și comenzile de triaj, păstrând citirea și reconcilierea operațiunilor confirmate. Protecția se aplică triajului. Excluderea tuturor writerilor pentru checkpoint cere un control separat. După folosirea UX v26, API-ul v25.1 are limitări demonstrate privind citirea rutată și procesarea evenimentelor noi. Revenirea Web poate folosi deploymentul curent înainte de release împreună cu API-ul compatibil.

## Ordinea propusă pentru executarea ulterioară

1. Conveniți cu Product Owner intervalul protejat pentru Client. Identificați operatorul, întreruperile acceptate, pragul de oprire și fallbackul executabil. Reconciliați din nou SHA-urile, digesturile, triggerele, configurația, ferestrele de scriere și absența altui release înainte de publicare sau întrerupere. Rezervați 45–70 de minute pentru execuție, cu buget de monitorizare de 90 de minute. Estimarea întreruperii se stabilește la preflight din writer guard, ultima emitere de URL și ritmul copiei independente.
2. Înainte de fereastră, verificați instrumentele și artefactele calificate, profilul de custodie Client, destinația independentă și laboratorul de restaurare izolat. Reutilizați calificarea instrumentelor v24. Checkpointul real trebuie să aparțină Client Production și să folosească propriul cutoff, propriul Storage și credențialul din custodia Client. [Politica de backup și recuperare](BACKUP-RESTORE.md)
3. Sub autorizație, excludeți writerii aplicației și ai serviciilor asociate. Dovediți oprirea admiterii scrierilor, drain-ul workerilor, absența operațiunilor incerte și expirarea URL-urilor PUT încă valabile. TTL-ul standard de upload este 600 s. Dacă există URL-uri recente, bugetați orizontul de 610 s folosit în procedura calificată și verificați absența uploadurilor active și multipart. Folosiți oprirea minimă care demonstrează excluderea. Lipsa migrării lasă în afara planului un deployment intermediar de mentenanță, cu excepția unui blocaj tehnic demonstrat.
4. Capturați PostgreSQL și Storage privat la cutoff-ul comun. Protejați ACL, roluri, RLS, ledger, audit, cozi, referințe, tipuri de conținut și obiecte. Criptați prin custodia DPAPI Client, confirmați SHA-256 și dimensiunea copiei independente descărcate și restaurați acea copie în laboratorul izolat. Verificați inventarul, hashurile, integritatea și pornirea în `verify` cu candidatul și fallbackul. Rezolvați orice abatere înainte de deschiderea operațiunilor noi. Copia pre-v24 documentată rămâne dovadă istorică de metodă.
5. După aceste gate-uri, promovați API-ul exact primul, în `normal/verify`. Confirmați digestul nou, readiness direct și proxiat, capabilitățile, qpdf, workeri și schema. Promovați apoi Web-ul exact, păstrând brandingul, rutarea same-origin și profilul de sesiune. Confirmați bundle-ul, manifestul și markerul workerului. Reconcilierea unui răspuns incert Railway se face prin deployment ID, SHA și starea efectivă înainte de altă comandă.
6. Pentru o problemă Web, păstrați API-ul compatibil și reveniți la Web-ul anterior verificat. Pentru triaj cereți modul de protecție calificat dacă este suficient. Pentru regresie API, folosiți fallbackul Client cu RESOLVE și Slice 2. Disponibilitatea unei imagini pentru fallbackul nou se verifică prin planul aprobat înainte de reluarea scrierilor UX v26. O revenire de cod păstrează granturile și revocările confirmate. O restaurare găzduită presupune altă autorizare și evaluarea scrierilor după cutoff. [Politica de rollback](RELEASE-ROLLBACK.md)

## Regula 14 și acceptare fizică ulterioară

- Verificările tehnice folosesc metadate Railway, schema și agregatele PostgreSQL într-o tranzacție `READ ONLY`, health/live/ready anonime și resursele publice Web/PWA.
- Pe Android și iPhone folosiți un context anonim pentru domeniul, brandingul, ecranul de intrare și lansarea PWA. Verificați apariția buildului nou fără a iniția o sesiune de probă. Confirmați sesiunea păstrată într-un context izolat dacă deschiderea unui client cu autentificare activă ar roti cookie-ul.
- Fluxurile cu autentificare, acces la fotografii, Cereri, Taskuri, Informări, read receipts, atașamente, aprobări și Push se probează în laborator dacă implică scrieri. Emiterea URL-ului de descărcare produce audit. Reînnoirea sesiunii produce rotație persistentă, iar deschiderea Informărilor poate marca elemente citite. Probele pe dispozitive sunt distincte de acceptările istorice și de verificarea locală.
- Verificarea se oprește la țintă ambiguă, drift, acțiuni paralele, writer activ, checkpoint sau restore neverificat, digest neașteptat, configurare de sesiune ori autorizare pierdută, sau indisponibilitatea fallbackului. Protejați datele Client și informațiile din audit.

## Izolare

Laboratorul Client a folosit propriile containere PostgreSQL temporare, pe loopback. AI Assistant rămâne pe branch-ul și worktree-ul său. Contractele comune pentru viitoarea integrare includ Cereri, autorizarea atașamentelor, revocarea granturilor și proiecțiile API. Portul 55320 rămâne al laboratorului AI. Calificarea locală și preflight-ul read-only sunt stadiul curent pentru Client. Publicarea, checkpointul real, livrarea și acceptarea fizică au etape proprii.
