# AI v2 — Release consolidat Development/Test · 12 decembrie 2026

**Instalat și verificat tehnic. Acceptarea fizică Android și iPhone este în așteptare.** Candidatul `d631f995969b33861a2f3c2634da986f72c0f8ca` a avansat fast-forward `codex/task-ux-chat`, cu zero declanșatoare automate. Cele patru checkpointuri locale sunt în ancestry. Instalarea a vizat Development/Test, în ordinea API, apoi Web.

| Serviciu | Deployment instalat | Deployment disponibil pentru revenire |
| --- | --- | --- |
| API | `94405308-721b-4360-a52b-b80661bb4dfe` · `d631f995` | `d2078927-d762-49fa-94c5-411d44dbd131` · `ee4f75b8` |
| Web | `94797f66-1ed9-4a6c-a2a4-2092ff7cfcda` · `d631f995` | `d35cedd9-ee89-426a-a6e8-4f6716ef86be` · `d7cfc328` |

Ambele deploymenturi sunt SUCCESS. Cele 24 de probe din timpul rolloutului au confirmat HTTP 200 prin proxy, cu zero întreruperi observate. Intrarea publică directă a API-ului a returnat HTTP 403 încă din preflight. Catalogul anonim prin Web a returnat HTTP 401. Verificarea logurilor de pornire a găsit serviciile pornite și zero erori în eșantionul consultat. [Development/Test](https://barrelsweb-production.up.railway.app/)

## Schemă, activare și revenire

LEGACY v24, ledger 1–24 și revizia financiară `ai_help.schema_revision = 1` au rămas în vigoare. Extensiile au fost aplicate în ordinea `quality_turns`, `saved_conversations`, `assistant_preferences`. Cele trei tabele au proprietarul de migrare privat, RLS pentru runtime și zero granturi către rolurile publice. Funcția de agregare are acces restrâns, iar rolul runtime poate reseta rândul propriu de preferințe. Registrul financiar și releul de reconciliere păstrează mecanismele existente. [SQL pentru calitate](https://github.com/BogdanCruceru/barrels-hub/blob/e3026fb4c227f96cbee99d0c6764ea8c8cd5d24c/apps/api/src/ai-help/hosted-quality-v11.sql) · [SQL pentru conversații](https://github.com/BogdanCruceru/barrels-hub/blob/e3026fb4c227f96cbee99d0c6764ea8c8cd5d24c/apps/api/src/ai-help/hosted-saved-v12b.sql) · [SQL pentru preferințe](https://github.com/BogdanCruceru/barrels-hub/blob/e3026fb4c227f96cbee99d0c6764ea8c8cd5d24c/apps/api/src/ai-help/hosted-preferences-v2.sql)

AI este ON. Sunt disponibile Feedback, Analytics, Copy, Conversation Intelligence, Saved Conversations și Personalized Assistant. Copy, Quality Analytics și feedback, Saved Conversations și preferințele au controale de activare separate. Conversation Intelligence folosește negocierea capabilităților Web/API. Cheia nouă Saved Conversations stă sigilată în serviciul API Development/Test și are custodie locală criptată separată. Modelul confirmat este GPT-6.2 Sol High, cu plafoanele existente de 5 USD pe zi UTC și 20 USD pe lună UTC. [Preferințe și flaguri](AI-ASSISTANT-V2-PERSONALIZATION.md) · [Feedback și analytics](AI-ASSISTANT-V11-FEEDBACK-COPY.md)

La o regresie opțională, dezactivează flagul afectat. Pentru rollback de cod, revino la Web `d7cfc328`, apoi la API `ee4f75b8` pe perechea reținută în tabel. Păstrează tabelele aditive și registrul. Confirmă readiness, catalogul și PWA după revenire. Reconcilierea rămâne obligatorie dacă există o operațiune incertă.

## Checkpoint și retenție

Checkpointul PostgreSQL online a fost capturat la 21:41:14 EET, legat de perechea AI v1 anterioară. Arhiva locală criptată a avut **577.616 octeți**, SHA-256 `a6c2b9682d9819a6efb13754ea590f3fa6a69e86d4f41a605ba4630cf1600082`. Citirea din custodia locală și restaurarea în alt container, fără rețea, au verificat **8/8** seturi amprentate, inclusiv încercările și controlul financiar, schema și permisiunile. Cheia conversațiilor a fost recuperată separat. Arhiva este PostgreSQL, cu obiectele Storage păstrate în instanța lor. Controlul automat a respins transferul arhivelor în Drive, astfel că proba acestui cutoff are custodie și readback local.

În laboratorul PostgreSQL 17.11, `pg_basebackup` și `pg_verifybackup` au calificat o copie fizică a clusterului sintetic cu toate cele trei extensii. După pornirea copiei, Saved Conversations a rămas oprit până la reconcilierea unei ștergeri folosind dovada din afara backupului. Reactivarea a păstrat conversația eligibilă și a refuzat conversația ștearsă. Dacă dovada independentă a ștergerilor lipsește la un restore, păstrează Saved Conversations oprit pe ținta restaurată. Celelalte funcții AI au activare separată. [Procedura Saved Conversations](AI-ASSISTANT-V12B-SAVED-CONVERSATIONS.md#retenție-restore-și-rollback) · [PostgreSQL 17 · pg_basebackup](https://www.postgresql.org/docs/17/app-pgbasebackup.html)

Retenția aprobată în Development/Test este **90 de zile** pentru calitate și feedback de la înregistrare, respectiv **90 de zile** de la ultima salvare explicită a conținutului pentru conversații. Limitele sunt **30 de conversații per cont** și **12 schimburi per salvare**. Expirarea și curățarea indexată au fost verificate pe date sintetice. Curățarea folosește mentenanța autorizată pe instanța exactă, cu verificarea cutoffului și a numărului de rânduri afectate. La verificarea hosted erau zero rânduri eligibile pentru curățare. Politica nu pornește un job automat și se aplică numai în Development/Test.

## Dovezi tehnice

- **Review GO pentru SHA-ul publicat.** Auth și aria canonică, proiecția Copy, rolul Executive, RLS, persistența, negocierea și fluxurile PWA au fost verificate punctual pe diff. H1, H2 și M1 rămân aplicabile.
- **Verificări noi.** Cele 14 probe H1 au trecut. Proba ACL pe PostgreSQL 17.11 a verificat ID-ul eligibil, ID-ul din altă locație, ID-ul inexistent, lista goală și eliminarea accesului, inclusiv cu un principal vechi. Proba integrată a verificat simultan calitatea, preferințele, selecția, conversațiile salvate și restaurarea fizică. Au fost reutilizate rezultatele neschimbate pe acest SHA, cu 137 de teste API, 9 PostgreSQL, 34 Web/PWA, typecheck și builduri.
- **Probe hosted.** Au trecut cele șase cazuri de Conversation Intelligence, patru categorii de prioritate, copierea eligibilă, feedbackul cu retry, salvarea fără duplicate, redeschiderea din altă sesiune autentificată, continuarea și preferințele cu prioritate pentru formatul cerut. Proba suplimentară cu un al doilea cont QA a păstrat selecția de 10 taskuri și a verificat ordonarea a 10 rânduri după termenele canonice. Pentru Analytics, contul hosted fără rol Executive a primit HTTP 403, iar cazul Executive a trecut în laborator.
- **Cost, latență și PWA.** Cele 11 răspunsuri din probele hosted au durat 0,439–1,835 s. Lotul a avut zero apeluri GPT, zero cost și zero rezervări rămase. Workerul live `/sw.js` a preluat controlul după reîncărcare într-un Chrome curat. Manifestul, MIME, resursele cu hash și răspunsul 404 pentru o resursă lipsă au trecut.
- **Limite.** Cele două probe Web istorice cu răspunsuri de la adaptoarele Windows și Linux rămân fără fixture-urile originale. Redarea comparativă, sursele autorizate și schimbarea prezentării au acoperire în probele Web curente. Acceptarea fizică și verificarea dashboardului hosted pe contul Executive au dovezi proprii de consemnat. FINAL-05 rămâne CLOSED — NON-BLOCKING.

Commercial și Client Production au păstrat perechile de deployment, pe baza verificărilor read-only înainte și după. Client Production a păstrat Rule 14.

## Checklist fizic Android și iPhone

Execută în [Development/Test](https://barrelsweb-production.up.railway.app/), pe Android Chrome/PWA și iPhone Safari/PWA, cu date sintetice. Notează dispozitivul, versiunea OS și rezultatul pe fiecare rând.

| Verificare | Ce observi pe dispozitiv |
| --- | --- |
| Actualizare și sesiune | Deschide aplicația instalată. Dacă oferă o actualizare, încheie întâi ciorna și aplic-o. Verifică sesiunea, pagina curentă și accesul la asistent. |
| Panou și răspuns | Deschide panoul, folosește tastatura, derulează un răspuns cu un tabel și deschide un link autorizat. Revino în asistent și verifică lizibilitatea și focusul. |
| Preferințe și salvări | Salvează o preferință și o analiză eligibilă pe un dispozitiv. Redeschide analiza de pe celălalt în același cont și continuă. Cere „pe scurt” pentru un răspuns și verifică păstrarea preferinței salvate. |
| Copy și feedback | Copiază un ghid eligibil și lipește-l într-un câmp local. Verifică votul și retragerea pe un răspuns. |
| Analytics, cont Executive | Deschide Administrare → Asistent AI și comută 7/30 de zile. Confirmă starea AI și afișarea sigură pentru eșantion mic. |

Trimite rezultatul per dispozitiv și observațiile. Acceptarea fizică se închide după confirmarea Product Owner.
