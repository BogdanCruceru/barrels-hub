# Commercial · AI v3 și PWA Share Target v1 · 13 decembrie 2026

[Raportul consolidat din 13 decembrie](RELEASE-CLOSEOUT-20261213.md) păstrează starea și acceptările verificate ale celor trei instanțe.

**COMMERCIAL — AI v3 + PWA SHARE TARGET — CONSOLIDATED RELEASE DEPLOYED & TECHNICALLY VERIFIED — PRODUCT OWNER ACCEPTANCE PENDING.**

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

Acceptarea fizică Development/Test suplimentară a fost exceptată explicit de Product Owner. Proba locală Chromium și calificarea reutilizată rămân distincte de acceptarea pe dispozitiv. Acceptarea Product Owner pentru Commercial este în așteptare. [Numărarea gratuită în Responses API](https://help.openai.com/en/articles/4936856-understanding-and-counting-tokens)

## Execuție după aprobare

1. Reconfirmă starea exactă Commercial și SHA-ul aprobat. Verifică disponibilitatea fallback-urilor și absența declanșatoarelor Git. Reutilizează restaurarea Commercial 73/73 seturi și 4/4 obiecte ca dovadă a procedurii, împreună cu repetiția nouă a registrului.
2. Înainte de extensie, obține checkpointul curent al schemei private `ai_help` în custodia Commercial și verifică restaurarea izolată. Reconfirmă inventarul care determină dacă aria checkpointului trebuie extinsă. Folosește oprirea independentă AI și reconciliază rezervările pentru a proteja registrul; păstrează restul serviciului disponibil cât timp probele permit.
3. Aplică tranzacțional `apps/api/src/ai-help/hosted-semantic-ledger-v3.sql` pe proiectul și registrul verificate. Extensia permite șase etape numai turelor semantice și păstrează limita de patru pentru turele existente. Compară ledgerul LEGACY 1–24, rândurile istorice, revizia financiară și ACL după extensie.
4. Promovează SHA-ul exact pe API, verifică readiness, compatibilitatea cu Web-ul anterior și politica AI. Promovează același SHA pe Web după verificarea API. Negocierea capabilității permite perechile mixte în fereastra de cutover. Confirmă catalogul autentificat, brandingul, manifestul și workerul, sesiunea existentă, Push și fluxul de documente cu probe proporționale.
5. Pentru regresie exclusiv AI, dezactivează semantica v3 pe API și verifică fluxul AI v2.2. Această cale păstrează corecția financiară din codul nou. Pentru regresie Web revino independent la imaginea Web anterioară. Dacă o revenire binară API este necesară, folosește imaginea anterioară deja calificată pe registrul extins. Revenirea binară reactivează și contabilizarea anterioară. Păstrează schema aditivă, istoricul și perechea Web/API compatibilă.

## Execuție Commercial · 13 decembrie 2026

Product Owner a aprobat sursa exactă `09784bc4a9beb73e12a7e8ac5c094b9e483bb748`. Railway a promovat API înainte de Web, după ce readiness direct și prin Web-ul anterior a răspuns HTTP 200. Candidatul a fost publicat pe `codex/commercial-ai-v3-pwa`.

| Verificare | Rezultat |
| --- | --- |
| Railway API | `2f0f6fda-5eb6-43d7-b270-8d4d61836b5b`, activ și verificat la 21:02:09 EET. Mod normal cu verificarea schemei LEGACY v24. |
| Railway Web | `60b3b484-ef9c-40fc-9285-0d238cd76510`, activ și verificat la 21:03:06 EET. Build PWA `c27ffd2b-afbc-40d8-acf8-9e8c5b75f7f3`. |
| Checkpoint actual | Snapshot 20:47:42 EET al schemei private `ai_help`, cu 8 tabele. Arhiva `Commercial-LEGACY-v24-AI-v3-journal-20261213T184434Z.7z` a fost criptată cu parola din custodia DPAPI, copiată în folderul privat Commercial cu autorizare explicită, descărcată și verificată după SHA‑256 `8e625776604b77aa66440bbbc7e5c568a3db2833ca32b8717858062a86aaf248`. Restaurarea izolată pe PostgreSQL 17.6 a confirmat toate cele 8 tabele, amprentele datelor, ACL și RLS. |
| Registru extins | Tranzacția aprobată a păstrat datele, ACL, revizia financiară și ledgerul LEGACY 1–24. Limita rămâne patru etape pentru turele clasice și permite șase pentru turele semantice. Serviciul AI a fost oprit `2,3` secunde în timpul extensiei, apoi a fost reluat cu API-ul anterior încă activ. |
| AI v3 General Availability | `AI_HELP_V3_ENABLED=true` și `AI_HELP_V3_DATA_POLICY=commercial-operational-v1`, aplicate numai API-ului Commercial. Profilul semantic, controlul pentru toate conturile active și plafoanele 5 USD/zi și 20 USD/lună UTC au fost confirmate. Catalogul autentificat a răspuns HTTP 200 și a afișat caseta de întrebare liberă. Catalogul anonim a răspuns HTTP 401. |
| Web, PWA și funcții existente | Chrome a preluat noul build prin actualizarea workerului și a refolosit sesiunea existentă. Probele au verificat manifestul, workerul, ecranul autentificat de import și logo-ul transparent. Manifestul declară `POST /share-target` cu un formular multipart pentru imagini și PDF. Readiness a păstrat protocoalele PDF, fotografii și Informări. Workerul include handlerul Push, iar endpointul Push refuză accesul anonim. |
| Disponibilitate și izolare | `430` runde de probe între 20:44:58 și 21:08:04 EET. Web, API direct și API prin Web au răspuns HTTP 200 la fiecare probă. Intervalul maxim între probe a fost `4,24` secunde. Metadatele deploymenturilor Development/Test și Client Production coincid cu baseline-urile dinaintea release-ului. |

Calificarea la acest SHA acoperă Function Calling, consultarea datelor autorizate, decontarea turelor și token counting gratuit. Proba hosted pentru AI s-a limitat la catalogul autentificat și la citirea stării tehnice. Proba hosted PWA a acoperit ecranul de import fără lot. Importul din meniul de distribuire pe dispozitiv și acceptarea Product Owner sunt în așteptare.

Pentru o regresie exclusiv AI, dezactivează întâi semantica v3 și păstrează corecția financiară din codul nou. Dacă este necesară revenirea binară, API `92919f48-aabf-47ed-baa4-51d1c061cc8e` și Web `411ed1bc-bf3b-434c-b4f3-0aed5a82cef7` sunt disponibile independent. API-ul anterior a fost calificat cu registrul extins. Păstrează schema aditivă, istoricul și compatibilitatea perechii.

## Hotfix API AI v3.1 · 13 decembrie 2026

Railway a raportat SUCCESS la 23:30:36 EET pentru API `15b7d8248f90f263287b12a4d5f9136f2ada17d6`, deployment `f0b1779e-9e71-485b-85c1-705f0ee81059`. Diff-ul conține aceleași șase fișiere runtime ca patchul calificat în Development/Test la `2e0a47da8849cd07a2f1415a9368b4d47400aebf`. Typecheck și build API au trecut. Web `60b3b484-ef9c-40fc-9285-0d238cd76510` folosește `09784bc4a9beb73e12a7e8ac5c094b9e483bb748`, cu branding Report & Track și Share Target.

API direct și prin Web au răspuns HTTP 200 la readiness. Catalogul s-a încărcat în sesiunea existentă, iar cererea anonimă a răspuns HTTP 401. Eșantionul de 141 rânduri din loguri a avut zero erori. Toate cele 69 de runde de monitorizare au răspuns HTTP 200 pe cele trei trasee, cu maximum 3,649 s între runde. Citirile PostgreSQL au confirmat TLS verify-full, LEGACY v24, RLS și ACL, revizia financiară 1 și limita de șase etape pentru semantica v3. Configurația General Availability și plafoanele de 5 USD/zi și 20 USD/lună UTC au trecut comparația înainte și după.

S-au reutilizat checkpointul restaurat și calificarea GPT Development/Test. Verificarea a folosit catalogul și citiri tehnice, fără date QA sau apeluri GPT suplimentare. API-ul de revenire este `2f0f6fda-5eb6-43d7-b270-8d4d61836b5b` la `09784bc4a9beb73e12a7e8ac5c094b9e483bb748`. Compatibilitatea permite revenirea de cod cu aceeași schemă și același Web. Cauza exactă a incidentului Client de la 22:14 EET rămâne nedemonstrată.
