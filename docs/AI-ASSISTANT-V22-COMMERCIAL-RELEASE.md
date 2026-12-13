# AI v2.2 — Commercial Consolidated Release · 13 decembrie 2026

**AI v2.2 — COMMERCIAL CONSOLIDATED RELEASE — PHYSICALLY ACCEPTED.**

Report & Track Commercial a trecut direct de la AI v1 la AI v2.2, cu câte un deployment API și Web. Product Owner a confirmat lipsa clienților activi. Verificarea focalizată a găsit un singur cont activ, zero locații active, zero conversații operaționale, zero încărcări în curs și zero rezervări financiare nedecontate. Development/Test are 33/33 verificări fizice cumulative trecute. [Acceptare Development/Test](AI-ASSISTANT-V22-DEVTEST-WEB-RELEASE.md#acceptare-product-owner)

## Acceptare Product Owner

Commercial a trecut 6/6 verificări fizice pe Android și 6/6 pe iPhone, fără observații raportate. Împreună cu Development/Test (33/33), totalul cumulativ este **45/45 PASS**. Scenariile tehnice fără date operaționale eligibile în Commercial sunt păstrate distinct în tabelul verificărilor.

## Versiuni și calificare

| Serviciu | SHA activ | Deployment Railway | Fallback AI v1 |
| --- | --- | --- | --- |
| API | `af43899aeb066eb1ed80b80a25079cea1309e5db` | `92919f48-aabf-47ed-baa4-51d1c061cc8e` | `74b2a7b4-ee7c-49c7-8311-0f5fac4891e7` |
| Web | `af43899aeb066eb1ed80b80a25079cea1309e5db` | `411ed1bc-bf3b-434c-b4f3-0aed5a82cef7` | `e5f61990-9477-4ad3-8dcf-020963b5d1fb` |

Portarea a păstrat `afbeb9be99d7f1d6b6909ca6af6f001c5a161ebd` ca părinte și regimul Commercial de divulgare. Candidatul integrează checkpointurile calificate API până la AI v2.1 și Web până la AI v2.2. Cele trei scripturi private coincid cu bloburile Git aprobate. Conexiunile noi folosesc validarea TLS a registrului financiar Commercial. Au trecut typecheck, buildurile API și Report & Track, 31 de teste API, 18 teste PostgreSQL și 76 de teste Web focalizate. Două fixture-uri Web istorice rămân lipsă. Probele H1, REG-01/02/03, ACL, cele 123 de teste AI v2.2 și acceptarea fizică 33/33 Development/Test au fost reutilizate. [Candidatul publicat](https://github.com/BogdanCruceru/barrels-hub/commit/af43899aeb066eb1ed80b80a25079cea1309e5db)

## Checkpoint și instalare

Checkpointul `Commercial-LEGACY-v24-pre-AI-v22-20261213T101457Z.7z` are 116.832 de octeți și SHA-256 `eafb9e43f357fb70ff835cb1b5dc91e501498adf42ae5719afe022f20da02f8e`. API-ul Commercial a fost oprit controlat, cu zero scrieri în curs și 66 de tabele protejate pe durata capturii. Arhiva criptată a fost păstrată în custodia locală Commercial și în dosarul Drive privat, accesibil exclusiv proprietarului. Copia descărcată independent a trecut verificarea manifestului și restaurarea izolată a 73 de seturi de date și a tuturor celor patru obiecte private. Inventarul însuma 5.161 de octeți. API-ul candidat și fallback-ul AI v1 au pornit cu readiness 200 pe schema extinsă. Un rol `authenticated` a văzut zero dintre cele patru obiecte private în laborator. Laboratorul temporar a fost închis după verificare.

Instalarea a adăugat în aceeași tranzacție, în ordine, `ai_help.quality_turns`, `ai_help.saved_conversations` și `ai_help.assistant_preferences`. RLS, proprietarul și granturile restrânse au fost verificate pe ținta Commercial. Datele anterioare, LEGACY v24, ledger 1–24, revizia financiară 1 și cele două decontări existente coincid. Cheia unică Saved Conversations este sigilată în Railway și păstrată separat în custodie DPAPI. Pentru verificarea recuperabilității, checkpointul inițial criptat a transportat și o copie a cheii. Captura precedă crearea tabelei de conversații. Procedura existentă păstrează cheia separat de backupurile ulterioare. [Procedura de recuperare](https://github.com/BogdanCruceru/barrels-hub/blob/d1c875fd24ed4a644988d77f93a67b3fe98ae727/docs/RECOVERY-LEGACY-V24.md) · [Regulile Saved Conversations](AI-ASSISTANT-V12B-SAVED-CONVERSATIONS.md#retenție-restore-și-rollback)

Feedbackul și metadatele de calitate au termen de 90 de zile de la înregistrare. Saved Conversations expiră la 90 de zile de la ultima salvare explicită, cu maximum 30 de conversații per cont și 12 schimburi per salvare. Curățarea urmează mentenanța autorizată pe instanța exactă. Înainte de orice restore ulterior, dezactivează Saved Conversations și păstrează blocarea până la reconcilierea independentă a ștergerilor. H1, H2, M1, pragurile Analytics și izolarea instanțelor sunt obligatorii. Prelucrarea datelor viitorilor clienți cere confirmările privind autoritatea de prelucrare, DPA, transferurile, retenția și informarea utilizatorilor.

## Verificare hosted

| Verificare | Rezultat |
| --- | --- |
| Disponibilitate și runtime | Health și readiness direct și prin proxy HTTP 200. Catalogul, Saved și Analytics au răspuns HTTP 401 fără autentificare, direct și prin proxy. Zero erori în logurile consultate, 193 linii API și 16 Web. |
| Interfață și rute | Report & Track, trei pictograme pe același rând cu ținte de 44 × 44 px, composer de 44 px și confirmare care păstrează ciorna dacă utilizatorul anulează. Lista privată goală și preferințele au fost citite în sesiunea existentă. Taskuri și Informări s-au încărcat. |
| Analytics și cost | Sesiunea Executive a afișat perioadele 7 și 30 de zile, plafoanele de 5 USD/zi UTC și 20 USD/lună UTC și mesajul „Date insuficiente” pentru indicatorii fără volum eligibil. AI ON. GPT-6.2 Sol High, Responses API Standard, `store=false`. Zero apeluri GPT suplimentare, zero decontări noi și zero rezervări nedecontate. |
| PWA | Build nou `060cf8fd-f1bd-44f9-97e3-319958584513`, confirmat și în Chrome. Manifestul, workerul și resursele versionate au trecut probele de publicare și cache. Actualizarea automată a unei file rămase deschise pe buildul anterior rămâne neobservată. |
| Fără fixture eligibil | **NOT TESTED în Commercial** pentru creare, actualizare și redeschidere de salvări, continuarea unei conversații, modificarea preferințelor, votare și Copy pe un răspuns. Acoperirea echivalentă vine din testele PostgreSQL, probele focalizate API/Web și acceptarea Development/Test. |

Readiness a fost observat la 4 min 57 s de la comanda de oprire. Disponibilitatea shell-ului Web a trecut în toate cele 114 probe. După revenire, mediana a fost 621 ms pentru readiness API și 67 ms pentru shell-ul Web. Aceste măsurători privesc endpointurile tehnice. Verificarea hosted s-a încheiat la 12:57 EET, după aproximativ 43 de minute de la start, față de estimarea de 40–60 de minute. Development/Test și Client Production păstrează exact perechile API/Web observate înainte de push. Rule 14 rămâne obligatorie pentru Client Production.

## Revenire și acceptare

Fallback-ul este perechea `afbeb9be99d7f1d6b6909ca6af6f001c5a161ebd` din tabel. Artefactele Railway sunt disponibile, iar API-ul AI v1 este calificat pe schema extinsă. Pentru o problemă Web se poate reveni doar pe Web. O revenire autorizată păstrează extensiile, datele și registrul financiar. [Procedura de rollback](RELEASE-ROLLBACK.md#ai-v22-commercial--revenire-pe-ai-v1)

La acceptarea Product Owner, pe dispozitivele fizice folosește un scenariu eligibil pentru antet și composer, salvare și reluare între dispozitive, protejarea ciornei, feedback, Copy și preferințe. Confirmă Statistici AI 7/30 în rol Executive. Dovezile Development/Test păstrează limita istorică a copiei externe de recuperare și cele două fixture-uri Web lipsă. FINAL-05 rămâne CLOSED — NON-BLOCKING.
