# Specificația ecranelor

## Importă fișiere · candidat local

Fișierele primite prin **Distribuie** în PWA Android apar într-un ecran compact cu marca aplicației, totalul, eliminare individuală și **Anulează**. Poți continua către formularul unei sesizări, o Informare nouă, un răspuns într-o Informare existentă sau conversația unui Task eligibil. Fișierele apar preselectate în formularul destinației. Într-un Task, importul cere **Încarcă fișierele**, apoi **Trimite**. O distribuire primită în timp ce editezi o ciornă așteaptă în interfață până termini lucrul curent. [Fluxul, platformele și testarea fizică](PWA-SHARE-TARGET.md).

## AI v1.1 — candidat local

Panoul AI oferă copierea textului eligibil pe răspuns și previzualizarea fragmentelor eligibile din conversația curentă. Evaluarea este voluntară. Administrare → Asistent AI afișează agregate pe 7 și 30 de zile. [Specificația de utilizare și confidențialitate](AI-ASSISTANT-V11-FEEDBACK-COPY.md)

## UX v25 local · Acasă și navigare

Acasă prezintă patru acțiuni egale în ordinea **Raportează o problemă**, **Informări**, **Solicită o aprobare**, **Sugestii**. La 320–430 CSS px sunt afișate în două rânduri cu două coloane. La lățime suficientă se așază într-un singur rând în ambele profiluri. Badge-ul pentru Informări folosește contorul existent din bara comună.

Acțiunile de creare deschid direct formularul cu tipul precizat de rută. **Informări** deschide lista existentă. Legătura istorică `/suggestions` conduce la formularul de sugestie. Legătura `/new` fără tip continuă să deschidă raportarea de probleme. Autentificarea păstrează rutele interne de creare recunoscute. **Înapoi** din formular revine la Acasă, iar din Informări poate reveni și în Inbox. Filtrele de tip din Cereri și Rapoarte rămân aplicabile.

Bara comună mobil și desktop afișează **Acasă**, **Cereri**, **Taskuri** și **Inbox**, plus **Workload** pentru rolurile eligibile. Destinațiile administrative păstrează accesul specific rolului.

### Atașamente și publicare directă

În candidatul local UX v25, selectorul oferă camera, fotografii și documente PDF în suprafețele care acceptă atașamente. PDF-urile apar cu nume și dimensiune și se preiau la cerere. În conversațiile Task și în răspunsurile din Informări, atașamentele confirmate se publică separat de textul rămas în editor. Formularele, deciziile și tranzițiile Taskului păstrează confirmarea explicită. [Suprafețe, permisiuni, recuperare și compatibilitate](UX-V25-ATTACHMENTS.md).

### Raportează o problemă · Manager Authority Slice 1, candidat local

Acasă folosește aceleași patru acțiuni. Formularul **Raportează o problemă** afișează atribuirea în funcție de locație și de opțiunile confirmate de API.

- Staff și managerii fără autoritate aplicabilă folosesc **Raportează problema**. Raportarea obișnuită poate fi trimisă fără divizie pentru triaj.
- Division Manager cu autoritate aplicabilă vede **Atribuie direct ca Task** bifat la intrarea într-un formular nou. Poate debifa pentru a raporta obișnuit.
- Executive Manager și Location Manager cu autoritate aplicabilă intră direct în atribuire dacă există executanți eligibili. La un cont cu roluri multiple se aplică modul confirmat pentru locația selectată. Când API-ul confirmă că aria nu are executanți eligibili, formularul explică situația și oferă raportarea obișnuită.
- Atribuirea cere o divizie, un executant ales explicit și termenul din pickerul comun. Divizia este preselectată când există una singură. La schimbarea locației sau diviziei se elimină executantul devenit neeligibil. Butonul este **Creează și atribuie Task**.
- Schimbarea modului păstrează descrierea și atașamentele. Un formular nou primește o identitate nouă. Un rezultat incert se verifică prin aceeași operațiune, iar uploadurile rămase se reîncearcă pentru Requestul confirmat.

### Triaj și redirecționare · Manager Authority Slice 2, candidat local

**Raportează o problemă** afișează **Divizia responsabilă (opțional)** pentru raportarea obișnuită, cu selecția goală la intrare. Selectorul oferă numai diviziile active ale locației. Atribuirea directă păstrează controalele Slice 1.

În Cereri și Inbox, cardul arată divizia dacă a fost aleasă. Detaliul existent afișează **Atribuie Task** și **Redirecționează** după confirmarea API-ului. Redirecționarea folosește o zonă contextuală cu divizia actuală, destinația și motivul opțional. Istoricul se deschide din detaliu. Raportorul primește o informare cu legătură către cerere, iar managerul destinației primește acțiunea de triaj. Dacă rezultatul rămâne incert, **Verifică rezultatul** folosește aceeași comandă.

## UX v24 — navigare și intervenție suplimentară, Web Development/Test din 6 decembrie 2026

**Stare Development/Test.** Web-ul implementat la `52dab727` pornește din Development/Test Web `b2c6db1010b51fa8b1475f59a22beaae7b8c0be9`, verificat împreună cu API `66f6f45fb6240288b1c43e4f8a1d76a9a0a8d023` și schema LEGACY v23. Handoverul local din 4 decembrie la revizia `49b1f0a` păstrează dovada tipului LEGACY și a registrului migrărilor. Compatibilitatea candidatului se bazează pe aceleași endpointuri și contracte.

- **Înapoi** apare lângă titlu pe rutele autentificate, inclusiv în conversații. Taskul revine la lista, Inboxul sau Workloadul din care a fost deschis. Cererile își păstrează contextul listei, iar Informările păstrează lista activă sau arhivată și pagina acesteia. Aplicația păstrează filtrele, sortarea și poziția listelor la revenirea din detalii. Accesul direct, reîncărcarea și notificările folosesc destinații interne deterministe. Subsecțiunile administrative folosesc părintele existent. Acasă și autentificarea au propriile antete.
- Bara principală folosește aceleași iconițe și aceeași structură în pagini și conversații. Destinațiile rămân cele disponibile rolului. Secțiunea activă și contoarele au spațiu propriu, inclusiv pe lățimi mici. Antetul navighează la **Acasă** prin router, cu denumire accesibilă și indicator de focus în ambele profiluri de brand.
- **Intervenție suplimentară** deschide același formular C2 în Inbox și în detaliul Taskului. Capabilitatea serverului condiționează afișarea. Restrângerea păstrează datele pentru Taskul curent. **Renunță** cere confirmare când există date introduse. Termenul folosește pickerul comun. Confirmarea folosește aceeași tranzacție, validare și cheie de idempotency.
- Garda comună folosește semnalele existente de draft, încărcare și operațiuni PWA. O conversație de Task fără ciornă se închide direct prin **Înapoi** sau prin butonul de închidere. O ciornă cere confirmare la ieșire. Un rezultat C2 incert rămâne vizibil și când o reîmprospătare a datelor înlocuiește panoul. În aceeași sesiune deschisă, reîncercarea explicită folosește cererea inițială și aceeași cheie. Verdictul și datele persistente vin de la backend. Sesiunea și datele introduse în formular rămân în custodia browserului folosit pentru lucru.

**Verificare locală.** 589 de teste Web focalizate au trecut, inclusiv verificările de navigare, antet, C2, PWA, atașamente și fonturi iPhone. Cele 68 de teste API C2 existente au trecut pe PGlite temporar. Fluxurile de intervenție au avut cazuri independente în Inbox și Task Detail. Capturile cu date sintetice și verificările Chromium și WebKit au acoperit 320, 360 și 390 CSS px și desktop, cu Staff, manager și ambele profiluri. Review-ul consolidat a verificat citirea Informărilor și confirmarea închiderii Taskului în simulatorul completat, precum și închiderea conversației fără ciornă în ambele profiluri.

**Verificare PWA.** În Chrome local, workerul nou a așteptat cât timp conversația avea o ciornă. O reîncărcare din pregătirea testului a intersectat rezervarea de actualizare a primei instalări în IndexedDB. După ce testul a așteptat eliberarea rezervării și confirmarea buildului inițial, trecerea de la baseline la candidat s-a făcut automat în același tab. Noul worker și pagina au raportat același marker, iar sesiunea a rămas activă. În Development/Test, predarea automată a trecut în două taburi Chrome autentificate după golirea ciornei sintetice și revenirea în prim-plan. Product Owner a confirmat acceptarea fizică Android și iPhone pentru NAV‑01–NAV‑06. [Registrul Development/Test](DEVTEST-UX-V24-RELEASE.md).

Rollbackul candidatului local înseamnă revenirea la commitul Web de bază. O eventuală revenire găzduită ar folosi Web `b2c6db1`, cu aprobare separată. Candidatul schimbă componente TypeScript și selectori CSS. Calificarea pentru distribuție este separată de verificarea locală.

### NAV‑07 · Afișarea acțiunilor de citire în masă

Development/Test servește NAV‑07 la `9b098cd`. [Dovezi de release și checklist fizic](DEVTEST-UX-V24-RELEASE.md#checklist-fizic-nav07).
În cardul **Conversații** din Inbox și pe pagina **Informări**, acțiunea **Marchează toate ca citite** apare când selecția existentă are cel puțin o conversație necitită eligibilă. Selecția include conversațiile arhivate sau cu notificările oprite, chiar dacă badge-ul pentru conversații active afișează zero. La zero eligibile, cardul Inbox păstrează contorul și legătura, iar zona acțiunii eliberează spațiul. Un contor aflat în curs de încărcare sau indisponibil are un mesaj propriu.

**Marchează toate informările ca citite** folosește contorul separat de informări operaționale. Filtrele de afișare păstrează selecția existentă de citire în masă. Indiferent de suprafață, un răspuns confirmat actualizează afișarea prin mecanismul de revalidare existent. Operațiunea în curs și mesajele de rezultat sau eroare rămân vizibile la schimbarea contoarelor.

### NAV‑08 · Compactarea Inbox

**Acțiuni de făcut** păstrează contorul canonic, inclusiv `0 de rezolvat`. **Filtre** afișează selecțiile curente în antet cât timp panoul este restrâns. La expandare, controalele existente arată selecția. Cardul **Conversații** păstrează accesul și folosește etichetele compacte `0 necitite`, `1 necitită` și echivalentele la plural.

**Informări operaționale** pune titlul și contorul pe același rând, cu reflow la lățimi mici. Lista de informări necitite din toate categoriile își deduce starea goală din contorul confirmat la zero. În celelalte filtre rămâne explicația pentru lista goală, inclusiv când contorul și lista au arii diferite. Încărcarea și indisponibilitatea contorului au propriile mesaje.

Confirmarea citirii folosește feedbackul accesibil existent, cu acord la singular și plural. Mesajele de succes din Inbox se retrag după opt secunde. Erorile, răspunsurile neconfirmate și semnalele pentru operațiuni active rămân afișate. Condițiile NAV‑07 pentru acțiunile de citire în masă și regulile de revalidare rămân în vigoare.

## Fotografii în conversație · Slice C local

Participanții pot alege una sau mai multe fotografii sau pot folosi camera. În conversația normală textul este opțional. Corectarea oficială cere motiv textual. Arhiva afișează numărul imaginilor distincte accesibile și folosește același viewer ca mesajul. [Drafturi, miniaturi și compatibilitate](TASK-CONVERSATION-PHOTOS-V22.md).

## Conversație, istoric și corectare — Slice B local

În detaliu apare ultima intrare permisă, cu autorul, ora și tipul intervenției. Participanții deschid **Conversație**. Raportorul care poate citi numai istoricul deschide **Istoric**, inclusiv când chatul este dezactivat. Dialogul încarcă maximum 30 de intrări odată, păstrează poziția la încărcarea celor mai vechi și cere noutățile la revenire sau la un semnal al aplicației. Clarificările și reatribuirile își păstrează instrucțiunile. Linkul către un Task suplimentar apare când utilizatorul poate citi și acel Task. Justificarea, răspunsul la blocaj și formularul pentru intervenția suplimentară rămân interactive în locul lor.

Din Inbox sau Task, **Solicită corectare** deschide același dialog în modul de verificare. Managerul vede Taskul și efectul deciziei, scrie motivul oficial sau alege explicit un mesaj propriu din ciclul curent, apoi apasă **Trimite și redeschide taskul**. Poate închide fereastra sau reveni la conversația normală înainte de trimitere. O instrucțiune nouă apare o singură dată în cronologie. La reutilizare, mesajul rămâne la ora originală și decizia apare la ora sa. Cititorul istoricului primește motivul oficial. Mesajul obișnuit păstrează starea Taskului. Galeria din Slice A rămâne disponibilă pentru dovezile existente.

> Document istoric de planificare/decizii, păstrat pentru context; nu este runbook-ul operațional curent. Pentru implementare, permisiuni și deployment consultați [PROJECT-CURRENT-STATE](PROJECT-CURRENT-STATE.md) și documentele asociate. Afirmațiile de aici nu confirmă activarea sau siguranța unei funcții astăzi.

## Detaliul Taskului și fotografiile — Slice A local, 24 noiembrie 2026

Detaliul afișează titlul o singură dată când descrierea diferă doar prin spații sau rânduri goale. Orice descriere distinctă își păstrează textul. Rezolvarea raportată apare cu caractere aldine. În Inbox, informarea despre rezolvare afișează în același stil textul înregistrat la data evenimentului.

Managerul deschide **Conversație** din Task sau din informarea de verificare. **Confirmă și închide** și **Solicită corectare** sunt alăturate când încap, iar formularul pentru intervenția suplimentară rămâne dedesubt. În Slice A, corectarea cere alegerea explicită a unui mesaj propriu eligibil și confirmarea motivului oficial.

O fotografie disponibilă se deschide din miniatură prin atingere, click sau tastatură. Galeria păstrează proporțiile fotografiei normalizate și afișează poziția în grup. Permite zoom, deplasare și navigare. Închiderea readuce focusul la miniatură. Back închide mai întâi fotografia.

Galeria folosește autorizarea specifică sursei fotografiei, inclusiv pentru fotografiile unei sesizări văzute din Task. Cere semnături la afișarea miniaturilor sau la selectarea unei fotografii. La expirare sau eroare permite o singură reînnoire pentru imaginea montată. Un refuz elimină fotografia din ambele vizualizări. O semnătură deja emisă este valabilă până la expirare, iar octeții deja primiți pot fi păstrați de browser. Fotografiile din conversație aparțin unei etape ulterioare.

## Solicită corectare — candidat local Web, 2026-11-19

- În panoul comun de verificare din Inbox și detaliul Taskului, **Deschide conversația** deschide dialogul existent al Taskului; câmpul separat **Instrucțiune de corectare** dispare.
- Managerul trimite în conversație indicația, apoi apasă **Solicită corectare** și alege explicit unul dintre mesajele proprii persistate după rezolvarea curentă. Nu se preselectează niciun mesaj, inclusiv când există unul singur; mesajele executantului, ale altor utilizatori și ale ciclurilor anterioare nu sunt opțiuni.
- Dialogul afișează integral motivul oficial selectat, cu scroll intern, și cere **Confirmă redeschiderea**. În lipsa unui mesaj eligibil oferă explicația și legătura spre conversație; dacă accesul a fost pierdut sau rezolvarea s-a schimbat, corectarea este blocată.
- Confirmarea reutilizează redeschiderea existentă a aceluiași Task. **Confirmă și închide**, Taskul suplimentar, istoricul, citirea informărilor, fotografiile și notificările păstrează contractele existente.

Această simplificare este implementată și verificată local, nu instalată. Necesită conversația activă și accesul managerului la ea. [Detalii, limite și validare](TASK-RESOLUTION-CORRECTION-CHAT-20261119.md).

## Task Push Android — Development/Test, 2026-11-19

- Preluarea Taskului, începutul lucrului și mesajele noi folosesc notificările de sistem Web Push cu text generic. O apăsare deschide Taskul, iar notificarea unui mesaj deschide conversația.
- Butonul **Sunet conversații** și redarea audio dependentă de polling sunt eliminate din Inbox. Informările, ordinea, badge-ul și citit/necitit folosesc în continuare Inboxul existent.
- Sunetul urmează setările Android și browserului. Product Owner a confirmat pe Android fizic toate cele trei alerte cu sunet în fundal și deschiderea corectă a Taskului/conversației. [Release și limitele probelor](TASK-PUSH-ANDROID-DEVTEST-20261119.md)

## Task UX v21.3 — Development/Test, checkpoint istoric

Verificarea tehnică găzduită a trecut la acest checkpoint. Funcțiile de mai jos sunt păstrate, cu excepția semnalului audio local, înlocuit în release-ul Push Android de mai sus. Consultă [verificările și limitele release-ului v21.3](TASK-UX-V21-3-DEVTEST-20261118.md).

- **Schimbă divizia** deschide direct meniul cu diviziile eligibile. O alegere diferită se salvează imediat prin API-ul existent. Divizia confirmată rămâne afișată până la răspuns.
- În Inbox, **Stare informări** pornește pe **Necitite** și oferă în continuare **Toate** și **Citite**. Informările din toate categoriile urmează aceeași ordine, cu necititele întâi și cu cele mai recente primele în fiecare grup. **Acțiuni de făcut** depinde de acțiunile încă necesare și de filtrul de categorie.
- La checkpoint-ul v21.3, **Sunet conversații** era un semnal opțional în prim-plan. Controlul și mecanismul audio local au fost eliminate din release-ul Task Push Android; informările folosesc Inbox și notificările de sistem existente.
- **Lucrul a început** apare la trecerea efectivă din **Preluat** în **În lucru**. Managerii autorizați primesc câte o informare cu marcarea existentă ca citită. Reluarea păstrează informarea existentă de reluare, iar preluarea păstrează **Task preluat**.
- Reactivarea fotografiilor în Development/Test are o [procedură separată](RELEASE-ROLLBACK.md#reactivarea-fotografiilor-în-developmenttest).

## Task UX v21.2 — candidat local

- Titlurile, descrierile și mesajele lungi se împart în rânduri în Taskuri, Cereri și Inbox. Previzualizarea conversației păstrează două rânduri, iar dialogul afișează mesajele integral cu scroll intern.
- În detaliul Taskului, **Locație** și **Schimbă divizia** au etichetele și valorile aliniate și în timpul editării. Controlul păstrează zona tactilă de 44 px.
- Panourile Task și Cerere numără fotografiile disponibile din metadatele la care actorul are acces. **Fotografii (0)** apare dacă lista nu poate fi obținută. Mesajul de indisponibilitate rămâne vizibil la deschiderea panoului. Încărcarea fotografiilor la crearea unei cereri folosește fluxul STAFF existent.
- În atribuirea directă din **Creează** se preselectează unica divizie eligibilă a actorului la locația aleasă. La atribuirea unei sesizări din Inbox se folosește unica divizie eligibilă a executantului propus sau, în lipsa lui, a reporterului. Selecția se poate schimba. Sesizarea STAFF obișnuită urmează fluxul de raportare existent.
- Inbox afișează **Task preluat** autorului atribuirii curente dacă acesta are încă acces. Conversațiile și preluările necitite contribuie la badge cu cel mult un semnal per Task, inclusiv după finalizare. Taskurile care au deja o acțiune sunt numărate o singură dată. Alte informări își păstrează contorul din Inbox.
- În **Necesită atenție**, prioritățile și ordinea termenelor pentru Taskurile active rămân în vigoare. Activitatea operațională recentă ordonează Taskurile cu aceeași prioritate și același termen sau din grupul închis, înaintea datei de creare. Deschiderea unei fișe nu o urcă în listă. Sortările manuale și filtrele își păstrează regulile.
- În acest checkpoint istoric, **Trimite pentru corectare** folosea un câmp separat pentru instrucțiunea de redeschidere. Candidatul local [Solicită corectare](#solicită-corectare--candidat-local-web-2026-11-19) înlocuiește acel câmp cu alegerea explicită a unui mesaj din conversație și păstrează redeschiderea și istoricul operațional existente. Conversația poate fi folosită pentru comunicare în orice stare.

Vezi [pregătirea release-ului Web + API](RELEASE-ROLLBACK.md#task-ux-v212--candidat-web--api-pentru-developmenttest).

## Task detail and conversation — referința Web v21.1

Detaliul prezintă titlul, starea, locația, divizia, responsabilul și termenul. Acțiunile principale au prioritate pe telefon, iar câmpurile scurte sunt aliniate într-un rând pe desktop când spațiul permite. Clarificarea managerială apare în contextul blocajului. Aprobările goale lasă disponibilă acțiunea de solicitare pentru executantul eligibil.

- Linkul din Inbox și reîncărcarea URL-ului deschid un singur Task pe baza listei autorizate. Reordonarea listei și revalidarea sesiunii pentru același actor păstrează detaliul. Dacă lista confirmă că Taskul a dispărut ori refuză accesul, pagina afișează mesajul dedicat și oferă revenirea la listă cu filtrele păstrate.
- Executive Manager eligibil vede **Schimbă divizia** și divizia curentă. Deschiderea selectorului încarcă opțiunile autorizate. Alegerea unei divizii diferite pornește o singură salvare. Numele afișat se actualizează după confirmarea API.
- **Fotografii (n)** numără imaginile disponibile din metadatele autorizate, inclusiv din sesizare când executantul are acces. Zero cere o listare completă și reușită. Dacă listarea eșuează ori atașamentele sunt dezactivate, butonul afișează „număr indisponibil”.
- **Istoric operațional** apare pentru un rezultat cu evenimente și păstrează toate intrările. O eroare afișează un mesaj propriu.
- **Necesită atenție** aplică prioritățile primite de la server. În același grup de prioritate, Taskurile închise administrativ sau verificate sunt ordonate de la cea mai recentă dată de creare. Sortările explicite și filtrele păstrează semantica lor.

Aceste modificări aparțin Web. Contractele, autorizarea și schema sunt furnizate de release-ul v21. Consultă [pregătirea Development/Test](RELEASE-ROLLBACK.md#task-ux-v211--devtest-web-only) pentru publicare și revenire.

**Conversație** afișează autorul, ora și cel mult două rânduri din ultimul mesaj. Dialogul are scroll intern, pagini de istoric și câmpul de scriere accesibil la redimensionarea spațiului vizibil. Mesajele și instrucțiunile operatorilor sunt diferențiate discret. Fiecare mesaj trimite o informare personală participanților autorizați, cu autorul exclus. Inbox folosește marcarea existentă și deschide direct conversația. După reatribuire, noul executant vede istoricul, iar informările se emit de la următoarea trimitere.

## UX-2 — compactare și prioritizare locală, 2026-10-22

Implementat pe `work/ux-2-compaction`, pornind din UX-1 `9b60a235e36b0c8fc40ce46cf1252c63917f1b35`. Candidatul este exclusiv local, fără push/deployment sau acceptare pe telefon fizic; filtrul experimental Push `825d823` nu este în ascendența branch-ului.

- Detaliul păstrează căutarea/sortarea/filtrele montate, dar ascunse cât timp taskul este deschis; revenirea păstrează selecțiile. Contextul este compact, descrierea rămâne vizibilă și ACK rămâne sub aceleași condiții de eligibilitate.
- Taskuri/Workload: metadate compacte și termen fără secunde în rezumat (anul și valoarea ISO se păstrează), controale de navigare secundare de minimum 44 px, deschidere în dreapta pe desktop. Motivul Workload apare sub titlu și nu mai seamănă cu un buton.
- Inbox: acțiunile preced informările; notificările citite și deciziile reporterului sunt grupate ca informări, fără eliminare sau marcare automată ca citit. Cardurile rămân într-o singură listă cu chei stabile, pentru a păstra formularele la regrupare. Filtrele existente păstrează domeniul lor; rezumatul filtrelor active rămâne vizibil. Informările de atribuire rămân persistente și reautorizate la deschidere.
- Navigarea desktop este în fluxul paginii, deasupra conținutului; pe mobil rămâne jos. Workload are destinație și indicator activ pentru aceleași roluri manageriale ca intrarea existentă din Acasă. Nu reprezintă o permisiune backend nouă.
- Cererile păstrează deschiderea progresivă și panourile existente. Nu s-au modificat API, reguli ACK/BLOCK/reassignment, autentificare, schema, workers, Push, variabile sau instanțe.

Verificare locală: 277 regresii Web și 10 teste Chromium PASS; typecheck/build PASS. Cele 398 PASS ale UX-1 sunt dovezi istorice, nu numărul rerulat pentru UX-2. Comparație nouă: 20 scenarii logice / 40 PNG, aceleași date sintetice, roluri, ceas, ro-RO, Europe/Bucharest, 390×900 și 1440×900; zero cereri externe, mutații API și erori JavaScript. Pe scenariul mobil capturat, ACK ocupă y=505–554 px, față de 889–938 px. Taskuri și Workload arată două carduri complete pe mobil (anterior unul), respectiv trei pe desktop (anterior unul).

| Pagină | Mobil înainte → UX-2 | Desktop înainte → UX-2 |
|---|---|---|
| Taskuri | 1415 → 1228 px | 1411 → 900 px |
| Workload | 1417 → 1113 px | 1374 → 934 px |
| Inbox | 1011 → 953 px | 1036 → 900 px |
| Detalii task | 1877 → 1411 px | 1732 → 1196 px |
| Cereri | 900 → 900 px | 900 → 900 px |

Înălțimile includ spațiile de navigare și celelalte carduri; minimum 900 px nu înseamnă conținut neschimbat. Cazul ACK de mai sus nu garantează primul ecran pentru descrieri arbitrar de lungi. Nu există overflow orizontal în capturile verificate. Riscul rămas este acceptarea pe dispozitive fizice și cu date reale, ambele neexecutate; nu se revendică acceptare găzduită. Revenire locală: anularea commitului UX-2, păstrând istoricul; fără rollback DB.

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

## 9A. Administrare · Slice 3B local

Executive Manager poate trece direct între Utilizatori, Locații și Divizii. Rapoartele au propria rută. Listele au căutare, filtru de stare și acces direct la formular sau detaliu. Înapoi revine la contextul din care s-a deschis detaliul, iar navigarea protejează ciornele și operațiunile neconfirmate.

Editorul unic păstrează numele, username-ul, emailul opțional, starea, rolurile și resetarea PIN-ului. PIN-ul curent rămâne privat. Fiecare locație grupează accesul explicit, apartenențele de lucru și responsabilitățile manageriale independente. Alegerea unei divizii în mai multe locații adaugă numai perechile selectate sau confirmate prin acțiunea «Adaugă în toate». Relațiile inactive apar în istoric. Salvarea este agregată, iar un conflict păstrează ciorna și cere reîncărcarea explicită.

Rezumatul rămâne lateral pe desktop și se poate extinde pe mobil. Separă locațiile accesibile, apartenențele eligibile, responsabilitățile configurate, ariile operaționale confirmate și relațiile inefective. Ciorna este marcată separat.

Locațiile și Diviziile afișează aceeași asociere în ambele perspective, cu manageri și membri. La editarea unei entități, codul rămâne cel existent. Dezactivarea păstrează istoricul, iar asocierea unei locații și divizii lasă accesul utilizatorilor la configurația existentă.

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
