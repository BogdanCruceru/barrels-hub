# Planul pilotului

> Document istoric de planificare/decizii, păstrat pentru context; nu este runbook-ul operațional curent. Pentru implementare, permisiuni și deployment consultați [PROJECT-CURRENT-STATE](PROJECT-CURRENT-STATE.md) și documentele asociate. Afirmațiile de aici nu confirmă activarea sau siguranța unei funcții astăzi.

## 0. Date confirmate

- Product Owner: Bogdan Cruceru;
- locații: Barrels Pub, Restaurant Nava și Corner Pub;
- autentificare cerută: e-mail existent sau PIN;
- tipuri de cerere: problemă, aprobare și sugestie;
- rolurile reale sunt documentate în matricea de acces.

## 1. Ce trebuie furnizat de business

- disponibilitatea Product Owner-ului Bogdan Cruceru pentru validări;
- responsabil tehnic sau operațional pentru întrebări zilnice;
- reprezentanți din Barrels Pub, Restaurant Nava și Corner Pub;
- reprezentanți pentru fiecare rol;
- 20–30 de exemple reale de sesizări, anonimizate;
- lista actuală de categorii, dacă există;
- programul de lucru și regulile de escaladare;
- dispozitivele și browserele folosite;
- politica internă pentru fotografii și documente;
- lista integrărilor care nu pot lipsi din pilot.

## 2. Workshopuri Sprint 0

### Workshop 1 — Proces și probleme, 90 minute

- traseul unei sesizări reale;
- excepții și blocaje;
- dovezi necesare;
- ce informație se pierde astăzi;
- ce decizie trebuie să poată lua managerul.

### Workshop 2 — Roluri și acces, 60 minute

- cine vede fiecare locație;
- cine repartizează;
- cine verifică;
- cine poate anula sau redeschide;
- accesul furnizorilor externi.

### Workshop 3 — Categorii, priorități și SLA, 90 minute

- categoriile pilotului;
- diferența dintre severitate și prioritate;
- timpi de răspuns și rezolvare;
- program de lucru;
- escaladări și destinatari.

### Workshop 4 — Prototip, 60–90 minute

- test pe telefon;
- creare sesizare;
- triere;
- executare;
- verificare;
- administrare.

## 3. Calendar orientativ

| Perioadă | Rezultat |
|---|---|
| Săptămânile 1–2 | Descoperire, specificație și prototip validat. |
| Săptămâna 3 | Schelet tehnic, CI, autentificare și organizație. |
| Săptămânile 4–6 | Flux vertical creare–triere–task–rezolvare–verificare. |
| Săptămânile 7–8 | SLA, notificări, căutare, dashboard și export. |
| Săptămânile 9–10 | Administrare, offline, securitate și pregătire pilot. |
| Săptămânile 11–12 | Pilot controlat și corecții. |

Estimarea se reface după Sprintul 0 și după decizia privind autentificarea, offline-ul și integrările.

## 4. Criterii de intrare în pilot

- fluxul principal a trecut testele end-to-end;
- permisiunile au fost testate pentru fiecare rol;
- locațiile și utilizatorii pilot sunt încărcați;
- categoriile și SLA-urile sunt publicate;
- notificările sunt verificate pe canalele pilot;
- există monitorizare și procedură de suport;
- backupul și restaurarea au fost testate;
- ghidurile scurte sunt disponibile;
- există mecanism de raportare a problemelor aplicației;
- sunt definite metricile și situația inițială.

## 5. Mod de lansare

1. Activare pentru managerii și campionii locațiilor.
2. Simulare cu 5–10 sesizări de test.
3. Activare pentru un grup mic de angajați.
4. Activare pentru toată locația pilot.
5. Monitorizare zilnică în prima săptămână.
6. Retrospectivă săptămânală și corecții prioritizate.
7. Decizie de extindere după minimum trei săptămâni de utilizare reală.

## 6. Întrebări pentru interviurile cu utilizatorii

- Care sunt ultimele trei probleme raportate?
- Unde au fost raportate și cine le-a văzut?
- Cum s-a decis cine le rezolvă?
- Ce informație a lipsit?
- Cum s-a verificat rezolvarea?
- Ce tip de problemă se repetă?
- Când este nevoie de fotografie?
- Ce înseamnă urgent pentru rolul respectiv?
- Ce notificări sunt utile și care ar deveni zgomot?
- Ce se întâmplă când nu există internet?
- Ce operație ar trebui să dureze maximum 30 de secunde?

## 7. Raportarea pilotului

Raportul săptămânal include:

- utilizatori activi;
- sesizări create;
- procentul sesizărilor din fluxurile pilot care au rămas pe WhatsApp;
- timp de răspuns și rezolvare;
- respectarea SLA;
- sesizări fără responsabil;
- taskuri blocate;
- redeschideri;
- erori tehnice și retry-uri;
- feedback calitativ;
- decizii și modificări propuse.

## 8. Poarta de decizie după pilot

Extinderea la alte locații este recomandată numai dacă:

- fluxul este folosit constant;
- managerii consideră datele mai ușor de urmărit decât conversațiile;
- nu există defecte critice de permisiuni sau sincronizare;
- termenii și categoriile sunt înțelese de utilizatori;
- notificările nu produc zgomot excesiv;
- datele permit măsurarea procesului;
- costul operațional al suportului este acceptabil.
