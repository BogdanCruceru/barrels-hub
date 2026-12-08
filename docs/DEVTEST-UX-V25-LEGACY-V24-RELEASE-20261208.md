# UX v25 pe LEGACY v24 · Development/Test · 8 decembrie 2026

Current milestone at close-out: adopted for Development/Test and accepted physically 32/32 including PERF-01. [Three-instance acceptance and current baseline](UX-V25-CLOSEOUT-20261208.md)

**Verdict.** UX v25 rulează în Development/Test pe LEGACY v24 și are acceptarea fizică PASS pe Android și iPhone. Un singur COMMIT a fost trimis după verificarea restaurării independente. Readback-ul a confirmat ledgerul 1–24, integritatea datelor și inventarul Storage. Development/Test a fost singura țintă operațională.

## Versiuni și Railway

| Componentă | SHA sursă | Deployment | Stare |
| --- | --- | --- | --- |
| API înainte de migrare | `083b355464c9dfb6022f87cd3b9f9147c3b65ec4` | `d852a5da-fd04-4479-acac-6316fb476273` | Baseline normal/verify pe v23 |
| API de mentenanță | `083b355464c9dfb6022f87cd3b9f9147c3b65ec4` | `0ab4197e-5f0e-4bbc-837c-6b890f00dbd5` | Retras după redeschidere |
| API activ | `083b355464c9dfb6022f87cd3b9f9147c3b65ec4` | `15e06003-db32-42f7-808b-1b69ea5315b7` | SUCCESS, o replică normal/verify |
| Web activ | `083b355464c9dfb6022f87cd3b9f9147c3b65ec4` | `edca7b0c-d146-4569-8fa0-88de7166b3dc` | SUCCESS, o replică, același deployment |
| Web de revenire v24 | `180985c10d01db343d7c7970e45dfc854f000cc2` | `7834cee9-7e70-412b-9c3e-3139906e0e5d` | Disponibil pentru rollback și redeploy |

Digest API `sha256:a7d396ddae206e39364d26671a020cf73604dc6b88c1479cb67348bb5d167a06`. Digest Web `sha256:b18b8d24371d2acffc5f468d005ccddfdd35440f16350c1ab48b0dd4ae16962e`. API-ul a reutilizat imaginea verificată, iar Web-ul a servit aceeași imagine pe întreaga durată. Planul și tentativa anterioară rămân documente istorice. [Pregătirea v24](DEVTEST-UX-V25-LEGACY-V24-PREPARATION.md) · [Încercarea anterioară](DEVTEST-UX-V25-RELEASE-ATTEMPT-20261208.md)

## Custodie, protecția writerilor și recuperare

- Mecanismul DPAPI `CurrentUser` este cel din `192e985a5ffa38dff9b02f2983927a718b6803ca`. Parolele istorice au fost introduse local în sloturi separate pentru Development/Test, Commercial și Client Production și fiecare slot a trecut citirea într-un proces distinct. Product Owner a aprobat folosirea parolei confirmate, identică cu cea istorică, pentru acest checkpoint Development/Test. Slotul de release `checkpoint-v24-03` a sigilat și verificat o arhivă sintetică după închiderea formularului. Custodia independentă a fost confirmată de Product Owner. Parolele arhivelor istorice și permisiunile destinațiilor au fost păstrate.
- Railway a aplicat protecția 60/0, `restart NEVER`, o replică și healthcheck-ul nativ de liveness. Replica normală a raportat `COMPLETE`, `pending=0`, `unresolved=0` la 18:08:52.345 EET și a fost retrasă. Fereastra de 610 s pentru PUT-urile reale s-a închis la 18:19:03.344. Garda a ținut 61 de relații în aceeași tranzacție, de la cutoff la COMMIT.
- Cutoff PostgreSQL și Storage la **18:19:04.773 EET**. O singură captură completă a inclus 68 de seturi de date, un dump de 961.599 bytes și 35 de obiecte private însumând 7.891.142 bytes. Cititorul de recovery a păstrat metadatele opționale istorice ale PDF-urilor Informări, inclusiv absența câmpului `Content-Disposition` unde acesta lipsea.
- Arhiva `Development-Test-LEGACY-v23-pre-v24-20261208T155656Z.7z` are **7.898.273 bytes**, antete criptate și SHA-256 `5ad3f50ebefd1d2e3e355ea3538814a32e42558cfa55148c047d38eebb4cd89c`. Copia descărcată independent din folderul privat Drive a coincis integral și a fost deschisă prin DPAPI. Cele două copii locale criptate și copia Drive au fost păstrate.
- Primul pas Storage a întâlnit bucketul local neinițializat. Am inițializat bucketul privat din laborator, am recitit paritatea bazei deja restaurate și am continuat aceeași restaurare. Au trecut **68/68 seturi de date și 35/35 SHA-256 ale obiectelor private**, precum și verificarea ACL-urilor, a celor 31 de roluri, 25 de apartenențe și 4 secvențe. Confirmarea independentă a fost înregistrată la **18:24:41.906 EET**.
- Intenția unicului COMMIT a fost înregistrată la **18:24:52.550**, iar readback-ul din conexiune nouă la **18:25:02.578 EET**. Originea LEGACY, ledgerul consecutiv 1–24, o singură intrare v24, 68 de seturi istorice și inventarul Storage au trecut. Copiile temporare private și containerele de laborator au fost eliminate după verificare.

## Verificări funcționale și durată

| Verificare | Rezultat |
| --- | --- |
| Readiness, sesiune și PWA | Liveness și readiness 200 pe ruta Web autorizată, `pdf-v24` activ, API și Web SUCCESS. Shell, manifest, service worker și două asseturi HTTP 200. Sesiunea existentă a rămas utilizabilă. Accesul public direct la API a răspuns 403 și înaintea migrării. Verificarea a folosit healthcheck-ul nativ Railway și proxy-ul Web autorizat. |
| HOME-01 și HOME-02 | Cele patru acțiuni Acasă prezente, intrare directă în formularul de problemă și bara comună fără Creează. |
| ATTACH-01 | Cererea sintetică `BH-2026-0077` a păstrat fotografia și PDF-ul pregătite până la confirmarea explicită. Ambele au devenit disponibile. PDF-ul descărcat are aceiași octeți ca fișierul sintetic sursă. |
| ATTACH-02 | În taskul sintetic `BT-2026-0066`, selectarea PDF-ului și selectarea fotografiei au creat câte o publicare automată. Editorul a păstrat ciorna text, fără publicare. Înapoi a revenit la același task. |
| Permisiuni și loguri | Fluxul a rulat ca Manager în sesiunea existentă, cu un cont Staff QA eligibil ca responsabil. `GET /requests` fără sesiune a răspuns 401. Niciun ERROR/FATAL în eșantionul post-redeschidere de 171 intrări. |

Pregătirea online a început la 17:51 EET și a durat aproximativ 17 min 33 s. API-ul a fost observat indisponibil prin Web între **18:08:44.153 și 18:25:27.163 EET**, aproximativ **16 min 43 s**. Shell-ul Web a răspuns HTTP 200 în toate cele 218 probe. Estimarea a fost 43–75 min cu 18–30 min de downtime. Execuția, verificările găzduite și documentarea locală au durat aproximativ 45 min. Pregătirea deja probată și reutilizarea Web-ului au redus timpul. Product Owner a confirmat acceptarea fizică Home & Attachments pe Android 8/8 și iPhone 8/8, fără observații. PERF-01 a avut 16/16, iar totalul fizic cumulat este 32/32. Acceptarea locală rămâne 9/9. Acest rezultat este distinct de probele de sesiune Staff și de activare a workerului observate de executor în release-ul găzduit. Probele Cereri și Taskuri au fost funcționale. Timpii PERF-01 comparativi rămân cei din diagnosticul acceptat.

## Revenire compatibilă

Păstrează schema v24 și datele după COMMIT. Perechea verificată folosește imaginea API candidat cu intrarea `apps/api/dist/main-conversation-photo-rollback.js` în `verify` și Web `180985c10d01db343d7c7970e45dfc854f000cc2`. API PERF-01 nu este compatibil cu v24. Activează o revenire numai după reconcilierea stării efective, conform autorității aplicabile. Arhiva verificată oferă recuperare la cutoff; o eventuală restaurare peste datele curente necesită decizie separată. [Planul de revenire v24](DEVTEST-UX-V25-LEGACY-V24-PREPARATION.md#compatibilitate-și-recuperare-v24)

## Checklist fizic Android și iPhone · acceptat 16/16

1. Deschide PWA din sesiunea existentă. Verifică cele patru acțiuni Acasă, destinațiile directe și Înapoi.
2. Pregătește o fotografie și un PDF într-un formular. Verifică progresul, eliminarea și confirmarea explicită a acțiunii finale.
3. Pe taskul QA, selectează un atașament în conversație cu un text în editor. Verifică publicarea unică, ciorna păstrată și deschiderea, descărcarea și partajarea PDF-ului.
4. Verifică Inbox și contoarele după revenirea în prim-plan, accesul Staff permis și amânarea actualizării PWA când există o ciornă ori un upload activ.
