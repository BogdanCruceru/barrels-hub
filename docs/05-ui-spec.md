# Specificația ecranelor

> Document istoric de planificare/decizii, păstrat pentru context; nu este runbook-ul operațional curent. Pentru implementare, permisiuni și deployment consultați [PROJECT-CURRENT-STATE](PROJECT-CURRENT-STATE.md) și documentele asociate. Afirmațiile de aici nu confirmă activarea sau siguranța unei funcții astăzi.

## Simplificare UX implementată local — 2026-10-20

Această secțiune descrie implementarea locală pe `codex/ux-workflow-simplification`; restul documentului păstrează contextul istoric de planificare. Baza este `d90387f`, înaintea filtrului experimental Web Push, păstrat separat în istoricul existent. Nu reprezintă un deployment sau acceptare pe dispozitive fizice.

- Taskuri: carduri cu titlu, status, responsabil și termen; sursa, actualizarea și descrierea rămân în detalii. Întoarcerea la listă păstrează filtrele. ACK/START preced fotografiile; la BLOCKED, contextul și fotografiile rămân înaintea reluării.
- Istoricul operațional și schimbarea diviziei sunt expandabile, fără demontarea componentelor sau pierderea stării lor. Acțiunile critice, justificările, dovezile și finalizarea rămân accesibile cu aceleași reguli.
- Cereri: detalii expandabile inclusiv pentru sesizări, cu panoul de atașamente păstrat montat. Inbox separă informările persistente de activitate/decizii; filtrele activității nu ascund notificările personale și nu modifică citirea lor.
- Workload: aceleași taskuri și motive autorizate, afișate cu rezumat comun, motive distincte, căutare vizibilă și filtre secundare expandabile/resetabile. Fără noi categorii, ordine de prioritizare sau reguli backend.
- Mobil: texte care se încadrează, controale de acțiune de minimum 44 px și carduri compacte. Navigația, brandingul, culorile semantice și bibliotecile existente sunt păstrate.

Verificarea folosește teste montate și Chromium real cu date exclusiv sintetice, API interceptat local și fără mutații ori trafic găzduit. Nu schimbă schema, autentificarea, autorizarea, workers, Push sau configurația instanțelor. O eventuală grupare a tuturor tipurilor de Inbox într-un singur fir per task necesită o decizie separată: ar reduce repetarea, dar poate ascunde diferența dintre evenimente persistente și acțiuni curente; nu este implementată aici.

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
