# Client Production · AI v3 și PWA Share Target · 13 decembrie 2026

**CLIENT PRODUCTION — CONSOLIDATED CANDIDATE QUALIFIED — READY FOR RELEASE APPROVAL.**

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
