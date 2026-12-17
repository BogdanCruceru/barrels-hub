# Numele proiectelor Railway · 17 decembrie 2026

Product Owner a autorizat exclusiv schimbarea etichetelor administrative ale celor trei proiecte existente. Identitatea tehnică rămâne dată de ID-urile de proiect, mediu și serviciu. Folosiți aceste ID-uri pentru automatizări, verificări și recuperare.

| Instanță logică | Etichetă Railway | Alias anterior | ID proiect |
|---|---|---|---|
| Development/Test | **Report & Track — DEV** | `talented-wisdom` | `a7e9f609-19e0-43c6-bb00-0f2b0f3e6941` |
| Commercial | **Report & Track — Commercial** | `report-track-commercial` | `e46cb947-e96d-4fbe-8812-cefb98b64425` |
| Client Production | **Report & Track — Barrels** | `barrels-hub-owners` | `a8c01a79-56d9-4e44-a50b-b9f5d406b381` |

## Convenție permanentă

- **Report & Track — DEV** desemnează dezvoltarea și testarea. Mediul furnizorului se numește în continuare `production`.
- **Report & Track — Commercial** rămâne rezervat pentru o posibilă alocare viitoare. Păstrați această denumire până la alocarea explicită. Pregătirea tehnică și autorizarea separată sunt necesare pentru alocare. Denumirea nu certifică disponibilitatea pentru un client.
- **Report & Track — [Customer Name]** se aplică unei instanțe alocate. Barrels este clientul existent. Protecțiile Rule 14 rămân valabile.

Aceste etichete nu schimbă produsul, domeniile, numele serviciilor sau căile de arhivare. Istoricul păstrează aliasurile valabile la momentul operațiilor. `COMMERCIAL EXCLUSIVE REDESIGN` rămâne obligatoriu. Numai Commercial utilizează C+ și Reper. Development/Test păstrează excepția Barrels DEV strict pentru identitatea de instalare. Client Production păstrează Barrels Hub original.

## Inventar și rezultat

| Proiect | Mediu production | Serviciu | ID serviciu |
|---|---|---|---|
| DEV | `d1e67287-4880-47c7-aae5-f98f48141298` | `@barrels/web` | `424378c4-f2a9-48b1-a95c-620871339aa8` |
| DEV | `d1e67287-4880-47c7-aae5-f98f48141298` | `@barrels/api` | `c1bb2912-88df-49d1-9d47-d8de2338050c` |
| Commercial | `05f0f479-ad4a-4594-a747-465f008784bb` | `report-track-web` | `a1c2b06e-bf2a-4ed2-bf83-d741bcd991c1` |
| Commercial | `05f0f479-ad4a-4594-a747-465f008784bb` | `report-track-api` | `bd5c00ad-aaef-4c6f-b81b-9842d07dcd1d` |
| Barrels | `864f7470-3b98-467a-9f60-e0042c87df99` | `barrels-hub-owners-web` | `e0d6b60a-98f9-443a-a48d-e12c2acf970e` |
| Barrels | `864f7470-3b98-467a-9f60-e0042c87df99` | `barrels-hub-owners-api` | `c0e77764-8416-4994-8c87-d42384cc60f8` |

Ordinea execuției în București a fost DEV la 19:35:32, Commercial la 19:35:45 și Barrels la 19:35:59. Fiecare operație `projectUpdate` a transmis numai `name` pe ID-ul confirmat, cu verificare înainte de următorul proiect. [Referințele complete ale lansărilor acceptate](RELEASE-CLOSEOUT-20261217.md) au fost identice înainte și după.

| Serviciu | SHA Git înainte și după | Deployment Railway înainte și după |
|---|---|---|
| Commercial Web | `10a0700247cdd8dd4a3bc68cbcbea07a20a47d67` | `b170f8b2-5682-41c8-a189-744cd04d135a` |
| Commercial API | `15b7d8248f90f263287b12a4d5f9136f2ada17d6` | `f0b1779e-9e71-485b-85c1-705f0ee81059` |
| Development/Test Web | `d405938c1dd534a96cf27a1ed7f637c1988928ba` | `6b593c70-129e-43ea-9fd4-ce18b948ab98` |
| Development/Test API | `2e0a47da8849cd07a2f1415a9368b4d47400aebf` | `b4d993e0-f98c-422d-9f55-58ca8c5fa914` |
| Client Production Web | `b7c985693b5d104fe18ed4701637bf0cb5d6e559` | `ec0525e2-7930-4820-9732-b45929017def` |
| Client Production API | `445e9276343d9b71a57b539c1259b5bd4742fd16` | `afeea7e5-e91c-4b98-9659-249a61845907` |

Toate cele șase servicii au rămas live cu deployment SUCCESS. Niciun deployment nou, nicio schimbare staged sau de configurație detectată. S-au comparat identificatorii, domeniile publice, endpointurile private, sursele, setările build/deploy și variabilele configurate prin comparație locală fără publicarea valorilor. Zero declanșatoare de deployment. Cele patru origini Web și cele șase verificări API de liveness și readiness au răspuns HTTP 200 înainte și după. Verificări prin eșantionare. Fără intervenții pe date, aplicație, AI, infrastructura de stocare sau sistemele de backup.

## Dependențe și automatizare

- Revizuirea a acoperit `main` la `5f8ac451`, cele șase surse instalate, GitHub Actions, scripturile locale de livrare și recuperare, configurația CLI și Update Manager Desktop v23 `9b30860`. Nu s-a identificat selecție operațională după numele vechi. Eticheta PostgreSQL `report-track-commercial-v20-migration` este un nume de aplicație pentru conexiune. Verificarea migrării folosește ID-ul proiectului. Numele de servicii care includ un alias se păstrează.
- Legăturile CLI păstrează ID-ul proiectului chiar dacă un nume local a fost memorat anterior. `railway status` pe legătura DEV existentă a rezolvat noul nume și ID-ul original. Resolverul instalat `approvedWebOnlyTarget` a returnat corect cele trei seturi de ID-uri înainte și după. Update Manager tratează `RAILWAY_PROJECT_NAME` ca metadată generată, verifică prezența ei și compară ID-urile. Nu s-a inițiat o instalare sau o calificare de release.
- Automatizarea **DevTest — AI Technical Diagnostic** este legată exclusiv de ID-urile DEV. Rămâne dezactivată, cu Run as Railway, APPROVE_EDITS și același declanșator de programare inactiv. Instrucțiunile sale menționează încă aliasul `talented-wisdom` și cer verificarea contextului exact. La o viitoare utilizare manuală, reconciliați aliasul cu ID-urile. Opriți verificarea dacă ținta rămâne ambiguă. Nu s-au modificat instrucțiunile și nu s-a testat execuția agentului. Commercial și Client nu au automatizări în inventarul verificat.

## Revenire administrativă

Dacă apare o regresie operațională confirmată din cauza etichetei, verificați din nou ID-ul și starea curentă. Restabiliți exclusiv aliasul anterior din primul tabel pe același ID. Reconfirmați numele, serviciile, configurațiile, automatizările, SHA-urile, deploymenturile și disponibilitatea. Dacă problema persistă, opriți operația și raportați. Nu efectuați redeploy, rollback de aplicație sau restaurare de date. Nu a fost necesară revenirea.
