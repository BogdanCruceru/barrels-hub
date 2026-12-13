# Client Production · AI v3 și PWA Share Target · 13 decembrie 2026

**Client Production rulează AI v3.1 în disponibilitate generală. Product Owner a acceptat cele două scenarii de remediere.** [Raportul consolidat din 13 decembrie](RELEASE-CLOSEOUT-20261213.md)

## Surse și particularități Client

Branchul local `codex/client-ai-v3-pwa` pornește din `74ae849eee68e1a1eb57ec143ea40371fa6209f5`. Portează diferențele aplicației de la Commercial `af43899aeb066eb1ed80b80a25079cea1309e5db` la `09784bc4a9beb73e12a7e8ac5c094b9e483bb748`. Product Owner a confirmat acceptarea fizică 5/5 în Commercial.

Metadatele Railway citite la 21:20 EET indică `661ba1c3-9533-47d4-ab5d-1b268a930ce4` pentru API și `58580ee0-f697-4b7e-87ef-8cf2b17078d6` pentru Web, ambele la baseline-ul Client. Imaginile sunt eligibile pentru revenire. Autodeploy, declanșatoarele Git și schimbările staged sunt absente. Buildul Web folosește profilul implicit Barrels Hub, proxy-ul `/api/v1` și sesiuni regenerabile în modul `enabled`.

Candidatul păstrează Dockerfile-urile și comanda de startup normal/verify, brandingul și asseturile Barrels Hub, autentificarea, politicile de acces individual și Management Scopes, TLS `verify-full` cu CA Client, Storage și Push. Bugetele comune sunt 5 USD/zi și 50 USD/lună UTC. Strategia existentă de agregare Client rămâne disponibilă când fluxul semantic v3 este inactiv. [Condiții de activare pe date Client](CLIENT-AI-V3-DATA-POLICY.md)

## Dovezi refolosite și probe Client

| Probă | Rezultat |
| --- | --- |
| Typecheck și build | Contracts, API și Web/PWA Barrels Hub PASS cu setările publice de build Client. |
| API focalizat | 38 PASS. Bindingul distinct Client, refuzul politicilor altor instanțe, TLS și garda finală înainte de expediere, GA pentru două conturi sintetice cu roluri diferite, întrebări libere și Function Calling cu acces canonic. |
| PostgreSQL focalizat | 13 PASS pe 17.6. S-au verificat limitele 5/50, rezervarea și decontarea, rolurile și reconcilierea unei etape semantice incerte. |
| Web focalizat | 136 PASS. Branding Barrels Hub, negocierea capabilităților AI, primirea fișierelor și comportamentul încărcătorului. |
| Chromium 390 px | Build Barrels Hub cu logo-ul legacy, sesiune regenerabilă sintetică și worker activ. Două importuri multipart consecutive, patru destinații și oprire înaintea publicării. |
| Checkpoint și extensie | În PostgreSQL 17.6 izolat, restaurarea sintetică a confirmat 8/8 tabele, ACL și RLS. Scriptul exact a respins bindingurile Commercial și Development/Test, AI activ și o rezervare nedecontată. Ledgerul LEGACY 1–24, revizia financiară și istoricul au trecut comparația. |
| Cost și revenire | O tură semantică în șase etape a decontat numai generarea. Numărarea a costat zero în registru. Binarul Client v2.2 din `74ae849e` a decontat apoi o tură clasică în patru etape pe registrul extins. A cincea etapă clasică a fost refuzată, iar istoricul semantic a rămas identic. |

Probele suplimentare se concentrează pe diferențele Client. Calificările Development/Test și Commercial acoperă în continuare fluxurile comune, inclusiv H1/H2/M1, limitele de autorizare, importurile și persistarea la destinație. Acceptarea fizică a candidatului Client aparține fazei ulterioare de release. Testul fizic suplimentar Development/Test fusese exceptat de Product Owner.

## Checkpoint protejat și recuperare

Se reutilizează dovada Client din 13 decembrie, cu restaurare izolată de 74/74 seturi de date și 49/49 obiecte Storage după descărcarea independentă. Slotul Client `legacy-archive-v1` a fost verificat din sesiunea curentă. Repetiția nouă folosește schema privată, cu date sintetice. Un checkpoint proaspăt al instanței reale se face în fereastra autorizată, înaintea extensiei. [Dovada Client v2.2 și procedura de recuperare](https://github.com/BogdanCruceru/barrels-hub/blob/fb38d5bb2f53199c22e17f4267506cc5068a6731/docs/AI-ASSISTANT-V22-CLIENT-PRODUCTION-RELEASE.md#checkpoint-protejat)

1. După aprobarea SHA-ului, reconfirmă ținta Client, perechea Railway, accesul executorului, catalogul financiar, identitatea roles/TLS, custodia DPAPI și accesul la dosarul privat Client. Pregătește laboratorul de restaurare înainte de a opri admiterea AI. Dimensionarea implicită este un checkpoint al celor opt tabele `ai_help`, aria mutată de acest release. Dacă starea reală arată un impact dincolo de schemă, reevaluează aria înainte de execuție.
2. Pe instanța Client, oprește admiterea prin comutatorul AI existent și așteaptă închiderea operațiunilor din registru. Reconciliază rezultatele incerte prin procedura operatorului cu dovezile furnizorului. Capturează un `pg_dump` consistent al `ai_help` prin TLS verificat. Sigilează arhiva în custodia Client și verifică prin descărcare independentă, hash și restaurare într-un PostgreSQL 17.6 izolat. Verifică restaurarea celor 8 tabele, datele, ACL și RLS. Ține cheia Saved Conversations separat.
3. Rulează tranzacțional `apps/api/src/ai-help/hosted-semantic-ledger-v3.sql` pe primary Client verificat. SHA‑256 al SQL-ului calificat este `5153171dd12da49a7b02172698a4840e5fe9539521ef4eed44dc09c1d7985acc`. Confirmă limitele de patru și șase etape, ACL, RLS și păstrarea ledgerului `1–24`. Reia AI cu API-ul precedent după verificarea compatibilității. În caz de rezultat incert, verifică starea exactă înainte de reluare sau repetare.
4. Promovează API înainte de Web, fiecare cu SHA-ul aprobat. Verifică readiness direct și prin Web-ul anterior. Aplică politica de activare Client conform deciziei Product Owner și dovezii aplicabile operațiunii. Verificarea hosted respectă Rule 14 și folosește probe read-only cu efectele endpointurilor identificate. Confirmă starea Railway, activele Web, manifestul, workerul, integritatea datelor și configurația, apoi predă acceptarea fizică Product Owner.

Estimarea pentru execuția autorizată este 20–35 de minute, cu 4–8 minute pentru pauza AI în etapa de checkpoint și extensie. Checkpointul și restaurarea primesc un prag de decizie la 8 minute de pauză. Dacă poarta nu trece înainte de aplicare, păstrează baseline-ul și reia AI după confirmarea stării financiare. Rotația Railway folosește readiness și o țintă de zero întreruperi Web/API. Estimarea se recalibrează cu activitatea și accesul verificate în fereastra Client.

## Revenire compatibilă

Pentru o regresie exclusiv semantică, dezactivează `AI_HELP_V3_ENABLED` pe API și verifică fluxul existent pe agregate. Calea păstrează corecția financiară. Păstrează schema aditivă și istoricul. Opțiunile binare rămân API `661ba1c3-9533-47d4-ab5d-1b268a930ce4` și Web `58580ee0-f697-4b7e-87ef-8cf2b17078d6`, fiecare la `74ae849e`. Web-ul nou folosește capabilitățile anunțate de API, iar Web-ul precedent folosește contractul existent. Dacă un incident ulterior impune restaurarea datelor, menține Saved Conversations indisponibil până la reconcilierea independentă a ștergerilor și urmează autorizația separată de recuperare Client.

## Execuție Client Production · 13 decembrie 2026

Product Owner a aprobat sursa `b7c985693b5d104fe18ed4701637bf0cb5d6e559`. Railway a promovat API înainte de Web, după ce API-ul a trecut readiness direct și prin Web-ul anterior. Configurația API și Web, TLS `verify-full` și sesiunile regenerabile au trecut comparația cu baseline-ul.

| Verificare | Rezultat |
| --- | --- |
| Railway API | `b737d6fd-8f1c-4b44-bdb5-a2f99dec94ae`, activ și verificat la 21:52:22 EET. |
| Railway Web | `ec0525e2-7930-4820-9732-b45929017def`, activ și verificat la 21:53:20 EET. Build PWA `20b8a92b-1243-4f0d-b5ef-df04b7bad329`. |
| Checkpoint real protejat | Snapshot 21:47:16 EET al schemei `ai_help`, sigilat cu parola din custodia DPAPI Client. Arhiva `Client-Production-LEGACY-v24-AI-v3-journal-20261213T194226Z.7z` a fost copiată cu autorizare explicită în dosarul privat Client și descărcată independent. Hash SHA‑256 `ee52b7cc0a885d5f6b23f6a65098b691aeba50bd15f1bf5daa058866f9786b3a`. Restaurarea izolată PostgreSQL 17.6 a confirmat 8/8 tabele, amprentele datelor, ACL și RLS. |
| Registru și cost | Extensia aditivă a păstrat istoricul financiar, ACL, revizia 1 și ledgerul LEGACY 1–24. API-ul de baseline a reluat serviciul AI după 98,8 secunde de pauză. Turele clasice păstrează patru etape, iar turele semantice pot folosi șase. Corecția numărării gratuite este în codul instalat și a fost calificată în laborator. |
| AI aprobat | Fluxul Client pe agregate este activ pentru conturile active, cu bugetele 5 USD/zi și 50 USD/lună UTC. La încheierea release-ului consolidat, trimiterea semantică extinsă a rămas inactivă până la autorizarea Client, consemnată mai jos. [Condiții de activare](CLIENT-AI-V3-DATA-POLICY.md) |
| Web, PWA și acces | Brand Barrels Hub și logo-ul legacy verificate. Manifestul declară `POST /share-target` cu formular multipart pentru imagini și PDF. Workerul, shell-ul servit la ruta Share Target și activele versionate au trecut probele. API direct și prin Web a răspuns HTTP 200 la liveness și readiness. Catalogul AI și configurația Push au răspuns HTTP 401 pentru acces anonim. |
| Monitorizare, loguri și izolare | 193 runde de probă, între 21:44:04 și 21:54:23 EET. Răspunsuri eșuate pe traseele verificate Web/API 0. Intervalul maxim între probe 3,47 secunde. Erori în logurile urmărite API/Web 0/0. Metadatele deploymenturilor Development/Test și Commercial coincid cu baseline-urile dinaintea release-ului. |

Verificarea hosted din această etapă a folosit numai citiri tehnice, conform Rule 14. Probele cu sesiune și două importuri multipart consecutive aparțin calificării locale a candidatului. Testul meniului de distribuire pe dispozitiv și acceptarea Product Owner sunt în așteptare.

Imaginile de revenire rămân disponibile separat pentru API `661ba1c3-9533-47d4-ab5d-1b268a930ce4` și Web `58580ee0-f697-4b7e-87ef-8cf2b17078d6`. Păstrează schema aditivă și istoricul la revenirea de cod. La încheierea release-ului consolidat, candidatul folosea politica pe agregate. Pentru o regresie exclusiv semantică după activare, dezactivează semantica înaintea unei reveniri binare.

Sincronizarea Project Sources, publicarea documentației consolidate și cleanup-ul Commercial sunt programate după acceptarea Client.

## Activarea AI v3 General Availability · 13 decembrie 2026

Product Owner a confirmat autoritatea operatorului Client pentru domeniul extins și informarea în vigoare. S-a activat permanent AI v3 cu `AI_HELP_V3_ENABLED=true` și `AI_HELP_V3_DATA_POLICY=client-production-operational-v1` pe API-ul Client. Întrebările libere și Function Calling folosesc accesul individual și Management Scopes existente. [Politica de date Client](CLIENT-AI-V3-DATA-POLICY.md)

API `87703242-b085-4eb8-8309-2e94e86c127a` și Web `ec0525e2-7930-4820-9732-b45929017def` rulează același SHA `b7c985693b5d104fe18ed4701637bf0cb5d6e559`. Deploymentul API a fost verificat la 22:08:10 EET. Web-ul și manifestul Share Target au fost reconfirmate. Configurația efectivă a API conține cele două setări aprobate, cu aceeași amprentă pentru restul setărilor verificate.

Readiness direct și prin Web au răspuns HTTP 200, iar catalogul anonim HTTP 401. Verificarea read-only a confirmat TLS verify-full, controlul activ pentru toate conturile eligibile, RLS și registrul extins cu ledger LEGACY 1–24. Plafoanele sunt 5 USD/zi și 50 USD/lună UTC. Logurile au avut 0 erori în intervalul verificat. Cele 69 runde de monitorizare s-au desfășurat între 22:05:17 și 22:08:56 EET. Web a răspuns HTTP 200 la fiecare probă. O rundă de rotație la 22:06:47 EET a avut 2 probe API fără rezultat valid, direct și prin Web. Următoarea rundă a răspuns HTTP 200 pe ambele trasee. Railway a înregistrat 3 răspunsuri HTTP 200 la readiness în intervalul respectiv.

Verificarea a respectat Rule 14 și a folosit doar citiri tehnice. Trimiterea și răspunsul pe date reale fac parte din acceptarea Product Owner. Deploymenturile Development/Test și Commercial coincid cu baseline-urile dinaintea activării.

Pentru o regresie semantică, dezactivează `AI_HELP_V3_ENABLED` și rotește API-ul la același SHA. Imaginea API anterioară `b737d6fd-8f1c-4b44-bdb5-a2f99dec94ae` rămâne disponibilă pentru revenire. Păstrează registrul extins, istoricul financiar și Web.

## Hotfix API AI v3.1 · 13 decembrie 2026

Railway a raportat SUCCESS la 23:34:58 EET pentru API `445e9276343d9b71a57b539c1259b5bd4742fd16`, deployment `afeea7e5-e91c-4b98-9659-249a61845907`. Diff-ul conține aceleași șase fișiere runtime ca patchul calificat în Development/Test la `2e0a47da8849cd07a2f1415a9368b4d47400aebf`. Typecheck și build API au trecut. Web `ec0525e2-7930-4820-9732-b45929017def` folosește `b7c985693b5d104fe18ed4701637bf0cb5d6e559`, cu branding Barrels Hub și Share Target.

API direct și prin Web au răspuns HTTP 200 la readiness. Catalogul anonim a răspuns HTTP 401. Eșantionul de 141 rânduri din loguri a avut zero erori. Toate cele 54 de runde de monitorizare au răspuns HTTP 200 pe cele trei trasee, cu maximum 3,625 s între runde. Citirile PostgreSQL au confirmat TLS verify-full, LEGACY v24, RLS și ACL, revizia financiară 1 și limita de șase etape pentru semantica v3. Configurația General Availability și plafoanele de 5 USD/zi și 50 USD/lună UTC au trecut comparația înainte și după.

S-au reutilizat checkpointul restaurat și calificarea GPT Development/Test. Probele hosted s-au limitat la citiri tehnice conform Rule 14. Acceptarea operațională pe date reale aparține Product Owner. API-ul de revenire este `87703242-b085-4eb8-8309-2e94e86c127a` la `b7c985693b5d104fe18ed4701637bf0cb5d6e559`. Compatibilitatea permite revenirea de cod cu aceeași schemă și același Web. Cauza exactă a incidentului Client de la 22:14 EET rămâne nedemonstrată.
