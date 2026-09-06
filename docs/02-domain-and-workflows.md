# Domeniu și workflow-uri

> Document istoric de planificare/decizii, păstrat pentru context; nu este runbook-ul operațional curent. Pentru implementare, permisiuni și deployment consultați [PROJECT-CURRENT-STATE](PROJECT-CURRENT-STATE.md) și documentele asociate. Afirmațiile de aici nu confirmă activarea sau siguranța unei funcții astăzi.

## 1. Limbaj comun

| Termen | Definiție |
|---|---|
| Cerere operațională | Înregistrarea comună pentru o problemă, solicitare de aprobare sau sugestie. |
| Sesizare | Înregistrarea unei probleme, nevoi sau neconformități observate. |
| Task | Acțiune executabilă, cu responsabil și termen. |
| Triere | Clasificarea și direcționarea unei sesizări noi. |
| Responsabil | Persoana care răspunde de executarea unui task. |
| Echipă responsabilă | Grupul care deține coada de lucru până la asignarea individuală. |
| SLA de răspuns | Durata maximă până la prima acțiune relevantă. |
| SLA de rezolvare | Durata maximă până la marcarea ca rezolvată. |
| Dovadă | Fotografie, document, explicație, cost sau alt element solicitat la finalizare. |
| Verificare | Confirmarea că rezolvarea este reală și suficientă. |
| Escaladare | Acțiune automată declanșată de risc sau depășirea unui termen. |
| Blocaj | Motiv temporar care împiedică executarea taskului. |
| Activitate | Eveniment cronologic din istoricul unei sesizări sau al unui task. |

## 2. Tipurile de cerere și relația cu taskurile

`WorkRequest` este înregistrarea comună folosită pentru identificator, autor, locație, comentarii, fișiere și audit. Tipul determină formularul și workflow-ul:

- `PROBLEM_REPORT` — raportare problemă;
- `APPROVAL_REQUEST` — solicitare de aprobare;
- `SUGGESTION` — sugestie.

Taskurile rămân entități separate. Problemele și sugestiile acceptate pot genera taskuri. O aprobare poate genera taskuri după decizie.

```mermaid
erDiagram
    WORK_REQUEST ||--o| INCIDENT : specializeaza
    WORK_REQUEST ||--o| APPROVAL_REQUEST : specializeaza
    WORK_REQUEST ||--o| SUGGESTION : specializeaza
    WORK_REQUEST ||--o{ TASK : genereaza
    WORK_REQUEST ||--o{ COMMENT : contine
    WORK_REQUEST ||--o{ ATTACHMENT : ataseaza
    WORK_REQUEST ||--o{ ACTIVITY_EVENT : auditeaza
    TASK ||--o{ COMMENT : contine
    TASK ||--o{ ATTACHMENT : ataseaza
    TASK ||--o{ ACTIVITY_EVENT : auditeaza
    LOCATION ||--o{ WORK_REQUEST : origine
    TEAM ||--o{ WORK_REQUEST : detine
    USER ||--o{ TASK : executa
    CATEGORY ||--o{ WORK_REQUEST : clasifica
    SLA_POLICY ||--o{ WORK_REQUEST : controleaza
```

Reguli:

- o cerere poate exista fără task cât timp este în triere sau analiză;
- o sesizare poate genera mai multe taskuri;
- un task independent are `sourceIncidentId = null`;
- închiderea sesizării nu este permisă cât timp există taskuri obligatorii nefinalizate;
- anularea unui task nu închide automat sesizarea;
- ștergerea definitivă a sesizărilor și taskurilor nu este disponibilă utilizatorilor operaționali.

## 3. Workflow-ul raportării unei probleme

### Stări canonice

| Cod intern | Etichetă inițială | Semnificație |
|---|---|---|
| `NEW` | Nouă | A fost înregistrată și nu a fost triată. |
| `AWAITING_TRIAGE` | În așteptarea triajului | Nu are încă o propunere activă de responsabil. |
| `AWAITING_ASSIGNMENT_APPROVAL` | Așteaptă aprobarea atribuirii | Are un responsabil recomandat, dar atribuirea nu este încă activă. |
| `TRIAGE` | În triere | Este verificată și clasificată. |
| `ASSIGNED` | Repartizată | Are echipă responsabilă și, opțional, executant. |
| `IN_PROGRESS` | În rezolvare | Există activitate de rezolvare. |
| `WAITING` | În așteptare | Este blocată de informații, furnizor, piesă sau aprobare. |
| `RESOLVED` | Rezolvată | Executantul declară rezolvarea și furnizează dovezile cerute. |
| `VERIFIED` | Verificată | Un utilizator autorizat confirmă rezolvarea. |
| `CLOSED` | Închisă | Procesul operațional s-a terminat. |
| `REOPENED` | Redeschisă | Verificarea a eșuat sau problema a reapărut. |
| `CANCELLED` | Anulată | Nu trebuie continuată, cu motiv obligatoriu. |

### Tranziții inițiale

```mermaid
stateDiagram-v2
    [*] --> AWAITING_TRIAGE
    [*] --> AWAITING_ASSIGNMENT_APPROVAL
    AWAITING_TRIAGE --> ASSIGNED
    AWAITING_ASSIGNMENT_APPROVAL --> ASSIGNED
    AWAITING_ASSIGNMENT_APPROVAL --> AWAITING_TRIAGE: recomandare respinsă
    AWAITING_TRIAGE --> TRIAGE
    TRIAGE --> ASSIGNED
    TRIAGE --> CANCELLED
    ASSIGNED --> IN_PROGRESS
    ASSIGNED --> WAITING
    IN_PROGRESS --> WAITING
    WAITING --> IN_PROGRESS
    IN_PROGRESS --> RESOLVED
    RESOLVED --> VERIFIED
    RESOLVED --> REOPENED
    VERIFIED --> CLOSED
    VERIFIED --> REOPENED
    REOPENED --> TRIAGE
    CLOSED --> REOPENED
```

### Garduri de business

- recomandarea unui responsabil nu reprezintă o atribuire activă;
- Executive Manager atribuie direct în organizație, iar Division Manager în divizia sa;
- pentru celelalte roluri, recomandarea intră în `AWAITING_ASSIGNMENT_APPROVAL`;
- aprobarea unuia dintre Executive Manager sau Division Manager este suficientă;
- respingerea recomandării necesită motiv și mută problema în `AWAITING_TRIAGE`, fără a respinge problema;
- aprobarea sau atribuirea directă generează un task separat și mută problema în `ASSIGNED`;
- `AWAITING_TRIAGE → TRIAGE`: necesită actor cu drept de triere;
- `TRIAGE → ASSIGNED`: necesită categorie, locație, echipă și SLA;
- `IN_PROGRESS → RESOLVED`: necesită câmpurile și dovezile configurate;
- `RESOLVED → VERIFIED`: actorul trebuie să aibă drept de verificare și să nu fie blocat de politica de separare a responsabilităților;
- `VERIFIED → CLOSED`: poate fi automat sau manual, în funcție de configurație;
- orice anulare și redeschidere necesită motiv;
- fiecare tranziție produce un eveniment de domeniu și o înregistrare de audit.

Etichetele pot fi personalizate, dar codurile canonice rămân stabile pentru raportare.

## 4. Workflow-ul solicitării de aprobare

Flux inițial simplificat:

`SUBMITTED → IN_REVIEW → APPROVED / REJECTED / CANCELLED`

Reguli:

- solicitantul precizează ce decizie cere și justificarea;
- aprobatorul este determinat de configurație și scope;
- aprobarea și respingerea necesită actor autorizat;
- respingerea necesită motiv;
- decizia este imuabilă în audit;
- modificarea după depunere creează o versiune nouă sau cere retrimitere;
- aprobarea poate genera un task de execuție.

Pragurile financiare și aprobările în lanț sunt în afara MVP-ului.

## 5. Workflow-ul sugestiei

Flux inițial:

`SUBMITTED → UNDER_REVIEW → ACCEPTED / REJECTED → IMPLEMENTED`

O sugestie acceptată poate genera unul sau mai multe taskuri. Respingerea necesită motiv vizibil solicitantului, dacă politica nu marchează motivul ca intern.

## 6. Workflow-ul taskului

| Cod intern | Etichetă inițială |
|---|---|
| `ASSIGNED` | Așteaptă preluarea |
| `ACKNOWLEDGED` | Preluat |
| `IN_PROGRESS` | În lucru |
| `BLOCKED` | Blocat |
| `RESOLVED` | Rezolvat |
| `CANCELLED` | Anulat |

Reguli:

- un task activ trebuie să aibă echipă sau responsabil;
- taskul nou este semnalat responsabilului pe pagina Acasă și prin badge în navigație;
- responsabilul confirmă preluarea înainte de a începe lucrul;
- numai responsabilul poate executa tranzițiile operaționale ale taskului;
- `BLOCKED` necesită motiv și, opțional, dată estimată de deblocare;
- `RESOLVED` necesită explicația intervenției și dovadă dacă aceasta este obligatorie;
- starea problemei sursă se sincronizează cu `IN_PROGRESS`, `BLOCKED` și `RESOLVED`;
- `BLOCKED` și `RESOLVED` generează notificări operaționale pentru managerii autorizați din scope;
- starea citit/necitit a unei notificări este individuală pentru fiecare manager;
- managerul confirmă rezolvarea și închide problema sau o respinge și redeschide taskul;
- redeschiderea necesită motiv, reactivează taskul în `IN_PROGRESS` și îl marchează din nou ca nevizualizat pentru responsabil;
- responsabilul nu își poate verifica propria rezolvare;
- doar rolurile autorizate pot anula sau redeschide;
- un task rezolvat poate fi redeschis prin revenire la `IN_PROGRESS`, cu motiv și audit.

## 7. Prioritate și severitate

MVP-ul separă două concepte:

- **severitate observată** — impactul raportat de angajat;
- **prioritate operațională** — ordinea de lucru stabilită la triere.

Priorități inițiale:

| Prioritate | Exemplu de interpretare |
|---|---|
| P1 Critică | Pericol, locație oprită sau pierdere majoră imediată. |
| P2 Ridicată | Funcție importantă degradată, fără oprire totală. |
| P3 Normală | Impact limitat, activitatea poate continua. |
| P4 Scăzută | Îmbunătățire sau problemă cosmetică. |

Definițiile și SLA-urile finale trebuie validate de operațiuni.

## 8. SLA

O politică SLA conține:

- prioritate;
- program de lucru și fus orar;
- durată până la prima reacție;
- durată până la rezolvare;
- praguri de avertizare;
- destinatarii escaladării;
- reguli de pauză pentru starea `WAITING`;
- zile nelucrătoare și excepții sezoniere.

Timpii sunt calculați de un serviciu comun. Datele limită calculate se salvează pe sesizare pentru trasabilitate, împreună cu versiunea politicii folosite.

## 9. Evenimente de domeniu

MVP-ul publică cel puțin:

- `incident.created`;
- `incident.triaged`;
- `incident.assigned`;
- `incident.status_changed`;
- `incident.sla_warning`;
- `incident.sla_breached`;
- `incident.resolved`;
- `incident.verified`;
- `incident.closed`;
- `incident.reopened`;
- `approval_request.submitted`;
- `approval_request.approved`;
- `approval_request.rejected`;
- `suggestion.submitted`;
- `suggestion.accepted`;
- `suggestion.rejected`;
- `task.created`;
- `task.assigned`;
- `task.blocked`;
- `task.completed`;
- `comment.added`;
- `attachment.added`.

Evenimentele sunt scrise tranzacțional într-un outbox și procesate asincron pentru notificări și analitice.

## 10. Câmpuri personalizate

Categoriile pot declara câmpuri de tip:

- text scurt;
- text lung;
- număr;
- dată;
- opțiune unică;
- opțiuni multiple;
- utilizator;
- locație;
- fotografie sau document;
- boolean.

Schema este versionată. Valorile personalizate se păstrează separat de coloanele relaționale esențiale. Câmpuri precum locația, statusul, prioritatea, responsabilul și termenele nu devin câmpuri arbitrare.
