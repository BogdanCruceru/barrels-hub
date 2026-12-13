# Specificația ecranelor

## Importă fișiere · PWA Share Target v1

În PWA Android compatibilă, **Distribuie** deschide un ecran cu marca aplicației, totalul, eliminarea individuală și **Anulează**. Alege o sesizare, o Informare nouă, un răspuns într-o Informare existentă sau un Task eligibil. Fișierele apar preselectate, iar publicarea cere confirmarea din formular. În Task folosește **Încarcă fișierele**, apoi **Trimite**. Un import primit în timpul unei ciorne așteaptă în interfață până termini lucrul curent. [Flux, platforme și verificări](PWA-SHARE-TARGET.md)

## UX v26 — Manager Authority & Administration

Home păstrează cele patru acțiuni. Formularul „Raportează o problemă” afișează modul autorizat pentru locația selectată. Atribuirea directă pentru Division Manager este bifată implicit în fiecare formular nou eligibil și se poate debifa. Pentru Executive și Location Manager cu autoritate și executanți eligibili, formularul intră direct în atribuire. Dacă backendul confirmă lipsa eligibililor sau actorul poate doar raporta, folosește raportarea obișnuită. În acest mod, „Divizia responsabilă (opțional)” pornește goală și listează doar asocierile active. În modul direct, divizia este obligatorie, se preselectează când este unică, iar executantul rămâne o alegere explicită. Termenul folosește `TaskDeadlinePicker`. Descrierea și atașamentele rămân când se schimbă modul. Formularul nou folosește identitate, ciornă și selecții proprii.

În Cereri și Inbox, triajul rămâne contextual. Ruta este vizibilă când există. Atribuirea și redirecționarea sunt afișate când backendul confirmă capabilitatea. Redirecționarea arată sursa, destinația eligibilă și motivul opțional. Istoricul este disponibil în detaliul autorizat. Rezultatele incerte și conflictele sunt reconciliate înainte de o nouă comandă.

| Zonă | Design acceptat |
| --- | --- |
| ADMIN-01 | Acces direct la Utilizatori, Locații, Divizii. Rapoartele rămân separat. |
| ADMIN-02 | Listă compactă cu căutare după nume și username, filtrare, editor unic pe locații și configurare centralizată a responsabilităților. Salvare agregată, PIN fără afișarea valorii existente și protecție pentru modificările nesalvate. |
| ADMIN-03 | Aceeași relație Location–Division se administrează din ambele perspective, cu stare și istoric păstrate. Asocierea singură nu acordă acces, membership sau management scope. |
| ADMIN-04 | Rezumat lateral desktop și extensibil pe mobil, cu autoritatea confirmată de backend separată de schimbările încă nesalvate. |

Când proiecțiile sau capabilitățile API lipsesc, Web păstrează fluxurile compatibile și afișează limitele reale ale versiunii. Nu dubla acțiunile din Inbox în Workload. [Autoritate](03-roles-and-permissions.md#ux-v26--autoritate-managerială) · [Acceptare](UX-V26-MANAGER-AUTHORITY-CLOSEOUT-20261210.md)

## UX v25.1 — Trimiterea unei Informări noi

Formularul pornește cu un identificator distinct la fiecare reintrare. Prima publicare creează ciorna dacă lipsește, indiferent de atașamente. Dacă pregătirea fișierelor a creat deja ciorna, formularul o reutilizează.

- Pentru un singur destinatar selectat, butonul este **Trimite**.
- Pentru mai mulți destinatari sau pentru toți utilizatorii activi, butonul este **Trimite către N destinatari**, cu numărul din selecția validată.
- Apăsarea confirmă explicit selecția afișată. Dacă fingerprintul a devenit invalid, formularul păstrează ciorna și mesajul, deschide lista actualizată și așteaptă o nouă apăsare.
- La adăugarea participanților într-o conversație existentă, butonul **Confirmă adăugarea** și avertismentul despre istoricul conversației rămân separate.

API-ul păstrează validarea destinatarilor și confirmarea explicită pentru toți utilizatorii activi. Atașarea directă, protecția împotriva dublării, idempotency, reconcilierea operațiunilor incerte și garda PWA păstrează comportamentul existent. [Incident și dovezi](UX-V25.1-INFORMARI-RELEASES-20261208.md)

## UX v25 — Acasă, navigație și atașamente

Acasă afișează patru acțiuni egale, cu iconițe albe și întreaga suprafață apăsabilă. La 320–430 CSS px sunt în grila 2 × 2 de mai jos. Pe desktop pot ocupa un singur rând când există spațiu. Același comportament se aplică în Barrels Hub și Report & Track.

| Rând | Stânga | Dreapta |
| --- | --- | --- |
| 1 | Raportează o problemă · roșu și avertizare | Informări · portocaliu și comunicare |
| 2 | Solicită o aprobare · verde și aprobare | Sugestii · mov și bec |

Acțiunile deschid direct formularul corespunzător sau Informări. Ruta istorică `/new` deschide Raportează o problemă implicit. `/suggestions` redirecționează către formularul Sugestii. Secțiunea Creează lipsește din bara comună. Staff are Acasă, Cereri, Taskuri și Inbox. Managerii eligibili au și Workload. Rapoartele, Administrarea și alte destinații depind de acces. Înapoi restabilește contextul. Filtrele de tip din Cereri și Rapoarte rămân disponibile.

Controalele eligibile includ fotografiere, selecție fotografii și selecție PDF. Fotografiile păstrează previzualizarea. Documentele au nume, dimensiune și acțiuni autorizate de deschidere, descărcare și partajare la cerere. În conversații, selecția pornește transferul, afișează progresul și publică după confirmarea serverului, cu păstrarea textului aflat în editor. În formulare, fișierele pot fi eliminate înaintea confirmării finale. Transferul unei cereri noi începe când crearea explicită a obținut ID-ul. Finalizarea Taskului și corectarea oficială sunt confirmate separat. Garda de navigare și PWA păstrează ciornele, încărcările active și operațiunile incerte. [Comportament și autorizare](UX-V25-ATTACHMENTS.md)

## UX v24 — navigație și Inbox

NAV-01–NAV-08 sunt instalate și acceptate pe cele trei instanțe. [Starea și limitele probelor](PROJECT-CURRENT-STATE.md#ux-v24-across-all-three-instances)

| Comportament | Specificație |
| --- | --- |
| NAV-01 · Înapoi contextual | Revine la lista de origine cu filtrele, căutarea, sortarea și contextul păstrate. Linkurile directe și din notificări au o destinație internă validată. |
| NAV-02 · Navigație unificată | Iconițe și destinații consecvente pe mobil și desktop. Workload apare pentru rolurile eligibile. Badge-urile, zona de siguranță a ecranului și revenirea după tastatură păstrează controalele accesibile. |
| NAV-03 · Logo către Acasă | Logo-ul instanței duce la Acasă în aceeași sesiune și același document, inclusiv din conversații. |
| NAV-04 · Intervenție suplimentară | Formularul pornește restrâns în Inbox și Detalii task. Restrângerea păstrează datele introduse. Aceleași reguli de acces, validare, confirmare și reconciliere se aplică pe ambele suprafețe. |
| NAV-05 · Contoare de necitite | Cursorul individual actualizează conversația, Inbox, Acasă și badge-ul principal. Contoarele pentru conversații, informări operaționale și acțiuni de rezolvat rămân independente. |
| NAV-06 · Confirmă și închide | Inbox și Detalii task folosesc decizia managerială `CLOSED` pentru rezolvarea `RESOLVED`. Nota de rezolvare și confirmarea rămân în istoric. |
| NAV-07 · Marcare în masă | Acțiunile din Inbox, Informări și Informări operaționale apar când există necitite eligibile. Cardurile, listele și istoricul rămân accesibile și la zero. |
| NAV-08 · Inbox compact | Filtrele și contoarele au afișare compactă. Mesajele strict redundante sunt eliminate, iar stările de încărcare, filtrare, eroare, avertizare și rezultat incert rămân explicite. Confirmarea de succes dispare după opt secunde. |

Ciornele, încărcările și operațiunile cu rezultat incert sunt protejate la navigare și predarea PWA. Regresia reală din conversația Task detecta eronat o ciornă la simpla deschidere și închidere. Remedierea păstrează avertismentul pentru editări reale. Abaterile NAV-05 și NAV-06 din preview proveneau din simulator. Backendul a păstrat contractele cursorului și deciziei manageriale.

În comparațiile NAV-08 pe date sintetice, Inbox a ocupat cu **168 CSS px** mai puțin la zero și cu **69–71 CSS px** mai puțin când erau afișate elemente. Matricea a acoperit Staff și Manager, ambele profiluri de branding și dimensiunile testate în Chromium și WebKit. Valorile măsoară scenariile comparative. [Matricea și probele NAV-08](DEVTEST-UX-V24-RELEASE.md)

## 1. Principii UX

- mobile-first pentru angajați și executanți;
- o singură acțiune principală pe ecran;
- limbaj operațional, nu tehnic;
- locația și datele cunoscute sunt precompletate;
- fotografierea și dictarea sunt accesibile imediat;
- utilizatorul vede clar dacă informația a fost trimisă sau este încă locală;
- statusurile au text și iconografie, nu doar culoare;
- acțiunile ireversibile cer confirmare și motiv;
- notificările duc direct la obiectul relevant.

## 2. Navigația angajatului

Destinațiile și acțiunile Acasă urmează specificația UX v25 de mai sus. Workload și destinațiile administrative păstrează regulile existente de acces.

## 3. Ecran: formular de cerere

Acțiunea Acasă stabilește tipul formularului. Trimiterea cererii rămâne explicită.

### Câmpuri inițiale

- locație, precompletată;
- categorie, cu opțiunea „Nu știu”;
- descriere sau dictare;
- fotografii și PDF-uri, conform regulilor existente pentru categorie;
- impact observat;
- zonă/echipament, dacă este relevant;
- date de contact suplimentare, numai dacă sunt necesare.

Formularul de aprobare include decizia solicitată și justificarea. Formularul de sugestie include ideea, beneficiul așteptat și aria vizată.

### Comportament

- formularul se autosalvează local;
- utilizatorul poate adăuga și elimina mai multe fotografii și PDF-uri înainte de trimitere;
- previzualizarea fotografică și pregătirea documentelor au progres și erori vizibile;
- butonul Trimite depinde de validare și de operațiunile active;
- după trimitere se afișează codul sesizării și următorul pas;
- la întreruperea conexiunii, starea nesalvată sau rezultatul incert rămâne vizibil pentru protecție și reconciliere.

## 4. Ecran: Detaliu sesizare

Ordinea informațiilor:

1. cod, titlu, status și prioritate;
2. locație și categorie;
3. termen și responsabil;
4. descriere, fotografii și PDF-uri autorizate;
5. taskuri asociate;
6. comentarii;
7. cronologie;
8. acțiunile permise utilizatorului.

Cronologia arată mesaje umane precum „Maria a repartizat către Mentenanță”, nu nume tehnice de evenimente.

## 5. Ecran: Inbox de triere

Disponibil managerului și dispecerului.

Filtre rapide:

- noi;
- fără responsabil;
- critice;
- aproape de SLA;
- întârziate;
- locație;
- categorie;
- echipă.

Acțiunile rapide permit stabilirea categoriei, priorității, echipei și termenului fără deschiderea mai multor ferestre.

## 6. Ecran: De făcut

Pentru executant:

- Azi;
- Întârziate;
- Următoarele;
- Blocate;
- Finalizate recent.

Fiecare card arată doar informația necesară: titlu, locație, prioritate, termen și status.

## 7. Ecran: Rezolvare task

- alertă pe pagina Acasă cu numărul taskurilor active și noi;
- badge numeric în navigația „Taskuri”;
- marcaj „Nou” la prima deschidere;
- acțiuni succesive „Confirmă preluarea” și „Începe lucrul”;
- checklist;
- explicația intervenției;
- dovezi înainte/după cu fotografii și PDF-uri eligibile;
- cost și furnizor, dacă sunt activate;
- opțiunea „Raportează blocaj” cu motiv obligatoriu și „Reia lucrul”;
- acțiunea „Marchează rezolvat” cu explicație obligatorie;
- confirmarea că toate dovezile au fost adăugate.

## 8. Dashboard manager

În MVP:

- sesizări noi;
- sesizări fără responsabil;
- sesizări întârziate;
- taskuri blocate;
- alertă și badge pentru notificările operaționale necitite;
- inbox cu notificări distincte pentru blocaj și rezolvare;
- motivul blocajului sau explicația rezolvării și responsabilul;
- acțiune individuală „Marchează citită”;
- pentru rezolvare: „Confirmă și închide” sau „Respinge și redeschide”;
- redeschiderea solicită motiv obligatoriu, afișat executantului;
- respectarea SLA;
- timp median de răspuns și rezolvare;
- distribuție pe categorie și locație;
- probleme repetate.

Fiecare indicator permite navigarea la lista filtrată care îl compune.

## 9. Administrare modul

Secțiuni:

- General;
- Categorii și formulare;
- Workflow-uri;
- SLA-uri;
- Repartizare;
- Dovezi;
- Notificări;
- Permisiuni;
- Locații active;
- Versiuni și publicare.

Editorul lucrează într-un draft. Înainte de publicare, administratorul vede erorile, avertismentele și un sumar al modificărilor.

## 9A. Administrare utilizatori și acces

Este o zonă Core, comună tuturor modulelor, separată de editorul de configurare al unui modul. Este vizibilă numai pentru Executive Manager și oferă:

- lista conturilor active și inactive;
- creare de cont cu e-mail sau cod angajat/PIN;
- unul sau mai multe roluri pentru fiecare utilizator;
- una sau mai multe locații accesibile;
- activare/dezactivare și resetare de parolă/PIN;
- protecție împotriva dezactivării propriului cont Executive Manager.

## 10. Stări obligatorii ale interfeței

Fiecare ecran de date trebuie să trateze explicit:

- încărcare;
- listă goală;
- eroare;
- lipsă de permisiune;
- conexiune pierdută;
- date modificate de alt utilizator;
- acțiune în curs;
- acțiune reușită;
- acțiune eșuată cu posibilitate de retry.

## 11. Accesibilitate

- navigare cu tastatura pe interfața desktop;
- etichete explicite pentru formulare;
- contrast suficient;
- ținte tactile de dimensiune potrivită;
- mesaje de eroare asociate câmpurilor;
- statusul nu este transmis doar prin culoare;
- fotografiile pot avea descriere;
- interfața suportă mărirea textului fără pierderea funcției.
