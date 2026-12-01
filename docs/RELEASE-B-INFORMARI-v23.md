# Release B · Informări, fotografii și documente PDF

**Închidere la 1 decembrie 2026.** Development/Test a trecut 60/60, Commercial 36/36 și Client Production 22/22. Cele 118 verificări sunt cumulative pe etapele și dispozitivele raportate. Instanțele au fiecare LEGACY v23, ledger 1–23. Informările nu sunt incluse în Rapoarte. Mesajele vocale sunt amânate. [Baseline și dovezi](PROJECT-CURRENT-STATE.md#release-b-v23-across-all-three-instances)

În Development/Test, Product Owner a confirmat Android 14/14 și iPhone 14/14 pentru Release B inițial (`22050325523fdcecf4e295b5493e9734e5027c8e`). Pentru patch-ul PDF și navigarea din notificări (`66f6f45fb6240288b1c43e4f8a1d76a9a0a8d023`), a confirmat 7/7 pe fiecare platformă. Compact Chat (`6ae21fb154db5c7036dc28fcc461cc0152683ed1`) a trecut 9/9 pe fiecare platformă.

## Conversația compactă

Pe telefon, conversația păstrează logo-ul profilului, identitatea utilizatorului, accesul administrativ și toate destinațiile rolului. Săgeata revine la lista Informărilor. Antetul mobil prezintă până la șapte cuvinte din subiect, în maximum trei rânduri. Pentru titlurile lungi, primele două rânduri pot ocupa și zona de deasupra butonului Opțiuni. Lista afișează subiectul integral. Pe desktop se păstrează antetul și navigarea existente.

La deschidere se afișează ultima pagină. La începutul istoricului, „Mesaje anterioare” încarcă pagina precedentă și păstrează poziția. Citirea automată avansează numai prin secvențe consecutive observate. Agrafa deschide un panou cu Cameră, Galerie și Document PDF pe același rând. Se închide la selecție, la o nouă apăsare a agrafei, la clic în exterior sau cu Escape. Un răspuns în lucru rămâne protejat la navigarea spre alt ecran. Rezultatele fizice pentru tastatură, rotire și navigație sunt consemnate în fiecare raport de acceptare.

La 320 × 720 și 390 × 844 CSS px, în ambele profiluri, istoricul vizibil pentru Staff a crescut de la 200 la 511 px, respectiv de la 324 la 635 px. Composer-ul gol ocupă 55 px, bara inferioară 49 px, iar antetul global cu nume scurt 52 px. La 320 px, un nume lung de Executive Manager folosește un antet de 77 px. În același scenariu, un subiect lung folosește un antet de conversație de 96 px și rămân 443 px pentru mesaje. Măsurătorile provin din capturi Chrome la zoom 100%, cu panoul agrafei închis.

## Ce poate face un coleg

Din Acasă, **Sugestii și informări** oferă fluxul existent **Sugestie** și lista **Informări**. Fiecare publicare creează o conversație cu subiect permanent, cel puțin un destinatar și text ori fișier valid. Participanții activi pot răspunde. Lista arată activitatea recentă, numărul participanților, textul sau tipul ultimului mesaj, data, necititele și starea Mute. Lângă subiect și numărul de participanți, butonul secundar „⋮ Opțiuni” deschide meniul pentru participanți, fotografii și documente, notificări și arhivare. Mesajele primite sunt în stânga, iar răspunsurile proprii în dreapta. Evenimentele de sistem au o prezentare discretă. Atașamentele se aleg din meniul Atașează. Interfața distinge selecția de pe dispozitiv de finalizarea uploadului și permite trimiterea fișierelor fără text.

Directorul dedicat expune doar identificatorul și numele afișat, în pagini de 30. Criteriile folosesc OR între valori și AND între categorii. Locația și divizia trebuie să aparțină aceleiași apartenențe active, inclusiv asocierea activă locație–divizie. Filtrul de rol folosește catalogul comun al aplicației, inclusiv rolurile funcționale existente pe conturile cu roluri multiple. Numele adăugate explicit completează selecția. Numărul și lista exclud creatorul, duplicatele și conturile inactive. Confirmarea pentru întreaga companie arată numărul final. Publicarea recalculează selecția. O modificare a mulțimii impune o previzualizare nouă.

În **Opțiuni → Participanți**, numai creatorul activ vede lângă fiecare nume **La zi** sau **Mesaje necitite**. „La zi” înseamnă că participantul nu are mesaje ale altor autori după cursorul său `last_read_seq`. Mesajele proprii, Mute și arhivarea nu schimbă această definiție. Rezumatul „Destinatari la zi” acoperă toate paginile și exclude creatorul. Pentru cineva adăugat ulterior, istoricul anterior este disponibil, iar necititele încep cu evenimentul de adăugare. Starea nu atestă parcurgerea istoricului anterior, deschiderea unei fotografii, descărcarea unui document sau înțelegerea conținutului.

Lista obișnuită de participanți rămâne disponibilă colegilor din conversație. Când creatorul deschide dialogul sau schimbă pagina, Web cere proiecția `readStatus=1` a aceluiași endpoint. API-ul verifică participarea și identitatea creatorului înainte de a calcula stările și totalul într-o singură interogare. Răspunsul este `private, no-store`. Redeschiderea dialogului actualizează situația. Nu se înregistrează confirmări individuale per mesaj sau ore de citire.

Numai creatorul activ poate adăuga persoane. Confirmarea explică accesul la întregul istoric și la toate fișierele publicate. Participanții noi încep cu progresul citirii la secvența precedentă adăugării. Evenimentul adăugării și mesajele ulterioare se contorizează normal. Mesajul de sistem identifică autorul, persoanele adăugate și data. Participarea persistă la schimbarea organigramei. Dezactivarea oprește accesul și emiterea de URL-uri noi. Reactivarea aceluiași cont redeschide istoricul și preferințele, fără livrări Push retroactive. Cât timp creatorul este inactiv, participanții continuă conversația. Identitatea unui cont aparține aceleiași persoane pe toată durata sa de viață.

**VOICE DEFERRED — COMPATIBILITY NOT DEMONSTRATED.** Probele desktop existente au fost reutilizate. În laborator au lipsit perechea fizică Android–iPhone și o origine HTTPS locală de încredere pe ambele dispozitive. Redarea bidirecțională, durata, derularea și eliberarea microfonului pe cele două dispozitive rămân nedemonstrate. Schema, UI-ul și runtime-ul livrat conțin doar text, fotografii și PDF.

## Date și autorizare

| Tabel nou | Responsabilitate |
| --- | --- |
| `communications` | Creator, draft privat, subiect, ultima secvență și ultima activitate |
| `communication_participants` | Participarea stabilită explicit, data intrării, Mute, arhivare, progres de citire și pragul de reactivare Push |
| `communication_messages` | Mesaje și evenimente de adăugare, secvență unică pe conversație, autor, cheie de operație și amprenta cererii |
| `communication_media` | Proprietar, conversație, asocierea la mesaj, tip, nume, dimensiuni, MIME, SHA-256, expirarea rezervării și starea staging |

O singură tranzacție publică mesajul, participanții, legăturile fișierelor și intențiile de notificare. Blocarea rândului conversației serializează secvențele. Cererea repetată cu aceeași cheie și același conținut returnează receipt-ul inițial. O cheie refolosită cu alt conținut este refuzată. Cheile externe compuse leagă autorul, mesajul și conversația unui fișier. Triggerul de conținut verifică mesajul la COMMIT, după asocierea fișierelor. Asocierea publicată este imuabilă. Indexurile acoperă participanții, secvențele, arhiva și rezervările. Modelul Task își păstrează triggerul, limita foto și politicile proprii.

API-ul verifică autentificarea și contul activ. Orice coleg activ poate selecta orice alt cont activ al aceleiași instanțe, inclusiv un manager sau un coleg fără acces operațional la locații. Pentru istoric, fișiere, membri și URL-uri semnate se verifică participarea. Rolul Executive nu conferă acces implicit. Draftul aparține creatorului, iar rezervarea autorului ei. Preferințele și progresul se actualizează exclusiv pentru identitatea autentificată. Tabelele au RLS, acces direct restricționat și proprietar verificat. Verificatorul v23 controlează coloanele, constrângerile, cheile, indexurile, funcțiile, triggerele și ACL-urile.

## Fișiere private

Cele trei opțiuni ale agrafei sunt Cameră, Galerie și Document PDF. Se acceptă maximum 10 fișiere mixte pe mesaj și maximum 10 MiB per fișier. Fiecare rezervare primește o cheie atribuită de server în bucketul privat existent, în prefixul `communications/<id-rezervare>/`. Numărul destinatarilor nu multiplică obiectele. URL-ul PUT expiră la 600 s și semnează dimensiunea declarată. API-ul verifică dimensiunea reală din Storage și limitează citirea efectivă. Rezervările expiră după 24 h. Cleanup-ul blochează rândul, așteaptă peste 610 s de la ultima emitere PUT și verifică starea publicării înainte să șteargă staging sau fișierele unui draft abandonat. Pentru un fișier publicat poate elimina numai staging.

Fotografiile folosesc Sharp/libvips și limitele existente pentru decodare și normalizare. Miniatura JPEG are cel mult 12 KiB. Galeria refolosește vizualizarea și zoomul fotografic. Fișierul mare se încarcă la cerere.

**PDF-ul acceptat păstrează exact octeții încărcați.** Validatorul Linux verifică antetul, finalul și structura cu qpdf. Fiecare dintre cele două inspecții rulează pe un fișier temporar privat, cu recuperarea automată dezactivată, 256 MiB spațiu virtual, 6 s CPU, 8 s timp total și cel mult 4 MiB de ieșire. Versiunea API verificată include qpdf 12.3.2-r0. Sistemul admite cel mult două procesări generale simultane. [Licența qpdf](https://qpdf.readthedocs.io/en/stable/license.html) · [Opțiunile de inspecție](https://qpdf.readthedocs.io/en/stable/cli.html)

Patch-ul acceptă legături interne reciproce între intrările din cuprins, hyperlinkuri HTTP(S) explicite pe adnotări Link și formulare AcroForm simple cu câmpuri text pasive. Documentele criptate, deteriorate, cu revizii incrementale, scripturi, acțiuni automate, fișiere încorporate sau funcții de formular în afara profilului acceptat sunt respinse. Validarea structurală are limite și aplicația păstrează descărcarea privată și deschiderea externă.

## Observații din acceptarea fizică

Product Owner a confirmat pe Android și iPhone actualizarea PWA și păstrarea sesiunii, semnalizarea vizuală și sonoră, Push în fundal și cu telefonul blocat, conversația exactă, fotografiile și PDF-urile, citirea automată, starea participanților, citirea multiplă, Mute și notificările Task.

- Un PDF de 894.850 de octeți trece inspecția structurală qpdf. Validatorul instalat returnează 422 deoarece interpretează toate cele nouă chei `/Prev` ale cuprinsului ca revizii incrementale. Proba offline a reprodus respingerea pe versiunea instalată și acceptarea pe patch. Web explică o respingere definitivă pe rândul fișierului și permite eliminarea sau înlocuirea lui. Textul și celelalte fișiere rămân în editor până la trimiterea explicită. Erorile temporare permit reîncercarea.
- Un clic pe notificare putea întâlni un GET al paginii Acasă în curs sau o dovadă de recuperare păstrată de altă fereastră. Navigarea folosea aceeași verificare ca reîncărcarea PWA și afișa același mesaj pentru toate blocajele. Ambele condiții sunt reproductibile. Telemetria din sesiunea fizică nu distinge care era activă în acel moment. În patch, notificarea deschide ruta exactă în fereastra care o primește. Un draft local, o scriere în curs sau un rezultat incert păstrează ruta în așteptare. Mesajul apare în conținutul paginii, sub antet. Rezolvarea operațiunii reia navigarea, iar închiderea mesajului anulează intenția. Votul tuturor ferestrelor la actualizarea PWA își păstrează propriile protecții.

Mesajul și arhiva afișează pictograma PDF, numele curățat și dimensiunea. Descărcarea explicită cere API-ului un URL semnat de 60 s. Obiectul are `Content-Disposition: attachment` și `Cache-Control: private, no-store`. Browserul salvează fișierul cu numele afișat. Utilizatorul îl poate deschide din descărcările dispozitivului. Platformele cu partajare nativă de fișiere pot oferi și meniul sistemului. Aplicația nu randează pagini, nu extrage text și nu încarcă un PDF pentru a afișa lista. Revocarea accesului oprește imediat emiterea altor URL-uri. Un URL deja semnat poate funcționa până la propria expirare.

## Inbox, Push și PWA

În Chrome, adresa unei ferestre raportată către service worker poate rămâne cea a documentului inițial după navigarea internă. La clicul pe o notificare de conversație, workerul transmite destinația și ferestrei a cărei adresă pare să coincidă. Routerul verifică pagina efectiv afișată. Când nu există o fereastră a aplicației, workerul deschide ruta validată într-una nouă.

**Deschiderea unei notificări.** Pe Acasă sau în altă pagină, butonul temporar „Mesaj nou în Informări” păstrează identificatorul conversației care a generat alerta. Clicul folosește aceeași verificare a destinației și aceeași protecție a formularelor ca Web Push. Dacă ai un draft, termină sau închide formularul și apasă „Deschide notificarea”. La deschiderea aplicației dintr-o notificare, autentificarea continuă către conversația respectivă. Un coleg care și-a pierdut accesul primește un mesaj generic. Plicul din bara de navigare deschide în continuare Inboxul.

**Marchează toate ca citite.** În Inbox → Conversații și în lista Informări, același buton include toate conversațiile accesibile cu mesaje necitite, inclusiv cele arhivate și cele cu notificările oprite. Butonul rămâne disponibil și când singurele necitite sunt în aceste două categorii. Înainte de confirmare, API-ul fixează ultima secvență publicată pentru fiecare conversație selectată. Confirmarea și reîncercările folosesc aceleași limite, în loturi de cel mult 500 de conversații. Mesajele ulterioare rămân necitite.

API-ul verifică identitatea activă și participarea la scriere. Operațiunea avansează exclusiv `last_read_seq` al acelui cont. Preferințele și înregistrările operaționale au fluxuri separate. „La zi” include marcarea explicită. Starea nu atestă consultarea efectivă a unui mesaj sau fișier și nici înțelegerea conținutului. Cât timp creatorul ține lista participanților deschisă, reîmprospătarea periodică deja existentă a conversației actualizează stările din listă. Celelalte ferestre vizibile de pe aceeași origine primesc și un semnal local de reîmprospătare la marcarea multiplă.

Inbox are o singură intrare pentru Informări. Contorul numără conversațiile distincte cu mesaje necitite ale altor autori, excluzând conversațiile arhivate sau muted. Contorul operațional continuă să numere acțiunile și informările Task conform regulilor Release A. În interiorul unei conversații, necititele rămân vizibile indiferent de preferințe. Citirea automată folosește cursorul v23 existent. Numai conversația activă, în fereastra vizibilă și focalizată, poate confirma mesaje consecutive observate. Un mesaj obișnuit trebuie să fie vizibil în proporție de cel puțin 65%, iar unul mai înalt decât zona de citire trebuie parcurs de sus în jos. Meniul și dialogurile suspendă confirmarea. O secvență lipsă din istoricul paginat oprește avansul. Cererile sunt grupate și păstrează progresul monoton. Contorul apare pe Acasă, pe cardul Informări și în zona Conversații din Inbox. Pe tabul Inbox, plicul cu număr este separat de contorul de acțiuni. Un răspuns propriu păstrează mesajele colegilor necitite.

Notificările generale folosesc outbox-ul și worker-ul existent. Semnalele se grupează pe conversație, destinatar și minut calendaristic. Livrarea este programată după închiderea ferestrei. Un mesaj din fereastra următoare poate crea un semnal nou. Publicarea materializează în lot destinatarii eligibili și abonamentele active. Worker-ul reverifică participantul, contul, abonamentul, Mute și existența mesajelor necitite înaintea livrării sau reîncercării. Expeditorul nu primește notificare pentru propriul mesaj. Arhivarea singură păstrează Push activ. Ecranul blocat afișează brandingul instanței și „Mesaj nou”. Datele de navigare conțin identificatori și ruta conversației.

În prim-plan, semnalul eligibil și ora serverului vin în același răspuns cu contoarele. Prima citire la deschidere sau revenire stabilește punctul de plecare. Trimiterea formularului de autentificare pregătește Web Audio în timpul gestului utilizatorului, înainte de răspunsul API. Pregătirea este silențioasă. După restaurarea unei sesiuni sau reîncărcarea paginii, un clic în aplicație ori o apăsare de tastă poate activa audio pentru mesajele următoare. O fereastră vizibilă cu audio activ poate semnaliza și când utilizatorul scrie în altă fereastră. Mesajul eligibil afișează „Mesaj nou în Informări”. Tonul local folosește 880 și 1175 Hz, cu un scurt interval de volum stabil pentru ambele note. Dacă dispozitivul are un abonament activ și există un eveniment grupat, se folosește notificarea sistemului. Ferestrele și service workerul coordonează prezentarea prin IndexedDB cu un identificator opac și o expirare. Repetarea aceleiași livrări în worker înlocuiește silențios notificarea cu aceeași etichetă. Reactivarea notificărilor unei conversații pornește de la secvența curentă. Permisiunea browserului, volumul și modul silențios influențează rezultatul la utilizator.

Lista se reîmprospătează la focus, revenirea online și după acțiuni. Conversația vizibilă citește incremental, câte 30 de mesaje, la aproximativ 20 s. În fundal temporizatorul nu emite cereri. Contorul general folosește ciclul existent. PWA păstrează protocolul Release A pentru ferestre multiple. Trackerul protejează textul, fișierele selectate, uploadurile, publicarea, retry-ul și rezultatele incerte. Un click Push către altă conversație oferă deschiderea după salvarea sau închiderea formularului. Receipt-ul salvat local conține doar identificatori. Închiderea forțată de sistem poate pierde textul și fișierele nesalvate din RAM. Receipt-ul unei publicări deja expediate se verifică din lista Informări.

## Migrare, rollback și recovery

V23 este aditivă, fără rescrierea migrațiilor istorice. Tranziția LEGACY explicită acceptă numai v22 și identitatea așteptată a bazei PostgreSQL 17. Ledgerul rezultat este 1–23. Profilul CLEAN păstrează baseline-ul v16 și ledgerul 17–23. Startup normal verifică schema. Respectă procedura fiecărei instanțe pentru identificarea țintei, TLS `verify-full`, CA aprobat, drain complet, excluderea tuturor writerilor și expirarea ultimelor PUT. Un COMMIT cu răspuns incert cere reverificarea independentă a ledgerului, structurii și datelor înainte de reluare.

După COMMIT v23, revenirea minimă păstrează API B și schema v23. `COMMUNICATIONS_READ_ONLY=true` suspendă scrierile generale, preluarea notificărilor generale și cleanup-ul lor. Istoricul și fișierele publicate rămân accesibile participanților. Readiness declară capabilitatea de scriere. Pentru a relua, se reactivează același API compatibil și se verifică readiness. Web A poate servi fluxurile operaționale împreună cu API B. Web B detectează API A și păstrează Sugestie disponibilă. API A refuză ledgerul v23. Restaurarea integrală este o intervenție distinctă, dependentă de țintă și de propriul checkpoint.

Instrumentele din `tools/recovery-v23` extind sursa recovery v22 `f13bb0bad0f7f88c4300a9c764330849fc5e4e8e`. Inventarul include mesajele, participanții, metadatele, fotografiile, miniaturile, PDF-urile și fișierele private ale drafturilor după expirarea PUT. Sunt verificate obiectele lipsă, suplimentare și neasociate, dimensiunile, SHA-256 și antetele PDF. Proba locală ia un snapshot PostgreSQL sub blocarea writerilor, folosește `pg_dump`/`pg_restore`, restaurează într-o bază separată și într-un Storage separat și recitește integral conținutul. Laboratorul folosește MinIO și catalog PostgreSQL local. Catalogul și copiile providerului real se verifică independent la o viitoare promovare autorizată.

## Pornire și verificare locală

Necesită PowerShell 7, Docker Desktop cu containere Linux, Node și pnpm conform manifestului. Execută în rădăcina worktree-ului Release B. Pe această stație, pnpm 11.16.0 se află în cache-ul Corepack. Pentru o copie nouă, primele trei comenzi pregătesc pachetele locale. În worktree-ul livrat se poate începe direct de la Start.

```powershell
$pnpmLocal = Join-Path $env:LOCALAPPDATA 'node/corepack/v1/pnpm/11.16.0/bin/pnpm.cjs'
node $pnpmLocal install --frozen-lockfile
node $pnpmLocal --filter @barrels/contracts build
node $pnpmLocal --filter @barrels/api build
.\tools\release-b-lab\lab.ps1 -Action Start
.\tools\release-b-lab\lab.ps1 -Action Status
.\tools\release-b-lab\lab.ps1 -Action CopyTestPin
```

Deschide [Web local](http://127.0.0.1:59112). Conturile sintetice sunt `lab-staff`, `lab-exec` și `lab-dept`. Lipește PIN-ul din clipboard în câmpul de autentificare. Scriptul păstrează secretele în profilul utilizatorului Windows sub DPAPI. [Readiness API](http://127.0.0.1:59111/api/v1/health/ready)

```powershell
.\tools\release-b-lab\lab.ps1 -Action Verify
.\tools\release-b-lab\lab.ps1 -Action ReadOnly
.\tools\release-b-lab\lab.ps1 -Action VerifyReadOnly
.\tools\release-b-lab\lab.ps1 -Action Recovery
.\tools\release-b-lab\lab.ps1 -Action ResumeWrites
.\tools\release-b-lab\lab.ps1 -Action Stop
```

`Verify` creează exclusiv în laborator o conversație Staff → Executive cu fotografie și PDF și verifică inclusiv refuzul pentru Department Manager. `Recovery` necesită încetarea scrierilor și expirarea a cel puțin 610 s de la ultimul PUT. Fiecare rulare folosește o bază și un volum nou de restaurare. `Stop` oprește containerele și păstrează volumele locale. Laboratorul este legat numai la loopback și folosește exclusiv date sintetice.

## Dovezi locale de acceptare tehnică

### Profiluri vizuale pentru acceptarea Release B

Web-ul laboratorului pornește implicit cu `barrel-hub`, profilul folosit în Development/Test. Selectorul existent `VITE_BRAND_PROFILE` se aplică la construirea imaginii Web. Pentru proba Report & Track, setează-l la `report-track` în procesul de build. Cu mediul Compose al laboratorului încărcat, `docker compose -f tools/release-b-lab/compose.yaml up -d --build --no-deps web` schimbă numai Web-ul. La încheierea comparației, elimină selectorul din proces și repetă comanda pentru a lăsa laboratorul în Barrel Hub.

Fiecare test vizual Release B se repetă pe ambele profiluri, pe mobil și desktop, cu aceleași date și dimensiuni. Verifică profilul activ în atributul HTML `data-brand` și în manifestul PWA. Pe traseul Acasă → Sugestii și informări → Informări, compară lizibilitatea titlului, descrierii, metadatelor și necititelor, precum și înălțimea cardului și a rândurilor.

Înainte de refinare, cardul generic din Acasă impunea prezentarea unui tile și text alb pe suprafața palidă din Informări. Contrastul era 1,15:1 și 1,07:1. Rândurile moșteneau o înălțime de aproximativ 140–143 px pe mobil și 230 px pe desktop. După refinare, cardul folosește suprafața de accent a profilului, iar lista are rânduri proprii. La zoom 100%, în Chrome la lățimile 320, 390 și 1280 px, un rând obișnuit a măsurat 93 px. Contrastul titlului cardului a fost 10,61:1 în Barrel Hub și 11,15:1 în Report & Track. În ajustarea finală, butonul Opțiuni folosește fundalul și conturul secundare ale profilului, cu trei puncte verticale și etichetă vizibilă. Măsurătorile la zoom 100% au fost 78 × 44 px pe mobil și 78 × 32 px pe desktop, cu 12 px până la grupul subiect–participanți. Contrastul textului a fost 11,98:1 în Barrel Hub și 11,15:1 în Report & Track.

### Probe funcționale și operaționale

| Suprafață | Probe executate |
| --- | --- |
| PostgreSQL 17 | Migrare din LEGACY v22 populat și separat din CLEAN v22 populat, conservarea datelor și ledgerului, profile CLEAN standalone și managed, verificarea catalogului v23 și pornirea în modul verify |
| Destinatari și concurență | 20, 100 și 500 de destinatari, roluri multiple, locație și divizie pe aceeași apartenență, excluderea inactivilor, refuz la schimbarea selecției, publicări și adăugări simultane, istoric paginat în ambele sensuri, citire concurentă cu o replică |
| Acces și notificări | Acces prin identificator cunoscut, neparticipant, draft străin, fișier din altă conversație, creator exclusiv, reactivare, contor distinct, arhivare, Mute înainte de retry și suspendarea revendicării generale din outbox. Transportul Push a fost înlocuit în test cu un expeditor local controlat |
| Media | Intrare de pe dispozitiv, upload semnat care include dimensiunea, fotografie Sharp și miniatură, PDF valid, invalid, deteriorat, criptat inclusiv cu parolă de deschidere goală, supradimensionat și cu acțiune interzisă, hash identic al PDF-ului descărcat, 403 anonim și fallback standard de descărcare |
| Interfață și versiuni mixte | Chrome la 1280 × 800 și Edge la 390 × 844, sugestie înregistrată, confirmarea destinatarilor, publicare PDF fără text, font de cel puțin 16 px, fără depășire orizontală, draft protejat la navigare din Push, rută exactă după login cu refuz pentru un neparticipant, Web A/PWA A cu API B și Web B cu API A |
| Restaurare independentă | Snapshotul final a reprodus 28 de tabele și ledgerul v23 în altă bază. Toate cele 23 de obiecte private, în total 8.295 de octeți, au avut același SHA-256 după restaurarea în volumul nou. Au fost recitite cu autorizare șapte PDF-uri originale |
| Rollback | API A refuză ledgerul v23. API B în mod read-only recitește fișierul original și contoarele, iar draftul, publicarea, rezervarea și preferințele primesc 503 |
| UX și notificări în prim-plan | Chrome în două ferestre cu backend și conturi sintetice separate. Alertă vizuală, un singur semnal Web Audio după interacțiune, refresh, mesaj propriu, Mute, arhivare și restaurare. Marcarea automată s-a verificat și separat pentru mesaje incomplet vizibile, pagini ascunse și secvențe lipsă. Un Push simulat în workerul instalat a afișat „Mesaj nou”, ruta corectă și o singură notificare cu aceeași etichetă după repetare. |
| Dispozitive și găzduire | Acceptarea fizică Android/iPhone, livrarea de la un provider Push real, consumul facturat și comportamentul providerului găzduit rămân de verificat pe o țintă autorizată |

### Verificarea sunetului pe Acasă

La verificarea navigării, un mesaj trimis după stabilirea sesiunii a produs în Chrome un singur buton de alertă și o singură pornire a semnalului Web Audio în două ferestre. Confirmarea citirii multiple între două verificări ale contoarelor a rămas silențioasă inclusiv pentru un mesaj primit după verificarea anterioară și inclus în selecție. Ambele controale au fost verificate în Barrel Hub și Report & Track la 390 și 1280 px. Un Push simulat local verifică datele și gruparea notificării. Livrarea fizică de la un furnizor rămâne o probă separată.

În candidatul `81ee797`, Chrome putea afișa alerta imediat după autentificare fără să fi creat vreun context audio. După un clic suplimentar, nivelul RMS al semnalului era −32,9 dBFS și doar aproximativ 80 ms depășeau −40 dBFS. În versiunea corectată, primul mesaj nou după login a produs 340 ms de semnal, cu nivel RMS −20,2 dBFS și circa 290 ms peste −40 dBFS. Măsurarea a folosit eșantioanele de la ieșirea grafului Web Audio. Într-o probă separată cu Chrome deschis pe Windows, nivelul de vârf al sesiunii QA din mixer a trecut de la 0 la cel puțin 0,0636 pe scara normalizată 0–1. Aceste valori descriu semnalul digital. Acceptarea sonoră fizică aparține persoanei care ascultă.

Pentru proba manuală, deschide două sesiuni Chrome alăturate, cu lab-staff pe Acasă și lab-exec în conversația sintetică de probă. Lasă fereastra Staff vizibilă. Dacă sesiunea Staff a fost restaurată, fă un clic în ea. Din Executive trimite o singură replică și așteaptă un ciclu al contoarelor, de până la aproximativ 30 s. Urmărește alerta și confirmă dacă ai auzit un singur semnal de două note. Notificările operaționale Task folosesc în continuare mecanismul existent de Web Push și sunetul permis de sistem. [Politica Chrome pentru redare audio](https://developer.chrome.com/blog/autoplay/)

## Volum și cost estimat

Istoricul documentat pentru 12 noiembrie–12 decembrie consemnează 7,929 GB egress din limita de 5 GB și aproximativ 92% din traficul Shared Pooler provenit din Development/Test în intervalul analizat. Acestea sunt valori istorice ale organizației. [Istoric egress](06-mvp-backlog.md)

Scenariu de dimensionare pentru o lună cu 1.000 de fotografii normalizate de 400 KiB și câte o miniatură de 12 KiB, plus 200 de PDF-uri de 1 MiB. Rezultă aproximativ **602 MiB Storage canonic**. Staging-ul temporar și copiile de siguranță se adaugă separat. Trei descărcări pentru fiecare PDF înseamnă aproximativ **600 MiB egress PDF**. O deschidere a fiecărei fotografii și trei vizualizări ale fiecărei miniaturi adaugă aproximativ **426 MiB**. La citirea staging pentru validare se adaugă dimensiunea originală a fiecărui upload. Verificarea independentă a backupului citește din nou fișierele. Lista celor 500 de participanți nu multiplică stocarea. În cazul vizualizării aceluiași document de către 500 de persoane, un PDF de 1 MiB poate genera 500 MiB de descărcări.

Railway folosește același API și aceiași workeri. Pentru 200 PDF, plafonul celor două procese de inspecție succesive ar permite până la circa 2.400 s CPU cumulat la limitele configurate. Consumul efectiv depinde de documente. Nu există proces extern facturabil sau serviciu recurent nou. Monitorizarea viitoare trebuie să distingă CPU/RAM API, Storage egress, Shared Pooler și loguri. Acestea sunt estimări, nu măsurători de facturare.

## Acceptarea manuală și promovarea ulterioară

Probele de mai jos descriu acceptarea în Development/Test sau în laborator. Pentru Client Production se aplică [regula 14 și rezultatele verificate](CLIENT-RELEASE-B-v23.md#physical-acceptance).

Pentru proba de notificare și citire multiplă, lasă destinatarul pe Acasă și trimite o singură replică din cealaltă sesiune. Verifică o singură alertă și un singur semnal sonor. Apasă alerta și verifică subiectul conversației. Cu alte două conversații necitite, deschide Inbox → Conversații → „Marchează toate ca citite”. Înainte de a confirma, poți trimite un mesaj suplimentar. După confirmare, verifică dacă numai acel mesaj a rămas necitit și dacă starea persistă după reîncărcare.

1. Din Acasă deschide Sugestie, apoi Informări. Creează o informare către un coleg. Verifică subiectul, numele și numărul destinatarilor.
2. Atașează o fotografie și un PDF cunoscut. Din al doilea cont deschide conversația, descarcă documentul și deschide-l din sistem. Verifică fotografia și cele două categorii din arhivă.
3. Adaugă al treilea cont și verifică mesajul de sistem, accesul la istoric și necititele. Verifică Mute și arhivarea independent pe al doilea cont.
4. Pregătește un răspuns nesalvat. Verifică protecția la actualizarea PWA și navigarea Push acolo unde platforma locală o permite. Probează separat dispozitivele fizice și interfața nativă la acceptarea pe o origine sigură aprobată.

În laboratorul de acceptare, Web Push și livrarea sa sunt dezactivate, cheia publică VAPID lipsește și la verificare erau zero abonamente active. Profilul Edge verificat folosea setarea implicită „Întreabă”, fără excepție pentru originea laboratorului. Testele locale cu expeditor controlat și service worker verifică eligibilitatea, gruparea, conținutul generic și ruta. Livrarea printr-un furnizor și sunetul perceput pe telefon necesită o probă fizică.

La acceptarea fizică autorizată în Development/Test, folosește două conturi și două dispozitive. După permisiunea pentru notificări și un gest în aplicație, trimite un răspuns din celălalt cont. Verifică o singură alertă în prim-plan și apoi cu ecranul blocat, fără subiect sau conținut privat. Deschide alerta cu un draft activ și verifică protecția lui. Repetă cu Mute, apoi cu o conversație arhivată cu notificări active. Verifică separat sunetul efectiv, setarea sistemului și starea aplicației pe Android și în PWA instalată pe iPhone.

Pentru Development/Test, după acceptarea locală se pregătește un prompt separat, cu SHA-ul ales, matricea versiunilor, declanșatoarele de deployment, checkpoint complet cu restore independent, revenire v23 și buget pentru drain, egress și downtime. Promovarea documentației se face cumulativ peste main curent.
