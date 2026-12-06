# Specificația ecranelor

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

Navigație recomandată:

- Acasă;
- De făcut;
- Raportează;
- Sesizările mele;
- Notificări;
- Profil.

Pe ecranul Acasă:

- taskuri scadente sau întârziate;
- sesizări care cer informații;
- buton mare „Raportează o problemă”;
- ultimele confirmări și notificări importante.

## 3. Ecran: Creează o cerere

Primul pas prezintă trei acțiuni clare:

- Raportează o problemă;
- Solicită o aprobare;
- Trimite o sugestie.

După selectare se afișează formularul specific tipului.

### Câmpuri inițiale

- locație, precompletată;
- tipul cererii;
- categorie, cu opțiunea „Nu știu”;
- descriere sau dictare;
- fotografie, recomandată sau obligatorie după categorie;
- impact observat;
- zonă/echipament, dacă este relevant;
- date de contact suplimentare, numai dacă sunt necesare.

Formularul de aprobare include decizia solicitată și justificarea. Formularul de sugestie include ideea, beneficiul așteptat și aria vizată.

### Comportament

- formularul se autosalvează local;
- utilizatorul poate face mai multe fotografii;
- imaginile sunt comprimate înainte de upload;
- butonul Trimite rămâne dezactivat doar când lipsesc câmpuri obligatorii;
- după trimitere se afișează codul sesizării și următorul pas;
- dacă nu există conexiune, se afișează „Salvat pe telefon — se va trimite automat”.

## 4. Ecran: Detaliu sesizare

Ordinea informațiilor:

1. cod, titlu, status și prioritate;
2. locație și categorie;
3. termen și responsabil;
4. descriere și fotografii;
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
- fotografii înainte/după, dacă sunt cerute;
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
