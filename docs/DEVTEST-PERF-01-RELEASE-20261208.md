# UX v25 PERF-01 · Development/Test · 8 decembrie 2026

Historical release on LEGACY v23. The [UX v25 close-out](UX-V25-CLOSEOUT-20261208.md) identifies the current LEGACY v24 deployment.

**Instalat și verificat tehnic.** Product Owner a confirmat acceptarea fizică 16/16 PASS, Android 8/8 și iPhone 8/8. Percepția consemnată a fost „Considerabil mai rapidă”, fără observații. Probele găzduite Staff care au rămas neconfirmate își păstrează acest statut. Singura țintă operațională a fost proiectul Railway `talented-wisdom`, mediul furnizorului `production`, legat de Development/Test și de Supabase `ogjorcenpvkrknjvarve`.

## Sursă și deploymenturi

| Serviciu | SHA și deployment anterior | Deployment activ verificat |
| --- | --- | --- |
| API | `66f6f45fb6240288b1c43e4f8a1d76a9a0a8d023` · `7aef6566-0375-4653-9d29-4bf2aba20307` | `2b77d25b-2af7-4535-b73b-91dbd2e70d08`, SUCCESS |
| Web | `bb54fa3e027689334461573e301315cb9e7aa626` · `639b27a3-68e7-4703-aab0-eab52b998ca0` | `233581a3-816d-4a9f-9cd3-1562067200fb`, SUCCESS |

Ambele rulează `6af4dffbedcd82ec99fdcbda2494d8974a21e0aa`, publicat pe `codex/perf-01-navigation`. API folosește imaginea `sha256:e9997049bf30eb428fa55bcb0f882a3251ac7b9ca411c469276e189dc4f8e6ee`, Web `sha256:a8b08bb08db6ec1f751343b9d2074d611d7d9e319035e9c3a7850df672019bcb`. Fiecare servește o replică în AMS. Starea finală Railway avea zero operațiuni ori schimbări în așteptare. [Sursa exactă și testele păstrate](https://github.com/BogdanCruceru/barrels-hub/blob/6af4dffbedcd82ec99fdcbda2494d8974a21e0aa/docs/PERF-01-LOCAL-20261208.md)

## Review final

Au fost reutilizate 437 de teste API și 247 de teste Web. Cele nouă probe HTTP locale compară statusul, ordinea, fiecare câmp și corpul serializat. Revizuirea SQL a urmărit condiția de utilizator activ, locații, management scope complet, creatorul și accesul generic la cererile asociate. Lista citește verificarea permisiunilor și auditul în același snapshot PostgreSQL. O citire ulterioară vede revocarea comisă. Proiecția limitează comentariile la creator sau autorul comentariului, conform regulii existente. Execuția folosește un singur apel la PostgreSQL pentru listă, cu pool, blocări de scriere și workeri nemodificați.

Revizuirea Web a confirmat separarea pe sesiune, roluri, locații și tipul de răspuns, ignorarea răspunsurilor întârziate din contextul anterior și polling la 15/30 s. Operațiunea de citire rămâne canonică. Proba locală cu răspuns pierdut a deschis Taskul după recitire, cu un singur POST. La timeoutul Chromium mobil, Playwright a expirat înainte de primul click stabil. Următoarea fereastră a înregistrat POST 200 fără tranziție validă. Proba focalizată cu Inbox stabilizat a navigat în toate cele patru încercări baseline/candidat. Cauza exactă a ferestrei combinate nu este demonstrată.

## Instalare și disponibilitate

- Preflight. Native drain 60 s și overlap 0 erau în snapshotul API vechi, cu normal/verify, TLS verify-full, liveness `/api/v1/health/live`, restart NEVER și predeploy gol. Referința din snapshotul Web la domeniul privat al API se rezolva către același upstream configurat pentru noul deployment. Imaginile precedente și disponibilitatea revenirii au fost verificate.
- La 12:11:27 EET s-a lansat API-ul cu SHA explicit. Healthcheck PASS la 12:12:57. Railway a trimis SIGTERM vechii replici `cdf3e317-f29d-435b-8c47-f3484a8578b7` la 12:13:02, iar aceeași replică a raportat `COMPLETE`, `pending=0`, `unresolved=0` la 12:13:09. Replica a fost retrasă.
- API-ul nou a servit vechiul Web. Readiness direct și prin proxy a fost 200, iar Cereri Manager autentificat a afișat datele în 761 ms, cu markerul Web anterior `0551fa26-8374-4a79-a40b-23d88ce93c68`.
- La 12:16:24 EET s-a lansat Web cu același SHA. Healthcheck PASS la 12:17:09. Configurațiile efective și variabilele relevante au corespuns preflightului.
- Monitorul a înregistrat 483/483 HTTP 200, câte 161 pentru Web root, readiness prin Web și readiness direct, la circa 6,2 s între eșantioane, în intervalul 12:10:25–12:26:59 EET. Indisponibilitate observată 0. Ferestrele între eșantioane rămân neobservate. Logurile de runtime consultate au avut zero erori API și Web. Avertismentele Web au fost trei, cu serviciul disponibil.
- Schema LEGACY și ledgerul consecutiv 1–23 au aceeași amprentă înainte, după API și după Web. Cele patru rute protejate verificate au returnat 401 fără autentificare.

## Performanță găzduită

Eșantioanele Railway sunt GET cu HTTP 200/304 la proxy Web. Măsurătorile din browser includ latența controlului browserului până la markerul vizibil. D înseamnă date vizibile. Eșantioanele scurte și mixul de reprezentări pentru attention-overview limitează comparația.

| Probă | Baseline | PERF-01 după instalare |
| --- | --- | --- |
| `GET /requests` | 2.183 ms mediană, 2.038–3.064 ms, n=9 | 90 ms mediană, 59–97 ms, n=5 |
| `GET /requests/inbox` | 779,5 ms mediană, 751–880 ms, n=4 | 95 ms mediană, 86–98 ms, n=5 |
| Cereri Manager, desktop, D | 3.308 ms prima, 4.180 ms la revenire. Reproba înainte de release a dat 3.356 și 4.068 ms. | 863 ms prima, 531 și 1.394 ms la revenire. Mediană 863 ms, n=3. |
| Cereri Staff, D | 2.399–2.704 ms | Candidat Web exact, neconfirmat în browserul Staff. |
| Inbox Staff, D | 1.464–1.511 ms | Candidat Web exact, neconfirmat în browserul Staff. |
| Inbox Manager, desktop, D | Eșantion comparabil indisponibil | 878 ms, n=1 |

p95 descriptiv pentru eșantioanele cu minimum 20 de răspunsuri: task-summary 174 → 197 ms, notification-summary 183 → 180 ms, attention-overview 942 → 884 ms. Eșantioanele scurte pentru liste și UI primesc mediane și intervale.

Trei răspunsuri consecutive `GET /requests` în logurile candidatului la 12:21:11.102–12:21:14.068 EET nu au avut citiri de contoare între ele. Fereastra nu are atribuire per sesiune. Reducerea controlată în laborator a fost 180 → 19 citiri de contoare și 328 → 167 cereri API. Feedbackul la o notificare necitită a fost verificat în laborator, cu 6 ms în proba desktop cu POST întârziat. Proba găzduită nu a identificat o astfel de notificare QA eligibilă în Inbox Manager.

## PWA, sesiuni și acceptare

Shell-ul, service workerul și activele precache corespund buildului `d006ce07-fef4-4a66-8a48-1fda1499d200`. Manifestul este Barrels Hub. Sesiunea QA Manager s-a păstrat în Chrome după reîncărcarea normală, iar Cereri și Inbox au deschis datele. Railway a înregistrat cinci răspunsuri 200 la reînnoirea sesiunii în intervalul eșantionat. Fila Staff era pe markerul `3a4a0d9b-ea39-476a-9cf3-91d47ca90f19` înainte de release și a continuat să afișeze mesajul de amânare. Verificarea automată a browserului a blocat observația următoare, deoarece numele Railway conține `production` și aprobarea browserului nu a recunoscut legătura independent verificată cu Development/Test. Am păstrat protecțiile și am raportat limita. Egressul facturat rămâne necuantificat.

Checklist pe Android și iPhone, cu sesiunile QA existente.

1. Reia PWA din fundal și confirmă Home autentificat și noul build.
2. Deschide Cereri, revino și repetă. Compară vizibilitatea și navigarea pentru Staff și Manager.
3. Pentru o notificare QA necitită existentă, observă progresul, o singură deschidere, sincronizarea după citire și Înapoi.
4. Cu o ciornă de test nesalvată, verifică protecția navigării și amânarea actualizării până la închiderea sigură a editorului.

Pentru amânarea PWA Staff, dacă se reproduce la acceptare pe o filă curată, recomand o a doua opinie punctuală prin fluxul existent DevTest — AI Technical Diagnostic, cu autoritatea aplicabilă.

## Compatibilitate și rollback

Clasificare API + WEB fără migrare. Compatibilitatea API nou/Web anterior a fost validată în instanță. API anterior/Web nou rămâne compatibil la nivel de contract și protocoale verificate în laborator. Un rollback autorizat separat poate readuce Web `639b27a3-68e7-4703-aab0-eab52b998ca0`. Pentru revenirea completă, urmează API `7aef6566-0375-4653-9d29-4bf2aba20307` cu controlul nativ și reconfirmarea readiness. Ambele imagini erau eligibile pentru revenire. Release-ul fără modificări PostgreSQL sau Storage folosește protecția imaginilor precedente și păstrează datele existente. Checkpointul v22 istoric își păstrează limita temporală. [Procedura de revenire și drenare](RELEASE-ROLLBACK.md)

Dovezile sanitizate sunt în directorul `perf-01-optimization/release-devtest` al chatului, inclusiv `gate.json`, `api-status.json`, `api-verified.json`, `web-status.json`, `availability-summary.json`, `public-pwa-and-auth.json` și `railway-performance.json`.
