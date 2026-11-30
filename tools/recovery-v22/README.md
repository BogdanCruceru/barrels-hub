# Checkpoint PostgreSQL și fotografii private pentru LEGACY v22

Procedura descrie componentele folosite în laborator. Implementarea verificată se află în commitul local `f13bb0bad0f7f88c4300a9c764330849fc5e4e8e`, pe ramura `codex/commercial-v22-photo-activation`. Exemplele de mai jos se execută din acel checkout, cu autorizarea instanței vizate. Captura Commercial folosește un export PostgreSQL și citiri S3 condiționate de ETag. Restaurarea scrie doar în PostgreSQL și în bucketul privat din laborator. Parola arhivei se introduce în interfața locală a custodelui. Instrucțiunile și recipisele fiecărui run rămân în directorul său operațional.

## Verificări în Client Production după release

Aplică regula permanentă 14. Toate scrierile pentru probe de recovery, inclusiv generarea datelor de test sau restaurarea PostgreSQL și Storage, au loc în laboratorul izolat. La verificarea standard a producției se folosesc citiri autorizate și date existente. Verifică efectele reale ale endpointurilor înainte de apel. Emiterea URL-urilor foto în API-ul v22 creează un eveniment de audit. Fotografiile din copia independentă se pot verifica și decoda în memorie, fără apelul live. [Politica permanentă](../../AGENTS.md#simplicity-first--proportionate-risk)

## Captură

1. Identifică proiectul, serviciul API, SHA-ul, endpointul S3, regiunea și bucketul autorizate pentru instanța respectivă. Confirmă TLS `verify-full`, CA, operatorul, inventarul rolurilor, LEGACY v22 și ledgerul 1–22. Verifică accesul la destinația independentă și la parola de recuperare.
2. Oprește emiterea de URL-uri foto prin configurația API verificată, cu SHA explicit. Observă retragerea ultimei replici care putea emite PUT, drain complet și zero operațiuni restante. Așteaptă cel puțin 610 s de la limita superioară confirmată pentru emitere. Reconciliază operațiunile și uploadurile multipart. Păstrează inclusiv obiectele de staging legitime încă prezente.
3. Folosește protecția scriitorilor stabilită pentru instanță. Ține un snapshot `REPEATABLE READ READ ONLY` deschis până când `pg_dump --format=custom --snapshot` și verificările au terminat. Execută `snapshot(client, verifyV22)` din `checkpoint.cjs` în acea tranzacție. Compară pozițiile secvențelor și reverifică blocările înainte de eliberare.
4. Folosește `objectsClient(sdk, config).capture(plan, store)` pentru inventar, HEAD/GET condiționat, metadata și SHA-256. `planStorage` leagă fotografiile de sesizări, taskuri și mesaje. Pentru conversații cere originalul și `conversation/<id>/thumbnail.jpg`. Obiectele străine, legăturile rupte, versiunile neacoperite ori operațiunile în curs opresc captura. Materialul decriptat se păstrează în spațiul volatil al laboratorului.
5. Verifică tabelele din arhiva PostgreSQL, manifestul fișierelor și toate hashurile. Sigilează cu 7-Zip AES-256 și antete criptate. Consemnează SHA-256 al arhivei în afara acesteia. Trimite doar arhiva criptată în directorul privat autorizat al instanței și descarc-o prin contul independent. Compară lungimea și SHA-256 cu originalul.

În callbackul `store(item, bytes)`, calculează SHA-256 cu `verifyBytes(item, bytes)` și compară digestul complet cu SHA-256 al fișierului recitit după scriere. Unele intrări, inclusiv markerul de director, primesc câmpul `sha256` în manifest după întoarcerea callbackului. Pentru un marker de zero octeți, digestul obligatoriu este `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`. La restaurare, recitește și acest obiect din bucketul privat și compară lungimea și digestul cu manifestul.

## Restaurare izolată

1. Pornește o instanță nouă din imaginea Supabase verificată pentru snapshot. Pentru Commercial PostgreSQL 17.6 s-a folosit `supabase/postgres@sha256:d5424e9f4d0c21d63991c3f3dd77881f23f722c3a212452a61bc91924b79e8c8`. PostgreSQL are rețeaua oprită, ascultă numai pe loopback, cu joburile și workerii externi dezactivați. MinIO folosește o rețea Docker internă, fără porturi publicate și cu credențiale de laborator.
2. Decriptează copia descărcată cu parola recuperabilă și verifică hashurile interioare înainte de orice import. Compară inventarul exact de fișiere cu manifestul și rulează `verifyArchivedPlan`.
3. Pregătește baza nouă și rolurile furnizorului conform inventarului sursă. `provider-realtime-bootstrap.sql` și `bootstrap-extension-owners.sql` sunt aplicabile profilului Commercial verificat, în laboratorul izolat. `pg_restore --single-transaction --exit-on-error` încarcă arhiva. `restoreDatabaseAccess` reface granturile bazei nou create după nume. [Procedura pentru proprietarii extensiilor](../../docs/PROCEDURA-OWNERSHIP-EXTENSII-PG17.md)
4. Compară fiecare set de rânduri din dump prin `archiveRows` și rezultatele `snapshot` prin `compare`. Verificările includ datele, ledgerul, structura, proprietarii, extensiile, permisiunile, RLS, secvențele, relațiile și metadatele Storage.
5. În bucketul privat nou, `createPrivate`, `put` și `readback` refac obiectele, recitesc integral octeții și compară SHA-256, metadata și inventarul. Cererile anonime către fiecare obiect restaurat trebuie refuzate. Redeschide scrierile foto numai după PASS al restaurării independente și al probelor funcționale. La final elimină exclusiv resursele de laborator pe care le identifică recipisele runului.

## Reutilizare pentru Client Production

Selectează proiectul, bucketul, credențialele, directorul de backup și custodia proprii Client. Înainte de o operațiune autorizată, evaluează inventarul real, writerii inclusiv accesul direct, dimensiunea totală, capacitatea laboratorului și durata ferestrei de protecție. Validează profilul de bucket, obiectele istorice și proprietarii extensiilor față de acel snapshot. O stare neacoperită cere verificare în laborator. Pentru volume mari, măsoară durata citirilor cu un eșantion și dimensionează fereastra și memoria înainte de freeze. Refolosește aceleași verificări de corespondență după restaurare.

Verificările unitare locale pentru inventar și delimitarea destinațiilor se rulează cu `node --test tools/recovery-v22/photo-storage.test.cjs`. Pașii operatorului pentru Commercial sunt păstrați lângă recipisele `COMMERCIAL-PHOTO-20261129T180805Z`.
