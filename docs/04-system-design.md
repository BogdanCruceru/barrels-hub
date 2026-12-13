# Arhitectura sistemului

## Asistentul AI v3 și v3.1

Modelul propune consultări prin Function Calling. Backendul verifică schema cererii, recitește datele canonice în aria sesiunii și produce proiecții relevante și minimizate. Agregările autorizate acoperă întreaga selecție, cu detalii preluate selectiv. O arie fără locații eligibile rămâne goală. Pentru continuări, backendul revalidează dovezile și reutilizează cel mult două citiri precedente. Intervalele locale folosesc ultima zi inclusă. În v3.1, validatorul acceptă valori canonice și fundamentează fiecare rezultat în sursele consultate. [Arhitectură și calificare v3](AI-ASSISTANT-V3-LOCAL.md) · [Limite de context și finalizare](AI-ASSISTANT-V3-DEVTEST-GENERAL-AVAILABILITY.md#ai-v31--capacitate-de-context-și-finalizarea-răspunsului)

Registrul privat separă numărarea gratuită de generare, rezervă fondurile atomic și păstrează etapele cu cost incert până la reconciliere. Jurnalizarea v3.1 identifică etapa de validare prin coduri tehnice fără a reține narațiunea. Analizele semantice sunt temporare. Feedback, preferințe și conversații salvate eligibile păstrează fluxurile private existente.

În Share Target, workerul interceptează POST multipart la `/share-target`, păstrează temporar lotul în IndexedDB pentru contul curent și îl predă formularului ales. Uploaderul, permisiunile și confirmarea destinației gestionează publicarea. Lotul nu intră în proiecțiile asistentului. [Share Target v1](PWA-SHARE-TARGET.md#arhitectură-și-protecție)

## Asistentul AI v2.2

Web păstrează panoul unificat cu trei acțiuni în antet, ciornă protejată și composer compact. API-ul negociază capabilitățile și verifică rolul, locațiile și autoritatea pentru operația curentă. Conversation Intelligence păstrează selecțiile utile cu proveniență și revalidează accesul înainte de folosirea rezultatelor. GPT-6.2 Sol High folosește Responses API Standard și `store=false`. Întrebările brute, istoricul și datele operaționale protejate rămân în aplicație. [Trasabilitate și baselines](AI-PROJECT-CONTEXT.md#trasabilitate-ai-v11v22)

| Extensie privată | Responsabilitate |
| --- | --- |
| `ai_help.quality_turns` | Metadate pseudonimizate, feedback standardizat și agregări 7/30 pentru Executive. |
| `ai_help.saved_conversations` | Conversații salvate explicit, capsule criptate, acces proprietar și revalidare canonică la redeschidere. |
| `ai_help.assistant_preferences` | Preferințe private, tipizate și resetabile, separate de conținut și statistici. |

LEGACY v24, ledgerul aplicației 1–24 și revizia financiară 1 sunt păstrate. RLS protejează extensiile cu granturi restrânse. Copy se aplică numai conținutului eligibil și folosește clipboardul manual. Keywordurile, rolurile sau filtrarea din UI nu acordă acces. [Permisiuni AI](03-roles-and-permissions.md#autorizare-și-confidențialitate-ai-v22) · [Salvări](AI-ASSISTANT-V12B-SAVED-CONVERSATIONS.md)

## UX v26 — Cereri, autoritate și administrare

Crearea cu atribuire directă confirmă Request și Task într-o singură tranzacție cu validarea autorității, executantului, termenului, ciclului de atribuire, auditului și intențiilor outbox. Comenzile de triaj și atribuire concurează asupra Requestului blocat și verifică versiunea și autoritatea curentă. Idempotency distinge retry identic și conflict de payload. Reconcilierea confirmă rezultatul original în limita accesului curent. Documentele și imaginile private păstrează stagingul, validarea și reconcilierea lor. Un retry de fișier nu recreează Requestul sau Taskul.

Ruta opțională este `triageDivisionId` în payloadul `PROBLEM_REPORT` independent. Redirecționarea înainte de atribuire păstrează actorul, timpul, originea, destinația, motivul opțional și recomandarea istorică disponibilă. Revalidează eligibilitatea pentru atribuirea efectivă. Inbox reflectă starea canonică și contextul autorizat. Raportorul primește o informare Inbox la redirecționare, fără Push. Managerii eligibili ai diviziei destinație primesc acțiune și intenție Push deduplicată, cu revalidare înainte de livrare. Workload rămâne orientat către Taskuri. PERF-01 păstrează o citire SQL pentru lista Cereri și două citiri pe seturi pentru ramura triaj Inbox în probele calificate.

Editorul administrativ folosește modelul existent de roluri, locații, memberships, management scopes și `accessStateToken`. Reconcilierea agregată este tranzacțională și păstrează relațiile inactive. Autoritatea curentă folosește proiecțiile backend Executive-only, inclusiv `includeAuthority=1` pe starea accesului, create și update. Verificarea curentă a administratorului și protecțiile pentru propriul acces și ultimul administrator rămân aplicabile. În caz de rezultat incert după resetarea PIN, citirea contului poate reconcilia configurația. Ea nu poate confirma PIN-ul nou. Fluxul păstrează feedbackul incert și cere o acțiune explicită pentru continuare.

LEGACY v24 și ledgerul 1–24 au rămas neschimbate. Web folosește capabilitățile API `scoped-report-assignment-v1` și `routed-problems-v1` pentru fluxurile noi. Perechile Web/API mixte au fost verificate local, cu disponibilitatea proiecțiilor dependente de versiunea API. Informările v25.1 păstrează hotfixurile 404/409 și publicarea cu o singură apăsare. [Regulile backend](03-roles-and-permissions.md#ux-v26--autoritate-managerială) · [Compatibilitate și fallback](RELEASE-ROLLBACK.md#ux-v26-release-fără-migrare)

## Informări în Release B

Modulul de comunicații generale are patru tabele LEGACY v23 cu RLS și folosește bucketul privat al fiecărei instanțe. Publicarea leagă atomic participanții, mesajul, fișierele și intențiile de notificare. Citirea și livrarea recalculează accesul participantului. Fotografiile și PDF-urile păstrează controalele de semnare și descărcare privată. Patch-ul PDF validează structura cu qpdf și păstrează octeții originali acceptați. Navigarea din notificări protejează ciorna și operațiunile din fereastra activă. Actualizarea PWA păstrează verificarea de siguranță între ferestre. Informările nu sunt incluse în Rapoarte. Mesajele vocale sunt amânate. [Implementare și limite](RELEASE-B-INFORMARI-v23.md)

## 1. Stil arhitectural

Aplicația pornește ca monolit modular:

- un singur deployment pentru API;
- module de domeniu cu interfețe publice explicite;
- dependențe unidirecționale;
- baze de date separate logic prin scheme sau ownership de tabele;
- evenimente pentru efecte secundare și integrare;
- posibilitatea de extragere ulterioară a modulelor cu profil diferit de scalare.

Nu se introduc microservicii înainte de apariția unui motiv măsurabil: volum, izolare, echipă separată sau cerință de disponibilitate diferită.

## 2. Module backend

### Core

- `IdentityModule` — autentificare și sesiuni;
- `OrganizationModule` — organizație, divizii, locații, departamente și echipe;
- `AuthorizationModule` — roluri, permisiuni și scopuri;
- `FilesModule` — upload, validare și acces la fișiere;
- `NotificationsModule` — preferințe, șabloane și livrare;
- `AuditModule` — jurnal append-only;
- `ConfigurationModule` — configurare versionată și feature flags;
- `JobsModule` — joburi, retry și programare;
- `ReportingModule` — proiecții și exporturi.

### Work Management

- `RequestsModule`;
- `IncidentsModule`;
- `SimpleApprovalsModule`;
- `SuggestionsModule`;
- `TasksModule`;
- `WorkflowModule`;
- `SlaModule`;
- `CommentsModule`;
- `ActivityModule`.

## 3. Reguli între module

- un modul nu scrie direct în tabelele altui modul;
- citirea sincronă se face prin interfața publică a modulului;
- notificările și analiticele consumă evenimente;
- fișierele sunt deținute de `FilesModule`, iar modulele de business păstrează referințe;
- identitatea utilizatorului este stabilă, chiar dacă persoana își schimbă locația;
- configurația publicată este imuabilă; o editare creează o versiune nouă.

## 4. Structură de proiect propusă

```text
barrels-hub/
├── apps/
│   ├── api/
│   └── web/
├── packages/
│   ├── contracts/
│   ├── ui/
│   ├── config/
│   └── testing/
├── docs/
└── infrastructure/
```

În API, fiecare modul conține propriile entități, servicii de aplicație, controllere, repository-uri și evenimente.

## 5. Model de date inițial

### Persistența incrementului curent

API-ul folosește aceeași schemă SQL în două moduri:

- `pglite`, implicit pentru dezvoltare locală și persistență fără servicii externe;
- `postgres`, pentru pilot și producție, configurat prin `DATABASE_URL`.

Migrarea v1 creează tabelele `work_requests`, `tasks`, `manager_notifications`, `audit_events` și `outbox_events`, plus secvențe persistente pentru codurile `BH-*` și `BT-*`. Migrarea v2 introduce tabela `users`, cu roluri, locații, metodă de autentificare și stare activă persistente. Modificarea modului de stocare nu schimbă serviciile de domeniu sau contractele API.

### Organizație și acces

- `organizations`;
- `divisions`;
- `locations`;
- `departments`;
- `teams`;
- `users`;
- `memberships`;
- `roles`;
- `permissions`;
- `role_permissions`;
- `user_role_scopes`.

### Configurare

- `module_instances`;
- `module_config_versions`;
- `incident_categories`;
- `custom_field_definitions`;
- `workflow_definitions`;
- `workflow_transitions`;
- `sla_policies`;
- `routing_rules`;
- `notification_templates`.

### Operațional

- `work_requests`;
- `incidents`;
- `approval_requests`;
- `suggestions`;
- `request_custom_values`;
- `tasks`;
- `task_checklist_items`;
- `comments`;
- `attachments`;
- `watchers`;
- `activity_events`;
- `sla_timers`;
- `outbox_events`;
- `notification_deliveries`.

### Coloane esențiale pentru `work_requests`

- `id`, UUID intern;
- `code`, identificator lizibil și unic;
- `kind`: `PROBLEM_REPORT`, `APPROVAL_REQUEST` sau `SUGGESTION`;
- `organization_id`;
- `location_id`;
- `department_id`, opțional;
- `category_id`;
- `config_version_id`;
- `workflow_version_id`;
- `sla_policy_version_id`;
- `title`;
- `description`;
- `reported_severity`;
- `operational_priority`;
- `status`;
- `reporter_id`;
- `owner_team_id`;
- `assignee_id`, opțional;
- `source`;
- `asset_reference`, opțional în MVP;
- `response_due_at`;
- `resolution_due_at`;
- `resolved_at`, `verified_at`, `closed_at`;
- `created_at`, `updated_at`;
- `row_version` pentru control concurent.

Datele specifice tipului sunt păstrate în `incidents`, `approval_requests` și `suggestions`. Taskurile rămân entități separate și referă cererea sursă.

## 6. Contract API inițial

API-ul este versionat sub `/api/v1`.

### Sesiune și context

- `POST /auth/login`;
- `POST /auth/refresh`;
- `POST /auth/logout`;
- `GET /me`;
- `GET /me/permissions`.

### Administrare utilizatori

- `GET /admin/users`;
- `POST /admin/users`;
- `PATCH /admin/users/:userId`.

Aceste endpointuri sunt controlate pe server: numai un Executive Manager le poate utiliza. Parolele/PIN-urile sunt stocate doar ca hash, iar un cont inactiv nu se poate autentifica sau folosi o sesiune verificată ulterior.

### Cereri operaționale

- `POST /requests`;
- `GET /requests`;
- `GET /requests/:id`;

### Probleme raportate

- `POST /incidents/:id/triage`;
- `POST /incidents/:id/assign`;
- `POST /incidents/:id/transition`;
- `POST /incidents/:id/resolve`;
- `POST /incidents/:id/verify`;
- `POST /incidents/:id/reopen`;
- `POST /incidents/:id/comments`;
- `POST /incidents/:id/attachments`;
- `GET /incidents/:id/activity`;
- `GET /incidents/export`.

### Aprobări simple și sugestii

- `POST /approval-requests/:id/submit`;
- `POST /approval-requests/:id/decide`;
- `POST /suggestions/:id/review`;
- `POST /suggestions/:id/accept`;
- `POST /suggestions/:id/reject`.

### Taskuri

- `POST /tasks`;
- `GET /tasks`;
- `GET /tasks/:id`;
- `POST /tasks/:id/assign`;
- `POST /tasks/:id/transition`;
- `POST /tasks/:id/checklist/:itemId/toggle`;
- `POST /tasks/:id/comments`;
- `POST /tasks/:id/attachments`.

### Configurare

- `GET /admin/work-management/config`;
- `POST /admin/work-management/config/drafts`;
- `PUT /admin/work-management/config/drafts/:id`;
- `POST /admin/work-management/config/drafts/:id/validate`;
- `POST /admin/work-management/config/drafts/:id/publish`;
- `GET /admin/work-management/config/versions`;
- `POST /admin/work-management/config/versions/:id/rollback`.

Comenzile acceptă un `Idempotency-Key` pentru a preveni duplicatele produse de retry sau sincronizare offline.

## 7. Configurarea modulului

Un contract de configurare conține:

- metadate și versiune;
- locațiile în care este activ;
- categorii și formulare;
- workflow-uri;
- SLA-uri;
- reguli de repartizare;
- dovezi obligatorii;
- notificări;
- permisiuni suplimentare;
- dashboarduri disponibile.

Publicarea parcurge validări:

- toate stările active sunt accesibile;
- nu există tranziții fără sursă sau destinație;
- fiecare categorie are un workflow și un SLA valid;
- regulile de repartizare nu trimit către echipe inactive;
- câmpurile obligatorii există în schema publicată;
- șabloanele folosesc numai variabile permise.

## 8. Offline și sincronizare

MVP-ul suportă offline în principal pentru creare și atașamente:

- formularul este salvat local;
- clientul generează un identificator și o cheie de idempotency;
- trimiterea se reia automat;
- starea `în curs de sincronizare` este vizibilă;
- serverul deduplicatează cererile;
- fotografiile folosesc upload reluabil sau retry separat;
- conflictele de editare folosesc `row_version` și nu suprascriu silențios.

Nu se promite editare offline completă a tuturor fluxurilor în MVP.

## 9. Notificări și SLA

Notificările sunt efecte secundare ale evenimentelor, nu sunt trimise direct din tranzacția principală.

Canale inițiale:

- inbox în aplicație;
- e-mail;
- push web, dacă dispozitivul și politica browserului permit.

Fiecare livrare are status, număr de încercări și motivul eșecului. Utilizatorii pot avea preferințe, dar notificările obligatorii și escaladările critice nu pot fi dezactivate individual.

## 10. Audit

Auditul păstrează:

- actorul și tipul actorului;
- data și fusul orar normalizat;
- acțiunea;
- resursa;
- valorile vechi și noi pentru câmpurile relevante;
- motivul, dacă este cerut;
- sursa cererii;
- correlation ID;
- adresa IP și dispozitivul, unde este justificat.

Jurnalul este append-only. Corecțiile generează evenimente noi.

## 11. Cerințe nefuncționale inițiale

- interfața principală optimizată pentru telefon;
- operațiile uzuale răspund în mod normal sub o secundă, fără a include uploadul;
- uploadurile mari nu blochează restul formularului;
- API-urile sunt idempotente unde clientul poate repeta cererea;
- datele sunt stocate cu fus orar UTC și afișate local;
- backup automat și test periodic de restaurare;
- loguri fără parole, tokenuri sau conținut sensibil inutil;
- scanare antivirus pentru atașamente;
- rate limiting pentru autentificare și upload;
- migrații de bază de date versionate;
- contracte OpenAPI generate și verificate în CI;
- teste automate pentru permisiuni și tranziții de workflow.

## 12. Scalare ulterioară

Primele candidate pentru extracție din monolit sunt:

- procesarea fișierelor și OCR;
- notificările multi-canal;
- AI;
- GPS și dispeceratul de livrări;
- raportarea analitică grea.

Baza de date nu se partiționează prematur. Tabelele de audit și evenimente pot fi partiționate ulterior după volum și profilul real al interogărilor.
