# UX v25.1 — Hotfix Informări în toate cele trei instanțe

8 decembrie 2026, Europe/Bucharest. Clasificare **WEB_ONLY**. Commercial și Client Production au instalat succesiv pachetul complet. Product Owner a confirmat acceptarea fizică finală în toate cele trei instanțe.

## Pachetul comun

- **BUG-01 · 404.** ATTACH-02 crea ciorna numai în prezența fișierelor. Un mesaj FIRST fără fișiere ajungea la API înainte să existe ciorna. Composerul creează ciorna pentru orice publicare FIRST și o reutilizează dacă există din etapa pregătirii fișierelor.
- **BUG-02 · 409.** Reutilizarea componentei rutei de creare păstra UUID-ul după prima publicare. La următoarea Informare, API-ul respingea sub același UUID ciorna deja publicată. Ruta creează un formular distinct la reintrare.
- **SINGLE-CLICK SEND.** Butonul este „Trimite” pentru un destinatar și „Trimite către N destinatari” pentru mai mulți sau pentru toți utilizatorii activi. O apăsare confirmă lista de destinatari validată. API-ul verifică în continuare fingerprintul. După schimbarea listei, editorul deschide prima pagină actualizată și solicită o nouă apăsare, cu ciorna și mesajul păstrate. Adăugarea participanților rămâne o operațiune separată, cu confirmarea accesului la istoric.

Acoperirea testelor a fost insuficientă pentru fluxul de bază fără atașamente și pentru operațiuni consecutive în aceeași sesiune. Erorile rezultau din ordinea draft → publicare și din refolosirea UUID-ului în Web. [Dovezi ale incidentului și cauze](DEVTEST-UX-V25-1-INFORMARI-HOTFIX-20261208.md#incident-și-corecții)

Am aplicat cele trei commituri Development/Test `77fbd517ec385e60bd5cf0b1fd6074c2bb73c5a9`, `285d25db39fb6aee2a767e044b6e41bdd23216ea` și `a5bff1d7942f45b6a467ce2a2fb5d2b03a298c7d` pe baseline-ul fiecărei instanțe. Diff-ul complet coincide după excluderea identificatorilor binari ai bloburilor de bază. Modificările funcționale sunt limitate la `App.tsx`, `CommunicationComposer.tsx` și `RecipientSelector.tsx`, cu trei fișiere de test aferente. Particularitățile de branding, CSS, rutare și mesajele de autentificare locale sunt păstrate.

Pachetul păstrează API-ul, schema, permisiunile, atașarea directă, protecția PWA, idempotency și reconcilierea operațiunilor incerte. [Incident, dovezi și acceptare Development/Test](DEVTEST-UX-V25-1-INFORMARI-HOTFIX-20261208.md)

## Versiuni și verificări

| Instanță | Web activ, SUCCESS | API neschimbat, SUCCESS |
| --- | --- | --- |
| Development/Test | `a5bff1d7942f45b6a467ce2a2fb5d2b03a298c7d` · `d1318abc-2e36-48fc-b718-e4e1b7ca1fb5` | `083b355464c9dfb6022f87cd3b9f9147c3b65ec4` · `15e06003-db32-42f7-808b-1b69ea5315b7` |
| Commercial | `58a71d5ae941f9e99dde34bf97aadbe145b47d09` · `371b27e7-ca37-4f44-be3b-14b6ae62135e` | `5aa5c87acbb42dfd24f5c31c686e3beb5d3ab9d2` · `410aeb22-8954-4d49-9a5a-97ebed606f3d` |
| Client Production | `a0e12758275815e94f435f07719c9c760d3e26ff` · `d1b16085-3c0c-4be0-ad1a-14026bfc2c5f` | `ff9762e5bde3d376f12ddaf4666e99f67e190a56` · `fc6d6749-c755-4d50-bff8-1aa7cf88bc97` |

Toate rulează **LEGACY v24, ledger 1–24**. Commercial și Client au confirmat înainte și după release câte o singură intrare v24 prin citiri read-only. Comparația Railway a păstrat configurațiile tuturor celor șase servicii, cele trei deploymenturi API și Web Development/Test. Triggere Git active zero. Watch path Commercial Web `/apps/web/**`. Watch paths Client Web nesetate. GitHub a primit numai ramurile tehnice `codex/ux-v25-1-informari-commercial` și `codex/ux-v25-1-informari-client`.

| Proba | Commercial | Client Production |
| --- | --- | --- |
| Portare | 77 teste focalizate în 4 suite, typecheck și build PWA cu setările țintei | 58 teste focalizate în 2 suite, typecheck și build PWA cu setările țintei |
| Readiness direct și prin proxy | 200, `pdf-v24`, `communications-v23` | 200, `pdf-v24`, `communications-v23` |
| PWA, brand, rutare | Report & Track, logo transparent, API direct configurat și proxy sănătos. Build `0bbbd2ee-6dfc-4f3d-8f18-96b339ead50f`. | Barrels Hub, `/api/v1` same-origin. Build `1e28fc92-839f-4eba-aa9a-25e121fdf201`. |
| Formular și etichete | Sesiunea existentă a deschis formularul. Zero destinatari eligibili, butonul `Trimite către 0 destinatari` este inactiv. Celelalte etichete au trecut pe Chromium la 390 px, cu destinatari sintetici și bundle-ul public exact. | Formularul și cele trei etichete au trecut pe Chromium la 390 px, cu bundle-ul public exact și toate cererile de browser întrerupte sau simulate local. Executorul a omis bootstrapul autentificat, care poate reînnoi credențialele și scrie starea sesiunii. Product Owner a verificat sesiunea existentă și interfața la acceptarea fizică read-only. |
| Publicare, fișiere și notificări | NOT TESTED găzduit. Niciun destinatar eligibil și nicio organizație QA suplimentară. | NOT TESTED live, conform regulii 14. Verificarea executorului a avut zero cereri operaționale de probă și zero scrieri operaționale. |
| Loguri | 16 linii runtime Web, 52 intrări HTTP eșantionate și zero 5xx. | 16 linii runtime Web, 22 intrări HTTP eșantionate și zero 5xx. |

Development/Test a furnizat **100 teste Web și 9 probe integrate** pentru 404/409 și **42 teste Web și 7 probe integrate** pentru SINGLE-CLICK SEND. Aceste suite se suprapun. Publicarea găzduită, persistența și uploadul real au fost demonstrate în Development/Test pentru revizia 404/409. Revizia single-click a verificat persistența în laborator și formularul găzduit. Product Owner a confirmat acceptarea fizică 8/8 pe revizia finală.

Resursele PWA și răspunsurile de readiness au fost verificate pe buildurile indicate. Acceptarea fizică nu stabilește predarea automată a unei sesiuni PWA deja deschise.

## Revenire și durată

| Țintă | Imagine Web nouă | Web precedent disponibil |
| --- | --- | --- |
| Commercial | `sha256:f1525f65aeb1afc672551d984d14204c040a9fc26065216437e741ac436c0dce` | `34b9781b-2ccc-4dce-9b67-ac2971500f6b` · `sha256:b7d992f3ccf8982b019521de679b52fca7e26c4b3d8a52ff18706fb2fe8a21af` |
| Client Production | `sha256:c2ddd95e4e111fb30f2caaecdb392512c8e93c8bad6eb88cea98a509080e0384` | `492b5d8d-81b0-4bf6-a264-c042997ab718` · `sha256:ee05133e23c62002060ed1cf696ec3f59a49cafdbd27904095e2f48b4f9debb5` |

Railway confirmă disponibilitatea ambelor imagini precedente pentru rollback și redeploy. Revenirea autorizată ar înlocui exclusiv Web, cu păstrarea API-ului și a schemei LEGACY v24. Imaginile precedente sunt cele de UX v25 și pot reintroduce 404, 409 și confirmarea în doi pași.

Commercial a trecut de la creare la SUCCESS în **40,225 s**. Client Production a trecut la SUCCESS în **52,808 s**, după gate-ul Commercial PASS. Downtime observat **0 s** în fiecare, cu 31 de eșantioane Commercial și 29 Client, toate 200 pe HTML, readiness direct și prin proxy. Rezultatul descrie eșantioanele din intervalele monitorizate. Estimarea inițială a fost 25–40 min, bugetul 45 min. Documentarea a fost salvată la 23:37:02 EET, după 16 min 51 s de execuție.

În Development/Test, corecțiile 404/409 au durat 26 min 56 s, iar revizia single-click 17 min 32 s. Downtime observat 0 s în cele 90 de eșantioane ale primelor două instalări și în cele 30 ale reviziei finale. Imaginea de revenire `d1cf7160-9da2-45d9-b239-66234f9d51ae` păstrează 404/409 corectate și reintroduce confirmarea în doi pași pentru toți utilizatorii activi. [Detaliile Development/Test](DEVTEST-UX-V25-1-INFORMARI-HOTFIX-20261208.md) · [Imaginile și procedura de rollback](RELEASE-ROLLBACK.md#ux-v251-informări-web-rollback)

## Acceptare fizică finală

| Instanță | Acceptare fizică |
| --- | --- |
| Development/Test | 8/8 PASS, 4/4 Android și 4/4 iPhone |
| Commercial | 4/4 PASS, cu limitele documentate |
| Client Production | 4/4 PASS, read-only conform regulii 14 |
| **UX v25.1** | **16/16 PASS, 8/8 Android și 8/8 iPhone** |

Product Owner a confirmat rezultatul fără observații. Publicarea live în Commercial și Client Production rămâne **NOT TESTED**. Rezultatul UX v25 de 56/56 se păstrează separat.

## Checklistul fizic folosit pentru promovare

Pe Android și iPhone:

- **Commercial.** Deschide PWA din sesiunea curentă și verifică brandingul Report & Track. Deschide Informare nouă și verifică eticheta și starea butonului afișate pentru selecția eligibilă. Fără destinatari eligibili, verifică butonul inactiv și păstrează publicarea ca NOT TESTED.
- **Client Production, regula 14.** Verifică brandingul Barrels Hub și formularul din sesiunea obișnuită. Privește etichetele și numărul validat pentru una sau mai multe persoane. Încheie verificarea înainte de trimitere și fără atașamente. Înregistrează afișarea și starea PWA observată.

## Reguli permanente de prevenire

- **REG-01** acoperă fluxul de bază cu și fără funcționalitatea opțională.
- **REG-02** acoperă minimum două operațiuni consecutive în aceeași sesiune, cu identificatori, ciorne și rezultate persistente separate.
- **REG-03** verifică integritatea și publicarea unică printr-o probă integrată pentru fluxurile esențiale modificate.

Reutilizează dovezile valide și dimensionează testele în funcție de impact. Probele cu scrieri se execută în Development/Test sau în laborator izolat. Regula 14 se aplică în Client Production. [Regulile canonice](../AGENTS.md#focused-regression-testing--8-december-2026)
