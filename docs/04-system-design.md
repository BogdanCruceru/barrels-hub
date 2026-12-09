# Arhitectura sistemului

> Document istoric de planificare/decizii, păstrat pentru context; nu este runbook-ul operațional curent. Pentru implementare, permisiuni și deployment consultați [PROJECT-CURRENT-STATE](PROJECT-CURRENT-STATE.md) și documentele asociate. Afirmațiile de aici nu confirmă activarea sau siguranța unei funcții astăzi.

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

#### Administration UX · Slice 3B, candidat local

`GET /admin/users/:userId/access-state?includeAuthority=1` și răspunsurile agregate cu aceeași opțiune includ rezumatul configurației salvate. `GET /admin/users/organization-people?dimension=location|division&id=…` proiectează managerii, apartenențele și motivele inefectivității cu o interogare pe seturi. Proiecția individuală folosește două citiri pe seturi și reutilizează predicatele de citire managerială Task, aria de vizibilitate a problemelor și eligibilitatea executanților. Fiecare Task și fiecare cerere își păstrează autorizarea specifică operațiunii. Doar un Executive activ poate citi proiecțiile. DTO-urile listează identități și relații, iar PIN-urile și hash-urile rămân private.

Editorul transmite starea dorită a ambelor colecții active prin `AdminUserAccessService.reconcile` și `expectedAccessStateToken`. Tranzacția verifică administratorul curent și versiunea configurației, păstrează rândurile istorice și salvează profilul, relațiile și auditul. Un cont istoric care are lista de locații goală o poate păstra numai la o editare cu tokenul curent și accesul identic, fără relații active. Comenzile de catalog recitesc rolurile administratorului activ în tranzacție și folosesc în continuare o singură asociere Location–Division.

După un rezultat incert, Web citește configurația curentă și o compară cu cererea trimisă. Username-ul unic permite găsirea unui cont creat. Identificatorul local al verificării eliberează protecția navigării și a actualizării PWA când rezultatul este clarificat. Dacă operațiunea PIN rămâne incertă, editorul o semnalează și permite consultarea configurației confirmate fără retrimiterea automată.

### Cereri operaționale

- `POST /requests`;
- `GET /requests`;
- `GET /requests/:id`;

### Probleme raportate

#### Manager Authority · Slice 1, candidat local

`GET /health/ready` anunță capabilitatea `problemAssignment: scoped-report-assignment-v1`. Web solicită modul permis și diviziile prin `GET /requests/problem-assignment/options`, apoi executanții prin `GET /requests/problem-assignment/assignees`. Răspunsul confirmat `NO_ELIGIBLE_ASSIGNEES` permite raportarea obișnuită. În timpul încărcării sau erorilor, formularul așteaptă verificarea opțiunilor.

`POST /requests` acceptă opțional pentru `PROBLEM_REPORT` intenția `REPORT` sau `ASSIGN_DIRECTLY`. Clienții anteriori pot omite câmpul și păstrează regulile cunoscute de ei. Web cu un API anterior folosește contractul existent, dacă acesta trece verificarea de compatibilitate. Backendul revalidează grantul și eligibilitatea în tranzacția de atribuire și verifică din nou absența executanților la raportarea obișnuită dintr-o arie cu atribuire obligatorie.

Requestul și Taskul sursă, ciclul de atribuire, auditul și outboxul folosesc tranzacția și protecția la duplicate existente în PostgreSQL LEGACY v24. Evenimentul `request.created` păstrează identitatea operațiunii inițiale și, la atribuire, ID-ul Taskului și amprenta câmpurilor inițiale. Reîncercarea cu aceeași cheie verifică intenția inițială și accesul actual al autorului la cerere. Pentru operațiunile înregistrate înaintea acestei metadate rămâne aplicabilă reconcilierea istorică.

Publicarea fotografiilor și PDF-urilor asociate Requestului rămâne separată de tranzacția PostgreSQL. După confirmarea creării, un upload incomplet se reîncearcă pentru Requestul deja confirmat. Schema, relațiile și tipurile de evenimente sunt compatibile cu revenirea codului la UX v25.1. După existența unor operațiuni noi, se reconciliază rezultatele incerte înainte de revenire. API-ul anterior nu poate folosi confirmarea inițială din audit după o modificare ulterioară a Taskului, iar datele, auditul și notificările persistente se păstrează.

#### Manager Authority · Slice 2, candidat local

Raportarea obișnuită acceptă `triageDivisionId` opțional. Backendul validează relația activă Location–Division și persistă ruta și revizia în `work_requests.payload`. Identitatea diviziei din raportarea inițială rămâne în confirmarea din audit pentru retry după redirecționare. Cererile istorice fără rută folosesc fluxul integral al locației și păstrează contractul inițial.

`GET /requests/:id/problem-triage` proiectează opțiunile și istoricul prin autorizarea cererii. `POST /requests/:id/problem-triage` serializează atribuirea și redirecționarea pe același rând Request. Comanda verifică versiunea, grantul actual, asocierea și eligibilitatea în tranzacție. O operațiune confirmată se identifică prin Request, actor, ID de operațiune și amprenta comenzii. Retry-ul confirmat întoarce numai ID-ul operațiunii și rezultatul, inclusiv după pierderea accesului sursei. Recomandarea rămâne în istoricul cererii și candidatul ales trece verificarea destinației.

Auditul redirecționării păstrează actorul, momentul, sursa, destinația și motivul opțional. Din aceleași evenimente se proiectează informarea raportorului, cu citirea înregistrată separat. Triajul rulează pe seturi în Cereri și Inbox. Outboxul persistă o intenție per redirecționare. Workerul deduplică destinatarii și reverifică revizia, grantul, asocierea și subscripția sub lock înainte să înceapă livrarea. URL-urile Storage de 60 de secunde se emit după verificarea curentă. URL-urile deja emise își păstrează durata inițială.

`GET /health/ready` semnalizează `problemTriage=routed-problems-v1` și disponibilitatea comenzilor. Web care recunoaște capabilitatea cere `problemTriage=1` pentru Inbox și contoare. `PROBLEM_TRIAGE_READ_ONLY=true` păstrează citirea, autorizarea, auditul și confirmările și oprește rutările noi și comenzile noi. [Compatibilitate și rollback](RELEASE-ROLLBACK.md#manager-authority-slice-2--compatibilitate-locală)

#### Manager Authority · Slice 2.1, autorizarea locală a rezolvării

Review-ul Slice 2 a identificat lipsa revalidării accesului la locație în tranzacția `RESOLVE`. Slice 2.1 folosește același control tranzacțional ca `BLOCK`. După blocarea Taskului și verificarea executantului și a versiunii, citește identitatea activă și accesul la locația canonică, cu `FOR SHARE` pe rândul utilizatorului până la finalul tranzacției. Rezolvarea autorizată urmează regulile existente de stare, termen și aprobare.

Probele defensive pe PostgreSQL LEGACY v24 au verificat rezolvarea legitimă, refuzul pentru alt executant și după revocare, inclusiv cu aceeași sesiune și cu un context autentificat anterior revocării. Comparația persistentă a confirmat efectele unice ale rezolvării autorizate și lipsa efectelor pentru operațiunile refuzate. Revenirea la API-ul Slice 2 păstrează datele și reintroduce lipsa controlului tranzacțional la `RESOLVE`. Modificarea este locală, compatibilă cu schema și contractele existente.

#### Contract inițial de referință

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
