# Commercial · AI v3 și PWA Share Target v1 · 13 decembrie 2026

**Candidat local calificat. Promovarea așteaptă aprobarea SHA-ului exact.**

## Surse și țintă

Candidatul pornește din baseline-ul Commercial `af43899aeb066eb1ed80b80a25079cea1309e5db`. Deploymenturile observate la pregătire sunt `92919f48-aabf-47ed-baa4-51d1c061cc8e` pentru API și `411ed1bc-bf3b-434c-b4f3-0aed5a82cef7` pentru Web. Ambele imagini sunt disponibile pentru revenire. Nu există schimbări Railway staged sau declanșatoare Git active pe serviciile Commercial.

Candidatul portează diferențele aplicației de la AI v2.2 Development/Test `e3026fb4c227f96cbee99d0c6764ea8c8cd5d24c` la sursele aprobate `1aa016ed43401859e01aa61916932ee7407931ea` pentru API și `c9927d79e4215616d2983e845c68196ecde9c445` pentru Web. Share Target este inclus o singură dată. Compararea celor 35 de fișiere Web modificate de sursa Development/Test a găsit exact două variante Commercial așteptate, textul din `App.tsx` și testul de branding. Antetul folosește logo-ul transparent existent. Dockerfile-urile, Caddy, autentificarea, politicile de autorizare, Push și adaptorul Storage sunt păstrate.

## Politica AI v3 pentru Commercial

API-ul folosește profilul Linux Commercial, legat de același serviciu Railway, de proiectul și rolul PostgreSQL cu TLS `verify-full` și de proiectul OpenAI Commercial. Activarea folosește `AI_HELP_V3_ENABLED=true` și `AI_HELP_V3_DATA_POLICY=commercial-operational-v1` pe API. Politica acceptă întrebări libere și consultări dinamice pentru toate conturile active și autentificate. Autorizarea canonică, Management Scopes, revalidarea și verificarea imediată înainte de expediere se aplică în continuare. Rapoartele formale rămân Executive-only, iar conversația unui Task cere accesul participantului. Artefactele de laborator rămân în calificare.

În Commercial există un cont activ, zero locații active, o sesizare și un Task din istoricul sintetic inactiv `QA_FOTO_180805`, patru obiecte Storage și zero rezervări financiare nedecontate. Probele hosted de pregătire au folosit numai citiri tehnice. Pentru această populație se reutilizează condițiile și documentația Commercial existente. Orice extindere ulterioară către date reale ale clienților urmează obligațiile aplicabile prelucrării respective. [Commercial Clean](REPORT-TRACK-COMMERCIAL-CLEAN.md) · [Rule 15](https://github.com/BogdanCruceru/barrels-hub/blob/bf3171ab5d1a9f3dfc12648d8109886c721a874e/AGENTS.md#simplicity-first--proportionate-risk)

Întrebările și fragmentele operaționale autorizate pot include nume, roluri, termene și descrieri de lucru relevante. Documentele, fotografiile și conținutul privat Informări sunt excluse. Transportul Responses API rămâne `store=false` pe proiectul Commercial Global. Regimul standard al furnizorului poate include jurnale de siguranță cu conținut, de regulă până la 30 de zile. Pentru date cu caracter personal se aplică temeiul, informarea și condițiile de transfer ale operatorului. [Controale de date OpenAI](https://developers.openai.com/api/docs/guides/your-data) · [DPA OpenAI](https://openai.com/policies/data-processing-addendum/)

## Calificare locală

| Probă | Rezultat |
| --- | --- |
| Contracts, API, Web | Typecheck PASS. Buildurile API și Report & Track PASS. |
| API focalizat | 132 PASS. Proba GA a folosit două conturi sintetice cu roluri diferite, întrebări libere, Function Calling simulat și revalidare după retragerea accesului. |
| PostgreSQL focalizat | 20 PASS. Cele 21 de cazuri ale profilului local extins, în afara calificării țintite, au rămas omise. |
| Web focalizat | 219 PASS. Acoperă branding, sesiuni, PWA, Push și atașamente. |
| Chromium la 390 px | Logo transparent, bootstrap renewable simulat, worker activ și două importuri multipart consecutive. Au fost disponibile cele patru destinații. Proba de browser a oprit loturile înainte de orice publicare. |
| Registru PostgreSQL 17.6 | Checkpointul sintetic a restaurat 8/8 tabele. Scriptul exact al extensiei a refuzat instanța greșită și AI activ. Datele anterioare, rolurile și RLS au trecut. |
| Cost și compatibilitate | O tură AI v3 în șase etape a decontat numai generarea. Numărarea a costat zero în registru. API-ul anterior compilat din `af43899a` a decontat o tură clasică în patru etape pe registrul extins, după tura v3. A cincea etapă clasică a fost refuzată. Istoricul semantic a rămas identic. Plafoane 5 USD/zi și 20 USD/lună UTC. |

Acceptarea fizică Development/Test suplimentară a fost exceptată explicit de Product Owner. Proba locală Chromium și calificarea reutilizată rămân distincte de acceptarea pe dispozitiv. Acceptarea Commercial urmează oricărui release autorizat. [Numărarea gratuită în Responses API](https://help.openai.com/en/articles/4936856-understanding-and-counting-tokens)

## Execuție după aprobare

1. Reconfirmă starea exactă Commercial și SHA-ul aprobat. Verifică disponibilitatea fallback-urilor și absența declanșatoarelor Git. Reutilizează restaurarea Commercial 73/73 seturi și 4/4 obiecte ca dovadă a procedurii, împreună cu repetiția nouă a registrului.
2. Înainte de extensie, obține checkpointul curent al schemei private `ai_help` în custodia Commercial și verifică restaurarea izolată. Reconfirmă inventarul care determină dacă aria checkpointului trebuie extinsă. Folosește oprirea independentă AI și reconciliază rezervările pentru a proteja registrul; păstrează restul serviciului disponibil cât timp probele permit.
3. Aplică tranzacțional `apps/api/src/ai-help/hosted-semantic-ledger-v3.sql` pe proiectul și registrul verificate. Extensia permite șase etape numai turelor semantice și păstrează limita de patru pentru turele existente. Compară ledgerul LEGACY 1–24, rândurile istorice, revizia financiară și ACL după extensie.
4. Promovează SHA-ul exact pe API, verifică readiness, compatibilitatea cu Web-ul anterior și politica AI. Promovează același SHA pe Web după verificarea API. Negocierea capabilității permite perechile mixte în fereastra de cutover. Confirmă catalogul autentificat, brandingul, manifestul și workerul, sesiunea existentă, Push și fluxul de documente cu probe proporționale.
5. Pentru regresie exclusiv AI, dezactivează semantica v3 pe API și verifică fluxul AI v2.2. Această cale păstrează corecția financiară din codul nou. Pentru regresie Web revino independent la imaginea Web anterioară. Dacă o revenire binară API este necesară, folosește imaginea anterioară deja calificată pe registrul extins. Revenirea binară reactivează și contabilizarea anterioară. Păstrează schema aditivă, istoricul și perechea Web/API compatibilă.
