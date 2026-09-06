# Primul increment de cod

> Document istoric de planificare/decizii, păstrat pentru context; nu este runbook-ul operațional curent. Pentru implementare, permisiuni și deployment consultați [PROJECT-CURRENT-STATE](PROJECT-CURRENT-STATE.md) și documentele asociate. Afirmațiile de aici nu confirmă activarea sau siguranța unei funcții astăzi.

## Obiectiv

Primul increment produce o aplicație rulabilă în care un utilizator autentificat creează o cerere de tip problemă, aprobare sau sugestie, iar un manager autorizat o vede în inboxul locației sale.

Acest increment nu implementează încă întregul workflow, dar stabilește convențiile pe care se vor construi toate modulele următoare.

## 1. Scheletul proiectului

- workspace TypeScript;
- `apps/api` pentru NestJS;
- `apps/web` pentru React;
- `packages/contracts` pentru contractele partajate;
- configurare lint, format, typecheck și teste;
- Docker Compose pentru PostgreSQL și storage local compatibil S3;
- variabile de mediu validate;
- pipeline CI pentru lint, typecheck, teste și build.

## 2. Modulele implementate

### Identity

- autentificare prin identitate e-mail sau identificator de angajat + PIN;
- sesiune sau token cu rotație;
- endpoint `/me`;
- utilizator activ/inactiv;
- audit de autentificare.

### Organization

- organizație;
- divizii;
- locații;
- apartenența utilizatorului la locații;
- date seed pentru dezvoltare.

### Authorization

- roluri;
- permisiunile `incidents.create` și `incidents.read`;
- scope `OWN` și `LOCATION`;
- garduri aplicate în serviciu și repository.

### Audit

- eveniment append-only pentru autentificare și creare sesizare;
- correlation ID propagat de la HTTP la log și audit.

### Work Requests

- entitatea comună `WorkRequest` cu tip și status inițial;
- extensie `Incident` pentru tipul problemă;
- extensie simplă pentru aprobare și sugestie;
- cod lizibil generat pe server;
- endpoint `/requests` de creare idempotent;
- endpoint listă filtrat după scope;
- endpoint detaliu;
- eveniment `request.created` în outbox.

## 3. Interfața implementată

- login;
- pagina Acasă minimală;
- formular „Raportează o problemă”;
- formulare „Solicită o aprobare” și „Trimite o sugestie”;
- confirmare cu numărul sesizării;
- „Sesizările mele” pentru angajat;
- „Inbox sesizări noi” pentru manager;
- stări de loading, listă goală, eroare și lipsă de acces.

## 4. Date seed

Mediul local conține:

- organizația Barrels;
- locațiile Barrels Pub, Restaurant Nava și Corner Pub;
- un utilizator fictiv pentru fiecare rol relevant și locație;
- un Location Manager fictiv pentru fiecare locație;
- un manager central;
- tipurile `Problemă`, `Aprobare` și `Sugestie`;
- categorii tehnice fictive până la validarea catalogului real;
- minimum zece sesizări de test.

Persoanele sunt fictive, iar locațiile corespund pilotului confirmat.

## 5. Teste obligatorii

- un angajat poate crea numai pentru o locație permisă;
- un angajat vede propriile sesizări;
- managerul vede sesizările locației sale;
- managerul nu vede altă locație fără scope;
- utilizatorul inactiv nu se autentifică;
- aceeași cheie de idempotency produce o singură sesizare;
- crearea sesizării scrie audit și outbox în aceeași tranzacție;
- codul sesizării este unic;
- payloadurile invalide produc erori standardizate;
- fișierele nu sunt incluse în acest increment, dar contractul permite adăugarea lor ulterior.

## 6. Demonstrația de final

1. Angajatul din `Barrels Pub` se autentifică prin PIN.
2. Creează o raportare de problemă tehnică.
3. Primește codul sesizării.
4. Sesizarea apare în lista sa.
5. Location Manager-ul Barrels Pub o vede în inbox.
6. Location Manager-ul Restaurant Nava nu o vede.
7. Auditul arată actorul și crearea.
8. Retrimiterea aceleiași cereri nu produce duplicat.

## 7. Condiții pentru pornire

Pot fi folosite temporar date fictive, însă înainte de implementarea SLA și workflow trebuie validate:

- furnizorul identității e-mail;
- diviziile și departamentele reale;
- categoriile din interiorul fiecărui tip de cerere;
- regulile de blocare și resetare PIN;
- politica de acces între locații.
