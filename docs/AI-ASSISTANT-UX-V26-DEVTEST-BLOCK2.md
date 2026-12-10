# Planul Blocului 2 · Development/Test AI Assistant și UX v26

Execuția viitoare necesită verdictul independent al candidatului exact și un mandat pentru release-ul Development/Test. Candidatul este commitul unic identificat de manifestul incremental și arborele publicate în raportul de calificare. Fallbackul de cod calificat pornește din `5761f49008f4684ab3e86bcfbe31aed280ebd36b`, cu generarea oprită. Planul se execută secvențial de același executor. Punctele de control pot fi redate Product Owner fără handoff între pași.

## Identitate, configurație și punct de oprire

1. Verifică commitul și arborele parcurs de reviewer, branchul țintă, declanșatoarele automate și serviciile exacte API/Web, domeniul și topologia curentă DevTest. Confirmă PostgreSQL LEGACY v24, ledger 1–24, identitatea instanței și rolurile. Confirmă datele și conturile sintetice din testul real. Folosește evidență locală în timpul pregătirii și evidență directă a țintei după autorizare.
2. Reconciliază proiectul OpenAI DevTest dedicat existent, disponibilitatea modelului GPT-6.2 Sol, permisiunile contului de serviciu, limitele projectului și perioada de Usage. Verifică modelul și plafonul autorizat pentru lot înainte de activare. Cheia se introduce prin mecanismul de secrete backend autorizat, fără copiere din custodia Windows în imagini sau din terminal în chat.
3. Menține AI OFF în timpul operării de schemă și startup. Setarea `AI_HELP_HOSTED_DEVTEST` este OFF implicit. La activare trebuie să fie adevărate configurarea backendului, înregistrarea `ai_help.control.enabled`, bugetul și drepturile sesiunii. La oprire actualizează imediat `enabled=false` cu rolul operator și citește efectul. La oprire de durată dezactivează și capabilitatea în configurarea API.

| Variabilă | Rol |
| --- | --- |
| `NODE_ENV`, `DATA_STORE`, `API_SCHEMA_POLICY` | Linux production, PostgreSQL, verify la pornire. |
| `DATABASE_URL` | Conexiunea existentă a aplicației la baza exactă DevTest. |
| `AI_HELP_LEDGER_DATABASE_URL` | Secretul conexiunii cu rol AI restrâns la aceeași bază și același endpoint. |
| `AI_HELP_HOSTED_DEVTEST` | Opt-in explicit al serviciului backend. |
| `AI_HELP_HOSTED_ENVIRONMENT_ID`, `RAILWAY_ENVIRONMENT_ID` | Identitatea aprobată și identitatea efectivă a mediului, cu egalitate obligatorie. |
| `AI_HELP_HOSTED_DATABASE`, `AI_HELP_HOSTED_INSTANCE` | Baza și legătura instanței registrului. |
| `AI_HELP_OPENAI_API_KEY`, `AI_HELP_OPENAI_PROJECT`, `AI_HELP_OPENAI_ORGANIZATION` | Credencială backend și limitele de proiect/organizație. |
| `JWT_SECRET` | Autentificarea backend existentă semnează, cu separare de scop, recipisele de revalidare. Valoarea trebuie să fie comună replicilor autorizate ale aceleiași instanțe. |

Producția asistentului rămâne pe Responses API, GPT-6.2 Sol High, Standard și `store=false`. Folosește ruta fixă HTTPS și TLS verificat. Compatibilitatea agregării și a formatelor reale se verifică în lotul autorizat. Conexiunile PostgreSQL trebuie să respecte protecțiile TLS și topologia deja calificate pentru ținta existentă.

## Migrare și recovery

Schema privată `ai_help` are revizia proprie 1, aditivă peste LEGACY v24. Ledgerul aplicației rămâne 1–24. Aplicația pornește cu verificare, indiferent de existența schemei AI. Migratorul este inițiat de sesiunea DBA autorizată care verifică ledgerul existent, apoi `SET LOCAL ROLE` către proprietarul dedicat. Un export sau restore mai vechi cere verificarea consumului ulterior înainte de activare.

- În fereastra autorizată, confirmă oprirea scriitorilor și capturează checkpointul LEGACY v24 prin [Recovery Tools publicate](https://github.com/BogdanCruceru/barrels-hub/tree/03ec6955771d2a341ddc5b6f105bff07f15c7fc1/tools/recovery-v23). Verifică restaurarea izolată, identitatea, conținutul, proprietarii, permisiunile, constrângerile, RLS și markerii existenți. Folosește algoritmul și manifestul calificate pentru baza și obiectele aplicației. Extinde compararea catalogului la `ai_help` când există.
- Verifică rolul de migrare distinct, rolul runtime al registrului și rolul operator. Rolurile browser și `PUBLIC` rămân în afara ACL. Rolurile runtime și operator sunt fără superuser și fără bypass RLS. Verifică apartenențele, ACL-urile implicite și drepturile efective înainte de deploy. Runtime citește plafonul, revendică și actualizează numai pașii activi. Operatorul poate opri/porni controlul și reconcilia prin funcția auditată. Proprietarul păstrează DDL.
- Aplică o singură dată [migrarea dedicată](../apps/api/src/ai-help/hosted-schema-v1.sql) prin `psql -X`, cu `target_db`, `instance_binding`, `migration_role`, `runtime_role` și `operator_role` din configurația verificată. Validează că revizia este 1 și controlul este OFF. Refuzul țintei, a rolului sau a ACL-urilor închide tranzacția. Confirmă din nou ledgerul 1–24.
- Calificarea locală [sintetică](../tools/ai-help/block1-postgres-verify.cjs) reutilizează `snapshotLegacyV24` și verificatorii publicați, pe PostgreSQL 17.6 într-un container dedicat. În fixture, schema providerului are un bucket privat fără obiecte și fără integrare Storage reală. Checkpointul și restore-ul compară datele, ACL, RLS și structura AI, precum și o rezervare incertă. Verificarea la ținta găzduită cere profilul complet al providerului.

## Deploy, lotul real și acceptarea

1. Pornește API candidat în modul verify cu AI OFF. Verifică readiness LEGACY v24, rutele canonice, health, controlul, autorizarea, catalogul și fallbackul fără cheie. Validează Web Caddy și PWA pe ambele branduri din buildul exact, cu scope-ul de distribuție DevTest aprobat. Confirmă proxy, MIME, cache, SPA și 404. Publicarea Web urmează admiterea API.
2. Calculează instrumentarea înainte de lot. Pentru `N` ture operaționale și `G` ture de ghid, rezerva conservatoare este `N × 116.200.000 + G × 65.960.000` nano-USD. Fiecare tură operațională include două numărări și până la două generări. Exemplul a zece ture exclusiv operaționale rezervă cel mult 1,162 USD. Suma se încadrează în cel mai mic sold efectiv dintre plafonul cumulativ, ziua UTC, luna UTC, lotul aprobat și disponibilitatea proiectului. Verifică și 20 de tentative pe utilizator pe zi. Plafonul de lot se aplică prin admiterea secvențială a lotului și excluderea celorlalți expeditori în fereastra de evaluare. Registrul găzduit păstrează plafonul cumulativ de 5 USD.
3. Pornește numai după verificarea zero rezervări nereconciliate și a izolării sintetice. Un singur executor expediază fiecare tură o dată, în lotul identificat, cu rolurile Staff, Manager și Executive. Verifică accesul, rapoartele, continuarea, datele tipizate permise, modelul, HTTP, referințele, tokenii reali, latența și costul. Păstrează evidența redactată. Rezultatul incert oprește lotul și generarea înainte de verificarea în citire.
4. După lot oprește generarea, reconciliază jurnalul cu Usage și confirmă dovada că a rămas OFF. Product Owner execută acceptarea fizică Android/iPhone în fereastra autorizată, cu sesiunea sintetică validă, ciornă, update, reîncărcare, redeschidere, autorizare și roluri. Testele emulate din Blocul 1 au dovadă proprie. O sesiune manuală taxabilă cere bugetul și activarea autorizate explicit.

## Reconciliere în aceeași instanță

1. Oprește generarea prin `ai_help.control` cu rolul operator și așteaptă terminarea lucrului local sau drenarea proceselor. Notează instanța, `request_id`, pașii, orele UTC, codurile, referințele și costul confirmat. Păstrează rezervarea pe răspuns incomplet, restart după marcajul de expediere, timeout după trimitere și dovadă insuficientă.
2. Pentru rezervarea fără expediere documentată, apelează `ai_help.reconcile_attempt(request_id, 'not_sent', evidence_ref)`. Pentru expediere posibilă, citește Usage și sursele de referință ale furnizorului. Numai după confirmare folosește `provider_reconciled`, referința `req_` sau `audit_` și costul verificat al întregii ture, în nano-USD. Funcția refuză închiderea fără dovezile minime și scrie auditul în același commit PostgreSQL.
3. Dacă dovada rămâne ambiguă, lasă rândul și suma rezervată acolo unde sunt. Nu retransmite aceeași cerere. Verifică sumele, referința auditată și absența conflictelor. Cere o decizie doar pentru depășirea mandatului sau pentru risc material.

## Rollback

Oprește AI, verifică drenarea, păstrează schema aditivă și registrul. Revino la imaginea API și Web construită din fallbackul exact conform rutinei de release. Verifică readiness, rutele, cache-ul, sesiunea și soldul din aceeași bază. Rollbackul de cod păstrează istoricul, cu datele de funcționare și audit neschimbate în punctul de revenire. Dacă o restaurare mai veche este autorizată, reconciliază toate operațiunile din intervalul pierdut înainte de rearmare. O restaurare ambiguă menține AI OFF. Deciziile Product Owner rămase sunt mandatul exact pentru Blocul 2, introducerea controlată a secretului dacă o cere custodia și acceptarea fizică.
