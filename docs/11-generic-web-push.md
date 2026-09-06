# Generic Web Push

> Referință de subsistem. Pentru starea curentă și autorizarea destinatarilor consultați [PROJECT-CURRENT-STATE](PROJECT-CURRENT-STATE.md) și [PERMISSIONS](PERMISSIONS.md). Rutarea largă pe roluri din etapele inițiale nu înlocuiește politicile canonice actuale pentru Taskuri, Cereri și aprobări linked. Activarea live se verifică separat.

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

Titlul generic afișat de service worker este `Barrels Hub`. Payloadurile nu includ titlul, descrierea, locația sau alte date operaționale ale taskului.

| Tip | Destinatar | Text | URL permis |
|---|---|---|---|
| `TASK_ASSIGNED` | Executantul nou | „Ai primit un task nou.” | `/tasks?taskId=<UUID>` |
| `TASK_REASSIGNED` | Noul executant | „Ți-a fost reatribuit un task.” | `/tasks?taskId=<UUID>` |
| `TASK_DEADLINE_OVERDUE` | Executantul curent | „Un task atribuit ție are termenul depășit.” | `/tasks?taskId=<UUID>` |
| `TASK_BLOCKED` | Executive Manager și Division Manager activi, eligibili și cu acces la locație | „Un task blocat necesită atenția ta.” | `/tasks?taskId=<UUID>` |
| `TASK_RESOLVED` | Managerii activi eligibili pentru verificare conform rolului și locației, inclusiv excepția de self-verification pentru Executive Manager | „Un task raportat ca rezolvat așteaptă verificarea.” | `/inbox?taskId=<UUID>` |
| `TASK_REOPENED` | Executantul curent | „Un task a fost redeschis și necesită atenție.” | `/tasks?taskId=<UUID>` |
| `TASK_CLOSED` | Executantul curent | „Rezolvarea unui task a fost confirmată.” | `/tasks?taskId=<UUID>` |
| `TASK_ADMIN_CLOSED` | Executantul curent | „Un task a fost închis administrativ.” | `/tasks?taskId=<UUID>` |

Toate cele opt tipuri au fost validate într-un flux real, de la evenimentul sursă până la livrarea acceptată de provider și afișarea pe telefon.

## 3. Evenimente care nu produc Push

Sistemul nu trimite Web Push pentru:

- `MARK_SEEN`;
- `task.acknowledge`;
- `task.start`;
- `task.resume`;
- simpla vizualizare a unei pagini;
- schimbări read/unread în Inbox;
- polling sau summary;
- `request.created`.

Aceste excluderi sunt intenționate pentru a limita notification fatigue. Inboxul din aplicație și Web Push rămân mecanisme distincte.

## 4. Arhitectură și flux

Fluxul generic este:

```text
business lifecycle
  -> lifecycle event în outbox_events
  -> eveniment derivat push.task.*
  -> push_deliveries, câte unul pentru fiecare subscripție eligibilă
  -> worker claim/lease
  -> revalidare imediat înainte de trimitere
  -> web-push + VAPID
  -> service worker PWA
  -> notificare Android/browser
```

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

## 5. Cutover și protecția istoricului

Activarea inițială creează idempotent markerul:

- `event_type`: `push.cutover`;
- `deduplication_key`: `push.cutover.v1`.

Producerul procesează numai evenimente lifecycle produse după momentul cutover. Evenimentele existente anterior nu generează notificări retroactive. Scannerul deadline ignoră și termenele care erau deja expirate înainte de cutover.

Outboxul istoric nu trebuie republicat sau modificat retroactiv pentru activarea Push.

## 6. Modelul de date

Schema Push este introdusă aditiv prin migrarea v6.

### `push_subscriptions`

Tabela păstrează câte o subscripție per browser/dispozitiv:

- endpointul este unic global;
- fiecare endpoint are un singur owner `user_id` și nu poate fi reasociat altui utilizator;
- același utilizator poate avea mai multe dispozitive;
- starea este `active` sau inactive, fără ștergere necesară pentru dezabonare;
- sunt păstrate expirarea și metadatele sanitizate despre succesul/eșecul providerului;
- există o limită operațională de 10 subscripții active per utilizator;
- RLS este activ;
- rolurile `anon` și `authenticated` nu au acces CRUD direct.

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
- un delivery este unic per eveniment Push și subscripție;
- două instanțe worker folosesc `FOR UPDATE SKIP LOCKED` la claim;
- claim-ul actualizează atomic statusul, lease-ul, momentul încercării și `attempt_count`.

Web Push oferă semantică at-least-once, nu exact-once absolut. Providerul poate accepta mesajul înainte ca aplicația să poată persista `SENT`.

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

Dacă oricare condiție nu mai este validă, delivery-ul devine `CANCELLED`, cu un cod de motiv, iar providerul nu este apelat.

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

HTTP 410 înseamnă că subscripția providerului este stale/gone. Comportamentul verificat este:

1. subscripția backend devine inactive;
2. delivery-ul devine `PERMANENT_FAILURE`;
3. utilizatorul parcurge fluxul normal de re-enrollment, de regulă după logout/login;
4. utilizatorul reactivează notificările dacă interfața afișează enrollment.

Nu se reactivează manual rows în baza de date și nu se reasociază endpointul unui alt utilizator.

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
- Payloadul livrat browserului conține numai versiune, tip generic, ID de eveniment, ID de task și URL allowlisted.
- Payloadul nu conține titlu task, descriere, locație, nume, PIN, JWT sau alte credentiale.
- `notificationclick` acceptă numai same-origin și exact `/tasks?taskId=<UUID>` sau `/inbox?taskId=<UUID>`.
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
- Notificările folosesc iconul Barrels din PWA.
- La click, aplicația navighează și focalizează un client existent sau deschide un client nou numai pentru o țintă allowlisted.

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

1. Unele mutații business și append-urile audit/outbox nu sunt încă executate într-o singură tranzacție. Un update business poate reuși, iar append-ul outbox poate eșua.
2. Web Push este at-least-once: providerul poate accepta mesajul înainte ca baza de date să persiste `SENT`.
3. Eligibilitatea istorică exactă a managerilor nu poate fi reconstruită perfect dacă rolurile sau locațiile sunt schimbate ulterior.
4. Limita de subscripții active per utilizator poate necesita serializare mai strictă pentru cereri perfect simultane.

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
