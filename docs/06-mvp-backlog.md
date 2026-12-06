# Backlog MVP

## UX v24 — finalizat la 6 decembrie 2026

NAV-01–NAV-08 sunt instalate și acceptate în Development/Test, Commercial și Client Production. Product Owner a confirmat **80/80** probe fizice UX v24. Verificarea Client rămâne read-only conform regulii 14, iar Commercial păstrează limitele documentate pentru probele fără date eligibile. [Acceptare și limite](PROJECT-CURRENT-STATE.md#ux-v24-across-all-three-instances)

## Situație după acceptarea Release B v23 — 1 decembrie 2026

Informările, patch-ul PDF, protecția navigării din notificări și Compact Mobile Chat sunt instalate și acceptate pe cele trei instanțe. Informările nu sunt incluse în Rapoarte. Mesajele vocale sunt amânate. Handoff-ul automat de rollback PWA într-o filă Client deja deschisă rămâne neobservat. Verificările Client cu efecte secundare rămân sub regula 14. Lista v22 de mai jos păstrează starea de la acel checkpoint. [Starea actuală](PROJECT-CURRENT-STATE.md#release-b-v23-across-all-three-instances)

## Backlog după instalarea v22 pe toate cele trei instanțe — 30 noiembrie 2026

1. Activarea fotografiilor Commercial a trecut probele tehnice. Rămân verificările fizice pe iPhone și Android pentru cameră, galerie, formate reale, afișare și recepția Push.
2. Client Production este instalat la v22 și curățarea QA a trecut. Rămân probele fizice pe dispozitive Client pentru cameră, galerie, deschiderea unei fotografii și recepția Push. Se aplică regula 14 inclusiv pentru un GET care scrie în audit.
3. Release A este instalat pe toate cele trei instanțe. Acceptarea fizică Android și iPhone în Development/Test este 8/8. Rămâne verificarea fizică a calendarului și a instalării în Commercial și Client.
4. Release B — Internal Communication & Voice Messages (sugestii, informări și mesaje vocale) rămâne neimplementat.

[Activarea și probele Commercial](TASK-CONVERSATION-PHOTOS-V22.md). [Rezultatele Release A](PROJECT-CURRENT-STATE.md#release-a-mobile-ux-and-pwa). [Închiderea tehnică a release-ului Client](PROJECT-CURRENT-STATE.md#client-production-v22-on-30-november-2026). [Închiderea tehnică a release-ului Commercial v22](COMMERCIAL-V22-CLOSEOUT.md#single-executor-installation)

## Convenții

- `Must` — obligatoriu pentru pilot;
- `Should` — important, poate intra în ultimul increment;
- `Could` — numai dacă nu pune în risc pilotul.

O poveste este finalizată numai dacă include autorizare, audit, teste și tratarea erorilor, nu doar interfața vizibilă.

## Incrementul 0 — Fundația produsului

### BH-001 — Validarea procesului pilot — Must

Ca Product Owner, vreau să aprob fluxurile, rolurile și definiția MVP-ului, pentru ca echipa să construiască aceeași soluție.

Criterii:

- sunt nominalizate locațiile și utilizatorii pilot;
- sunt aprobate workflow-urile;
- sunt aprobate rolurile și scopurile;
- există minimum 20 de exemple reale anonimizate;
- prioritățile și SLA-urile inițiale sunt documentate.

### BH-002 — Prototip validat — Must

Ca utilizator pilot, vreau să testez fluxul pe telefon înainte de implementare.

Criterii:

- prototipul acoperă creare, triere, executare și verificare;
- minimum un reprezentant din fiecare rol îl testează;
- problemele critice de utilizare sunt rezolvate înainte de codificarea ecranelor.

## Incrementul 1 — Flux vertical complet

### BH-100 — Administrare utilizatori și acces — Must (implementat)

Ca Executive Manager, vreau să administrez conturile, rolurile și locațiile accesibile, pentru ca fiecare modul să poată aplica accesul corect.

Criterii implementate:

- numai Executive Manager poate vedea și utiliza administrarea;
- utilizatorii pot fi creați cu e-mail sau cod angajat/PIN;
- rolurile, locațiile și starea activă se salvează persistent;
- un cont inactiv este refuzat la autentificare;
- managerul nu își poate dezactiva propriul cont sau elimina propriul rol Executive Manager;
- crearea și modificarea accesului sunt auditate;
- există teste automate pentru autorizare, creare și dezactivare.

### BH-101 — Autentificare și context — Must

Ca utilizator, vreau să mă autentific și să văd locația și rolul meu.

Criterii:

- conturile inactive sunt refuzate;
- sesiunea poate fi revocată;
- răspunsul `/me` include rolurile, scopurile și locațiile;
- autentificările reușite și eșuate sunt auditate fără a loga parola.

### BH-102 — Creare sesizare — Must

Ca angajat, vreau să raportez o problemă de pe telefon.

Criterii:

- locația este precompletată și validată față de acces;
- utilizatorul alege `problemă`, `aprobare` sau `sugestie`;
- serverul validează payloadul specific tipului;
- categoria poate fi selectată sau marcată „Nu știu”;
- descrierea și câmpurile obligatorii sunt validate;
- utilizatorul primește un cod unic;
- crearea produce audit și eveniment de domeniu;
- repetarea aceleiași cereri cu aceeași cheie de idempotency nu creează duplicat.

### BH-110 — Decizie simplă pentru aprobare — Must

Ca aprobator autorizat, vreau să aprob sau să resping o solicitare.

Criterii:

- numai aprobatorii configurați în scope pot decide;
- respingerea cere motiv;
- solicitantul este notificat;
- decizia este auditată;
- nu există aprobări multi-nivel în acest increment.

### BH-111 — Evaluare sugestie — Must

Ca manager, vreau să accept sau să resping o sugestie și să creez un task din ea.

Criterii:

- managerul vede sugestiile din scope;
- decizia și motivul sunt auditate;
- o sugestie acceptată poate genera task;
- taskul păstrează legătura cu sugestia.

### BH-103 — Atașare fotografii — Must

Ca angajat, vreau să adaug fotografii relevante.

Criterii:

- tipul și dimensiunea sunt validate;
- uploadul eșuat poate fi reluat;
- fișierul este scanat înainte de a deveni disponibil;
- accesul folosește autorizarea sesizării;
- adăugarea și accesarea sunt auditate conform politicii.

### BH-104 — Inbox de triere — Must

Ca manager, vreau să văd sesizările noi din locația mea.

Criterii:

- lista este limitată la scopul managerului;
- există filtre pentru locație, categorie, prioritate și status;
- noile sesizări sunt ordonate după risc și timp;
- starea goală și erorile sunt tratate.

### BH-105 — Triere și repartizare — Must

Ca manager, vreau să clasific și să repartizez o sesizare.

Criterii:

- categoria, prioritatea, echipa și SLA-ul sunt obligatorii;
- sistemul refuză echipe inactive sau din alt scop;
- se calculează termenele pe baza versiunii SLA;
- schimbarea apare în cronologie;
- echipa primește notificare după commit.

### BH-106 — Creare task din sesizare — Must

Ca manager, vreau să creez o acțiune concretă pentru rezolvare.

Criterii:

- taskul păstrează legătura cu sesizarea;
- are responsabil sau echipă, termen și prioritate;
- poate avea checklist;
- apare în detaliul sesizării și în lista executantului;
- crearea este auditată.

### BH-106A — Propunere și aprobare atribuire — Must

Ca angajat, vreau să recomand un responsabil, iar managementul autorizat să decidă atribuirea.

Criterii:

- Executive Manager și Division Manager pot atribui direct în scopul lor;
- celelalte roluri pot doar recomanda un responsabil eligibil;
- unul dintre Executive Manager sau Division Manager aprobă, schimbă sau respinge recomandarea;
- respingerea are motiv obligatoriu și nu respinge problema;
- aprobarea creează un task separat, notifică responsabilul și este auditată;
- prima decizie validă închide propunerea pentru ceilalți aprobatori.

### BH-107 — Executarea taskului — Must

Ca executant, vreau să actualizez progresul taskului meu.

Criterii:

- executantul vede numai taskurile permise;
- pagina Acasă și navigația semnalează numărul de taskuri active și nevizualizate;
- executantul confirmă preluarea și pornește explicit lucrul;
- tranzițiile invalide sunt refuzate pe server;
- blocarea necesită motiv;
- reluarea elimină starea de blocaj, iar rezolvarea necesită explicația intervenției;
- problema sursă urmărește starea operațională a taskului;
- blocajul și rezolvarea generează notificări pentru Executive, Division, Location și Department Manager în scope;
- notificările au badge, alertă pe Acasă și stare citit/necitit per manager;
- comentariile și atașamentele apar în cronologie;
- modificările concurente nu se suprascriu silențios.

### BH-108 — Rezolvare și verificare — Must

Ca manager, vreau să verific dovada înainte de închidere.

Criterii:

- managerul din scope confirmă rezolvarea și închide problema;
- respingerea rezolvării necesită motiv și redeschide taskul în lucru;
- taskul redeschis este semnalat din nou executantului ca activ și nou;
- prima decizie validă este finală pentru runda curentă de rezolvare;
- executantul nu își poate valida propria rezolvare;
- decizia este auditată și actualizează problema sursă.

Criterii:

- executantul nu poate finaliza fără dovezile obligatorii;
- sesizarea nu poate fi închisă cu taskuri obligatorii active;
- verificarea este disponibilă numai rolurilor autorizate;
- respingerea verificării redeschide procesul și cere motiv;
- toate momentele sunt păstrate în audit.

### BH-109 — Cronologie — Must

Ca utilizator autorizat, vreau să înțeleg ce s-a întâmplat.

Criterii:

- cronologia combină tranziții, asignări, comentarii și fișiere;
- evenimentele sunt ordonate stabil;
- textele sunt ușor de înțeles;
- evenimentele interne sensibile nu sunt afișate rolurilor externe.

## Incrementul 2 — Operare și control

### BH-201 — Comentarii și mențiuni — Must

### BH-202 — Urmăritori — Should

### BH-203 — SLA și avertismente — Must

Criterii pentru BH-203:

- joburile emit avertisment și depășire o singură dată pentru fiecare prag;
- retry-ul nu dublează notificările;
- pauzele SLA respectă configurația;
- fusul orar și programul de lucru sunt testate;
- managerul vede motivul și data depășirii.

### BH-204 — Notificări în aplicație — Must

### BH-205 — Notificări e-mail — Should

### BH-206 — Căutare și filtre salvate — Must

### BH-207 — Export CSV/XLSX — Must

### BH-208 — Dashboard operațional — Must

Criterii pentru BH-208:

- indicatorii folosesc aceleași filtre ca listele;
- fiecare indicator deschide lista de înregistrări sursă;
- definițiile indicatorilor sunt documentate;
- utilizatorul vede numai datele permise.

## Incrementul 3 — Administrare configurabilă

### BH-301 — Categorii și subcategorii — Must

### BH-302 — Câmpuri personalizate — Must

### BH-303 — Workflow configurabil în limite controlate — Must

### BH-304 — Politici SLA — Must

### BH-305 — Reguli de repartizare — Must

### BH-306 — Dovezi obligatorii — Must

### BH-307 — Draft, validare și publicare — Must

Criterii pentru BH-307:

- editarea nu schimbă versiunea activă;
- validarea blochează configurațiile incoerente;
- publicarea salvează actorul și sumarul modificărilor;
- înregistrările existente păstrează versiunile folosite;
- rollbackul creează o nouă versiune activă, fără a șterge istoria.

### BH-308 — Activare pe locații — Must

## Incrementul 4 — Reziliență și pilot

### BH-401 — Formular salvat local — Must

### BH-402 — Sincronizare fără duplicate — Must

### BH-403 — Retry upload — Must

### BH-404 — Observabilitate și alerte tehnice — Must

### BH-405 — Backup și test de restaurare — Must

### BH-406 — Audit de permisiuni — Must

### BH-407 — Testare pe dispozitive pilot — Must

### BH-408 — Ghiduri scurte pe rol — Must

### BH-409 — Colectare metrici pilot — Must

## Funcții opționale după validarea fluxului

### BH-501 — Sugestie AI pentru categorie — Could

AI-ul returnează sugestia, încrederea și explicația scurtă. Utilizatorul confirmă înainte de aplicare.

### BH-502 — Sugestie AI pentru taskuri — Could

Taskurile propuse nu intră în lucru până la confirmarea unui utilizator autorizat.

### BH-503 — Detectarea sesizărilor similare — Could

Rezultatul este informativ și nu blochează crearea.

## Ordinea de implementare

1. BH-001–BH-002;
2. BH-101–BH-111, ca flux demonstrabil;
3. BH-201–BH-208;
4. BH-301–BH-308;
5. BH-401–BH-409;
6. funcțiile AI numai după date și feedback real.

## Definition of Done

Pentru fiecare poveste:

- criteriile funcționale sunt demonstrate;
- autorizarea este verificată pe server;
- operațiile relevante sunt auditate;
- există teste unitare pentru regulile de business;
- există teste de integrare pentru persistență și autorizare;
- contractul API este actualizat;
- stările de încărcare, gol, eroare și retry sunt tratate;
- logurile nu conțin date sensibile inutile;
- migrațiile sunt reversibile sau au plan explicit de revenire;
- documentația de utilizare este actualizată.

## Backlog tehnic pentru Inbox

### Observații din 18–19 noiembrie 2026

În ciclul de facturare 12 noiembrie – 12 decembrie 2026, `BogdanCruceru's Org` acumulase la data investigației aproximativ **7,929 GB de Egress**, la o limită de **5 GB**. În intervalul investigat din 18–19 noiembrie, Development/Test a generat aproximativ **92% din traficul Shared Pooler al organizației**.

| Ce s-a observat | Rezultat |
| --- | --- |
| Ruta de sinteză Inbox din Development/Test | 10.525 de cereri |
| O interogare de notificări | 2.494.238 de rânduri returnate cumulat în 17.774 de execuții |
| Contoarele aplicației | Trei contoare se reîmprospătau automat la fiecare 15 secunde |
| Traficul în intervalul de seară investigat | A scăzut |

Măsurătorile confirmă citirile repetitive. Acestea sunt explicația cea mai probabilă a vârfului. Volumul exact de Egress în GB atribuibil fiecărei operațiuni rămâne necunoscut. [Procedura de monitorizare la release](RELEASE-ROLLBACK.md#supabase-usage-monitoring)

### Optimizări propuse pentru evaluare

Cele trei propuneri sunt în backlog. Livrarea notificărilor Push trebuie să rămână independentă de pollingul contoarelor, inclusiv când aplicația este în fundal.

1. **Polling în fundal.** Suspendarea pollingului celor trei contoare când aplicația trece în fundal, cu actualizarea lor imediată la revenirea în prim-plan.
2. **Intervalul de actualizare.** Evaluarea în izolare a variantei de 60 de secunde față de cele 15 secunde observate. Se vor compara traficul și timpul până la afișarea noilor valori și se va verifica dacă acțiunile utilizatorului și notificările funcționează fără întârzieri suplimentare. Alegerea intervalului rămâne deschisă.
3. **Interogările PostgreSQL pentru Inbox.** Evaluarea filtrării eficiente după destinatar și permisiuni, pentru a evita citirea repetată a datelor inutile. Verificarea va compara numărul de rânduri citite și returnate și va confirma că fiecare utilizator vede aceleași elemente conform regulilor de autorizare existente pe server.
