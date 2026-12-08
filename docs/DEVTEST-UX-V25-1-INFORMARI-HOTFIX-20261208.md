# UX v25.1 — Hotfix Informări Development/Test

8 decembrie 2026, Europe/Bucharest. Clasificare **WEB_ONLY**. Hotfixul este instalat și verificat tehnic pe Development/Test. Acceptarea fizică finală de 8/8 este consemnată separat mai jos.

## Incident și corecții

Product Owner a reprodus „Not Found” în Client Production și Development/Test la trimiterea primei Informări, fără atașamente. Commercial avea același cod relevant. ATTACH-02 condiționa crearea ciornei de numărul de fișiere. API-ul respingea cu 404 o publicare FIRST a cărei ciornă lipsea. Commitul Client care a introdus condiția este `bac94b316c45c6ed689f68631a27f51ce176a550`.

API-ul aplica același contract de ciornă pentru destinatari individuali, multipli și toți utilizatorii activi. În laboratorul cu API NestJS și PostgreSQL PGlite, `POST /api/v1/communications/:id/messages` întorcea 404 pentru toate cele trei selecții fără ciornă. Același payload a primit 201 după `POST /api/v1/communications/:id/draft`. Retrimiterea cheii de idempotency a întors același receipt și a lăsat un singur mesaj persistent. O primă informare cu media pregătită și un răspuns în conversație existentă au trecut în laborator. Cauza ambelor erori a fost starea formularului Web și ordinea cererilor în contractul existent.

În Client Production, logurile disponibile din 21:50–22:05 EET conțineau patru previzualizări cu HTTP 201. Ele nu conțineau o publicare corespunzătoare sau răspunsul 404. Citirea PostgreSQL read-only pentru acel interval a găsit zero conversații noi, ciorne, mesaje, participanți, fișiere și notificări Informări. Dovada codului și a laboratorului stabilește sursa 404. Diagnosticul a aplicat regula 14.

- [CommunicationComposer.tsx](https://github.com/BogdanCruceru/barrels-hub/blob/285d25db39fb6aee2a767e044b6e41bdd23216ea/apps/web/src/communications/CommunicationComposer.tsx) solicită crearea ciornei înainte de prima publicare și reutilizează ciorna confirmată la pregătirea atașamentelor. Selecția, confirmarea pentru toți, cheile de idempotency, verificarea receipt-ului, blocarea apăsărilor duplicate și protecția navigării rămân cele existente.
- [App.tsx](https://github.com/BogdanCruceru/barrels-hub/blob/285d25db39fb6aee2a767e044b6e41bdd23216ea/apps/web/src/App.tsx) remontează formularul la intrarea pe ruta „Informare nouă”, cu UUID separat. Prima revizie `77fbd517ec385e60bd5cf0b1fd6074c2bb73c5a9` a publicat textul cu succes în Development/Test. Proba găzduită imediat următoare a evidențiat reutilizarea aceluiași UUID la reintrare și un 409 pe `/draft`. Citirea PostgreSQL a confirmat un singur mesaj în conversația inițială și nicio publicare sau atașare în încercarea respinsă.
- [Regresii FIRST](https://github.com/BogdanCruceru/barrels-hub/blob/285d25db39fb6aee2a767e044b6e41bdd23216ea/apps/web/src/communications/CommunicationComposer.first.mounted.spec.tsx) și [regresia de rută](https://github.com/BogdanCruceru/barrels-hub/blob/285d25db39fb6aee2a767e044b6e41bdd23216ea/apps/web/src/communications/CommunicationComposer.routing.mounted.spec.tsx) exercită cele două corecții.

## Validare

Opt cazuri FIRST au eșuat pe baseline prin omiterea ciornei și au trecut după remediere. Cele patru cazuri cu ciornă deja disponibilă au trecut și pe baseline. Testul real de rutare a reprodus același UUID înaintea celei de-a doua corecții și a trecut cu UUID-uri distincte. Candidatul final a trecut **100 teste Web în 12 suite**, typecheck și build PWA.

Nouă probe integrate au folosit API-ul NestJS de baseline cu PostgreSQL local PGlite și date sintetice. Un mesaj FIRST, exact participanții așteptați și un eveniment per destinatar de probă au fost confirmate pentru un destinatar, doi și toți cei 16 eligibili. Lotul mixt a legat două obiecte pregătite. Pierderea răspunsului la ciornă a refolosit aceeași ciornă. Pierderea răspunsului la publicare s-a reconciliat cu receipt-ul, fără un POST suplimentar. Accesul neautorizat și revocarea efectivă în laborator au respins publicarea. Răspunsul direct cu un atașament a păstrat textul din editor. Laboratorul a folosit identități sintetice și a simulat răspunsul de pregătire Storage. Încărcarea și validarea reală foto/PDF au fost exercitate ulterior în Development/Test.

| Probă pe candidatul final | HTTP | Persistență și afișare |
| --- | --- | --- |
| Prima informare, text, un destinatar QA | `draft 201 → messages 201` | Un FIRST, o cheie de operațiune, doi participanți, zero fișiere. Vizibilă la Staff QA. |
| A doua informare, din același tab, foto + PDF | `draft 201 → media/finish 201` pentru ambele fișiere, apoi `messages 201` | UUID distinct. Un FIRST, o cheie de operațiune, doi participanți și două fișiere READY. Mesajul, fotografia și PDF-ul au fost vizibile la Staff QA. |

PostgreSQL a confirmat pentru fiecare probă un eveniment de notificare, trei înregistrări de livrare pentru trei abonamente distincte ale contului Staff QA și zero destinatari în afara acelui cont. Citirea a verificat ledgerul 1–24. Primirea notificărilor pe telefoane rămâne neverificată.

## Instalare și revenire

| Componentă | SHA | Deployment |
| --- | --- | --- |
| Web 404/409, SUCCESS la instalare | `285d25db39fb6aee2a767e044b6e41bdd23216ea` | `d1cf7160-9da2-45d9-b239-66234f9d51ae` |
| API neschimbat, SUCCESS | `083b355464c9dfb6022f87cd3b9f9147c3b65ec4` | `15e06003-db32-42f7-808b-1b69ea5315b7` |
| Web succesiv anterior, disponibil pentru revenire | `77fbd517ec385e60bd5cf0b1fd6074c2bb73c5a9` | `0a483927-1977-4b9e-b8a1-f432002d5244` |
| Web UX v25 inițial, disponibil pentru revenire | `083b355464c9dfb6022f87cd3b9f9147c3b65ec4` | `edca7b0c-d146-4569-8fa0-88de7166b3dc` |

Digest final `sha256:4f0069b62caee346eb5e69ccf1d2af4eef242140c79cf6a965cf213f438f54d6`. GitHub indică SHA-ul exact pe `codex/ux-v25-1-informari-hotfix`. Railway a primit două instalări Web explicite cu SHA fix, la 22:34:42.910 și 22:43:00.709 EET. Au ajuns la SUCCESS după 41,462 s și 31,991 s. Cele 90 de eșantioane au răspuns 200 pentru documentul Web și readiness prin proxy. Downtime observat **0 s**. Configurațiile și celelalte cinci deploymenturi au coincis înainte și după. Autodeploy Git oprit pentru cele șase servicii.

Ambele imagini Web precedente au `canRollback=true` și `canRedeploy=true`. În caz de revenire autorizată, se înlocuiește doar imaginea Web Development/Test și se păstrează API-ul LEGACY v24. Revizia intermediară poate relua textul și păstrează defectul la a doua informare deschisă în același tab. Imaginea UX v25 inițială păstrează și defectul la publicarea textului fără atașament.

PWA Web final `4ef43d3c-429f-4f2a-abe8-fe40cf436e3a`. HTML, workerul, manifestul, bundle-ul și readiness au răspuns 200. Chrome a primit buildul final după reîncărcarea controlată și a păstrat sesiunea Manager. Cele patru acțiuni Acasă și absența linkului Creează au fost verificate pe buildul final. Sesiunea Staff a rămas utilizabilă în browserul integrat, care a continuat să raporteze buildul anterior în probele de afișare. Predarea automată a PWA a rămas neobservată în aceste probe. Acceptarea fizică finală este consemnată mai jos.

Estimare inițială 30–45 min, buget 50 min. Lucrul a început la 22:22:09 EET. Documentat la **22:49:05 EET**, după **26 min 56 s** de la pornire.

## Checklistul pentru validarea fizică a corecțiilor 404/409

1. Pe Android și iPhone, redeschide PWA și verifică sesiunea existentă.
2. Trimite o informare doar text către Staff QA și confirmă că apare o singură dată la destinatar.
3. Revino la Informări în același tab. Trimite o informare diferită cu o fotografie și un PDF. Confirmă că firul este distinct, iar ambele fișiere se deschid la destinatar.

## Trimitere cu o singură apăsare

Product Owner a identificat în acceptarea fizică pasul suplimentar la trimiterea către toți utilizatorii activi. Pe formularul pentru o informare nouă, `Trimite` se folosește pentru un singur destinatar ales, iar `Trimite către N destinatari` folosește exclusiv numărul validat pentru selecțiile multiple și pentru toți utilizatorii activi. Apăsarea trimite în același request criteriile, fingerprintul și confirmarea explicită cerute de API. Confirmarea separată privind accesul la istoricul conversației se aplică în continuare la adăugarea participanților.

La conflict de destinatari, formularul invalidează amprenta anterioară și păstrează conținutul și ciorna. Selectorul revalidează lista și afișează prima pagină actualizată. Utilizatorul trebuie să apese din nou butonul după ce lista a fost validată, chiar dacă numărul destinatarilor a rămas același. Schimbarea reutilizează previzualizarea existentă și acoperă cazul în care pagina consultată a dispărut din selecția actualizată.

### Dovezi pentru această revizie

- 42 teste Web focalizate au trecut, inclusiv selectorul real, două publicări succesive cu ciorne distincte, apăsarea dublă, textul păstrat, atașarea directă, protecția navigării și PWA. Typecheck și build PWA au trecut.
- Șapte probe integrate au confirmat câte un singur mesaj pentru un destinatar, doi și toți cei 16 eligibili în laborator. Lotul mixt s-a publicat la o singură apăsare, după pregătire. API-ul de baseline a răspuns 400 pentru trimiterea către toți fără confirmare și 409 pentru amprenta depășită. O nouă apăsare, după revalidare, a publicat cu amprenta nouă. Răspunsul pierdut s-a reconciliat cu receipt-ul. Laboratorul a folosit API-ul NestJS, PostgreSQL local PGlite și fixture pentru pregătirea Storage.
- Development/Test a afișat în sesiunea Manager existentă `Trimite` pentru un destinatar și `Trimite către 7 destinatari` pentru selecția tuturor validată la ora probei. Proba găzduită a rămas la previzualizare, cu zero publicări confirmate printr-o citire PostgreSQL.

### Instalare și revenire pentru trimiterea cu un click

| Reper | Valoare |
| --- | --- |
| Clasificare | WEB_ONLY |
| Baseline Web și rollback disponibil | `285d25db39fb6aee2a767e044b6e41bdd23216ea` · `d1cf7160-9da2-45d9-b239-66234f9d51ae` |
| Candidat Web activ, SUCCESS | `a5bff1d7942f45b6a467ce2a2fb5d2b03a298c7d` · `d1318abc-2e36-48fc-b718-e4e1b7ca1fb5` |
| Digest Web | `sha256:9fd5965e7ccbf88cadfe5320f5b92ff43cc59f90f0808a54c3f1b7b91a840581` |
| GitHub | `codex/ux-v25-1-informari-single-click` |
| API activ, neschimbat | `083b355464c9dfb6022f87cd3b9f9147c3b65ec4` · `15e06003-db32-42f7-808b-1b69ea5315b7` |
| Schema | LEGACY v24, ledger 1–24, verificat read-only |
| Build PWA | `6b4b350b-05c5-443e-a7c0-33bfc28e88dc` |
| Deployment | Creat la 23:09:46.547 EET, SUCCESS la 23:10:18.653 EET |
| Disponibilitate | 30 eșantioane Web și readiness prin proxy, toate HTTP 200. Downtime observat 0 s. |
| Durată | Estimat 20–30 min, buget 35 min, efectiv 17 min 32 s până la documentarea de la 23:12:29 EET |

Celelalte deploymenturi, configurațiile și triggerele Git verificate au rămas la baseline. Imaginea Web anterioară are confirmate `canRollback=true` și `canRedeploy=true`. Activarea ei, dacă este autorizată, păstrează corecțiile 404 și 409 și reia confirmarea în doi pași pentru trimiterea către toți. HTML, manifestul, workerul, bundle-ul și readiness au răspuns 200. Acceptarea fizică finală a acestei revizii este consemnată mai jos. Predarea automată a PWA într-o sesiune deja deschisă rămâne neconfirmată.

### Checklistul de trimitere cu o singură apăsare

- În Development/Test pe Android și iPhone, verifică butonul pentru un destinatar și numărul afișat pentru selecția multiplă sau pentru toți utilizatorii activi.
- Publică două informări consecutive către destinatari QA, una doar text și una cu o fotografie sau un PDF. Verifică o singură apariție per informare.
- Într-o conversație QA existentă, deschide adăugarea participanților și verifică prezența avertismentului despre istoric și a butonului separat `Confirmă adăugarea`.

## Acceptare fizică finală Development/Test

Product Owner a confirmat pentru Web `a5bff1d7942f45b6a467ce2a2fb5d2b03a298c7d` și deploymentul `d1318abc-2e36-48fc-b718-e4e1b7ca1fb5` **Android 4/4, iPhone 4/4, total 8/8 PASS**, fără observații. Acceptarea acoperă hotfixul complet al Informărilor și autorizează promovarea succesivă. Dovezile tehnice și limitele de mai sus rămân valabile.

[Promovări Commercial și Client Production](UX-V25.1-INFORMARI-RELEASES-20261208.md)
