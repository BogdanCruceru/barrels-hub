# Roluri și permisiuni

## AI v1.1 — candidat local

Un cont activ poate evalua numai răspunsul eligibil emis pentru propria identitate. Administrare → Asistent AI cere rolul Executive Manager în API și afișează numai statistici publicabile. Copierea folosește proiecțiile aprobate de server. [Politica de acces și minimizare](AI-ASSISTANT-V11-FEEDBACK-COPY.md#autorizare-și-confidențialitate)

> Document istoric de planificare/decizii, păstrat pentru context; nu este runbook-ul operațional curent. Pentru implementare, permisiuni și deployment consultați [PROJECT-CURRENT-STATE](PROJECT-CURRENT-STATE.md) și documentele asociate. Afirmațiile de aici nu confirmă activarea sau siguranța unei funcții astăzi.

## 1. Model de autorizare

Accesul este determinat de:

`permisiune + scop organizațional + relația cu înregistrarea`

Exemple:

- un angajat poate vedea sesizările create de el;
- un tehnician poate vedea taskurile asignate lui sau echipei sale;
- un manager poate vedea sesizările locației sale;
- conducerea poate vedea toate locațiile autorizate;
- un furnizor extern vede numai taskurile repartizate organizației sale.

Rolurile nu sunt folosite ca simple etichete globale.

### Manager Authority · Slice 1, candidat local

Pentru `PROBLEM_REPORT`, API-ul consideră separat rolul, accesul explicit la locație, apartenența și responsabilitatea managerială. Executive Manager poate atribui în locațiile sale active. Location Manager are nevoie și de un scope activ pentru întreaga locație, cu divizie nulă. Division Manager are nevoie de un scope activ pentru perechea exactă locație–divizie. Atribuirea cere o asociere activă cu divizia și un executant activ cu acces la locație și membership activ pentru perechea aleasă. Autoatribuirea urmează aceeași eligibilitate.

Un cont poate primi granturi complete pentru mai multe perechi. Un grant Location Manager în B permite diviziile eligibile din B. Un grant Division Manager pentru Financiar Contabil în A permite acea divizie în A. Împreună, granturile permit ambele operațiuni în aria fiecăruia. Trimiterea se revalidează în tranzacție, inclusiv în sesiunile deschise în timpul revocării accesului.

Triajul și vizibilitatea cererilor în afara raportului propriu, administrarea, rapoartele și tranzițiile Taskurilor folosesc politicile actuale ale fiecărui endpoint.

### Manager Authority · Slice 2, candidat local

Raportorul își citește propriile probleme în locațiile la care are acces. Executive Manager și Location Manager păstrează autoritatea aplicabilă și primesc în triaj inclusiv problemele fără divizie. O problemă rutată este disponibilă și contului cu rol Division Manager și grant activ pentru perechea exactă locație–divizie. Sunt necesare accesul explicit la locație și asocierea activă a diviziei. Granturile complete se cumulează pe fiecare pereche.

Pentru o problemă neatribuită, Division Manager poate atribui numai în divizia curentă de triaj sau poate redirecționa către altă divizie activă a aceleiași locații. Redirecționarea schimbă aria managerială a cererii. Raportorul și ceilalți manageri își păstrează accesul aferent granturilor aplicabile. Istoricul și atașamentele `REPORT` urmează dreptul curent de citire a cererii. Aprobările, sugestiile, Informările, drepturile Task și administrarea păstrează politicile proprii.

## 2. Scopuri de acces

| Scop | Descriere |
|---|---|
| `OWN` | Înregistrări create de utilizator sau asignate lui. |
| `TEAM` | Înregistrările echipelor din care face parte. |
| `LOCATION` | O locație. |
| `LOCATION_SET` | Un set explicit de locații. |
| `DIVISION` | Toate locațiile dintr-o divizie. |
| `DEPARTMENT` | Un departament dintr-o locație. |
| `ORGANIZATION` | Toate locațiile organizației. |
| `EXTERNAL_ASSIGNMENT` | Numai înregistrările repartizate furnizorului extern. |

## 3. Roluri confirmate și profiluri de acces

| Rol Barrels | Profil inițial propus | Scope uzual |
|---|---|---|
| Executive Manager | Conducere operațională | Organizație |
| Division Manager | Manager multi-locație | Divizie |
| Location Manager | Manager locație | Locație |
| Department Manager | Manager departament | Departament |
| Staff | Angajat operațional | Propriu + locație limitată |
| Cashier | Angajat operațional/casierie | Propriu + locație limitată |
| Warehouse Staff | Executant depozit | Echipă/departament |
| Accounting | Specialist financiar | Organizație sau set de locații |
| Technical | Executant tehnic | Echipă + locații asignate |
| Marketing | Specialist marketing | Organizație sau set de locații |
| External Partner | Furnizor extern | Numai asignări externe |

Rolurile nu codifică direct toate drepturile. Ele sunt compuse din permisiuni atomice și scope, astfel încât același rol să poată avea acces diferit în locații diferite.

## 4. Profiluri operaționale folosite în matrice

| Rol | Responsabilitate principală |
|---|---|
| Angajat | Raportează și urmărește propriile sesizări. |
| Manager locație | Triază, repartizează, verifică și monitorizează locația. |
| Dispecer central | Gestionează cozi și repartizări pentru mai multe locații. |
| Executant/tehnician | Lucrează taskurile atribuite. |
| Operațiuni centrale | Monitorizează și intervine la nivel organizațional. |
| Administrator | Configurează utilizatori, roluri și module. |
| Auditor/Conducere | Citește date, audit și rapoarte fără modificări operaționale. |
| Furnizor extern | Lucrează numai taskurile repartizate lui. |

## 5. Matrice inițială

Legenda: `P` permis, `S` permis numai în scop, `-` nepermis.

| Acțiune | Angajat | Manager | Dispecer | Executant | Operațiuni | Admin | Auditor | Furnizor |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Creează sesizare | P | P | P | P | P | P | - | S |
| Citește sesizare | S | S | S | S | S | P | S | S |
| Triază | - | S | S | - | S | P | - | - |
| Schimbă prioritatea | - | S | S | - | S | P | - | - |
| Repartizează echipă | - | S | S | - | S | P | - | - |
| Recomandă responsabil | S | S | S | S | S | P | - | - |
| Atribuie direct responsabil | - | - | - | - | S | P | - | - |
| Aprobă recomandare de atribuire | - | - | - | - | S | P | - | - |
| Creează task | - | S | S | S | S | P | - | - |
| Preia task | - | S | S | S | S | P | - | S |
| Actualizează task | - | S | S | S | S | P | - | S |
| Marchează rezolvat | - | S | S | S | S | P | - | S |
| Verifică rezolvarea | - | S | S | - | S | P | - | - |
| Redeschide | S | S | S | - | S | P | - | - |
| Anulează | - | S | S | - | S | P | - | - |
| Exportă | - | S | S | - | S | P | S | - |
| Configurează modul | - | - | - | - | - | P | - | - |
| Citește audit | - | S | S | - | S | P | S | - |

Matricea este o bază de lucru, nu configurația finală.

## 6. Permisiuni atomice propuse

- `incidents.create`;
- `incidents.read`;
- `incidents.triage`;
- `incidents.assign`;
- `incidents.change_priority`;
- `incidents.resolve`;
- `incidents.verify`;
- `incidents.close`;
- `incidents.reopen`;
- `incidents.cancel`;
- `incidents.export`;
- `approvals.submit`;
- `approvals.read`;
- `approvals.decide`;
- `suggestions.submit`;
- `suggestions.review`;
- `tasks.create`;
- `tasks.read`;
- `tasks.assign`;
- `assignments.propose`;
- `assignments.approve`;
- `assignments.reject`;
- `tasks.update`;
- `tasks.complete`;
- `tasks.cancel`;
- `comments.create`;
- `attachments.create`;
- `audit.read`;
- `module_config.read`;
- `module_config.write`;
- `module_config.publish`;
- `users.manage`;
- `roles.manage`;
- `locations.manage`.

## 7. Reguli de securitate

În implementarea curentă, permisiunea `users.manage` este disponibilă numai pentru Executive Manager. Ecranul de administrare permite gestionarea rolurilor, locațiilor, stării contului și resetării credențialelor. Schimbările sunt persistate și auditate; protecția este aplicată atât în interfață, cât și în API.

- administratorii folosesc autentificare multifactor;
- autentificarea cu PIN este limitată la conturile configurate explicit și este protejată prin throttling și blocare temporară;
- sesiunile pot fi revocate central;
- conturile inactive nu pot autentifica;
- atașamentele sunt accesate prin linkuri temporare;
- fiecare query operațional aplică scopul de acces;
- operațiunile administrative sensibile solicită reconfirmare;
- exporturile sunt auditate;
- schimbarea rolurilor și permisiunilor este auditată;
- furnizorii externi nu văd comentarii interne marcate ca private;
- datele nu sunt șterse definitiv prin interfața operațională;
- politicile la nivel de rând din baza de date pot fi folosite ca protecție suplimentară, nu ca unic mecanism de autorizare.
