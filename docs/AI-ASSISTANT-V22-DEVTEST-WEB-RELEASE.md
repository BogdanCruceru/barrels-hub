# AI v2.2 — Development/Test Web Release · 13 decembrie 2026

**Instalat, verificat tehnic și acceptat fizic de Product Owner.** Instructor Review a aprobat vizual cele 24 de capturi pentru Barrels Hub și Report & Track. Baseline-ul AI v2.1 a fost acceptat fizic de Product Owner cu 17/17 verificări trecute. [Calificarea locală](AI-ASSISTANT-V22-LOCAL.md) · [Baseline AI v2.1](AI-ASSISTANT-V21-DEVTEST-RELEASE.md)

## Acceptare Product Owner

AI v2.2 Unified Chat a trecut 8/8 verificări pe Android și 8/8 pe iPhone, fără observații raportate. Împreună cu cele 17 verificări AI v2.1 (8/8 Android, 8/8 iPhone și 1/1 cross-device), totalul cumulativ este **33/33 PASS**. Acceptarea privește perechea API/Web indicată mai jos.

## Candidat și țintă

Pushul normal a publicat `e3026fb4c227f96cbee99d0c6764ea8c8cd5d24c` pe `codex/ai-v22-unified-chat`. Worktree-ul a fost curat, iar diferența față de AI v2.1 a cuprins Web și documentație. Au fost reutilizate 123 de teste PASS, typecheck-ul, buildurile ambelor branduri, probele Chrome 320 și 390 px, WebKit la 390 px, desktop, PWA și regresiile Taskuri/Informări. Cele două fixture-uri Web istorice rămân lipsă. [Candidatul publicat](https://github.com/BogdanCruceru/barrels-hub/commit/e3026fb4c227f96cbee99d0c6764ea8c8cd5d24c)

Ținta a fost Development/Test `talented-wisdom`, proiect `a7e9f609-19e0-43c6-bb00-0f2b0f3e6941`, environment `d1e67287-4880-47c7-aae5-f98f48141298`, cu eticheta Railway `production`. Acțiunea punctuală a instalat numai serviciul Web `424378c4-f2a9-48b1-a95c-620871339aa8` la SHA-ul explicit. Cele trei proiecte aveau zero declanșatoare de deployment, PR previews dezactivate și zero modificări în așteptare înainte de push. După push, cele șase deploymenturi existente au rămas active până la operațiunea Web autorizată.

| Serviciu | SHA activ | Deployment | Stare |
| --- | --- | --- | --- |
| Web | `e3026fb4c227f96cbee99d0c6764ea8c8cd5d24c` | `e85ee759-46e1-412f-a030-babffe249a12` | SUCCESS la 11:24:27 EET |
| API | `8c9bd36c82d02d5880ef53a95f651d493c5fa90a` | `3b5682f6-1b70-45bd-a5b4-1535360a04d2` | Același deployment activ |

Sursa API și Web rămâne `codex/task-ux-chat`. Configurațiile și listele de variabile din Railway coincid înainte și după. LEGACY v24, ledger 1–24, extensiile AI, revizia financiară 1, secretele, modelul și plafoanele `5 USD/zi UTC` și `20 USD/lună UTC` se păstrează prin release-ul Web. Deployments și source bindings Commercial (`afbeb9be`) și Client Production (`a4e7e53`) au coincis la verificarea metadatelor înainte și după. Rule 14 și izolarea instanțelor rămân obligatorii.

## Verificare tehnică hosted

| Probă | Rezultat |
| --- | --- |
| Disponibilitate | 192 de probe pereche Web și readiness prin proxy la HTTP 200, între 11:21:00 și 11:32:15 EET. Interval maxim 4,01 s. Downtime observat zero. Health live și readiness direct au returnat HTTP 200. Catalogul anonim a returnat HTTP 401. |
| Runtime și AI ON | Logurile Web și API consultate conțin mesaje de pornire și zero erori. Web a emis avertismente Caddy despre configurare și protocoalele HTTP/2 și HTTP/3 pe listenerul intern. Catalogul autentificat a confirmat Saved Conversations, Personalizare, Feedback, Copy și revalidare. |
| Interfață | În Chrome la 390 px, antetul a avut 53 px și trei pictograme pe același rând, cu ținte de 44 × 44 px. Composerul cu pictograma de trimitere este ancorat sub istoric. Refuzul confirmării a păstrat ciorna atât la conversație nouă, cât și la deschiderea alteia. Preferințele afișate au coincis cu valorile din catalog. |
| REG-01 și context | Analiza salvată a fost redeschisă și revalidată. Formatul tabelar a păstrat același schimb și a efectuat zero cereri suplimentare de generare. Continuarea despre întârzierea taskului a transmis contextul canonic și selecția semnată. |
| REG-02 și REG-03 | Contul sintetic a creat o salvare distinctă și a redeschis-o. Lista a păstrat conversația veche la aceeași revizie. Citirea într-o tranzacție PostgreSQL read-only a confirmat exact cele două rânduri țintă și o singură apariție a denumirii noi. S-au reutilizat probele AI v2.1 de idempotency și cele două salvări consecutive verificate local la SHA-ul candidatului. |
| Feedback, Copy și regresii | Votul și retragerea pe răspunsul sintetic au returnat HTTP 200. Textul eligibil al ghidului local a coincis cu cel copiat. Paginile Taskuri și Informări s-au deschis în contul de probă. Panoul s-a extins și restrâns pe desktop. |

Proba a lăsat o singură salvare nouă în contul QA, `Analiză 222`, la revizia 1. Citirea registrului a găsit cele două întrebări operaționale de probă decontate, cu zero etape OpenAI, zero cost și zero rezervări rămase. Copy a folosit un răspuns local eligibil. Probele vizuale au folosit capturile existente.

Workerul și manifestul au trecut verificarea de tipuri, iar assetul absent a returnat HTTP 404. Buildul servit a trecut de la `da1431dc-8712-4ecd-ba57-1f3eba827007` la `16b445f0-5524-4dab-819c-e462b382131a`, cu `/assets/index-oHsO-OVX.js`. Workerul activ a raportat noul build și a controlat fila Chrome deschisă normal. Resursele API au rămas în afara cache-ului. Handoff-ul automat într-o filă rămasă deschisă pe v2.1 nu a fost observat în această execuție.

## Revenire și limite

Fallback-ul este exclusiv Web, deployment `dda35e8d-0ed0-4543-8799-98eaf1606c9a` la `8c9bd36c82d02d5880ef53a95f651d493c5fa90a`. Railway a reconfirmat disponibilitatea artefactului după release. Dacă revenirea este autorizată, reinstalează Web pe aceeași țintă și verifică readiness, catalogul și PWA. API-ul și datele se păstrează. Pentru fișiere sau comportament Web se folosește rollbackul codului. [Procedura de rollback](RELEASE-ROLLBACK.md#ai-v22-developmenttest--revenire-web)

Dovada checkpointului existent, restaurat anterior într-un container separat cu opt seturi de amprente verificate, a fost reutilizată proporțional. Copia independentă externă rămâne neverificată. FINAL-05 rămâne CLOSED — NON-BLOCKING. [Limitele istorice de recuperare](AI-ASSISTANT-V21-DEVTEST-RELEASE.md#securitate-cost-și-revenire)

**AI v2.2 — DEVELOPMENT/TEST WEB RELEASE — PHYSICALLY ACCEPTED.**
