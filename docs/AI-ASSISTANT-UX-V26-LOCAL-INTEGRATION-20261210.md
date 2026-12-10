# AI Assistant Phase 1–3 și UX v26 · Integrare locală

10 decembrie 2026. Candidatul local de pe `codex/ai-ux-v26-integration` este destinat review-ului independent și acceptării integrate, exclusiv cu date sintetice. Generarea reală este oprită. [Închiderea acceptării Phase 3](REPORT-TRACK-AI-PHASE-3.md#închiderea-locală-a-acceptării--10-decembrie-2026)

## Sursele și metoda Git

| Reper | Commit |
| --- | --- |
| Development/Test UX v26, primul părinte | `bf0b346a54305fd3e0c5c183a7e4082c7f683040` |
| AI Phase 1–3 acceptat local, al doilea părinte | `1d48f089f213bb106f6d74680a3ee1a192b6274c` |
| Baza comună verificată cu `git merge-base` | `a5bff1d7942f45b6a467ce2a2fb5d2b03a298c7d` |
| Documentație canonică, inclusiv AGENTS, handover și closeout UX v26 | `03ec6955771d2a341ddc5b6f105bff07f15c7fc1` |

`origin/codex/devtest-ux-v26` și worktree-ul `codex/manager-authority` indicau primul părinte. Branch-ul `codex/report-track-ai-assistant` indica al doilea părinte. Cele două worktree-uri originale au rămas curate. Cele 12 commituri AI introduc modificări în 55 de fișiere față de baza comună. UX v26 a modificat 57. Integrarea a folosit un merge local cu doi părinți, pregătit fără commit automat după analiza fișierelor comune. `main` și commitul de documentație au servit doar la orientarea documentară. Inventarul pentru review se obține cu `git diff --name-status HEAD^1 HEAD`, iar lanțul original AI cu `git log --oneline a5bff1d7..1d48f089`.

## Cele șase intersecții

| Fișier | Rezolvare |
| --- | --- |
| `apps/api/src/work-requests/attention-overview.service.ts` | Conflict rezolvat manual. UX v26 păstrează `includeTriage`, istoricul redirecționărilor, deduplicarea și contoarele. Citirea AI adaugă o limită după autorizare. Sumarul AI exclude conversațiile și Informările generale. |
| `apps/api/src/work-requests/work-requests.repository.ts` | Conflict rezolvat manual. Au rămas `hasTriageDivision`, proiecțiile UX v26, filtrele, blocările RESOLVE și forma de citire PERF-01. Limitele opționale se aplică pe rândurile eligibile. |
| `apps/api/src/work-requests/work-requests.service.ts` | Conflict rezolvat manual. AI reutilizează Inboxul canonic cu triaj și aceeași politică pentru aprobare, redirecționare și vizibilitate. Limita AI se verifică asupra rezultatului autorizat, inclusiv pentru cererile legate. La depășire se cere o selecție mai îngustă. |
| `apps/web/src/api.ts` | Îmbinare textuală verificată. Apelurile AI validate prin contract sunt aditive și păstrează traseele și protocoalele UX v26. |
| `apps/web/src/AppShell.tsx` | Conflict rezolvat manual. S-au păstrat administrarea, navigarea, protecția ciornelor și contoarele. Asistentul se montează cu identitatea, rolurile și locațiile sesiunii. |
| `packages/contracts/src/index.ts` | Îmbinare textuală verificată. Au fost adăugate exporturile AI și s-au păstrat contractele UX v26 pentru triaj, organizație, administrare și Informări. |

Revizia acoperă și apelanții operaționali, transformarea în statistici și prezentarea Web. Testele de intersecție sunt în `problem-triage.postgres.spec.ts`, `task-attention.postgres.spec.ts`, `help-conversation.spec.ts` și `operational-questions.spec.ts`. Testele din `task-attention.postgres.spec.ts` inițializează LEGACY v24 doar în baza sintetică efemeră. PWA și codul de autorizare, sesiuni, Informări și atașamente păstrează implementarea Development/Test.

## Autorizare și confidențialitate

- Rolurile, locațiile, apartenența și aria managerială rămân condiții distincte în politicile canonice. Revizia contextului folosește starea curentă a relațiilor. Schimbarea ei invalidează conversația și cere reîncărcarea catalogului. Aceeași sesiune regenerabilă a fost testată înainte și după revocarea unui scope. O redirecționare care schimbă vizibilitatea sesizării este reverificată înaintea rezervării și expedierii unei continuări.
- Cazurile PostgreSQL acoperă Executive cu locații parțiale și Executive fără locații, Location Manager, Division Manager cu scope exact, Manager cu responsabilități multiple, Department Manager, Staff, executant revocat, membership fără scope și scope fără locația necesară. Granturile suprapuse livrează un singur rând per task. Agregările Executive folosesc setul autorizat, iar solicitările fără grant sunt refuzate. Un identificator inaccesibil primește răspunsul folosit pentru o înregistrare indisponibilă.
- Adaptorul simulat a verificat numărarea, rutarea și sinteza. Câmpurile extrase din aplicație sunt fapte tipate, perioade și referințe temporare de sinteză. Numele de executant, identificatorii de rând, locație și destinație, titlurile, descrierile și notele din fixture au rămas locale. Textul introdus de utilizator trece prin filtrul de intrare și rămâne intrare a rutării. În teste, o instrucțiune inserată în titlul unui task, apelurile de funcții necunoscute și interpretările nesusținute au rămas fără efect. Verificarea înainte și după citire a găsit aceleași înregistrări operaționale, evenimente de audit și outbox.
- Informările private rămân legate de participarea activă. O informare disponibilă participantului prin canalul canonic nu a apărut în selecția sau payload-ul AI și a rămas necitită. Accesul Executive la rapoarte nu a deschis conversația. Citirea sau rezumarea fotografiilor și documentelor nu activează transportul. Probele existente pentru arhiva foto au verificat revocarea. Protecțiile PDF v24 folosesc codul neschimbat al baseline-ului.

## Baza de date, registrul și modelul

Startup-ul LEGACY v24 în modul `verify` păstrează exact intrările 1–24. Schema canonică nu conține `ai_help.control`, `ai_help.attempts` și `ai_help.phase3_attempts`. În configurația oprită, catalogul și ghidurile funcționează fără schema AI. DDL-ul local Phase 2/3 este separat de migrațiile aplicației și se aplică doar în laborator. A fost verificat într-o bază efemeră cu identitatea și markerul local confirmate, pe `127.0.0.1:55324`. Laboratorul original persistent rămâne sursa registrului Phase 2/3.

În laborator, permisiunile `PUBLIC` sunt revocate pe schema AI și pe tabele. Proprietarul și rolurile bazei formează limita actuală de acces. Tabelele nu au politici RLS. Constrângerile PostgreSQL și blocarea rândului de control protejează unicitatea, ordinea celor patru pași, consistența costului și plafonul. După reconectare, rezervarea cu rezultat incert rămâne ocupată. Oprirea refuză revendicarea următorului pas, iar la plafon refuză o rezervare nouă.

Pentru o activare viitoare în afara laboratorului este necesar un plan aprobat separat. Planul trebuie să aleagă un registru local de control separat sau o migrare versionată și aditivă, să definească rolurile, ACL și necesitatea RLS, să verifice backupul, compatibilitatea versiunilor și startup-ul cu AI oprit. Activarea cere și o decizie privind datele transmise, retenția și reconcilierea istoriei. Integrarea curentă nu aplică migrații găzduite și păstrează registrul original.

Profilul păstrat este `gpt-6.2-sol`, reasoning High, Standard (`service_tier=default`), `store=false`. Validarea integrării a folosit adaptor simulat și a consumat **0 USD**. Soldul reconciliat al laboratorului original este **4,34475270 USD Phase 3** și **1,53088260 USD acceptare manuală**, cu zero rezervări nereconciliate. O validare reală a integrării necesită autorizare separată. [Detaliile registrului](REPORT-TRACK-AI-PHASE-3.md#închiderea-locală-a-acceptării--10-decembrie-2026)

## Calificare și incidentul FINAL-05

| Verificare | Rezultat |
| --- | --- |
| API, autoritate, limite, contracte operaționale | 128 teste focalizate au trecut, inclusiv proiecții, prompturi restrictive, formele răspunsului, recomandări validate și agregări. |
| PostgreSQL 17.6 | 89 de cazuri distincte au trecut pe fixture sintetice, plus 5 probe independente Phase 3 pentru ACL, numărare, rezervare, reconectare și plafon. Au fost revalidate direct assignment, triaj, redirecționare, revocare, RESOLVE, administrare, Inbox, Workload, Push simulat și participarea privată. |
| Web și contracte | 100 de teste focalizate au trecut. Typecheck-ul API și Web, compilarea contractelor, buildul API și buildurile Web pentru Report & Track și Barrels Hub au trecut. Vite a raportat avertismentele de compatibilitate a configurării native și de dimensiune a bundle-ului. |
| Startup și revenire API | Modulul API complet al candidatului a pornit pe loopback fără schema AI. Readiness, Inbox și catalogul autentificat au răspuns HTTP 200, cu generarea oprită, iar catalogul anonim a răspuns HTTP 401. API-ul compilat din primul părinte a pornit ulterior pe aceeași bază sintetică, cu readiness și Inbox HTTP 200. Catalogul AI a răspuns HTTP 404. Ambele porniri au verificat LEGACY v24 și ledgerul exact 1–24. |
| Asistent Web | 8 scenarii automate au trecut cu răspunsuri simulate, pe Chrome desktop și 320/390 px, respectiv WebKit iPhone pentru fiecare brand. Conversația lungă, raportul, derularea manuală, ciorna, panoul și `reduced motion` au fost verificate. Testele React acoperă și logoutul. |
| Tranziție PWA pe Chrome | Baseline `8c3d9bfd-3a63-4c93-915d-3bec34488ee0` → candidat `0bcd68c7-8920-4e91-97b0-72a489620e58`. Cache-ul vechi a furnizat corect JS și CSS chiar când preview-ul returna HTML pentru URL-uri vechi. Service worker-ul a respins buildul cu JS servit ca HTML. Ciorna a amânat actualizarea, iar după eliberarea ei, reîncărcarea și redeschiderea au păstrat sesiunea. În tranziția sănătoasă au fost zero erori de pagină și zero module executate cu MIME greșit. |

FINAL-05 rămâne **UNKNOWN / intermittent white screen** pentru profilul Product Owner. Calificarea a observat o filă IAB veche în retestarea locală și a simulat separat un răspuns cu MIME greșit. Tranziția controlată din Chrome nu a reprodus ecranul alb. Probele folosesc profiluri noi de browser, iar verificarea iPhone este emulare WebKit. [Contextul incidentului](REPORT-TRACK-AI-PHASE-3.md#închiderea-locală-a-acceptării--10-decembrie-2026)

## Revenire și acceptare integrată

Pe branch-ul local de integrare, revenirea se face cu generarea oprită și `git revert -m 1 <SHA-merge>` după review, apoi cu buildurile pereche Web/API ale primului părinte. Schema de aplicație rămâne LEGACY v24, iar cele două registre locale se păstrează pentru reconciliere. Revizuiește starea aplicației și a ciornelor înainte de orice schimbare a buildului din browser. [Procedura generală de revenire](RELEASE-ROLLBACK.md)

Acceptarea Product Owner din 10 decembrie aparține candidatului AI `1d48f089`. Candidatul rezultat din integrare a trecut calificarea tehnică locală și rămâne în așteptarea review-ului independent, a acceptării integrate și a autorizării unei validări cu modelul real.

## Continuarea integrării

Remedierea constatărilor independente, calificarea locală și planul pentru Development/Test sunt documentate în [Blocul 1](AI-ASSISTANT-UX-V26-BLOCK1-REMEDIATION.md) și [planul Blocului 2](AI-ASSISTANT-UX-V26-DEVTEST-BLOCK2.md). Documentul de față rămâne evidența candidatului 5761f490.
