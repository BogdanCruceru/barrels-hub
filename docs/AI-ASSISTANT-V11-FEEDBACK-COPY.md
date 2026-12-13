# AI v1.1 — Feedback, Quality Analytics & Copy

Candidat local pentru Development/Test. Domeniul acoperă AI-01, AI-02, AI-03 și ADM-01. Istoricul persistent, salvarea analizelor, memoria avansată și partajarea nativă sunt în afara MVP-ului v1.1. AI v1.2A adaugă continuitate în conversația curentă. [Comportamentul local AI v1.2A](REPORT-TRACK-AI-PHASE-3.md#ai-v12a--continuitate-operațională-locală--12-decembrie-2026)

## Utilizare

- **Copiază** folosește clipboardul Web pentru textul eligibil al unui răspuns. **Copiază părțile eligibile** arată o previzualizare în ordinea conversației curente, cu marcarea selecției parțiale. În caz de eșec, panoul afișează rezultatul real al operației. Informări primește conținut doar dacă utilizatorul îl lipește manual.
- Clipboardul folosește exclusiv o proiecție emisă de API. Sursele eligibile sunt un set explicit de ghiduri generale și formulări metodologice fixe, identificate independent de datele operaționale. Întrebările, proza generată de GPT, valorile agregate operaționale, rezultatele dependente de rol, linkurile și concluziile protejate sunt excluse. Mesajul despre destinatari este informativ.
- Feedbackul are un vot pozitiv sau negativ per răspuns eligibil, cu motiv standardizat opțional pentru negativ. O nouă apăsare pe votul activ îl retrage. După o întrerupere, **Verifică evaluarea** retrimite aceeași intenție cu aceeași revizie. API-ul returnează starea confirmată și refuză suprascrierea unei opțiuni mai noi.
- **Administrare → Asistent AI** folosește 7 sau 30 de zile UTC încheiate. Eșantionul reflectă solicitările capturate cu succes la limită de procesare. Ofertele de feedback sunt identificatorii pe care API-ul i-a putut emite. Rata folosește ofertele ca numitor. Latența se măsoară de la intrarea în procesarea cererii AI până la rezultat, în intervale grosiere. Participarea la feedback se afișează ca interval. Captura limitată în timp poate omite ture când extensia este indisponibilă sau ocupată.

## Autorizare și confidențialitate

Cele două operații noi sunt `PUT /api/v1/help/answers/:id/feedback` și `GET /api/v1/admin/ai-analytics?days=7|30`. Ele folosesc autentificarea canonică și proiecții fără cache. Votul verifică identitatea activă, proprietarul, eligibilitatea, vârsta răspunsului și revizia. Solicitările vechi folosesc forma strictă v1. Web cere extensiile prin `v11=1` și le afișează la confirmarea capabilităților.

`ai_help.quality_turns` conține identificatori opaci, amprente HMAC legate de instanță, categoria grosieră, rezultatul, calea efectiv livrată, durata și votul standardizat. Amprentele rămân date pseudonimizate. Agregarea filtrează cheia curentă de pseudonimizare, astfel încât rotația cheii să nu dubleze numărul contributorilor. O rotație poate reduce acoperirea comportamentală și încheie accesul la voturile de sub cheia precedentă. Fereastra de 90 de zile rămâne aplicabilă tuturor loturilor. Aplicația nu păstrează întrebările, răspunsurile, conversațiile, identități în clar sau referințe operaționale în tabelul de calitate. Captura rulează după răspunsul sau eroarea existentă, cu o conexiune limitată separat de rezervările AI. Ea nu modifică decontarea sau răspunsul v1 când extensia eșuează.

Runtime-ul setează actorul în tranzacția de feedback. RLS protejează rândurile inclusiv când se reutilizează o conexiune. Vizualizarea administrativă cere Executive Manager. Funcția privată de agregare nu returnează identificatori sau rânduri individuale. Pentru ambele ferestre, API-ul verifică celulele zilnice ale grupului, inclusiv cele din diferența dintre 7 și 30 de zile. O celulă nevidă cu mai puțin de 10 contributori împiedică afișarea întregii distribuții asociate. Evidența voturilor folosește benzi cu verificarea influenței unui contributor. Aceste măsuri limitează reidentificarea în aplicație și nu reprezintă anonimizarea datelor.

Dashboardul arată starea generării și plafoanele configurate chiar și la volum mic. Consumul și tokenii provin din registrul existent. Costul este atribuit după decontare, iar rezervările deschise sunt evaluate la cutoff și afișate separat. La volum insuficient, valorile respective se suprimă. Răspunsurile cu rutare GPT și prezentare factuală locală rămân în categoria locală. Finanțele includ propriile tentative și rezervări. Scopul este calitatea asistentului. Utilizarea acestor date pentru evaluarea profesională individuală este în afara scopului aprobat.

## Retenție și recuperare

Metadatele și feedbackul au retenție de 90 de zile de la înregistrarea turei. Retragerea golește votul și motivul. API-ul refuză modificarea unei ture expirate. Agregatele rulează la cerere și consultă cel mult 30 de zile încheiate.

Folosește mentenanța PostgreSQL autorizată pentru instanța exactă. Operatorul verifică identitatea bazei, bindingul și rolul de migrare, estimează numărul rândurilor expirate și aplică curățarea indexată, în loturi, cu `created_at < statement_timestamp() - interval '90 days'`. Verifică numărul șters și păstrează doar dovada tehnică. Runtime-ul nu are `DELETE`. Fluxul nu introduce worker, job automat sau autorizație de curățare hosted. Înainte de activarea pe date reale, include curățarea în procedura recurentă existentă și aplică politica de custodie și expirare a copiilor.

După restore dintr-un cutoff anterior activității de feedback, menține extensia de calitate oprită până la verificarea conținutului, permisiunilor și stării voturilor după cutoff. Istoricul vechi poate include voturi retrase ulterior. Tratează datele restaurate după politica aprobată înainte de redeschidere. AI v1 poate funcționa separat pe registrul calificat pentru țintă.

## Migrare și rollback

`apps/api/src/ai-help/hosted-quality-v11.sql` creează un singur tabel, indexul de retenție, politicile RLS și o funcție de agregare cu privilegii restrânse. Extensia are markerul `ai-help-quality-v11`. Captura are limite proprii la conectare și o fereastră de maximum 400 ms pe conexiunea alocată. LEGACY v24, ledgerul aplicației 1–24 și `ai_help.schema_revision = 1` rămân baza verificată. Aplică extensia cu rolul calificat numai într-o fereastră autorizată pentru instanța exactă. Păstrează aceleași controale de backup, granturi efective și revenire. Verificarea de recovery trebuie să includă obiectele și ACL-urile din `ai_help`.

`AI_HELP_V11_COPY_ENABLED=true` activează copierea. `AI_HELP_V11_QUALITY_ENABLED=true` activează captura, votul și dashboardul după verificarea conexiunii dedicate, bindingului și extensiei. Ambele lipsesc implicit. Configurația furnizorului, H1, H2, M1, plafoanele și controlul AI v1 au propriile reguli. Copierea și analiza metadatelor nu efectuează apeluri GPT suplimentare.

Pentru regresie, dezactivează funcția afectată. Dacă este necesară revenirea de cod, folosește perechea AI v1 compatibilă a instanței și lasă schema aditivă, datele și registrul financiar în bază. Verifică read-only readiness, negocierea capabilităților, perechea Web/API și service worker-ul. Downgrade-ul SQL distructiv nu face parte din rollback.

Activarea pe Client Production cere autorizare distinctă și confirmarea documentată a scopului de colectare, retenției, accesului și informării utilizatorilor. Rule 14 rămâne obligatorie. FINAL-05 rămâne închis administrativ și non-blocking.
