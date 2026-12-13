# AI v2.2 — Client Production Protected Consolidated Release · 13 decembrie 2026

**AI v2.2 — CLIENT PRODUCTION PROTECTED CONSOLIDATED RELEASE — UI AND NAVIGATION ACCEPTED UNDER RULE 14.**

Client Production a trecut direct de la AI v1 la AI v2.2, cu câte un deployment API și Web. AI este ON. GPT-6.2 Sol High folosește Responses API Standard cu `store=false`. Plafoanele comune Client sunt **5 USD/zi și 50 USD/lună UTC**.

| Serviciu | SHA instalat | Deployment activ |
| --- | --- | --- |
| API | `74ae849eee68e1a1eb57ec143ea40371fa6209f5` | `661ba1c3-9533-47d4-ab5d-1b268a930ce4` |
| Web | `74ae849eee68e1a1eb57ec143ea40371fa6209f5` | `58580ee0-f697-4b7e-87ef-8cf2b17078d6` |

Product Owner a confirmat acceptarea fizică 33/33 în Development/Test și 12/12 în Commercial, fără observații raportate în Commercial. Totalul cumulativ este **45/45 PASS**. Scenariile Commercial fără date operaționale eligibile rămân consemnate distinct de acceptarea fizică. [Development/Test](AI-ASSISTANT-V22-DEVTEST-WEB-RELEASE.md#acceptare-product-owner) · [Commercial](AI-ASSISTANT-V22-COMMERCIAL-RELEASE.md#acceptare-product-owner)

## Acceptare Product Owner

**14/14 PASS**, cu **7/7 Android** și **7/7 iPhone**, fără observații raportate. Au trecut actualizarea PWA și păstrarea sesiunii, antetul cu trei pictograme, aspectul conversației și tastatura, accesul la Asistent AI și sugestii, interfața preferințelor și a conversațiilor salvate, Statistici AI 7/30 zile în rol Executive, navigarea, închiderea și revenirea în aplicație.

Acceptarea confirmă interfața și navigarea. Fluxurile persistente și analizele operaționale pe date reale rămân NOT TESTED în această acceptare. Actualizarea PWA observată pe dispozitive este distinctă de handoff-ul automat într-o filă veche. Rule 14 rămâne obligatorie.

## Candidat și echivalență

Branchul `codex/client-ai-v22-protected-consolidated` publică `74ae849eee68e1a1eb57ec143ea40371fa6209f5` cu părinte direct `a4e7e53c471e34fec3e0076456bf1365f1176f6e`. Portarea consolidată include API până la AI v2.1 și Web până la AI v2.2. Adaptoarele Client păstrează transportul, validarea TLS, divulgarea pe benzi și controlul fondurilor. Cele trei scripturi SQL au bloburile și amprentele calificate în Commercial. Buildurile API și Barrels Hub Web/PWA și typecheck-ul au trecut. Au trecut 42 de teste API, 18 PostgreSQL și 76 Web. Cele două fixture-uri Web istorice lipsesc. Probele H1, autorizare, ACL, REG-01/02/03 și acceptările 45/45 au fost reutilizate. [Candidatul publicat](https://github.com/BogdanCruceru/barrels-hub/commit/74ae849eee68e1a1eb57ec143ea40371fa6209f5)

## Checkpoint protejat

Product Owner a autorizat începerea ferestrei imediat ce trec controalele. Replica API a finalizat drain cu zero operațiuni rămase, iar checkpointul a protejat 70 de tabele și a reverificat orizontul URL-urilor PUT semnate. Cutoff-ul a fost **13:20:31 EET**. API-ul AI v1 a revenit pe deploymentul exact după **87,8 s** de la comanda de oprire. Probele consecutive fără readiness au acoperit aproximativ **66 s**, iar shell-ul Web a răspuns în toate cele 20 de probe din fereastra checkpointului.

Arhiva criptată `Client-Production-LEGACY-v24-pre-AI-v22-20261213T111644Z.7z` are **24.273.857 de octeți** și SHA-256 `8c48bc940aa2cbb718cbbc69ffa30487e050e6db264d58fa3f3c50ab63f47aea`. Copia descărcată independent din dosarul privat Client Production a trecut verificarea manifestului și restaurarea în laborator izolat pentru **74/74 seturi de date** și **49/49 obiecte private**, total 23.828.702 de octeți Storage. Un rol `authenticated` a văzut zero obiecte private. Candidatul și fallback-ul AI v1 au pornit cu readiness 200 pe schema extinsă. [Procedura LEGACY v24](https://github.com/BogdanCruceru/barrels-hub/blob/d1c875fd24ed4a644988d77f93a67b3fe98ae727/docs/RECOVERY-LEGACY-V24.md)

## Instalare și confidențialitate

Tranzacția a adăugat în ordinea calificată `ai_help.quality_turns`, `ai_help.saved_conversations` și `ai_help.assistant_preferences`. Lockul NOWAIT a fost limitat la registrul privat AI. Verificarea a confirmat RLS, proprietarii și privilegiile restrictive, LEGACY v24, ledger 1–24, revizia financiară 1 și păstrarea istoricului financiar. Cheia Client pentru Saved Conversations a fost recuperată într-un proces separat din custodia DPAPI, în afara arhivei bazei. Railway a confirmat sigilarea ei. Configurarea a folosit `skipDeploys` și a păstrat secretele existente.

Product Owner a confirmat autoritatea de prelucrare și informarea utilizatorilor pentru Feedback, Quality Analytics, Saved Conversations și preferințele persistente. Feedbackul și metadatele de calitate au termen de 90 de zile. Conversațiile expiră la 90 de zile de la ultima salvare explicită, cu maximum 30 de conversații per cont și 12 schimburi per salvare. Preferințele se păstrează până la resetare sau închiderea definitivă a contului. Resetarea în aplicație șterge preferințele. Dezactivarea blochează accesul. Include resetarea preferințelor în închiderea definitivă a contului. Dacă resetarea din cont nu mai este posibilă, curăță rândul prin mentenanța autorizată pentru acel cont. Curățarea expiratelor folosește mentenanța autorizată. [Preferințe](AI-ASSISTANT-V2-PERSONALIZATION.md) · [Reconcilierea ștergerilor după restore](AI-ASSISTANT-V12B-SAVED-CONVERSATIONS.md#retenție-restore-și-rollback)

## Verificare tehnică hosted

| Verificare | Rezultat |
| --- | --- |
| Readiness și loguri | API și proxy HTTP 200 pentru health și readiness. Zero erori în 192 linii API și 16 linii Web consultate. API-ul nou a fost verificat înainte de lansarea Web. |
| Autorizare și configurare | Catalogul AI, Saved Conversations și Analytics au răspuns HTTP 401 fără autentificare, direct și prin proxy. Runtime-ul a preluat cele patru flaguri aprobate și OID-ul tabelei Saved. Autentificarea canonică, H1, H2, M1, limitele de divulgare și accesul Executive-only pentru rapoarte și Analytics rămân aplicabile. |
| Barrels Hub și PWA | Build `95321c00-020a-4f80-baef-d3fb4489f15e`. Shell, manifest, worker și asseturi versionate HTTP 200. Un asset absent a răspuns HTTP 404. Au fost verificate antetele de cache și includerea buildului în worker. Actualizarea automată a unei file lăsate deschise pe buildul anterior rămâne neobservată. |
| Integritate și cost | AI ON. Revizia financiară 1 și cele trei extensii cu RLS sunt confirmate. Cele cinci seturi de date ale registrului coincid cu checkpointul. Verificarea a folosit zero generări experimentale, zero autentificări de probă și zero scrieri QA. |
| NOT TESTED sub Rule 14 | Scenarii autentificate cu date reale, generarea și reformatarea răspunsurilor, votarea și Copy, salvarea și reluarea, actualizarea preferințelor, Analytics 7/30 și folosirea fizică a PWA. Dovezile relevante de laborator, Development/Test și Commercial au fost reutilizate. |

În monitorizarea rolloutului, 127 probe au avut medianele de **624 ms** pentru readiness API și **66 ms** pentru shell. S-au înregistrat 0 probe fără readiness direct, 0 prin proxy și 0 pentru shell în această etapă. Verificarea tehnică s-a încheiat după **26 min 41 s**, față de estimarea de 50–75 min. Laboratorul izolat a fost închis după verificare.

Metadatele Railway confirmă aceleași deploymenturi Development/Test și Commercial observate la preflight. Dezvoltarea locală și acceptarea lor rămân documentate separat. La Development/Test, copia externă a recuperării istorice și handoff-ul PWA într-o filă existentă rămân neconfirmate.

## Fallback și acceptare

Fallback-ul Client este perechea `a4e7e53c471e34fec3e0076456bf1365f1176f6e`, API `74c7d6d7-1277-4dd7-9c49-f72cdea9e8f5` și Web `9d87d78b-3770-4477-994c-ac3386e9c81d`. Revenirea de cod păstrează datele, extensiile și istoricul financiar. Saved Conversations se dezactivează înainte de orice restore ulterior și rămâne blocat până la reconcilierea independentă a ștergerilor.

Product Owner a acceptat interfața și navigarea conform Rule 14. Utilizarea obișnuită a fluxurilor persistente și a analizelor pe date reale rămâne distinctă de această acceptare. FINAL-05 rămâne CLOSED — NON-BLOCKING.
