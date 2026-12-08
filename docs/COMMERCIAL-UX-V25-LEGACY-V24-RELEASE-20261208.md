# UX v25 Commercial — LEGACY v24

The Commercial 12/12 is included in the final 56/56. The Product Owner accepted the recorded fixture limits. [Three-instance acceptance](UX-V25-CLOSEOUT-20261208.md)

8 decembrie 2026, Europe/Bucharest. Clasificare API + WEB + MIGRATION. Release tehnic verificat, acceptarea fizică Commercial este PASS.

## Sursă și deploymenturi

| Serviciu | Baseline Commercial v23 | Deployment activ v24 | SHA activ |
| --- | --- | --- | --- |
| API | `785d3c958e4508307bda2c51384b5c5c7fee1361` / `a15679d2-c4a3-4fca-baf6-cd055125ca48` | `410aeb22-8954-4d49-9a5a-97ebed606f3d` SUCCESS | `5aa5c87acbb42dfd24f5c31c686e3beb5d3ab9d2` |
| Web | `d34b25bf6e8a49a85b6e3dda02e07db03b41fa72` / `a4b718ef-38d3-45a1-81ff-4da9e76c3a29` | `34b9781b-2ccc-4dce-9b67-ac2971500f6b` SUCCESS | `5aa5c87acbb42dfd24f5c31c686e3beb5d3ab9d2` |

Pachetul Development/Test acceptat `083b355464c9dfb6022f87cd3b9f9147c3b65ec4` a furnizat cele șase commituri UX v25. Portarea pe baseline-ul Commercial a păstrat verificarea TLS `verify-full`, pornirea read-only legată de instanță și logo-ul transparent Report & Track. Commitul de integrare a adăugat modul strict `verify-legacy-v24`. Migrarea v24 a fost aplicată explicit prin operator și a păstrat contractele de mutație ale aplicației.

Condițiile proporționale au urmat politica `7449ed1`. Acceptarea fizică Development/Test comunicată de Product Owner a fost înregistrată local în `de92107a3e573f4080f400159e9c3e23738badb2`, cu Home & Attachments 16/16, PERF-01 16/16 și total 32/32. Rezultatul local Home & Attachments a fost 9/9. Aceste dovezi au fost reutilizate împreună cu cele 684 teste PERF-01, 625 teste Home & Attachments și 29 teste focalizate de migrare. Commercial a adăugat 74 teste focalizate Web și 14 API, inclusiv testul PostgreSQL 17.6 care verifică refuzul versiunii greșite și pornirea v24 cu documente active. Buildurile API, Web și PWA au trecut. Diferența în zona PERF-01 față de pachetul acceptat se limitează la un fișier de test PostgreSQL.

## Migrare și custodie

- Drenare nativă `COMPLETE` cu `pending=0`, `unresolved=0`, replica retrasă. Răspunsul solicitării Railway a rămas neconfirmat la timeout și a fost reconciliat din logurile și starea replicii, fără retransmiterea mutației.
- Verificarea de după drenare a găsit zero PUT-uri încă valabile. Tranzacția a păstrat blocarea continuă a 61 de relații relevante. COMMIT a fost trimis la 19:17:11 EET și verificat la 19:17:17 EET. LEGACY v24 are ledgerul continuu 1–24, cu o singură intrare v24.
- Checkpoint unic PostgreSQL + Storage `Commercial-LEGACY-v23-pre-v24-20261208T170000Z.7z`, 104.704 octeți. Snapshot la 19:12:16 EET. Criptarea și deschiderea au folosit slotul Commercial `legacy-archive-v1` prin DPAPI CurrentUser (`192e985a5ffa38dff9b02f2983927a718b6803ca`), fără introducerea parolei.
- SHA-256 `1c877fb351bbf79b32d0fece9f9630c173ed031bb9439ed3298179ede6f91a9d` identic local și pe copia descărcată independent din dosarul privat Google Drive. Restaurare izolată PASS pentru 68/68 seturi de date și 4/4 obiecte private, cu hash individual verificat. Datele istorice și inventarul Storage au fost verificate din nou după COMMIT. Laboratorul temporar cu date necriptate a fost eliminat după verificare.

## Verificări găzduite și disponibilitate

- Imaginile API și Web au răspuns în configurația Commercial. Readiness confirmă `pdf-v24`, `photos-v22` și `communications-v23`. Accesul anonim la Cereri a primit 401. Verificarea celor 172 de linii din logul de pornire a găsit confirmarea LEGACY v24 și zero ERROR/FATAL.
- Sesiunea existentă a trecut de repornire. În Chrome au fost observate brandingul Report & Track, logo-ul transparent, cele patru acțiuni Acasă în ordinea aprobată, navigarea fără Creează, cele trei formulare deschise direct cu controale foto și PDF, Informări și revenirea Acasă. Cereri și Taskuri au afișat listele de elemente vizibile pentru contul existent. Buildul PWA `757db755-b360-46af-a5af-dd07f37cfe64` a fost verificat în metadatele paginii și în service worker. Manifestul a confirmat modul standalone. Mesajul de actualizare a apărut în sesiunea păstrată.
- NOT TESTED în Commercial în această rundă — încărcarea efectivă a unui PDF, publicarea directă în Task, loturile mixte și deschiderea fotografiilor istorice din interfață. Sesiunea existentă nu avea locații sau Taskuri eligibile. Integritatea celor patru obiecte a fost verificată prin restaurare. Dockerfile-ul imaginii active declară `qpdf` și corespunde celui acceptat în Development/Test. Citirea versiunii binarului prin SSH nu a fost disponibilă. Lanțurile de autorizare și upload din Development/Test rămân dovezile funcționale de referință.
- Monitorul a observat 6 min 45 s indisponibilitate API prin proxy-ul Web, între 19:11:04 și 19:17:49 EET, la o cadență de aproximativ 7 secunde. Pagina Web a răspuns la toate cele 124 de probe în intervalul monitorizat. Operațiunea a început în jurul orei 18:47 și s-a încheiat după aproximativ 35 de minute, față de estimarea inițială de 48–80 de minute. Inventarul redus și lipsa PUT-urilor active au redus fereastra tehnică.

## Revenire compatibilă v24

Perechea pregătită și verificată după COMMIT folosește imaginea API `sha256:144f20292e4a3d15a6baa5d575bf0b1b9d8447af25b9a8f239211fc6f10191fe`, cu `verify-legacy-v24` și entrypointul `dist/main-conversation-photo-rollback.js`, împreună cu Web `6100457409cc19e0e618f9e8402fc295734a7320`, deployment arhivat `2631b9ae-ab58-4886-80c2-953c8b8bc5f4`. Comanda de revenire suspendă scrierile de atașamente în conversațiile Task. Activarea necesită autoritatea operațională aplicabilă și folosește LEGACY v24. Checkpointul pre-v24 este un artefact de recovery, iar restaurarea sa pe o țintă găzduită necesită o decizie separată. Deploymenturile, scrierile și verificările operative au fost limitate la Commercial.

## Acceptare fizică Android și iPhone

Product Owner a confirmat Android 6/6 și iPhone 6/6, total Commercial 12/12. Limitele pentru probele fără date eligibile au fost acceptate. Observații raportate: niciuna. Totalul Development/Test și Commercial este 44/44.


1. Deschide PWA și verifică sesiunea existentă și afișarea actualizării.
2. Verifică brandingul, grila Acasă 2 × 2, cele patru destinații directe și bara fără Creează.
3. Cu date eligibile, alege o fotografie și un PDF într-un formular. Verifică progresul, eliminarea și trimiterea numai după confirmare.
4. Cu un Task eligibil, confirmă atașarea directă a unui lot mixt, păstrarea textului nesalvat și deschiderea PDF-ului și a unei fotografii existente.
