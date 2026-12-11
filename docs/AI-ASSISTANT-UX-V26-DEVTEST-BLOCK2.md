# Planul Blocului 2 · Development/Test AI Assistant și UX v26

Execuția începe după verdictul independent al commitului și arborelui din manifestul final, urmat de un singur mandat Product Owner pentru Development/Test. Același executor parcurge toate etapele. Acceptarea fizică rămâne acțiunea Product Owner în fereastra din mandat.

## Preflight și configurație

1. Confirmă branchul de promovare, declanșatoarele automate și identificatorii exacți Railway pentru proiect, mediu, API și Web, domeniul și originea browserului, instanța PostgreSQL și domeniul proiectului OpenAI. Verifică sursa și destinația înaintea oricărui write. Folosește exclusiv fixture-uri și conturi sintetice cu arii verificate.
2. Confirmă că pool-ul aplicației și pool-ul registrului citesc aceeași bază aceluiași primar PostgreSQL. Fă readback pentru LEGACY v24, ledger 1–24, identitatea instanței și rolurile. Verifică monitorizarea, disponibilitatea de revenire și drenarea scriitorilor înaintea ferestrei. O replică de citire introdusă între autorizare și registru blochează activarea.
3. Pornește și migrează cu generarea OFF. Configurează secretul DevTest numai prin mecanismul de secrete backend autorizat, cu rol de cont de serviciu dedicat și izolat. Reutilizează proiectul OpenAI după reconcilierea istoricului, permisiunilor de proiect și disponibilității GPT-6.2 Sol. Păstrează GPT-6.2 Sol High, Standard, `store=false`, destinația HTTPS fixă și TLS validat. Aplică protecțiile TLS și topologia existente pentru conexiunile PostgreSQL.

| Configurație | Verificare |
| --- | --- |
| `NODE_ENV`, `DATA_STORE`, `API_SCHEMA_POLICY` | Linux production, PostgreSQL, verify la pornire. |
| `DATABASE_URL`, `AI_HELP_LEDGER_DATABASE_URL` | Aceeași bază și același endpoint primar. Contul registrului folosește un rol restrâns separat. |
| `AI_HELP_HOSTED_DEVTEST`, `ai_help.control.enabled` | Opt-in al backendului și comutator independent al operatorului. Inițial OFF. Verifică readbackul după orice tranziție. |
| `AI_HELP_HOSTED_ENVIRONMENT_ID`, `RAILWAY_ENVIRONMENT_ID` | Identitatea aprobată și identitatea efectivă coincid. |
| `AI_HELP_HOSTED_DATABASE`, `AI_HELP_HOSTED_INSTANCE` | Baza și legătura instanței corespund registrului. |
| `AI_HELP_OPENAI_API_KEY`, `AI_HELP_OPENAI_PROJECT`, `AI_HELP_OPENAI_ORGANIZATION` | Secrete backend și identitatea proiectului de consum. |
| `JWT_SECRET`, sesiuni regenerabile | Recipise M1 cu separare de scop și cheia existentă, comună replicilor din aceeași instanță. Confirmă compatibilitatea sesiunilor și originea exactă. |

## Checkpoint, migrare și rollout

- În fereastra autorizată, confirmă oprirea scriitorilor. Capturează checkpointul LEGACY v24 cu instrumentele Recovery publicate și restaurează-l într-o destinație izolată, aprobată pentru acele date. Compară identitatea, conținutul, proprietarii, permisiunile, constrângerile, RLS și markerii bazei și ai obiectelor. Dacă schema AI există, compară și catalogul, istoricul și consumul `ai_help`. Verifică checkpointul și revenirea înainte de promovare. [Recovery Tools publicate](https://github.com/BogdanCruceru/barrels-hub/tree/03ec6955771d2a341ddc5b6f105bff07f15c7fc1/tools/recovery-v23)
- Validează rolurile de migrare, runtime și operator, apartenențele, granturile implicite și drepturile efective. `PUBLIC` și rolurile browser rămân în afara ACL. Runtime și operator folosesc drepturi minime fără superuser sau bypass RLS. Aplică o singură dată migrarea dedicată prin `psql -X` după verificarea bazei, a instanței și a rolurilor transmise drept parametri. Confirmă revizia AI 1, ledgerul aplicației 1–24 și controlul OFF. [Migrarea ai_help](../apps/api/src/ai-help/hosted-schema-v1.sql)
- Promovează numai sursa aprobată și construiește imaginile din commitul exact. Pornește întâi API în modul verify. Verifică readiness, rutele canonice, regresiile de acces, catalogul și M1, cu AI OFF. Publică apoi Web din același candidat și verifică proxy, MIME, cache, SPA, 404 static și service worker pentru brandul DevTest. Confirmă exact build ID-ul servit. Verifică rollbackul separat pentru Web și API ca pereche.

## Buget efectiv al mandatului viitor

Laboratorul a raportat 22 încercări Phase 2, 37 Phase 3, dintre care 25 manuale, cu zero rezervări deschise și generarea OFF. La verificarea din 11 decembrie 2026 soldurile locale au fost Phase 3 **4,34475270 USD**, acceptare manuală **1,53088260 USD**, zi UTC **5,00000000 USD** și lună UTC **19,24626870 USD**. Expunerea cunoscută Phase 3 este **0,65524730 USD**, dintre care **0,46911740 USD** manual. Soldul lunii indică **0,75373130 USD** angajați în perioada locală, incluzând istoricul anterior al aceluiași proiect. Verifică în mandatul viitor perioada și Usage direct în proiect. O rezervare incertă rămâne integral angajată până la reconciliere. Deduplică registrul local, registrul găzduit și Usage după referințele cererilor. Un registru găzduit gol nu acordă încă 5 USD independenți de consumul existent.

| Fereastră | Ture maxime | Apeluri maxime | Rezervare maximă |
| --- | ---: | ---: | ---: |
| Evaluare automată găzduită | 4 operaționale și 1 ghid | 18 | 0,53076000 USD |
| Acceptare fizică sintetică | 4 operaționale | 16 | 0,46480000 USD |
| Total propus | 9 | 34 | 0,99556000 USD |

O tură operațională rezervă cel mult 116.200.000 nano-USD, două numărări și până la două generări. Un ghid rezervă 65.960.000 nano-USD, o numărare și o generare. Zece ture operaționale rezervă 1,162 USD. Nu transfera automat diferențe între ferestre. Folosește minimul dintre alocarea ferestrei, plafonul cumulat de 1 USD din mandat, soldul Phase 3 de 5 USD după istoric, soldul manual aplicabil, plafoanele UTC zilnic și lunar și disponibilitatea verificată a proiectului. Verifică 20 de tentative pe utilizator pe zi. Plafonul brut local din registru rămâne 5 USD.

## Executor găzduit și acceptare fizică

Folosește un singur executor Node pentru HTTPS către backendul DevTest aprobat printr-un acces privat autentificat. Autentifică cele trei identități sintetice din vaultul de test, citește `GET /api/v1/help/catalog` și transmite fiecare tură o singură dată la `POST /api/v1/help/questions` cu un `requestId` unic și `contextVersion` curent. Pentru operațional include `operational:true` și opțiunea de revalidare. Runtime Linux execută fluxul Responses și scrie singur evidența de consum. Executorul local Windows rămâne limitat la laborator. Citește jurnalul găzduit cu rolul operator pentru fiecare ID, fără a exporta credențiale, corpuri brute sau detalii de reasoning.

Înainte de ON, închide ruta de generare pe ingressul obișnuit și verifică inclusiv accesul direct la serviciu, aliasurile de domeniu și replicile. Folosește un ingress privat verificat pentru lot, cu allowlist de sesiuni sintetice, fază distinctă automată sau fizică, listă fixă de ID-uri și o singură tură simultană. Sesiunea fizică folosește aceeași rută controlată prin originile aprobate. Înainte de fiecare admitere, executorul verifică readbackul stării OFF/ON și al soldului, identitatea, numărul de ture rămase și suma rezervată maximă. Înregistrează exclusiv ID-ul și rezerva înaintată în evidența de lot înainte de trimitere. Confirmă că ingressul poate împiedica expediții paralele sau externe și că suma rămâne aplicată și după restart. Dacă metoda disponibilă în țintă nu poate asigura exclusivitatea sau subplafoanele, menține AI OFF.

| Tură taxabilă | Identitate și criteriu |
| --- | --- |
| Ghid conversațional | Staff. Un ghid valid al aplicației. Contractul cu reasoning și mesaj se dovedește întâi simulat și, dacă structura reală conține mai mulți itemi, prin rezultatul valid și registrele redactate. |
| Taskuri proprii | Staff. Doar taskurile sintetice proprii din aria permisă. |
| Priorități operaționale | Manager. Agregate, acces și acțiuni conforme cu Management Scope, cu un caz sintetic în afara ariei exclus. |
| Raport cu acces parțial | Executive. Doar locațiile active autorizate din total și distribuție. |
| Raport comparativ | Executive. Două perioade echivalente, valori verificate, interpretare validată și `answered`. `incomplete` rămâne eșec pentru acest caz. |

Înaintea lotului rulează numai probele simulate/în citire cu AI OFF. Verifică identitatea, izolarea, catalogul, intervalele și rolurile, inclusiv refuzul unui cont în afara allowlistului. Verifică zero rezervări nereconciliate înainte de ON. Capturează numai statusurile, referințele, modelul, tokenii reali, latența, costul și verdictul. După lot oprește și reconciliază înainte de fereastra fizică. Product Owner verifică Android/iPhone, autentificare, ciornă, refresh, reîncărcare, redeschidere, update, revalidare și întrebări sintetice în limita alocată. La încheiere, la epuizarea cotei sau la anomalie, oprește prin comutatorul independent, drenează și confirmă OFF, apoi închide ingressul privat.

## Reconciliere și opriri materiale

- Pentru timeout, răspuns incert, restart după marcaj, diferență de model, sumă sau autorizare, oprește lotul și generarea. Păstrează rândul, costul cunoscut și rezerva posibilă. Fără retry automat. Reia numai când dovada confirmă starea și mandatul continuă să acopere acțiunea.
- Cu controlul OFF, rolul operator citește jurnalul și Usage. Folosește `ai_help.reconcile_attempt(request_id, 'not_sent', evidence_ref)` exclusiv cu dovadă de neexpediere. Pentru expediere posibilă folosește `provider_reconciled` numai după confirmare independentă, cu referință `req_` sau `audit_` și costul complet în nano-USD. Verifică auditul și soldurile din aceeași instanță. În caz de incertitudine păstrează rezerva și OFF.
- Oprește și raportează la drift al sursei sau țintei, declanșator de deploy necontrolat, acces la date reale sau alt client, restore neverificat, pierderea izolării, rol sau ACL discrepant, identitate/pool neconfirmat, schema ori ledger incorecte, readiness ori fallback defectuos, buget neconcludent, stare OFF neverificabilă sau rezultat funcțional material nereușit.

## Fallback local calificat și mandat

Perechea de revenire folosește API și Web din `1c96c495fa6eeeacf344ddd50787ae4901222c1d`, arbore `cccd697f435186cdd820adf0edf848eda6a61e82`. Include corecția Caddy și revalidarea M1. API rămâne OFF. Verifică eticheta de revizie și digestul fiecărei imagini înainte de execuție. Valorile de calificare locală sunt următoarele.

| Artefact | Identificator local calificat |
| --- | --- |
| API Linux | `sha256:deb9464fd4fec84ccfd2e95f235ad1c85d3ceec73d2fe773efd52e6cc981ab2f` |
| Web Report & Track | `sha256:1e905ba39741ba9a5c799327a577569c180c9e23d58d78e8cb45a40a2d603345` |
| Web Barrels Hub | `sha256:2a29e880e8973199a708f6ef10c6f5ab824e816c847efec13b8ca2475a378b7d` |

La revenire oprește AI, verifică drenarea, instalează ambele imagini exacte cu configurația compatibilă și păstrează baza, migrarea aditivă, sesiunile și registrul. Confirmă readiness, 404 static, compatibilitatea LEGACY v24, revizia 1, istoricul și rezervările. Verifică actualizarea și revenirea PWA pe buildul efectiv. Păstrează fila deschisă cât timp are o ciornă. După încheierea lucrului, închide toate filele aplicației și redeschide ruta principală pentru a lăsa workerul să se activeze prin ciclul nativ. Verifică reapariția sesiunii și buildul așteptat. Transferul automat în fila deschisă a rămas amânat în proba sintetică de 35 s cu sesiuni regenerabile. Un Web mai vechi fără M1 poate servi exclusiv cu AI OFF până la o calificare explicită. Pentru un restore anterior, reconciliază perioada lipsă cu Usage și auditul înainte de rearmare. Un restore ambiguu menține AI OFF.

Mandatul unic viitor identifică exact candidatul, branchul și ținta, aprobă promovarea, configurarea OpenAI/Railway, checkpointul și restore-ul de calificare, rolurile și migrarea aditivă, deploymentul API/Web, activarea limitată, lotul, reconcilierea, fereastra fizică și fallbackul condiționat. Include ferestrele, bugetele, identitățile sintetice și condițiile de oprire de mai sus. Blocul 1 produce calificarea locală și planul.
