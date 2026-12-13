# AI v3 — Intelligent Database Assistant în Development/Test · 13 decembrie 2026

[Raportul consolidat din 13 decembrie](RELEASE-CLOSEOUT-20261213.md) păstrează starea și acceptările verificate ale celor trei instanțe.

**AI v3 — INTELLIGENT DATABASE ASSISTANT — DEVELOPMENT/TEST DEPLOYED & TECHNICALLY VERIFIED — PRODUCT OWNER ACCEPTANCE PENDING.**

Această pagină consemnează instalarea istorică și probele GPT sintetice. Disponibilitatea generală a fost activată și verificată tehnic ulterior pe API. [Starea curentă Development/Test](AI-ASSISTANT-V3-DEVTEST-GENERAL-AVAILABILITY.md)

## Versiune și disponibilitate

Release-ul documentat aici a instalat commitul `c9927d79e4215616d2983e845c68196ecde9c445` pe API și Web, din `codex/ai-v3-intelligent-database`. Review-ul focalizat a confirmat candidatul exact, păstrarea patchului PWA și absența altor operațiuni Development/Test înainte de promovare. Railway `talented-wisdom` a păstrat bindingul `codex/task-ux-chat` și autodeploy-ul oprit. Promovarea a folosit mai întâi API-ul și apoi Web-ul. Commercial și Client Production au rămas în afara operațiunii. Rule 14 rămâne obligatorie. FINAL-05 rămâne CLOSED — NON-BLOCKING.

| Serviciu | Deployment activ | Confirmat la ora Bucureștiului |
| --- | --- | --- |
| API | `3c42462a-e060-4623-a3cb-5c3d54bfb891` | 18:13:19 |
| Web | `30e89bef-ebac-4529-b417-913c189af754` | 18:14:56 |

Health, readiness, verificarea PDF v24 și logurile de pornire au trecut. Monitorizarea a înregistrat 233 de perechi de răspunsuri HTTP 200 pentru readiness API și pagina Web, fără indisponibilitate observată. Generarea AI a fost oprită 1,870 secunde pentru extensia registrului. Estimarea inițială a fost de 43–68 de minute, cu limită de 90 de minute. Execuția a ajuns la verificarea tehnică în aproximativ 39 de minute, de la 17:38 la 18:17.

Buildul PWA `af3c1f59-33db-4935-8bd7-e58e72e19ee0` publică manifestul și workerul corespunzător. Manifestul păstrează `POST /share-target` multipart. Product Owner a confirmat Share Target pe Android și a acceptat limitarea Safari/iOS pentru partajarea directă. Scenariile pe dispozitive fără rezultat raportat rămân **NOT TESTED**. Cele două fixture-uri Web istorice lipsesc în continuare. [Release-ul PWA și selectorul manual pe iPhone](PWA-SHARE-TARGET.md)

## Protecția datelor, checkpoint și extensia financiară

Checkpointul LEGACY v24 din 13 decembrie, ora 17:52:42 EET, conține cele cinci seturi financiare autorizate, cele două seturi de metadate LEGACY și DDL-ul `ai_help`. Arhiva criptată din custodia locală are 24.192 de octeți și SHA-256 `fb21808712beb2583482620fff8b288d15ccd7f8f74761e89bfdf6d8118468ac`. Restaurarea într-un PostgreSQL 17.6 izolat de rețea a verificat 7/7 seturi, drepturile efective, zece politici și trei funcții. Extensia exactă a trecut pe copia restaurată. Copia externă independentă Development/Test rămâne **NEVERIFICATĂ**. Checkpointul acoperă recuperarea registrului și a metadatelor incluse.

Scriptul [extensiei registrului AI v3](https://github.com/BogdanCruceru/barrels-hub/blob/c9927d79e4215616d2983e845c68196ecde9c445/apps/api/src/ai-help/hosted-semantic-ledger-v3.sql) a extins de la patru la șase etape constrângerea existentă `ai_help_phase3_semantic_steps`. Verificarea înainte și după a confirmat istoricul, granturile, zero rezervări nerezolvate și repornirea AI. LEGACY v24, ledgerul 1–24, revizia financiară 1 și tabelele existente au fost păstrate.

Contoarele numără tokeni gratuit. Generările rezervă buget înainte de transport, iar jurnalul păstrează obligațiile incerte până la reconciliere. Anterior, contabilizarea conservatoare a celor 11 ture din laborator a inclus încă 0,2479300 USD pentru 49.586 de tokeni numărați, peste cei 0,1026634 USD ai generărilor. Replay-ul acelor dovezi aplică tariful zero numărării și explică integral diferența față de cei 0,3505934 USD raportați inițial. Istoricul contabil rămâne intact. Plafoanele normale sunt 5 USD/zi și 20 USD/lună, pe ferestre UTC. [Calificarea financiară locală](AI-ASSISTANT-V3-LOCAL.md) · [Documentația OpenAI privind numărarea](https://help.openai.com/en/articles/4936856-understanding-and-counting-tokens)

## Verificare GPT Linux în hosted

Verificarea a folosit numai contul de test existent și cele două Taskuri sintetice amprentate `fixture-ul sintetic A` și `fixture-ul sintetic B`, verificate în setul existent de 24 de fixture-uri. Motorul a fost calificat în domeniul sintetic restrâns, cu manifest valabil până la **16 decembrie 2026, 17:57 EET**. Fluxul AI v2.2 a răspuns pentru al doilea cont tehnic, în afara domeniului. Proiectul de transport a corespuns configurării aprobate. Modelul și parametrii de transport au fost păstrați (`gpt-6.2-sol`, high, Standard, `store=false`).

| Probă cu GPT real | Rezultat efectiv | Total | Numărare / generare | Cost USD |
| --- | --- | ---: | ---: | ---: |
| A. Două consultări succesive | Cele două Taskuri sunt `ACKNOWLEDGED`. Numai `fixture-ul sintetic B` avea termenul depășit. GPT a recomandat o actualizare de la responsabil și a indicat lipsa datelor despre impact. | 18,069 s | 5,400 s / 10,467 s | 0,0102312 |
| B. Continuare în browser | „Am recitit exact cele două taskuri.” Selecția `fixture-ul sintetic A` și `fixture-ul sintetic B` a rămas identică. | 10,613 s | 2,047 s / 6,467 s | 0,0048913 |
| C. Prioritizare | „Aș verifica mai întâi fixture-ul sintetic B, apoi fixture-ul sintetic A.” Răspunsul a separat termenele, impactul documentat și ipoteza unei stări neactualizate. | 13,600 s | 2,264 s / 9,592 s | 0,0063824 |

Cele opt generări au decontat **0,0215049 USD** potrivit uzului furnizorului din registrul aplicației. Cele opt numărări au înregistrat 12.217 tokeni la cost zero. Totalul generărilor a fost de 12.217 tokeni de intrare și 1.304 de ieșire. Reconcilierea a lăsat zero etape incerte și zero rezervări active. Plafonul suplimentar al probei a fost 1,10 USD.

Ghidul simplu a răspuns în 389 ms fără apel la furnizor. Cele patru proiecții canonice din preflight au durat împreună 1,661 s, măsurate din clientul local. Timpii de numărare și generare din tabel includ transportul și jurnalizarea etapei. Interfața a afișat procesarea în probele observate A și B. Toate cele trei probe au finalizat în browser.

H1 a păstrat consultările canonice autorizate pentru fixture-urile aprobate. H2 a respins cererea din afara domeniului înainte de orice intrare în registru. M1 a revalidat cele trei răspunsuri pentru proprietar și a respins accesul celuilalt cont. Analytics a refuzat corect contul Manager cu HTTP 403. Catalogul hosted a confirmat 5/20 USD. Afișarea dashboardului cu un cont Executive este calificată în laborator și rămâne **NOT TESTED** în această probă hosted. Calificarea anterioară acoperă Copy, feedback, conversații salvate, preferințe și Unified Chat. Catalogul hosted confirmă capabilitățile. Analizele semantice rămân temporare. [Dovezile de laborator și limitele autorizării](AI-ASSISTANT-V3-LOCAL.md)

## Fallback

Dezactivarea `AI_HELP_V3_ENABLED` păstrează fluxul AI v2.2 și corecția de contabilizare pe API-ul nou. Dacă este necesară revenirea binarului, imaginile următoare sunt disponibile în Railway. Fallback-ul API a pornit și a revalidat o consultare AI v2.2 pe registrul extins în laborator.

| Serviciu | SHA fallback | Deployment fallback |
| --- | --- | --- |
| API, flux AI v2.2 | `8c9bd36c82d02d5880ef53a95f651d493c5fa90a` | `3b5682f6-1b70-45bd-a5b4-1535360a04d2` |
| Web, cu PWA Share Target v1 | `ef2600ea9b32bb5b6f8315ee70763953b6873b42` | `13d142db-93fd-41f0-9bc2-5f762f6f5a69` |

Revenirea păstrează schema aditivă, registrul, datele și configurația specifică instanței. Pentru revenirea binarului, vechiul API poate contabiliza noile numărări la tariful său anterior. Revenirea aplicației nu cere restore ori downgrade SQL.

## Proba Product Owner propusă la momentul calificării sintetice

Rezervă 8–12 minute. Confirmă buildul după actualizarea PWA instalate. Cu sesiunea QA aprobată și în fereastra sintetică, verifică analiza celor două fixture-uri, indicatorul de procesare și continuarea cu aceeași selecție. Redeschide o conversație sintetică salvată și verifică funcția Copy pentru un răspuns eligibil. Verifică bugetul Analytics numai dintr-un cont Executive autorizat. Consemnează separat platforma și scenariile PWA efectiv observate.
