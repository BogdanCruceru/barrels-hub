# UX v25 Client Production — LEGACY v24

Product Owner acceptance recorded on 8 December 2026: Android 6/6 and iPhone 6/6 PASS, read-only under rule 14, with no observations. The physical result establishes usable sessions and the checked UI. Automatic handoff in an already-open PWA and audited live file opens remain unobserved. [Three-instance acceptance](UX-V25-CLOSEOUT-20261208.md)

8 decembrie 2026, Europe/Bucharest. **Client Production este instalat și pregătit pentru acceptare fizică read-only.** Clasificare API + WEB + MIGRATION.

## Sursă și artefacte

| Serviciu | Baseline v23 și deployment anterior | Deployment activ v24 | SHA activ |
| --- | --- | --- | --- |
| API | `13c524828814c96efcdf08d3a1524c6ccb2b9e6b` · `a6419a97-382d-43da-a4ce-a1b6629eb39b` | `fc6d6749-c755-4d50-bff8-1aa7cf88bc97` SUCCESS | `ff9762e5bde3d376f12ddaf4666e99f67e190a56` |
| Web | `2044e92bda39110290e698e739ba7456a09f2ed9` · `7076b7bb-9055-41fa-9ac9-81f5c3db5ac9` | `492b5d8d-81b0-4bf6-a264-c042997ab718` SUCCESS | `ff9762e5bde3d376f12ddaf4666e99f67e190a56` |

Ținta verificată a fost Barrels Hub Client Production / OWNERS, proiect Railway `a8c01a79-56d9-4e44-a50b-b9f5d406b381`, mediu `864f7470-3b98-467a-9f60-e0042c87df99`, Supabase `hvpvodjhmmqklrgshwsw` și domeniul `hub.foodstation.ro`.

Branch-ul dedicat `codex/client-ux-v25` a portat cele șase commituri UX v25 peste baseline-ul Client. Promovarea a păstrat brandingul Barrels Hub, rutarea API same-origin, sesiunea regenerabilă, protecțiile Edge și TLS verify-full, permisiunile și management scopes, Storage privat și configurarea Push. Runtime-ul API a păstrat comanda normală de verificare a schemei și a folosit același digest înainte și după COMMIT. Product Owner a confirmat acceptarea fizică Development/Test 32/32 și Commercial 12/12, total 44/44. Acceptarea Commercial, inclusiv limitele declarate, a fost consemnată local la `7a2aabfbf622d945c80d68c414ea55d8056a1238`.

## Teste și imaginea exactă

- 121 teste focalizate PostgreSQL 17.6 au trecut pentru echivalența vizibilității și management scopes. 104 teste Web au trecut pentru branding, navigare și protecțiile de release. Buildurile locale API, Web și PWA au trecut. DEPLOY și DB pentru celelalte instanțe au rămas în afara operațiunii.
- Buildul Railway al imaginii API `sha256:4afa86e3735ce1d80283991d83a19aa42e20016ffbc26dad4fcf16c6b173e559` a demonstrat `qpdf 12.4.2` și **20/20** teste PDF în etapa finală Dockerfile. Aceeași imagine este activă pe v24. Testele au folosit fixture-uri sintetice în build.
- Compatibilitatea v23/v24 a fost confirmată în etapa online și prin reaplicarea în rollback a migrării pe copia izolată, independent restaurată. Pachetul păstrează optimizările PERF-01 și folosește dovezile potrivite din Development/Test și Commercial.

## Fereastră, backup și COMMIT

Product Owner a confirmat mentenanța pentru aceeași zi, după verificări, maximum 40 de minute. Punctul de decizie a rezervat nouă minute pentru revenire înaintea termenului tehnic. Drenarea a fost reconciliată din logurile și starea replicii după expirarea răspunsului Railway, fără a repeta solicitarea. Rezultatul este `COMPLETE`, `pending=0`, `unresolved=0`, replica retrasă. La cutoff, verificarea a arătat zero PUT-uri încă valabile.

Snapshotul de la 19:51:49 EET a fost capturat sub blocare continuă pe 65 de relații. Checkpointul PostgreSQL + Storage `Client-Production-LEGACY-v23-pre-v24-20261208T173800Z.7z` măsoară **22.293.297 octeți**. Mecanismul DPAPI CurrentUser `192e985a5ffa38dff9b02f2983927a718b6803ca` a folosit slotul local Client `legacy-archive-v1` pentru sigilare, verificare și deschidere, fără introducerea parolei.

SHA-256 `abe42c18dfc4364fea6764cfddb3104102ee1533bdf90ccecb491e3cac3190a9` a coincis pe copia descărcată independent din dosarul privat Google Drive. Restaurarea izolată a verificat **69/69 seturi PostgreSQL și 42/42 obiecte private**, cu hash individual și inventar identic. Inventarul de la cutoff nu conținea PDF-uri istorice. Proba v24 pe baza izolată a produs referința comparată înainte și după COMMIT.

COMMIT unic la 19:56:24 EET, reconciliat dintr-o conexiune nouă la 19:56:28. LEGACY v24 are ledgerul continuu 1–24, cu o singură intrare v24. Seturile istorice, ACL-urile verificate, secvențele și inventarul Storage au trecut comparația. Protecția separată a celor 37 de relații ale furnizorului a fost eliberată controlat după readiness direct și proxiat. Copiile criptate au rămas în custodie, iar memoria laboratorului a fost eliminată.

## Verificări read-only și revenire

- `/health/live`, readiness direct și readiness prin proxy au răspuns 200. Ambele trasee au confirmat `pdf-v24`. Ruta Cereri a răspuns 401 fără credențiale, înainte de accesul la date. Regula 14 a fost respectată, cu zero conturi, înregistrări, fișiere sau scrieri operaționale de probă în Client.
- HTML-ul, manifestul standalone, logo-ul și workerul Barrels Hub corespund buildului `519fb5e8-2ea6-4873-a5e7-8a7fcefdadb7`. Bundle-ul servit conține cele patru acțiuni Acasă și selectoarele PDF. Ordinea, destinațiile directe, eliminarea Creează și comportamentele cu scrieri au dovezi din laborator și din instanțele acceptate.
- Datele persistente de sesiune sunt acoperite de verificarea de integritate. Tranziția unei sesiuni autentificate și a unui PWA deja deschis, precum și deschiderea fișierelor prin URL semnat cu audit, rămân neobservate în această rundă sub regula 14.
- 171 de linii din logul noului API nu conțin erori sau avertismente. Cele 57 de erori proxy Web au fost identificate în timpul indisponibilității API. După readiness, eșantionul nu conține erori Web.
- Perechea de revenire compatibilă v24 folosește aceeași imagine API și `apps/api/dist/main-conversation-photo-rollback.js`, plus Web `7f4ac6a033588a50a19d2e275787cac3cca180c8`, deployment `bae8db68-40ce-4bbd-8e4e-3c3c785022ac`, verificat redeployabil. Comanda suspendă scrierile de atașamente în conversațiile Task și păstrează citirea autorizată. Activarea urmează autoritatea operațională aplicabilă și rulează cu LEGACY v24. Un restore găzduit al checkpointului rămâne o operațiune separată, cu autoritate și evaluare a pierderilor.

Downtime observat **6 min 40 s**, de la 19:50:28 la 19:57:08 EET, cu probe la aproximativ șapte secunde. Shell-ul Web a răspuns la toate cele 141 de probe. Pregătirea online a durat aproximativ 22 de minute. Verificarea și documentarea tehnică s-au încheiat după aproximativ 32 de minute de la 19:28. Intervalul estimat pentru downtime a fost 20–35 de minute, cu maximum 40 de minute aprobate.

## Acceptare fizică read-only Android și iPhone

1. Deschide PWA din sesiunea obișnuită. Observă brandingul, sesiunea și actualizarea automată când dispozitivul trece de la buildul anterior.
2. Verifică grila 2 × 2, cele patru destinații directe, revenirea Acasă și bara fără Creează.
3. Verifică vizual formularele și controalele foto/PDF, cu editorul gol. Rămâi la liste și filtre în Cereri, Taskuri, Inbox și Informări.
4. Folosește dovezile Development/Test și Commercial pentru trimitere, upload, loturi mixte și citiri care modifică informațiile operaționale.
