# Generic Web Push

> Referință de subsistem. Pentru starea curentă și autorizarea destinatarilor consultați [PROJECT-CURRENT-STATE](PROJECT-CURRENT-STATE.md) și [PERMISSIONS](https://github.com/BogdanCruceru/barrels-hub/blob/2de0785ae14d39f057118b500f4744f9ad06b45a/docs/PERMISSIONS.md). Rutarea largă pe roluri din etapele inițiale nu înlocuiește politicile canonice actuale pentru Taskuri, Cereri și aprobări linked. Activarea live se verifică separat.

## Istoric · Task Push Android — Development/Test, 2026-11-19

Release-ul `79c01fb178a66479c2ca0e54821401a21ba9aefc` a fost instalat pe Web și API în Development/Test la acea dată. Preluarea Taskului, pornirea lucrului și mesajele din conversație folosesc fluxul existent Web Push, pe PostgreSQL LEGACY v21. Product Owner a confirmat toate cele trei alerte sonore Android cu PWA în fundal și navigarea corectă. Un service worker v21.3 poate omite cele trei tipuri necunoscute până la actualizare, fără retrimitere istorică. [Dovezi găzduite și acceptare](https://github.com/BogdanCruceru/barrels-hub/blob/2de0785ae14d39f057118b500f4744f9ad06b45a/docs/TASK-PUSH-ANDROID-DEVTEST-20261119.md) · [Ordinea instalării și revenirea](https://github.com/BogdanCruceru/barrels-hub/blob/2de0785ae14d39f057118b500f4744f9ad06b45a/docs/RELEASE-ROLLBACK.md#task-push-android--developmenttest)

## 1. Scop și condiții de utilizare

Generic Web Push trimite notificări operaționale utilizatorilor Barrel Hub chiar dacă PWA nu este deschisă.

Pentru primirea notificărilor sunt necesare:

- un browser și un sistem de operare care suportă Web Push;
- PWA instalată sau aplicația deschisă într-un browser compatibil;
- permisiunea de notificări acordată explicit de utilizator;
- o subscripție activă pentru browserul/dispozitivul respectiv;
- enrollment și delivery activate prin feature flags pe server.

Permisiunea browserului este cerută numai după acțiunea explicită a utilizatorului. Dacă notificările sunt deja active, interfața de enrollment nu afișează permanent un card de stare.

## 2. Tipuri de notificări validate

Pentru notificările de Task, titlul generic afișat de service worker este numele produsului din profilul de brand selectat la build/deployment. Iconul provine din același profil. Notificările de Cerere folosesc titlurile generice specifice tipului de eveniment. Payloadurile nu includ titlul, descrierea, locația sau alte date operaționale ale Taskului ori Cererii.

| Tip | Destinatar | Text | URL permis |
|---|---|---|---|
| `TASK_ASSIGNED` | Executantul nou | „Ai primit un task nou.” | `/tasks?taskId=<UUID>` |
| `TASK_ACKNOWLEDGED` | Autorul atribuirii curente, dacă este diferit de executant și păstrează dreptul de citire | „Un task a fost preluat.” | `/tasks?taskId=<UUID>` |
| `TASK_STARTED` | Managerii cu autoritate actuală de management READ asupra Taskului | „Lucrul la un task a început.” | `/tasks?taskId=<UUID>` |
| `TASK_CONVERSATION_MESSAGE` | Executantul curent și managerii autorizați care au fost destinatarii mesajului, cu excluderea autorului | „Ai un mesaj nou în conversația unui task.” | `/tasks?taskId=<UUID>&conversation=1` |
| `TASK_REASSIGNED` | Noul executant | „Ți-a fost reatribuit un task.” | `/tasks?taskId=<UUID>` |
| `TASK_RESUME_PLAN_CONFIRMED` | Executantul curent | „Managerul a confirmat planul de reluare.” | `/tasks?taskId=<UUID>` |
| `TASK_DEADLINE_UPDATED` | Executantul curent | „Termenul taskului tău a fost actualizat.” | `/tasks?taskId=<UUID>` |
| `TASK_DEADLINE_OVERDUE` | Executantul curent | „Un task atribuit ție are termenul depășit.” | `/tasks?taskId=<UUID>` |
| `TASK_BLOCKED` | Executive Manager și Division Manager activi, eligibili și cu acces la locație | „Un task blocat necesită atenția ta.” | `/tasks?taskId=<UUID>` |
| `TASK_BLOCKAGE_REVIEW_SCHEDULED` | Executantul curent | „Managerul a luat act de blocaj și a programat reverificarea.” | `/tasks?taskId=<UUID>` |
| `TASK_BLOCKAGE_REVIEW_DUE` | Executive Manager și Division Manager activi, eligibili și cu acces la locație | „Un blocaj necesită reevaluare.” | `/tasks?taskId=<UUID>` |
| `TASK_RESUMED` | Managerii operaționali activi, autorizați pentru locație | „Lucrul la un task a fost reluat cu un termen nou.” | `/tasks?taskId=<UUID>` |
| `TASK_RESOLVED` | Managerii activi eligibili pentru verificare conform rolului și locației, inclusiv excepția de self-verification pentru Executive Manager | „Un task raportat ca rezolvat așteaptă verificarea.” | `/inbox?taskId=<UUID>` |
| `TASK_REOPENED` | Executantul curent | „Un task a fost redeschis și necesită atenție.” | `/tasks?taskId=<UUID>` |
| `TASK_CLOSED` | Executantul curent | „Rezolvarea unui task a fost confirmată.” | `/tasks?taskId=<UUID>` |
| `TASK_ADMIN_CLOSED` | Executantul curent | „Un task a fost închis administrativ.” | `/tasks?taskId=<UUID>` |

Tipurile curente de notificări pentru Cereri sunt:

| Tip | Destinatar | Text | URL permis |
|---|---|---|---|
| `APPROVAL_REQUEST_SUBMITTED` | Utilizatorii activi autorizați să decidă Cererea | „Ai o cerere nouă care necesită atenție.” | `/inbox?requestId=<UUID>` |
| `PROBLEM_REPORT_SUBMITTED` | Utilizatorii activi autorizați pentru atenția/managementul Cererii | „Ai o problemă nouă care necesită atenție.” | `/inbox?requestId=<UUID>` |
| `SUGGESTION_SUBMITTED` | Utilizatorii activi autorizați să decidă Cererea | „Ai o sugestie nouă care necesită atenție.” | `/inbox?requestId=<UUID>` |
| `APPROVAL_REQUEST_APPROVED` | Autorul activ al Cererii | „Cererea ta de aprobare a fost aprobată.” | `/inbox?requestId=<UUID>` |
| `APPROVAL_REQUEST_REJECTED` | Autorul activ al Cererii | „Cererea ta de aprobare a fost respinsă.” | `/inbox?requestId=<UUID>` |
| `APPROVAL_FULFILLMENT_COMPLETED` | Autorul activ al Cererii | „Acțiunea pentru aprobarea ta a fost finalizată și verificată.” | `/inbox?requestId=<UUID>` |
| `SUGGESTION_ACCEPTED` | Autorul activ al Cererii | „Sugestia ta a fost acceptată.” | `/inbox?requestId=<UUID>` |
| `SUGGESTION_REJECTED` | Autorul activ al Cererii | „Sugestia ta a fost respinsă.” | `/inbox?requestId=<UUID>` |

Eligibilitatea destinatarilor este revalidată prin politicile backend canonice înainte de livrare. Dovezile istorice de livrare reală pentru cele opt tipuri Task inițiale rămân valabile în domeniul lor; tipurile extinse Task și Request au acoperire automată în source și nu trebuie prezentate ca acceptare live pentru o instanță neverificată.

## 3. Evenimente care nu produc Push

Sistemul nu trimite Web Push pentru:

- `MARK_SEEN`;
- simpla vizualizare a unei pagini;
- schimbări read/unread în Inbox;
- polling sau summary.

`task.resume` produce `TASK_RESUMED` pentru managerii operaționali autorizați, iar `request.created` produce unul dintre `APPROVAL_REQUEST_SUBMITTED`, `PROBLEM_REPORT_SUBMITTED` sau `SUGGESTION_SUBMITTED`, în funcție de tipul Cererii. În candidatul Android, preluarea, pornirea și conversația au evenimente Push create direct din informările personale noi. Evenimentele lifecycle istorice `task.acknowledge` și `task.start` rămân excluse din producerul generic. Inboxul păstrează starea citit/necitit independent de livrarea Push.

## 4. Arhitectură și flux

Fluxul generic este:

```text
business lifecycle
  -> lifecycle event în outbox_events
  -> eveniment derivat push.task.* sau push.request.*
  -> push_deliveries, câte unul pentru fiecare subscripție eligibilă
  -> worker claim/lease
  -> revalidare imediat înainte de trimitere
  -> web-push + VAPID
  -> service worker PWA
  -> notificare Android/browser
```

Pentru cele trei informări personale din candidatul Android, tranzacția care inserează rândurile noi în `manager_notifications` înregistrează direct câte un `push.task.*` în `outbox_events` când `WEB_PUSH_DELIVERY_ENABLED=true`. Legătura este ID-ul informării individuale. Workerul existent materializează livrările per subscripție. `TASK_ASSIGNMENT_NOTIFICATIONS_ENABLED` controlează generarea informărilor pentru preluare și pornire, iar `TASK_CONVERSATION_ENABLED` controlează disponibilitatea conversației. Citirea informării nu pornește livrarea.

Fluxul deadline este:

```text
tasks.due_at
  -> scanner periodic
  -> task.deadline_overdue
  -> push.task.deadline_overdue
  -> push_deliveries
  -> sender
```

Baza de date este sursa de adevăr. Nu există câte un timer în memorie pentru fiecare task. Ciclul generic rulează periodic, iar instanțele multiple se coordonează prin claim/lease în PostgreSQL.

Pentru fluxurile stabilizate, persistența lifecycle este atomică:

- `RESOLVE` persistă Taskul, Cererea sursă, notificarea managerială, auditul și evenimentul outbox în aceeași tranzacție;
- `CONFIRM_CLOSE` și `REOPEN` persistă Taskul, Cererea sursă, read-state-ul managerului care decide, auditul și evenimentul outbox în aceeași tranzacție;
- la închiderea unui Task de fulfillment, efectele de fulfillment și evenimentul lifecycle final fac parte din aceeași tranzacție.

Un eșec în oricare dintre aceste etape face rollback întregului flux stabilizat. Relația canonică dintre Task și Cererea sursă este `tasks.source_request_id`; fluxul atomic nu depinde de câmpul payload `request.assignedTaskId`.

În Inbox, notificarea `TASK_ADMIN_CLOSED` este considerată citită pentru managerul care a efectuat închiderea, inclusiv pentru înregistrările istorice fără read-state persistat. După selecția celei mai recente notificări per Task, un `TASK_RESOLVED` devine ne-unread pentru toți managerii când Taskul nu mai așteaptă verificarea — de exemplu după `CONFIRM_CLOSE` sau `REOPEN` — astfel încât un semnal depășit să nu reapară pentru managerii existenți sau viitori.

## 5. Cutover și protecția istoricului

Activarea inițială creează idempotent markerul:

- `event_type`: `push.cutover`;
- `deduplication_key`: `push.cutover.v1`.

Producerul procesează numai evenimente lifecycle produse după momentul cutover. Evenimentele existente anterior nu generează notificări retroactive. Scannerul deadline ignoră și termenele care erau deja expirate înainte de cutover.

Outboxul istoric nu trebuie republicat sau modificat retroactiv pentru activarea Push. Pentru cele trei tipuri personale noi, producerul înregistrează numai intențiile aferente informărilor inserate de tranzacția curentă, cu expirarea absolută calculată din timpul informării și `PUSH_TTL_SECONDS` (implicit 300 secunde). Workerul verifică expirarea înainte de materializare și înainte de trimitere. TTL-ul transmis providerului este limitat la timpul rămas. Mesajele și informările generate înainte de candidat sau în timpul revenirii la v21.3 își păstrează istoricul și starea de citire.

## 6. Modelul de date

Schema Push este introdusă aditiv prin migrarea v6.

### `push_subscriptions`

Tabela păstrează câte o înregistrare pentru fiecare adresă de livrare distinctă. Același dispozitiv poate folosi mai multe profiluri de browser și poate primi altă adresă după reinstalare.

- endpointul este unic global;
- fiecare endpoint are un singur owner `user_id` și nu poate fi reasociat altui utilizator;
- același utilizator poate avea mai multe dispozitive;
- starea este `active` sau inactive, fără ștergere necesară pentru dezabonare;
- sunt păstrate expirarea și metadatele sanitizate despre succesul/eșecul providerului;
- limita aprobată de Product Owner la 17 decembrie 2026 este de **20 de abonamente active, neexpirate, per cont** în DEV, Commercial și Barrels.
- RLS este activ;
- rolurile `anon` și `authenticated` nu au acces CRUD direct.

#### Gestionare automată

[Instalarea DEV din 17 decembrie 2026 și verificările tehnice](PUSH-LIFECYCLE-DEV-20261217.md) sunt consemnate separat. Product Owner a confirmat acceptarea fizică Push fără observații. DEV 4/4 PASS, Commercial 4/4 PASS, Barrels 4/4 PASS. Total **12/12 PASS**. [Rezultate pe instanțe](PUSH-LIFECYCLE-20261217.md).

API și Web folosesc aceeași constantă `maxActivePushSubscriptionsPerUser` din [contracte](https://github.com/BogdanCruceru/barrels-hub/blob/2de0785ae14d39f057118b500f4744f9ad06b45a/packages/contracts/src/index.ts). Validarea este pe server. Web reutilizează abonamentul local valid și confirmă activarea doar după `active: true`. La reînnoirea sesiunii, verificarea așteaptă înregistrarea în curs. Actualizarea PWA păstrează abonamentul existent.

În PostgreSQL, înregistrarea și reactivarea sunt serializate printr-o blocare tranzacțională per titular, obținută înaintea numărării la READ COMMITTED. Unicitatea globală a adresei și verificarea titularului împiedică preluarea între conturi. Reînregistrarea aceluiași abonament valid nu consumă alt loc, inclusiv la plafon. Al 21-lea abonament distinct este refuzat cu HTTP 409. Abonamentele valide nu sunt evacuate după vechime, inactivitate sau absența livrărilor.

Un termen explicit depășit exclude abonamentul din status, capacitate și livrare. O activare care ocupă un loc marchează în aceeași tranzacție celelalte abonamente explicit expirate ale aceluiași titular cu `EXPIRED`, păstrând istoricul. Lipsa unui termen nu dovedește expirarea. O adresă nouă nu identifică automat ce adresă veche ar fi înlocuit. Fără expirare sau un refuz definitiv, plafonul poate fi atins din nou. Nu există un worker nou de curățare sau o interfață manuală de administrare.

Cheile browserului și endpointurile nu se afișează în troubleshooting obișnuit și nu se includ în loguri.

### `push_deliveries`

Tabela păstrează un delivery pentru fiecare pereche eveniment Push–subscripție.

Statusurile sunt:

- `PENDING`;
- `PROCESSING`;
- `SENT`;
- `CANCELLED`;
- `PERMANENT_FAILURE`.

Controlul livrării folosește:

- `available_at` pentru programarea încercării următoare;
- `lease_owner` și `lease_expires_at` pentru ownership temporar și recovery;
- `attempt_count` și `last_attempt_at` pentru retry;
- constrângerea `UNIQUE(outbox_event_id, subscription_id)` pentru prevenirea materializării duplicate.

### `outbox_events`

`deduplication_key` oferă deduplicare persistentă pentru marker, deadline și evenimentele `push.task.*`.

Pentru un eveniment derivat Push, `published_at` se setează numai după ce nu mai există deliveries non-terminale. Statusurile terminale sunt `SENT`, `CANCELLED` și `PERMANENT_FAILURE`.

### `tasks`

`tasks.due_at` este sursa unică de adevăr pentru termen. Indexul parțial `tasks_due_at_active_idx` acoperă taskurile cu termen și status `ASSIGNED`, `ACKNOWLEDGED` sau `IN_PROGRESS`.

## 7. Idempotency și concurență

Protecțiile persistente sunt:

- evenimentul Push derivat din lifecycle folosește o cheie care include tipul sursă, ID-ul evenimentului sursă și destinatarul;
- cheia deadline include `taskId` și `dueAt` canonicalizat UTC;
- pentru cele trei tipuri personale, cheia persistentă `push.task.notice:<ID informare>` deduplică intenția per destinatar și eveniment real;
- un delivery este unic per eveniment Push și subscripție;
- două instanțe worker folosesc `FOR UPDATE SKIP LOCKED` la claim;
- claim-ul actualizează atomic statusul, lease-ul, momentul încercării și `attempt_count`.

Web Push nu oferă garanție absolută de livrare unică. Providerul poate accepta mesajul înainte ca aplicația să poată persista `SENT`. Pentru cele trei tipuri personale se reutilizează marcajul durabil `ASSIGNMENT_DISPATCH_STARTED`, înregistrat înainte de apelul providerului. Dacă rezultatul este incert, workerul păstrează dovada și împiedică retrimiterea automată după expirarea lease-ului. Confirmările de eșec urmează politica existentă de retry în limita TTL. Fiecare notificare are un tag stabil derivat din ID-ul evenimentului.

## 8. Revalidarea înainte de trimitere

Existența unui delivery nu este suficientă pentru trimitere. Imediat înainte de apelarea providerului, workerul revalidează:

- payloadul și versiunea evenimentului;
- existența și starea actuală a taskului;
- executantul/destinatarul curent;
- utilizatorul activ;
- subscripția activă, neexpirată și cu owner corect;
- rolul și accesul la locație pentru notificările manageriale;
- statusul și timestampul lifecycle așteptat;
- `dueAt` și starea deadline pentru notificările overdue.

Dacă oricare condiție nu mai este validă, delivery-ul devine `CANCELLED`, cu un cod de motiv, iar providerul nu este apelat. Pentru preluare se verifică suplimentar ciclul neîncheiat al atribuirii și destinatarul informării. Pentru pornire se aplică autoritatea managerială curentă, iar pentru mesaje se aplică participarea curentă la conversație, existența mesajului, expedierea de către alt utilizator și disponibilitatea conversației. Taskul, utilizatorul, cataloagele relevante și subscripția sunt blocate împreună cu verificarea și apelul limitat către provider. [Politica de permisiuni](https://github.com/BogdanCruceru/barrels-hub/blob/2de0785ae14d39f057118b500f4744f9ad06b45a/docs/PERMISSIONS.md)

## 9. Provider, retry și lease recovery

Rezultatele providerului sunt tratate astfel:

| Rezultat | Comportament |
|---|---|
| HTTP 2xx | Delivery `SENT`; subscripția primește metadate de succes. |
| HTTP 404/410 | Subscripția devine inactive; delivery `PERMANENT_FAILURE`. |
| HTTP 429 | Retry, respectând `Retry-After` când este disponibil. |
| HTTP 408 sau eroare de rețea | Retry. |
| HTTP 5xx | Retry. |
| Alte HTTP 4xx | `PERMANENT_FAILURE`. |
| Număr maxim de încercări atins | `PERMANENT_FAILURE`. |

Retry-ul folosește backoff exponențial cu jitter și limite configurabile. Un delivery rămas `PROCESSING` cu lease expirat poate fi recuperat de alt worker. Răspunsul brut al providerului, endpointul și cheile subscripției nu sunt expuse.

## 10. Subscripții stale și re-enrollment

Workerul existent tratează 404 și 410 drept refuzuri definitive. Marchează punctual `PROVIDER_GONE` și încheie livrarea cu `PERMANENT_FAILURE`. Retrimiterea aceleiași adrese invalidate nu o reactivează. Un abonament nou valid poate fi înscris în limita disponibilă. Un eșec temporar și epuizarea reîncercărilor unui mesaj nu invalidează abonamentul.

La un refuz de capacitate, verificați agregatele și motivele sanitizate. Nu eliminați înregistrări după vechime și nu resetați sesiunea sau permisiunile. Un conflict de titular, un abonament invalidat și un plafon atins au mesaje distincte. Un refuz necunoscut rămâne neconfirmat.

#### Revenire pentru versiunea DEV

API este compatibil cu Web anterior. La revenire, după reconcilierea operației, restaurați Web `6b593c70-129e-43ea-9fd4-ce18b948ab98` și apoi API `b4d993e0-f98c-422d-9f55-58ca8c5fa914` dacă este necesar, numai pe DEV. Păstrați selectorul `barrel-hub-dev` și configurația Push. API anterior reimpune limita 10 la o înscriere nouă, fără să șteargă abonamentele suplimentare. Revenirea codului nu inversează stările persistate. Verificați sănătatea serviciilor, integritatea și eligibilitatea abonamentelor, fără restaurare automată a bazei de date.

## 11. Logout și dispozitive partajate

Logoutul explicit încearcă, în această ordine:

1. dezabonarea backend;
2. `PushSubscription.unsubscribe()` în browser;
3. logoutul local, indiferent dacă una dintre operațiile de cleanup eșuează sau expiră.

Această regulă reduce riscul ca un telefon partajat să continue să primească notificările utilizatorului anterior. Endpointul tehnic de unsubscribe rămâne disponibil chiar dacă UI-ul nu oferă un buton manual de dezactivare.

## 12. Variabile de mediu

Valorile se configurează exclusiv în mediul serverului. Valorile sensibile nu se stochează în Git și nu se expun în frontend.

| Variabilă | Scop | Default confirmat în cod |
|---|---|---|
| `WEB_PUSH_ENABLED` | Permite enrollment-ul unui dispozitiv. | `false` |
| `WEB_PUSH_DELIVERY_ENABLED` | Master kill switch pentru producer, scanner, worker și sender. | `false` |
| `VAPID_PUBLIC_KEY` | Cheia publică folosită la enrollment și trimitere. | Fără default valid |
| `VAPID_PRIVATE_KEY` | Secret VAPID exclusiv server-side. | Fără default valid |
| `VAPID_SUBJECT` | Identitate `mailto:` sau URL `https:` valid. | Fără default valid |
| `PUSH_MAX_ATTEMPTS` | Numărul maxim de încercări per delivery. | `6` |
| `PUSH_SCAN_INTERVAL_SECONDS` | Intervalul ciclului producer/scanner/worker. | `30` secunde |
| `PUSH_DELIVERY_BATCH_SIZE` | Numărul maxim de elemente procesate într-un batch. | `50` |
| `PUSH_DELIVERY_LEASE_SECONDS` | Durata lease-ului unui worker. | `90` secunde |
| `PUSH_RETRY_BASE_SECONDS` | Baza backoff-ului de retry. | `30` secunde |
| `PUSH_RETRY_MAX_SECONDS` | Limita superioară a backoff-ului. | `3600` secunde |
| `PUSH_TTL_SECONDS` | TTL transmis providerului Web Push. | `300` secunde |

Valorile lipsă, goale, neîntregi sau nepozitive pentru parametrii numerici cad pe defaulturile de mai sus.

## 13. Securitate

- `VAPID_PRIVATE_KEY` există numai server-side și nu trebuie să ajungă în frontend sau Git.
- RLS este activ pentru `push_subscriptions` și `push_deliveries`.
- `anon` și `authenticated` nu au acces CRUD direct la aceste tabele.
- Endpointurile Push sunt protejate cu JWT.
- Body-ul de subscribe nu acceptă `userId`; ownerul este derivat din sesiunea autentificată.
- Un endpoint asociat utilizatorului A nu poate fi reasociat utilizatorului B.
- Endpointurile sunt validate ca URL HTTPS public; adresele locale/private sunt refuzate.
- Payloadul livrat browserului conține numai versiune, tip generic, ID de eveniment, ID de Task sau Cerere și URL allowlisted.
- Payloadul nu conține titlu task, descriere, locație, nume, PIN, JWT sau alte credentiale.
- `notificationclick` acceptă numai same-origin și exact `/tasks?taskId=<UUID>`, `/inbox?taskId=<UUID>` sau `/inbox?requestId=<UUID>`.
- PWA nu face runtime caching pentru `/api/*`, răspunsuri autentificate sau credentiale.

## 14. Kill switch și incident response

Dacă delivery produce probleme:

1. setează `WEB_PUSH_DELIVERY_ENABLED=false`;
2. aplică configurația prin restart/redeploy API dacă platforma o cere;
3. verifică faptul că producerul, scannerul și workerul nu mai rulează și că nu apar deliveries noi.

Enrollment-ul poate rămâne activ. Dacă problema afectează și înscrierea dispozitivelor, setează și `WEB_PUSH_ENABLED=false`.

În incident response nu se șterg subscripții, deliveries sau evenimente outbox. Datele se păstrează pentru audit și diagnostic.

## 15. Rollback

- Migrarea v6 este aditivă.
- Rollbackul operațional preferat folosește feature flags, în primul rând master kill switch-ul de delivery.
- Codul anterior poate ignora tabelele și coloanele Push.
- Un rollback normal nu folosește `DROP` sau `DELETE`.
- Backupurile bazei de date se păstrează și se verifică independent de feature flags.

## 16. PWA și service worker

Interfața folosește `vite-plugin-pwa` cu strategia `injectManifest` și un service worker custom.

- Strategia de update este `prompt`; utilizatorul alege când aplică versiunea nouă.
- Nu există reload automat agresiv sau `skipWaiting` automat la startup.
- Promptul de update este montat global și este disponibil inclusiv înainte de login.
- Precache-ul conține numai resurse statice produse de build: JavaScript, CSS, PNG, SVG, ICO și manifestul web.
- Fetch handlerul servește din cache numai căile precache-uite, same-origin și `GET`.
- `/api/*` este exclus explicit din cache.
- Service workerul conține handler-ele `push` și `notificationclick`.
- Notificările de Task folosesc numele produsului drept titlu generic; toate notificările folosesc iconul PWA din profilul de brand selectat la build/deployment.
- La click, aplicația navighează și focalizează un client existent sau deschide un client nou numai pentru o țintă allowlisted.
- Conversația folosește legătura autorizată spre Task cu `conversation=1`. Textul alertei este generic, iar detaliile se accesează după autentificare și verificarea accesului la Task.
- Candidatul Android folosește notificările de sistem și opțiunile audio implicite ale browserului. Sunetul și afișarea în fundal depind de permisiunile și setările Android. [Notification options](https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerRegistration/showNotification)

## 17. Monitoring și troubleshooting

Dacă o notificare nu ajunge:

1. confirmă existența evenimentului lifecycle sursă;
2. confirmă existența evenimentului derivat `push.task.*`;
3. confirmă că destinatarul are o subscripție activă;
4. confirmă existența delivery-ului;
5. verifică statusul delivery-ului;
6. verifică numai `last_status_code` și codul de eroare sanitizat;
7. pentru HTTP 410, folosește re-enrollment;
8. pentru HTTP 201 și `SENT` fără afișare pe telefon, verifică permisiunea Android/browser și service workerul;
9. verifică logurile pentru erori VAPID, retry, scanner sau worker;
10. nu crea multiple taskuri de test înainte de identificarea cauzei.

În troubleshooting obișnuit nu se selectează și nu se afișează endpointurile, cheile subscripției, payloadurile operaționale sau secretele.

## 18. Technical debt

Următoarele puncte trebuie adresate înainte de scalare sau de un pilot mare, dar nu blochează MVP-ul curent:

1. Garanția atomică documentată acoperă explicit `RESOLVE`, `CONFIRM_CLOSE`, `REOPEN` și închiderea fulfillment asociată. Alte fluxuri lifecycle trebuie evaluate și testate individual înainte de a li se atribui aceeași garanție.
2. Web Push este at-least-once: providerul poate accepta mesajul înainte ca baza de date să persiste `SENT`.
3. Eligibilitatea istorică exactă a managerilor nu poate fi reconstruită perfect dacă rolurile sau locațiile sunt schimbate ulterior.
4. Dacă browserul schimbă adresa fără o expirare explicită, invalidarea celei vechi poate fi observată abia la o livrare ulterioară.

## 19. Validarea cunoscută

Validările finale, fără date personale sau operaționale, includ:

- toate cele opt tipuri Push verificate în flux real;
- `TASK_REOPENED` verificat complet: source -> derived -> delivery `SENT`, acceptat HTTP 201;
- smoke-test PostgreSQL pentru `FOR UPDATE SKIP LOCKED`: PASS;
- recovery pentru lease expirat: PASS;
- protecție împotriva claim-urilor și deliveries duplicate: PASS;
- RLS și revocarea accesului direct: PASS;
- tratarea subscripției stale cu HTTP 410: PASS;
- scannerul automat pentru deadline: PASS.

## 20. Reguli operaționale esențiale

- Nu se activează delivery înainte de validarea separată a VAPID, cutover și datelor existente.
- Nu se trimit manual notificări prin ocolirea outboxului și a workerului.
- Nu se modifică manual subscripții sau deliveries pentru a forța un rezultat.
- Auditul production folosește interogări read-only și rezultate agregate/sanitizate.
- Feature flags sunt mecanismul standard pentru oprire și revenire operațională.


## Local candidate: justification-request Push — 2026-10-26

New manual unacknowledged-justification requests enqueue `push.task.justification_requested`
in the same transaction as their existing recipient Inbox notification. Retries of an
existing request do not enqueue again; there is no historical scan/backfill. The existing
v20 outbox/delivery tables, subscription selection, uniqueness, retries and provider-gone
handling are reused; no migration, VAPID/configuration or hosted change is part of this candidate.

Immediately before sending, the worker uses the current assignment-cycle delivery lock
and additionally locks/checks the request: UNACKNOWLEDGED_ASSIGNMENT, PENDING, current cycle,
correct recipient, active identity, current location and canonical Task read access. A response,
reassignment or access revocation that wins the lock prevents sending. A dispatch already
accepted by the provider cannot be recalled. Uncertain sends retain the existing no-automatic-resend
marker behavior. The public payload contains only version, type, event ID, task ID and a
same-origin `/tasks?taskId=...` deep link, never justification reasons or task descriptions.

Compatibility: publish the updated Web/service worker parser before enabling this API source
in a separately authorized release. Older service workers safely ignore the new notification
type, so API success alone does not prove Android acceptance. Existing notification types remain
compatible. Physical Android acceptance is PENDING. For rollback, return to the previous API
source to stop creation of this new event type (old workers ignore this type); existing Inbox
and other Push types remain supported. No database rollback is needed. Evaluate queued events
before a later re-upgrade; a code rollback does not delete or unsend them.

Local verification: 169 API tests across the focused Push/repository/justification Inbox files
(including five disposable PGlite transaction/eligibility tests), 47 Web Push parser/enrollment
tests, API/Web typecheck and builds passed. No real provider send or hosted test was executed.
PGlite checks real SQL/transactions but do not certify concurrent PostgreSQL lock waiting;
physical Android/provider acceptance remains a separate authorized release check.


## Development/Test release — 2026-10-26

The candidate above is now deployed at approved SHA `65acf2c14b43e8ccd784b80bb15262f99f2cba32`
on Web first, then API. Both deployments succeeded; physical Android justification-Push
acceptance was recorded as PENDING at that stage. See [release evidence and rollback](https://github.com/BogdanCruceru/barrels-hub/blob/2de0785ae14d39f057118b500f4744f9ad06b45a/docs/PUSH-JUSTIFICATION-DEVTEST-RELEASE-20261026.md).
