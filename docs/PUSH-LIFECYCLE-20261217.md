# Web Push pe cele trei instanțe · 17 decembrie 2026

**Instalare tehnică reușită pe toate instanțele.** Product Owner a confirmat acceptarea fizică Push fără observații. DEV 4/4 PASS, Commercial 4/4 PASS, Barrels 4/4 PASS. Total **12/12 PASS**. Acceptările anterioare de identitate PWA rămân valabile în perimetrul lor.

| Instanță | Commit API și Web | Deployment API | Deployment Web |
|---|---|---|---|
| DEV | [2de0785ae14d39f057118b500f4744f9ad06b45a](https://github.com/BogdanCruceru/barrels-hub/commit/2de0785ae14d39f057118b500f4744f9ad06b45a) | `c62569e1-f1f2-4ea0-a1e2-1c547579b88c` | `289f0fb0-332a-47df-a40a-77e945bd3e80` |
| Commercial | [a599223dacde776943d4de9ef7251df23d26d9eb](https://github.com/BogdanCruceru/barrels-hub/commit/a599223dacde776943d4de9ef7251df23d26d9eb) | `10bb52c6-0ad4-4a49-bea0-a55adf339863` | `a19942b9-d291-4c73-8855-a57c7b1c1350` |
| Barrels | [181b88449c7178b323086a39b3d98b9d5e2ef915](https://github.com/BogdanCruceru/barrels-hub/commit/181b88449c7178b323086a39b3d98b9d5e2ef915) | `ac222c8f-014a-40df-898d-0f7cda4088db` | `76deb5e9-71c3-43da-9756-76ad42119768` |

## Incident și intervenție

Pe Android în DEV, înregistrarea nouă a primit HTTP 409 la plafonul de zece. Interfața ascundea motivul. Limita provenea din `74eae376`, ca parte din înrolarea Web Push. Limitează numărul de livrări per cont și eveniment. Nu s-a identificat o cerință tehnică specifică valorii zece. Product Owner a aprobat **20 de abonamente active neexpirate per cont**. Numărul maxim de livrări pentru un cont se poate dubla. Limita rămâne posibil de atins.

Unicitatea este pe adresa Push. Reutilizarea aceleiași adrese valide nu consumă alt loc. Schimbările de browser, dispozitiv sau instalare pot crea adrese distincte. Nu se poate reconstrui cauza fiecăreia dintre cele zece înregistrări și nici identifica sigur una depășită doar după vechime ori lipsa unei livrări. Defectele reproduse în laborator nu dovedesc originea celor zece.

| Defect demonstrat | Corecție |
|---|---|
| Cereri concurente puteau ocupa același ultim loc disponibil | Blocare tranzacțională pe cont înainte de numărare, inclusiv la reactivare |
| O expirare explicită putea rămâne în status și la calculul capacității | Excludere imediată și reconciliere în tranzacția de admitere pentru același titular |
| Reînregistrarea putea reactiva o adresă invalidată la 404/410 | Se respectă marcajul existent `PROVIDER_GONE`. Erorile temporare păstrează abonamentul |

Web diferențiază conflictele de titular, invalidare și capacitate. Confirmarea cere explicit `active: true`. Reînnoirea sesiunii așteaptă înrolarea în curs. [Politica și fluxul](11-generic-web-push.md) păstrează verificarea proprietarului, actualizarea PWA și workerul existent. Fără evacuare după vechime, ștergere manuală, interfață nouă, identificator de dispozitiv, migrare sau infrastructură suplimentară.

## Proveniență și validare

[DEV](PUSH-LIFECYCLE-DEV-20261217.md) a rămas neschimbat la promovare. Din diferența `d405938c..2de0785a` s-au preluat numai 11 fișiere identice cu rezultatul calificat, inclusiv testele și constanta comună în `@barrels/contracts`. Pe Commercial, baza Web `10a07002` include codul API `15b7d824`. Pe Barrels, baza API `445e9276` păstrează Web `b7c98569`. Ramurile de livrare sunt `codex/push-commercial-20261217` și `codex/push-barrels-20261217`. Ele nu înlocuiesc trunchiul comun. Publicarea documentației în main nu promovează codul.

TypeScript și buildurile de producție API și Web au trecut pe ambele ținte. PostgreSQL 17.11 și PGlite izolate au acoperit persistența, 11–20, refuzul 21, reutilizarea la plafon, concurența, expirarea, separarea conturilor, invalidarea și retry. Suitele se suprapun.

- Commercial API 241/241. Web 216/217 și verificarea dedicată inițială 51/52. Testele originale pentru payload și instrucțiunea de instalare presupun Barrels Hub. În laboratorul separat cu așteptările Report & Track și pictograma C+, 52/52. Aserțiunile istorice rămân de corectat.
- Barrels API 239/239. Web 213/213 și selecția montată 49/49. Dovezile DEV includ proba de sesiuni și înrolare 62/62 și cele patru eșecuri istorice de autentificare, reproduse pe versiunea precedentă.

## Execuție și integritate

Ora Bucureștiului. Update Manager nu acoperea operația combinată. Railway a construit contractul și fiecare serviciu la SHA exact, fără declanșatoare automate. API întâi, deoarece formatul cererii și confirmarea rămân compatibile cu Web anterior. Un client vechi poate încă afișa un mesaj generic. Barrels a urmat după verificarea Commercial.

| Instanță | Interval API | Interval Web | Monitorizare | Abonamente distincte / active / inactive | Maxim pe cont |
|---|---|---|---|---|---|
| Commercial | 23:36:40–23:38:01 | 23:38:21–23:39:03 | 23:36:17–23:39:34, 35 × 4 HTTP 200 | 6 / 5 / 1 | 5 |
| Barrels | 23:40:16–23:41:47 | 23:42:05–23:42:51 | 23:39:56–23:43:26, 37 × 5 HTTP 200 | 38 / 17 / 21 | 2 |

Amprentele agregate ale abonamentelor au rămas identice înainte și după, zero active cu expirare depășită. Ledger 1–24 și RLS neschimbate. Ambele servicii din fiecare pereche sunt SUCCESS, cu replică activă. Verificări GET de sănătate, liveness, readiness, pagină principală și, pentru Barrels, readiness prin proxy. Zero întreruperi observate în eșantioane, fără 5xx sau erori runtime importante identificate în intervalele verificate. Incidentul 503 tranzitoriu din [lansarea DEV](PUSH-LIFECYCLE-DEV-20261217.md) rămâne separat.

Push și livrarea sunt active. Configurațiile verificate pentru VAPID, sesiuni, baze de date și AI au rămas identice. Limita 20 a fost verificată în cod, în buildurile Railway și în JavaScript-ul servit, identic cu buildul local după normalizarea ID-ului PWA. Nu s-a umplut artificial niciun cont găzduit. Regula 14 a fost respectată, fără autentificare de probă, livrare de test, generare AI plătită sau modificări operaționale de verificare.

- Commercial PWA `1023c458-9802-4d63-8e7c-4d7dca9dbb94`. Manifest R&Track, CSS și pictograme conforme. C+ cu Reper 02, Dark/Light și preferința locală rămân exclusive profilului `report-track`. AI v3.1, 5 USD/zi și 20 USD/lună UTC.
- Barrels PWA `5b8a5252-0470-4fd1-b02f-eddcd47b7f29`. Manifest Barrels Hub, nume scurt Barrels, CSS și pictograme conforme. Fără selector Web, rutarea locală `/api/v1` pe https://hub.foodstation.ro rămâne activă. AI v3.1, 5 USD/zi și 50 USD/lună UTC. Autorizarea nu s-a modificat.

## Revenire

Commercial Web `b170f8b2-5682-41c8-a189-744cd04d135a` (`10a0700247cdd8dd4a3bc68cbcbea07a20a47d67`), API `f0b1779e-9e71-485b-85c1-705f0ee81059` (`15b7d8248f90f263287b12a4d5f9136f2ada17d6`).

Barrels Web `ec0525e2-7930-4820-9732-b45929017def` (`b7c985693b5d104fe18ed4701637bf0cb5d6e559`), API `afeea7e5-e91c-4b98-9659-249a61845907` (`445e9276343d9b71a57b539c1259b5bd4742fd16`).

Ambele perechi permiteau rollback și redeploy înaintea operației. S-au reutilizat dovezile de recuperare din [13 decembrie](BACKUP-RESTORE.md) cu descărcare independentă și restaurare izolată. Acestea nu reprezintă o copie a stării din 17 decembrie. Nu a fost necesară o restaurare, migrare sau fereastră de mentenanță.

După reconciliere și autorizare, verificați din nou artefactele și reveniți pe aceeași instanță întâi la Web, apoi doar dacă e necesar la API. În PGlite sintetic, vechiul repository comun a reînregistrat 20/20 și a refuzat o adresă nouă, păstrând toate cele 20 de adrese distincte active. Plafonul anterior blochează admiteri noi la cel puțin zece. Revin riscurile vechi de concurență, expirare și reactivare. Revenirea codului nu inversează istoricul. Nu eliminați înregistrări pentru a reveni la zece și nu restaurați automat baza.

## Acceptare fizică finală

La publicarea [PR #26](https://github.com/BogdanCruceru/barrels-hub/pull/26), DEV avea acceptarea confirmată, iar Commercial și Barrels așteptau confirmarea fizică. Product Owner a confirmat ulterior toate cele patru rezultate pentru fiecare instanță, fără observații.

| Instanță | Activare fără erori | Activare păstrată după redeschidere | Notificare Push primită efectiv | Navigare corectă din notificare | Rezultat |
|---|---|---|---|---|---|
| Development/Test | PASS | PASS | PASS | PASS | 4/4 PASS |
| Commercial | PASS | PASS | PASS | PASS | 4/4 PASS |
| Barrels | PASS | PASS | PASS | PASS | 4/4 PASS |

**Total 12/12 PASS.** Confirmarea acoperă exclusiv aceste patru scenarii pe versiunile indicate mai sus. Închiderea documentară nu a implicat repetarea testelor, notificări noi, operații pe baze de date sau deploymenturi. Regula 14 rămâne aplicabilă în Barrels. Acceptarea nu autorizează autentificări de probă, reînrolări forțate sau activitate sintetică în Client Production.

Gestionarea automată păstrează limita de 20 de abonamente active neexpirate per cont, fără interfață manuală de administrare, migrare sau infrastructură nouă. Identitățile și izolarea instanțelor rămân intacte. Acceptarea nu schimbă rezultatele istorice ale testelor automate sau posibilitatea de a atinge plafonul. Nu este necesară o implementare suplimentară pentru închiderea incidentului.
