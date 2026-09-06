# Scopul MVP — Taskuri & sesizări

> Document istoric de planificare/decizii, păstrat pentru context; nu este runbook-ul operațional curent. Pentru implementare, permisiuni și deployment consultați [PROJECT-CURRENT-STATE](PROJECT-CURRENT-STATE.md) și documentele asociate. Afirmațiile de aici nu confirmă activarea sau siguranța unei funcții astăzi.

## 1. Obiectiv

MVP-ul mută sesizările operaționale din conversații informale într-un proces urmărit de la raportare până la verificarea rezolvării.

Pilotul trebuie să demonstreze că:

- un angajat poate raporta rapid o problemă de pe telefon;
- fiecare problemă primește responsabil și termen;
- managerii văd imediat blocajele și întârzierile;
- rezolvarea este susținută de dovezi și istoric;
- administratorii pot adapta modulul pe locații fără modificări de cod pentru cazurile uzuale.

## 2. Utilizatorii pilotului

- angajat care raportează;
- manager de locație;
- dispecer sau coordonator central;
- executant intern, de exemplu tehnician;
- administrator de sistem;
- conducere sau auditor, cu acces de citire.

Furnizorul extern este prevăzut în modelul de permisiuni, dar poate fi amânat după pilot dacă nu există un caz real imediat.

Product Owner-ul confirmat este **Bogdan Cruceru**. Locațiile pilot sunt **Barrels Pub**, **Restaurant Nava** și **Corner Pub**.

## 3. Tipuri de cereri pilot

Pilotul va valida trei puncte de intrare:

1. **Raportează o problemă** — problemă tehnică, operațională sau neconformitate.
2. **Solicită o aprobare** — solicitare care necesită o decizie explicită.
3. **Trimite o sugestie** — idee care trebuie evaluată și poate genera un task.

Acestea sunt tipuri de cerere, nu categorii. De exemplu, „Tehnic” și „Operațional” sunt categorii în interiorul tipului „Raportează o problemă”.

## 4. Funcționalități obligatorii

### Nucleu comun

- autentificare;
- utilizatori activi/inactivi;
- organizație, locații, departamente și echipe;
- roluri și scopuri de acces;
- fișiere și fotografii;
- notificări în aplicație și e-mail;
- jurnal de audit;
- configurare versionată;
- feature flags pentru activare pe locații pilot.

### Sesizări

- creare manuală de pe telefon sau desktop;
- selectarea tipului: problemă, aprobare sau sugestie;
- locație precompletată din profil;
- categorie, descriere, prioritate observată și atașamente;
- salvare locală și reluare dacă trimiterea eșuează;
- număr unic și confirmare de înregistrare;
- triere, clasificare și repartizare;
- comentarii, mențiuni și urmăritori;
- termene de răspuns și rezolvare;
- escaladări;
- rezolvare cu dovadă;
- verificare, închidere și redeschidere;
- istoric complet;
- filtre, căutare și export.

Pentru aprobări, MVP-ul oferă o decizie simplă aprobat/respins, cu motiv și audit. Fluxurile multi-nivel, pragurile financiare și delegarea avansată nu fac parte din acest MVP.

### Taskuri

- creare independentă sau dintr-o sesizare;
- responsabil individual sau echipă;
- termen și prioritate;
- checklist opțional;
- status: de făcut, în lucru, blocat, finalizat sau anulat;
- motiv obligatoriu pentru blocare și anulare;
- dovadă de finalizare configurabilă;
- legătură cu sesizarea sursă.

### Administrare

- categorii și subcategorii;
- câmpuri personalizate controlate;
- workflow și tranziții permise;
- echipă implicită pe categorie și locație;
- SLA și reguli de escaladare;
- dovezi obligatorii;
- șabloane de notificare;
- permisiuni;
- publicare versionată a configurației.

## 5. În afara MVP-ului

- clasificare sau repartizare complet autonomă prin AI;
- integrare WhatsApp ca dependență obligatorie a pilotului;
- aplicație nativă în magazine;
- GPS în fundal;
- mentenanță preventivă și planuri recurente complexe;
- inventar complet de active;
- procurement și aprobări financiare complete sau multi-nivel;
- constructor universal no-code;
- facturare, contabilitate sau pontaj;
- dashboarduri predictive.

MVP-ul poate reține manual costul intervenției și o referință la echipament, fără a implementa încă modulele financiar sau inventar.

## 6. Indicatori de succes

Valorile-țintă se stabilesc după măsurarea situației inițiale. Pilotul urmărește:

- procentul sesizărilor pilot înregistrate în platformă;
- timpul median de creare;
- timpul până la prima reacție;
- timpul până la rezolvare;
- procentul de respectare a SLA;
- sesizări fără responsabil;
- rata de redeschidere;
- sesizări închise fără dovadă atunci când dovada era obligatorie;
- probleme repetate pe categorie, locație și echipament;
- timpul declarat economisit de manageri;
- utilizatori activi săptămânal în locațiile pilot.

## 7. Criterii de acceptare la nivel de produs

MVP-ul este pregătit pentru pilot când:

- un utilizator nou poate crea o sesizare de pe telefon fără instruire directă;
- managerul vede și repartizează sesizarea;
- executantul o rezolvă și atașează dovada;
- managerul verifică și închide;
- toate schimbările apar în audit;
- accesul este limitat corect pe rol și locație;
- reminderele și escaladările sunt reproductibile în teste;
- trimiterea repetată după pierderea conexiunii nu creează duplicate;
- configurația unei locații pilot poate fi modificată și publicată fără deployment;
- datele pot fi exportate într-un format tabular.

## 8. Decizii rămase înainte de funcțiile avansate

- furnizorul identităților e-mail existente;
- diviziile și departamentele reale;
- categoriile din interiorul celor trei tipuri de cerere;
- definiția priorităților și SLA-urilor;
- cine are dreptul să verifice și să redeschidă;
- cine aprobă fiecare tip de solicitare;
- canalele de notificare disponibile în pilot;
- politica de retenție pentru fotografii și audit;
- limba implicită și necesitatea unei versiuni în engleză;
- regulile exacte de resetare și blocare a PIN-ului.
