# UX v25 și LEGACY v24 · încercare Development/Test din 8 decembrie 2026

Historical attempt before COMMIT. The Product Owner reported closing the Terminal that owned the temporary form. The closure is consistent with the custody process exit observed before sealing. The [successful release](DEVTEST-UX-V25-LEGACY-V24-RELEASE-20261208.md) established v24 after independent recovery verification.

**Verdict.** API și Web UX v25 servesc în Development/Test pe LEGACY v23, ledger 1–23. Încercarea de migrare s-a închis înainte de COMMIT. Checkpointul criptat și restaurarea independentă au rămas neconfirmate. Acceptarea fizică UX v25 pe v24 rămâne în așteptare.

Planul utilizat este [pregătirea LEGACY v24](DEVTEST-UX-V25-LEGACY-V24-PREPARATION.md) la `8b38d2fe073b259d5a8e4870def64e70c20f3c3a`, cu politica proporțională din `7449ed1a33cd601c2e6d41b6885266814f3bf94a`. Sunt valabile în continuare dovezile de pregătire, acceptarea fizică PERF-01 16/16 și acceptarea locală UX v25 9/9. Aceste rezultate au acoperirea consemnată în rapoartele lor.

## Versiuni și Railway

| Componentă | SHA sursă | Deployment | Stare la închidere |
| --- | --- | --- | --- |
| API PERF-01, baseline | `6af4dffbedcd82ec99fdcbda2494d8974a21e0aa` | `2b77d25b-2af7-4535-b73b-91dbd2e70d08` | Baseline verificat pe v23 |
| Web PERF-01, baseline | `6af4dffbedcd82ec99fdcbda2494d8974a21e0aa` | `233581a3-816d-4a9f-9cd3-1562067200fb` | Baseline verificat pe v23 |
| API UX v25, pregătire | `083b355464c9dfb6022f87cd3b9f9147c3b65ec4` | `02f013b6-d91e-40fb-850f-372231f5be1b` | Verificat în normal/verify pe v23 |
| API UX v25, mentenanță | `083b355464c9dfb6022f87cd3b9f9147c3b65ec4` | `8ad33683-18a0-44d8-8532-77af1c9515ce` | Replică retrasă |
| API UX v25, activ | `083b355464c9dfb6022f87cd3b9f9147c3b65ec4` | `d852a5da-fd04-4479-acac-6316fb476273` | SUCCESS, o replică normal/verify |
| Web UX v25, activ | `083b355464c9dfb6022f87cd3b9f9147c3b65ec4` | `edca7b0c-d146-4569-8fa0-88de7166b3dc` | SUCCESS, o replică |
| Web de revenire compatibil cu v24 | `180985c10d01db343d7c7970e45dfc854f000cc2` | `7834cee9-7e70-412b-9c3e-3139906e0e5d` | Imagine disponibilă pentru rollback și redeploy |

Digest API candidat `sha256:a7d396ddae206e39364d26671a020cf73604dc6b88c1479cb67348bb5d167a06`. Digest Web activ `sha256:b18b8d24371d2acffc5f468d005ccddfdd35440f16350c1ab48b0dd4ae16962e`. Digest Web de revenire `sha256:b1e76a8d1a700e5f37daffa880b50bc6c15c34ce7d5a88396c6106c08ac5ab72`. Ref-urile exacte ale candidatului și pregătirii au fost publicate. Ramura urmărită de Railway și celelalte instanțe au rămas neatinse.

## Protecția scrierilor și checkpoint

- Deploymentul inițial cu reutilizarea imaginii a preluat snapshotul normal anterior. Starea a fost reconciliată, apoi deploy-ul pe SHA explicit a aplicat mentenanța cu același digest API.
- Replica normală a raportat `COMPLETE`, `pending=0`, `unresolved=0` la 16:04:37.855 EET și a fost retrasă. Cele 610 secunde aplicabile au trecut până la 16:14:48.855. Scriitorii au rămas opriți pe întreaga perioadă de captură. Fiecare tranzacție de captură a deținut protecțiile pentru cele 61 de relații relevante.
- Prima captură s-a oprit incompletă la verificarea metadatelor. Trei PDF-uri istorice din Informări aveau `application/pdf` și `Cache-Control: private, no-store`, iar `Content-Disposition` lipsea. Cititorul de recovery a fost ajustat local să păstreze absența câmpului doar pentru această clasă de obiecte istorice. Obiectele, antetele și aplicația găzduită au rămas intacte.
- O singură captură completă a terminat la 16:19:41. A inclus dumpul PostgreSQL de 961.013 bytes, 68 de seturi de date și 35 de obiecte private însumând 7.891.142 bytes. SHA-256 dump `5912cf5c320a333fc7600a0b79003f6ef8386edc9c505f5f120d60254bd48640`, manifest `d56b2a0960a3afc1f58f1f078c0e5829eea8cdc9372986eb9029e155ee758624`.
- Procesul inițial al formularului local de custodie s-a închis înainte de sigilare. Formularul relansat nu a primit confirmarea până la 16:29:30. Captura a rămas în mediul izolat. Sigilarea, încărcarea în Drive, descărcarea independentă și restaurarea de verificare nu au avut loc. Copia temporară necriptată și mediul izolat al acestei încercări au fost eliminate la închidere.
- Tranzacția protejată a fost închisă fără COMMIT. Citirea nouă la 16:29:42 a confirmat LEGACY v23, ledger 1–23, zero intrări v24, aceleași amprente pentru 68 de seturi de date istorice și același inventar Storage. API-ul a fost redeschis pe v23. Nu s-a restaurat baza de date.

## Probe găzduite și timp

| Probă | Rezultat |
| --- | --- |
| Railway și readiness direct/proxy | API și Web SUCCESS. HTTP 200 direct și prin Web pe schema v23, fără protocolul PDF universal. |
| HOME-01 și HOME-02 | Într-o sesiune Chrome existentă au fost confirmate cele patru acțiuni, destinațiile afișate, deschiderea directă a formularului Problem Report, revenirea Acasă și bara principală fără Creează. |
| Autorizare | `GET /requests` fără sesiune a răspuns HTTP 401. Verificarea găzduită extinsă pe roluri și revocare rămâne deschisă. |
| PWA și sesiune | Shell, manifest, service worker și cele două asseturi de intrare au răspuns HTTP 200. Sesiunea existentă a deschis Acasă după redeschidere. Actualizarea workerului în aplicație și reînnoirea sesiunii rămân de verificat pe v24. |
| Loguri | În verificarea de după redeschidere, niciun mesaj ERROR/FATAL în eșantionul de 171 intrări API. Fluxul Railway Web nu a returnat intrări pentru acel interval. |
| ATTACH-01, ATTACH-02 și PERF-01 | Fără scrieri sintetice sau probe funcționale de atașare în această încercare. Confirmarea atașării directe, loturilor mixte, permisiunilor fișierelor și a performanței măsurate rămâne după v24. |

Execuția a început la 15:48:49 EET. Pregătirea online a durat aproximativ 15 min 37 s. Sondele au observat indisponibilitatea API prin Web între 16:04:26 și 16:30:10, aproximativ 25 min 45 s. Shell-ul Web a răspuns 200 în toate cele 281 de probe. Verificările tehnice finale s-au încheiat la 16:34:53 EET, după aproximativ 46 min. Estimarea inițială a fost de 15–25 min online, 18–30 min downtime și 43–75 min cu acceptare completă. Acceptarea găzduită a rămas deschisă.

## Reluare și recovery

Starea curentă folosește compatibilitatea v23 documentată. Perechea de revenire disponibilă pentru un viitor COMMIT v24 folosește imaginea API candidat cu intrarea `apps/api/dist/main-conversation-photo-rollback.js` în `verify` și imaginea Web `180985c10d01db343d7c7970e45dfc854f000cc2`. A fost verificată în laborator. După COMMIT se păstrează schema v24 și datele. API-ul PERF-01 rămâne ineligibil pe v24. Orice recuperare live depinde de starea reconciliată și de autoritatea aplicabilă.

O nouă fereastră are nevoie de autorizarea unui singur checkpoint din starea curentă, după ce custodia locală poate rămâne disponibilă până la verificarea restaurării. Reutilizează imaginile, dovezile compatibile și ajustarea confirmată pentru metadatele istorice. Reconfirmă ținta, drenarea, expirarea PUT-urilor reale și protecția continuă înainte de captura nouă. Menține tranzacția până la arhiva criptată, descărcarea independentă și restaurarea verificată.

## Checklist fizic după instalarea pe v24

- Android și iPhone. Din PWA și dintr-o sesiune existentă, deschide cele patru acțiuni Acasă, verifică Înapoi și actualizarea cu o ciornă activă.
- Într-o cerere și la rezolvarea unui Task atașează o fotografie și un PDF. Verifică progresul, eliminarea din formular și confirmarea finală.
- Într-o conversație Task publică direct un lot mixt și confirmă păstrarea textului din editor. Verifică deschiderea și partajarea PDF-ului, retry după un upload întrerupt și accesul ca rol QA autorizat.
- Verifică separat Inbox, Push și contoarele, apoi notează rezultatul pentru fiecare dispozitiv.
