# Fotografii în conversația Taskului · schema v22

## Domeniu

Candidatul local A + B + C pornește de la Slice B `d0580e140f1b9bfc20d0b2a0e9d55030392bf62d`. Slice 0 este ultima versiune acceptată în Development/Test. Evaluarea pasivă Supabase este prevăzută pentru 26 noiembrie 2026.

## Publicare și citire

Executantul desemnat și managerii care au acces curent la conversație pot trimite text, fotografii sau ambele, inclusiv pe un Task închis. Opțiunile „Fă fotografie” și „Alege din galerie” folosesc încărcătorul existent. Camera fizică și permisiunile sistemului de operare se verifică pe telefon. În modul „Solicită corectare” managerul introduce în continuare motivul textual. Reutilizarea unui mesaj eligibil păstrează regula de autor și ciclul rezolvării din Slice B.

O rezervare are un proprietar, un Task și o cheie de idempotency. Plafonul de zece fotografii de conversație include rezervările active și fotografiile publicate. Dovezile operaționale își păstrează propriul plafon. Fotografia trece prin staging privat, confirmarea obiectului, validarea formatului și normalizarea Sharp. Pentru conversație se scriu numai `conversation/<attachmentId>/image` și `conversation/<attachmentId>/thumbnail.jpg`. Procesarea repetată folosește aceleași chei. Miniatura JPEG are maximum 12 KiB. Imaginile istorice își păstrează cheile și octeții.

Browserul verifică starea numai cât există procesare în compozitorul deschis și vizibil, într-o perioadă de cel mult un minut. După întrerupere, autorul poate selecta explicit din propriile drafturi disponibile. Pentru o trimitere incertă browserul păstrează local identificatorul operațiunii, separat pe utilizator și Task. La revenire verifică rezultatul în API. Expunerea draftului în arhivă și în conversație începe după commitul mesajului. Relațiile, motivul oficial, redeschiderea, auditul și efectele Inbox/Push ale corectării intră în aceeași tranzacție.

În arhivă, contorul numără ID-urile distincte disponibile și autorizate, inclusiv din sesizarea sursă, conform autorizării existente. O fotografie a unui follow-up aparține Taskului pe care s-a încărcat. Cronologia și arhiva folosesc același identificator și același viewer. Cererea pentru imaginea mare pleacă la deschidere. Pentru o fotografie istorică fără miniatură, Web v22 oferă „Deschide imaginea”. Pentru miniaturile noi, fiecare afișare reverifică accesul în API. Octeții deja primiți se pot reutiliza în memoria aceluiași cont, cel mult zece miniaturi și cel mult 60 de secunde.

Accesul de Istoric permite citirea motivului oficial. Metadatele foto private, contoarele de conversație, arhiva privată și ambele semnături cer participarea curentă. Listele de Taskuri folosesc interogările existente. Metadatele fotografiilor se citesc numai pentru pagina solicitată din cronologie sau arhiva Taskului. Un URL privat de citire deja emis poate funcționa până la expirarea sa de 60 de secunde.

## PostgreSQL și recuperarea drafturilor

Migrarea locală folosește tranzacția și ledgerul existente. Verifică LEGACY v21 înainte de aplicare și verifică structura finală înainte de înscrierea versiunii 22. Sunt păstrate și verificările pentru inițializarea CLEAN.

- `task_conversation_messages.body` acceptă NULL pentru un mesaj foto. Constrângerea de lungime continuă să se aplice textului. Un trigger de constrângere amânat până la commit cere cel puțin o fotografie finală pentru fiecare mesaj fără text.
- `attachments.conversation_message_id` este opțional. Unicitatea pe `task_conversation_messages(task_id,id)` și cheia străină compusă cu `ON DELETE RESTRICT` leagă fotografia de mesajul aceluiași Task. Indexul parțial acoperă legăturile publicate.
- Rolul `CONVERSATION` cere un Task și un autor, exclude un Request și un scop operațional, iar publicarea cere starea `AVAILABLE`. Verificarea proprietarului și imutabilitatea legăturii protejează scrierile directe. Verificatorul controlează coloanele, constrângerile, indexurile, triggerii, RLS și privilegiile. Migrarea păstrează conținutul și tabelele anterioare.
- Rezervarea înregistrează în outbox curățarea specifică draftului. Draftul poate fi publicat timp de 24 h. Curățarea așteaptă încă 610 s pentru expirarea ultimului PUT. Anularea explicită eliberează locul și păstrează același interval de siguranță pentru obiecte.
- Workerul marchează durabil draftul anulat înainte de a elimina cheile exacte. Reverifică rolul, legătura, starea și evenimentul sub blocare. După o întrerupere reia ștergerea idempotentă. Publicarea retrage evenimentul draftului în aceeași tranzacție. Curățarea normală a stagingului și politica dovezilor operaționale își păstrează limitele. Obiectele canonice publicate fac parte din checkpoint.

## Compatibilitate și revenire

Web v22 negociază protocolul `photos-v22` prin readiness și solicită explicit reprezentarea cu fotografii. Cu API Slice B folosește fluxul text. API v22 oferă Web-ului anterior o cronologie compatibilă, cu paginare peste intrările pe care acel Web le poate afișa. Mesajele exclusiv foto sunt păstrate în PostgreSQL. Reutilizarea unui motiv de corectare cere întotdeauna text real.

Pentru revenire pe v22, entrypoint-ul distribuției API este `dist/main-conversation-photo-rollback.js`. Acesta impune pornirea în `verify` și dezactivează `TASK_CONVERSATION_PHOTOS_ENABLED`. Cu fotografiile operaționale și conversația deja active, Web v22 păstrează accesul autorizat la fotografiile publicate. Rezervarea, publicarea, procesarea și curățarea noilor drafturi de conversație se suspendă. Pentru o revenire suplimentară a interfeței, Web Slice B poate lucra cu acest API, cu limita de afișare a mesajelor exclusiv foto. API-ul strict v21 refuză schema v22. Revenirea păstrează ledgerul, mesajele, legăturile și obiectele. Imaginea efectivă a API-ului de revenire trebuie verificată la pregătirea fiecărui release găzduit.

## Verificarea integrată A + B + C și promovarea ulterioară

1. Fixează SHA-urile Web/API și testează-le împreună pe PostgreSQL 17.6 local, cu date sintetice. Verifică drepturile pentru fiecare rol, fluxurile de aprobare și follow-up, contoarele Slice 0, navigarea/zoomul Slice A, cronologia și corectarea atomică Slice B și consistența foto Slice C.
2. Verifică întreruperile, concurența, reluarea operațiunilor, limitele și compatibilitatea cu Web anterior. Închide separat constatările suitei de navigare cu teste care exercită interfața aprobată. Păstrează rezultatele originale.
3. Pentru instanța autorizată verifică identitatea, schema, checkpointul PostgreSQL și obiectele private, copiile independente, o restaurare izolată și API-ul de revenire. Oprește scrierile și drenează workerii conform procedurii instanței. Așteaptă expirarea URL-urilor PUT și verifică operațiunile în curs.
4. După aprobare distinctă, migrarea unică și verificarea structurii preced API-ul v22 în `verify`. Negocierea permite instalarea Web/PWA și verificarea versiunilor intermediare. Activarea scrierilor foto se face pentru instanța identificată. Un singur flux sintetic găzduit verifică accesul și integrarea. Android și iPhone fizice verifică permisiunea camerei, galerie, formatul oferit de telefon, întrerupere, zoom, Back și tastatură. Măsurătorile locale de octeți și SQL se raportează separat de consumul facturat de Supabase.

## Commercial

### Probe foto în Commercial pe 29 noiembrie 2026

**Activare verificată.** API-ul Commercial a redeschis ambele opțiuni foto pe SHA `e0043f14c74fee52c0c69ddc0ec856c1b4447601` după restaurarea independentă. Push și livrarea Push sunt active. Railway a păstrat drain/overlap 60/0. Între comutările la OFF și la ON au trecut 19 min 01 s, iar probele de readiness au răspuns 200. [Deploymenturile și imaginile instalate](INSTANCE-REGISTRY.md#commercial-v22-installation-on-29-november-2026)

În zona de test `QA_FOTO_180805`, un Manager de locație a atribuit sesizarea `BH-2026-0001` unui utilizator Staff. Taskul `BT-2026-0001` a ajuns la rezolvare. Contul managerial avea autoritate exclusiv asupra locației QA. Ambele conturi de probă au fost dezactivate, iar sesizarea, mesajul, rezolvarea și fotografiile au fost păstrate.

API-ul a procesat cu Sharp trei originale PNG de 240 × 160 și a servit o miniatură JPEG de 1.135 de octeți pentru conversație. Citirea s-a făcut prin rutele de sesizare-sursă, conversație și rezolvare. Toate răspunsurile cu URL-uri semnate au avut `Cache-Control: private, no-store`. Accesul S3 direct anonim a primit HTTP 403 la toate cele patru citiri. Cele șapte probe API anonime sau fără drept pentru operațiune au primit 401 ori 404. Înainte de publicare, managerul nu putea obține originalul sau miniatura draftului Staff.

Finalizarea înainte de transfer a primit HTTP 409. După upload, același atașament a ajuns `AVAILABLE`. Reîncercarea workerului la eroare tranzitorie și reconcilierea rezultatului au trecut în testul izolat al codului instalat. Inbox a răspuns 200 în sesiunea autorizată, iar API-ul a confirmat Push activ. Baza restaurată a păstrat cinci notificări manageriale ale taskului și zece evenimente outbox asociate probei.

Înaintea testelor, alege rolurile din `COMMON-PERMISSIONS.md` și verifică pentru fiecare rută accesul la locație, eligibilitatea pentru atribuire și autoritatea managerială. Pentru această sesizare independentă, un Manager de locație limitat la zona QA a atribuit lucrarea utilizatorului Staff. Administratorul cu zero locații operaționale nu putea parcurge acel flux. [Roluri și permisiuni canonice](03-roles-and-permissions.md)

### Durata activării și disponibilitatea

Activarea a durat **94 min 58 s**, între 20:08:05 și 21:43:03, ora României. Estimarea inițială a fost 80–120 min. Toate cele 28 de probe HTTP directe și prin Web au răspuns 200. Downtime HTTP observat în eșantion: **0 s**. Fotografiile au fost temporar OFF **19 min 01 s**, între 21:19:02 și 21:38:03, față de 11–16 min estimate. Fereastra a inclus expirarea PUT, custodia, descărcarea independentă, restaurarea și redeschiderea. Alegerea rolului pentru atribuirea sesizării a prelungit pregătirea QA.

| Etapă | Estimat | Efectiv |
| --- | ---: | ---: |
| Identificarea componentelor reutilizabile | 5–8 min | 3 min 30 s |
| Adaptarea locală și pregătirea fixture-ului | 12–20 min | 10 min 39 s |
| Arhivă și restaurare sintetică independentă | 12–20 min | 12 min 29 s |
| Checkpoint preactivare și restaurare | 8–15 min | 10 min 21 s |
| Cheie dedicată, activare inițială și probe QA | 15–22 min | 32 min 20 s |
| Checkpoint populat, restaurare și verificarea redeschiderii | 23–30 min | 22 min 37 s |
| Închidere documentară, curățare și raport | 3–5 min | 3 min 02 s |

### Recuperarea independentă a fotografiilor Commercial

| Checkpoint v22 | SHA-256 al arhivei AES-256 descărcate din Drive | Restaurare izolată |
| --- | --- | --- |
| Înainte de activare | `37f404561974f15de97e49738b61cbad929bfec6e0a43fd742bb90c1602fb94b` | 64/64 seturi PostgreSQL și bucket privat gol |
| După probe, 21:31:02 Europe/Bucharest | `cff3e9df5cbeb22b8508db1a022e1ac6ec2dcbe9fb5ea0f2ccba0f12335a326b` | 64/64 seturi și 5/5 obiecte, 6.309 octeți |

La reconcilierea finală trecuseră 627 s de la confirmarea retragerii replicii care putea emite PUT. Aplicația avea trei atașamente disponibile, zero uploaduri în curs și zero uploaduri multipart. Captura comună a protejat 59 de relații timp de 26,516 s. Arhiva finală de 101.744 de octeți, cu antete criptate, a fost descărcată prin contul independent și deschisă cu parola custodelui.

Restaurarea în PostgreSQL 17.6 și într-un bucket privat izolat a reprodus datele, 24 de tabele ale aplicației, patru secvențe, 30 de roluri, 24 de apartenențe, cinci extensii cu proprietarii lor și 80 de relații de cheie străină. Toate cele cinci obiecte au trecut verificarea SHA-256 și accesul anonim a fost refuzat. Trei erau originale, unul era miniatura conversației și unul era un fișier de staging încă asociat. Cele patru imagini publicate au fost decodate la 240 × 160 și s-au potrivit cu octeții serviți în proba găzduită. [Procedura reutilizabilă și condițiile pentru Client Production](../tools/recovery-v22/README.md)

### Decizia Commercial privind S3 și CORS

La 29 noiembrie 2026, Product Owner a acceptat cheia S3 permanentă dedicată exclusiv backendului Commercial, inclusiv accesul la toate bucketurile proiectului și ocolirea RLS. Acceptarea CORS standard este condiționată de protecția obiectelor private și de autorizarea emiterii URL-urilor. Decizia este limitată la proiectul `iejwixsxkesqyfrwscdr` și la arhitectura verificată. Cheia secretă aparține exclusiv API-ului. URL-ul presemnat este o autorizație temporară pentru deținător, pentru un singur obiect și o singură metodă. Durata este 600 s pentru PUT în staging și 60 s pentru GET. [Autentificare S3](https://supabase.com/docs/guides/storage/s3/authentication)

**La verificarea inițială, activarea a fost oprită la SHA `6e1999e24e91611fb7051b8e064646bc13bc393a`.** Într-o probă izolată cu controlerul și serviciul compilate din acest SHA, răspunsurile autorizate pentru imagine, fotografia sesizării-sursă și miniatură au fost toate HTTP 200, cu `ETag` și fără `Cache-Control`. Un client HTTP cu cache privat în modul implicit a păstrat pe disc răspunsul după o singură citire autorizată. Proba a folosit un URL inert, fără fotografii sau credențiale reale. Politica HTTP permite stocarea privată chiar când răspunsul trebuie revalidat înainte de reutilizare. Proba anonimă API a primit 401. Un GET S3 nesemnat pe o cheie sintetică absentă a primit 403 `AccessDenied`. [Standardul HTTP pentru no-store](https://www.rfc-editor.org/rfc/rfc9111.html#section-5.2.2.5)

Remediul adaugă `Cache-Control: private, no-store` răspunsurilor JSON care conțin URL-uri presemnate, inclusiv la inițierea uploadului. Obiectele procesate au propria directivă `private, no-store`. Service workerul exclude API și Storage. Adaptorul și traseul direct aprobate de Product Owner au rămas aceleași.

### Publicarea corecției de cache și preflight-ul Development/Test

La 29 noiembrie 2026, GitHub a confirmat commiturile `0930edb6e326443cc4f1fb0e26d32b3dfd4cd329` pentru API Development/Test și `e0043f14c74fee52c0c69ddc0ec856c1b4447601` pentru API Commercial. Cele două conțin același patch, aplicabil și candidatului Client v22. Proba locală a găsit antetul pe cele cinci rute și zero intrări în cache după citirea autorizată. Cele șase deploymenturi API/Web și-au păstrat ID-urile și SHA-urile după publicare.

Deploymentul Development/Test s-a oprit la verificarea TLS. Driverul `pg` 8.23.0 a interpretat atât configurația snapshotului activ `4ce36f67-b5c8-4c8c-b8d9-1eea05e2f3e4`, cât și configurația disponibilă următorului deployment ca `ssl=false`. Ambele aveau drain/overlap 60/0. Pe endpointul proiectului `ogjorcenpvkrknjvarve`, o negociere TLS 1.3 a validat numele gazdei cu CA Supabase aprobată. Lanțul implicit al executorului a fost respins. Proba s-a încheiat înainte de autentificarea PostgreSQL. Pentru reluare era necesară configurarea explicită a modului `verify-full` și a încrederii în CA pentru API Development/Test, apoi validarea găzduită a celor cinci rute.

La publicarea corecției de cache, Commercial continua pe v22 cu fotografii OFF. Emiterea cheii S3, probele foto și recuperarea comună au făcut obiectul operațiunii Commercial ulterioare. [Candidat Development/Test](https://github.com/BogdanCruceru/barrels-hub/commit/0930edb6e326443cc4f1fb0e26d32b3dfd4cd329) · [Candidat Commercial](https://github.com/BogdanCruceru/barrels-hub/commit/e0043f14c74fee52c0c69ddc0ec856c1b4447601)

### Validarea găzduită și recuperarea Commercial

Pe 29 noiembrie, Development/Test a primit într-un singur deployment corecția API și configurația TLS. Pornirea verifică SHA-256 al CA publice și transmite driverului `pg` opțiunile `sslmode=verify-full` și `sslrootcert`. Testul din executor cu driverul candidatului a confirmat numele endpointului, TLS 1.3, PostgreSQL 17.6 și ledgerul 1–22. Pornirea efectivă găzduită impune aceste setări. Readiness și operațiunile autentificate pe datele de test au trecut. Revenirea la API-ul v22 precedent păstrează configurația TLS corectată.

Cu cache-ul normal al browserului activ, API-ul a răspuns cu `private, no-store` la inițierea pentru sesizare și Task (201), fotografia sesizării-sursă, original și miniatură (200). Toate cele cinci răspunsuri au venit din rețea. Cele cinci cereri anonime au primit 401. Proba izolată pe același patch a găsit zero intrări în cache pe disc.

API-ul Commercial a primit corecția cu fotografiile OFF. După retragerea replicii vechi, API-ul și proxy-ul Web au răspuns cu HTTP 200 și protocolul `photos-v22`. Proiectul păstrează un bucket privat gol, RLS activă, Push și livrarea Push active. Nicio cheie S3 dedicată nu a fost emisă în această operațiune. [Versiuni instalate](INSTANCE-REGISTRY.md#commercial-v22-installation-on-29-november-2026)

Prima probă locală a restaurat în PostgreSQL două referințe sintetice și a recitit originalul și miniatura din MinIO privat. Executorul istoric v21 impunea Storage gol. Pentru schema v22, executorul reconciliază toate referințele PostgreSQL cu inventarul S3 și cu octeții din copia independentă. Pentru conversații verifică și cheia derivată `conversation/<id>/thumbnail.jpg`. Intervalul de 610 s începe după ultima emitere posibilă a unui PUT. [Procedura și verificările v22](../tools/recovery-v22/README.md)

### Verificarea din 29 noiembrie 2026

**Starea la prima verificare.** În proiectul Supabase Commercial `iejwixsxkesqyfrwscdr` a fost creat bucketul privat `barrels-hub-attachments`, cu plafonul de 10.485.760 octeți folosit de API. PostgreSQL a confirmat prin TLS `verify-full` un bucket privat, zero obiecte și zero atașamente. RLS este activ pe `storage.buckets` și `storage.objects`, cu zero politici pe aceste două tabele. Listarea S3 anonimă a primit HTTP 403 `AccessDenied`. Protocolul S3 este activ în `eu-central-1`. La acea verificare, proiectul avea zero chei S3 permanente.

| Condiție evaluată înaintea deciziei Product Owner | Rezultat pe Commercial |
|---|---|
| Drepturi limitate la operațiunile necesare pe fotografii | Consola furnizorului confirmă că o cheie S3 permanentă permite toate operațiunile pe toate bucketurile și ocolește RLS. Adaptorul instalat acceptă doar ID și secret. Calea Supabase pentru acces limitat prin RLS cere și un token de sesiune. [Autentificare S3](https://supabase.com/docs/guides/storage/s3/authentication) |
| CORS limitat la Web Commercial | Web trimite fișierul direct la URL-ul S3 presemnat. Pe bucketul privat, patru cereri `OPTIONS` pentru GET și PUT din originea Commercial și din `https://cors-control.invalid` au primit HTTP 200 cu `Access-Control-Allow-Origin: *`. Supabase listează `GetBucketCors` și `PutBucketCors` ca nesuportate. [Compatibilitate S3](https://supabase.com/docs/guides/storage/s3/compatibility) |

Limitele furnizorului de mai sus au motivat prima oprire. Decizia Product Owner și rezultatul verificării aplicației sunt consemnate în [condițiile actuale pentru Commercial](#decizia-commercial-privind-s3-și-cors).

**Recuperare.** Checkpointul Commercial `131e3d1f33d9f56a2d7bf70dac49f5ab043a7c8f96478f40a8aa75c84c0f09ee` a trecut 1.510/1.510 verificări pe 64 de seturi la v21, cu zero bucketuri și obiecte. Executorul acelui checkpoint se oprește când inventarul Storage este nenul. Dovada pentru fotografii cere un checkpoint comun cu rândurile v22, imaginile canonice și miniaturile private. Din copia independentă se verifică în izolare legăturile aplicației, cheile, lungimile și SHA-256 ale fișierelor. Proba se face pe date Commercial identificabile după remedierea accesului. [Procedura de promovare și recuperare](RELEASE-ROLLBACK.md#v22-promotion-and-recovery)

**Revenire la toate fotografiile OFF.** Pentru schema și formatul v22 actuale, configurația API verificată folosește `ATTACHMENTS_ENABLED=false`, `TASK_CONVERSATION_PHOTOS_ENABLED=false`, `API_SCHEMA_POLICY=verify` și modul `verify-legacy-v22`. Se preferă SHA-ul instalat `e0043f14c74fee52c0c69ddc0ec856c1b4447601` cu ambele flaguri OFF. Imaginea v22 precedentă `6e1999e24e91611fb7051b8e064646bc13bc393a` a fost confirmată disponibilă pentru redeploy cu fotografiile OFF. Se păstrează Web v22, TLS `verify-full`, Push și livrarea Push. La revenire se specifică SHA-ul explicit și drain/overlap 60/0. După oprirea emiterii URL-urilor se așteaptă cel puțin 610 s de la ultimul moment în care API-ul putea emite un URL PUT și se reconciliază operațiunile în curs. Se păstrează schema, relațiile și obiectele. Entrypoint-ul de rollback al conversației dezactivează separat scrierile foto din conversații. [Deploymenturile disponibile](INSTANCE-REGISTRY.md#commercial-v22-installation-on-29-november-2026)

La prima verificare, API și Web serveau v22, Inbox s-a încărcat în sesiunea autentificată și livrarea Push era activă. Dintre cele patru abonamente Push, trei erau active și neexpirate. Camera, galeria, formatele reale, afișarea și livrarea Push pe iPhone și Android necesită o probă pe dispozitive fizice.
