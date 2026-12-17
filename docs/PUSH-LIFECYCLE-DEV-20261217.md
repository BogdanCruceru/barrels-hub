# Push · gestionare automată · Report & Track — DEV

17 decembrie 2026, ora Bucureștiului. **Instalare tehnică reușită. Product Owner a confirmat Android 4/4 PASS, fără observații.** [Politică și ciclu de viață](11-generic-web-push.md#gestionare-automată)

## Perimetru și sursă

Proiect Railway `a7e9f609-19e0-43c6-bb00-0f2b0f3e6941`, mediu `d1e67287-4880-47c7-aae5-f98f48141298`. Rolul este Development/Test, inclusiv atunci când mediul Railway se numește production.

Candidatul [2de0785ae14d39f057118b500f4744f9ad06b45a](https://github.com/BogdanCruceru/barrels-hub/commit/2de0785ae14d39f057118b500f4744f9ad06b45a) de pe `codex/push-activation-20261217` păstrează `3bb35eea48ae8cbc934bb4b61514b3197b5a4708` și `f0fb1412ea498e3737f9a95cc4448e6feffbe031`. Publicare fără force sau merge. Toate cele șase servicii au fost verificate fără declanșatoare de deployment. Update Manager nu acoperă această operație dinamică API + Web. Railway a construit ambele servicii din același SHA, cu contractele reconstruite. Nu s-au modificat variabile, domenii, proceduri de autentificare, schemă sau chei.

| Serviciu | ID serviciu | Deployment nou | Interval Railway | Stare |
|---|---|---|---|---|
| API | `c1bb2912-88df-49d1-9d47-d8de2338050c` | `c62569e1-f1f2-4ea0-a1e2-1c547579b88c` | 23:11:41–23:13:07 | SUCCESS |
| Web | `424378c4-f2a9-48b1-a95c-620871339aa8` | `289f0fb0-332a-47df-a40a-77e945bd3e80` | 23:14:10–23:14:50 | SUCCESS |

API a fost instalat primul. Cererea, controlul titularului și confirmarea `active: true` sunt compatibile cu Web anterior. Refuzurile rămân sigure pentru clientul vechi, care poate afișa mesajul generic până la actualizarea PWA.

## Politică și verificări

Limita aprobată este de 20 de abonamente active neexpirate per cont. Un dispozitiv fizic poate avea mai multe abonamente. Este o constantă comună în `@barrels/contracts`, fără suprascriere prin configurare. Serverul serializează înregistrările, reutilizează adresele valide, exclude expirările explicite și împiedică reactivarea adreselor invalidate de furnizor. Un loc suplimentar nu declanșează automat activarea pe telefon. Nu există evacuare după vechime, administrare manuală, worker nou sau migrare.

- Înainte, după API și după Web, DEV a păstrat **75 de înregistrări distincte, 14 active, 61 inactive, zero active cu termen depășit**, maximum 10 pentru un cont. Comparația agregată a identității, titularului, datelor de abonare, stării, expirării și dezactivării este identică. Ledgerul rămâne 24. Nu au fost create, dezactivate sau șterse manual abonamente. Nu s-au trimis notificări reale de test.
- Generarea și livrarea sunt active. Comparația configurației sensibile verificate a rămas identică. API și Web sunt online, fiecare cu o replică funcțională, fără schimbări în așteptare. Nicio eroare importantă identificată în jurnalele runtime ale celor două deploymenturi în intervalul de verificare.
- Monitorizare 23:11:10–23:17:40, 64 runde cu câte cinci cereri. **319 HTTP 200 și un HTTP 503** la readiness prin Web anterior la 23:13:09. Revenire observată la 23:13:14. API direct, liveness, sănătatea bazei și pagina principală au răspuns normal în acea rundă. Durata exactă a întreruperii pe proxy nu este măsurabilă din eșantioane. Niciun alt HTTP 5xx observat în intervalul verificat.
- Build PWA `6e3a8622-865c-49d7-b9de-4c562ff398d2`. Verificate 16 fișiere servite. Manifest SHA-256 `6a7b35f25554e87dc319407c9903cc41487f819a94717033dc45214a1e6ebadd` neschimbat, nume și nume scurt Barrels DEV, id și scope `/`, worker `/sw.js`, runtime Barrels Hub. JavaScript livrat identic după normalizarea ID-ului PWA cu buildul local folosind valorile publice DEV pentru URL, sesiuni și profil. Constanta 20 este prezentă în artefact. Pe API limita este verificată prin sursa exactă, buildul contractelor și testele locale, fără umplerea bazei găzduite cu abonamente de test.
- Referințele și configurația serviciilor protejate au rămas neschimbate. Commercial Web `b170f8b2-5682-41c8-a189-744cd04d135a`, API `f0b1779e-9e71-485b-85c1-705f0ee81059`. Barrels Web `ec0525e2-7930-4820-9732-b45929017def`, API `afeea7e5-e91c-4b98-9659-249a61845907`. La finalul acestei etape ambele păstrau plafonul de 10. [Promovarea ulterioară](PUSH-LIFECYCLE-20261217.md) a introdus 20 pe ambele.

## Calificare locală și limite

Typecheck API/Web și builduri de producție reușite. API Push 239/239, inclusiv PostgreSQL 17.11 și PGlite cu intrările 11–20 acceptate, intrarea 21 refuzată, reînregistrare la limită, concurență, vechime, expirare, invalidare 404/410, retry și izolare între conturi. Probele locale nu includ o migrare DEV.

Web DEV 213/213 în configurația standard. Barrels 141/141. Commercial 145/145 cu verificarea explicită a titlului și pictogramei C+ în laborator. Testul istoric nemodificat de payload presupune Barrels Hub inclusiv pentru Commercial și a dat anterior 144/145. Manifestele și CSS-ul local au rămas identice cu referințele fiecărui profil.

Proba suplimentară cu setările publice DEV și sesiuni reînnoibile a avut 99/103. Aceleași patru cazuri din `auth.mounted.spec.tsx` eșuează la repetare pe Web anterior `d405938c` cu aceleași setări. Scenariile respective presupun comportamentul implicit legacy. Verificarea focalizată a reînnoirii, modurilor de autentificare, sesiunilor și înrolării a trecut 62/62. Suitele se suprapun. Nu sunt însumate. Problemele de fixture rămân de corectat separat.

## Revenire și acceptare

Înaintea oricărei reveniri autorizate verificați starea operației și disponibilitatea artefactelor. Reveniți întâi la Web `6b593c70-129e-43ea-9fd4-ce18b948ab98` din `d405938c1dd534a96cf27a1ed7f637c1988928ba`, apoi la nevoie la API `b4d993e0-f98c-422d-9f55-58ca8c5fa914` din `2e0a47da8849cd07a2f1415a9368b4d47400aebf`. Ambele artefacte permiteau rollback și redeploy înaintea operației. Păstrați `barrel-hub-dev` și setările existente. Plafonul anterior poate împiedica înregistrări peste zece. Revenirea codului nu inversează stările persistate. Nu restaurați automat baza de date.

Product Owner a confirmat pe instalarea Android existentă activarea fără eroare, păstrarea după redeschidere, primirea unei notificări reale și navigarea corectă. Rezultat 4/4 PASS, fără observații. Nu este necesară repetarea în DEV.
