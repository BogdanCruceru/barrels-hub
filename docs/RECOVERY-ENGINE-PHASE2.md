# Recovery Engine Phase 2.1 — laborator local

## Domeniu

Phase 2 implementează captura și verificarea locală pentru fixture-uri sintetice **LEGACY v22 și v23**, pe baza candidatului Phase 1.1 acceptat, `129791cb7e5d44cc892bda49ed99cf022c513405`. Procedura găzduită, destinațiile și autorizările rămân cele documentate în versiunea canonică a `docs/BACKUP-RESTORE.md` de la `ca764dd80bc48d2efedbd8fde5af89eaaeea49b4`. Rezultatele acestei probe reprezintă execuția în laborator. Phase 2.1 pornește de la candidatul Phase 2 `2e72ba9f2cdf490615835604a9506dbc44c47299` și remediază punctual constatările review-ului independent.

| Profil aprobat | Numele destinației rezolvate | Utilizare în Phase 2 |
| --- | --- | --- |
| `development-test` | Report & Track Development Test Backups | Identitate și nume, fără acces Drive |
| `commercial` | Report & Track Commercial Backups | Identitate și nume, fără acces Drive |
| `client-production` | Report & Track Client Production Backups | Identitate și nume, fără acces Drive |

CLI-ul folosește registrul aprobat de Phase 1.1. Profilurile sunt legate de identitatea operațiunii și de manifest. Cele două baze sursă sunt fixture-uri pe versiune. PostgreSQL și MinIO au containere, volume și credențiale sintetice distincte pentru sursă și restore. Destinația restore este rezervată o singură dată per operațiune. Porturile rămân nepublicate, rețeaua Docker este internă, iar codec-ul are rețeaua dezactivată. Procesul fixture pornește numai inițializatorul PostgreSQL din aplicație și se închide. Motorul folosește daemonul Docker local și verifică imaginile, montările Docker și din namespace-ul de mount, aliasurile și identitatea PostgreSQL înaintea accesului. Manifestul oferă numai date validate.

## Flux și verificări

1. [CLI-ul](../tools/recovery-engine/cli.cjs) verifică profilul, lab-ul și custodia. Pentru captură, [preflight](../tools/recovery-engine/pg-storage.cjs) confirmă serverul PostgreSQL 17.6, originea LEGACY, ledgerul consecutiv 1–22 sau 1–23, helperul fixat, catalogul și permisiunile. Verifică și bucketul privat, posibilitatea de restore și spațiul pe gazdă și volumele Docker.
2. Captura exportă un snapshot PostgreSQL `REPEATABLE READ` pentru inventar și `pg_dump`. Pentru `protected` verifică un writer guard **simulat**, expirarea ferestrei de PUT de 610 secunde și ține lock-uri `SHARE` pe tabele pe durata capturii. Pentru `periodic`, `OBSERVED_WINDOW` desemnează snapshotul DB și listările S3 stabile din jurul GET-urilor condiționate. Acel nivel de consistență nu oferă checkpoint de migrare.
3. [Checkpointul](../tools/recovery-engine/engine.cjs) leagă catalogul DB, hashurile, inventarul Storage, profilul și schema. După verificarea inventarului, [autoritatea de captură](../tools/recovery-engine/trust.cjs) fixează digesturile capturii în baza administrativă PostgreSQL a laboratorului, separat de fișiere și de arhivă. Inventarul PostgreSQL acoperă rândurile, structura, secvențele, constrângerile, RLS, grants, rolurile relevante și apartenența la roluri. Inventarul Storage acoperă referințele DB, lungimile, SHA‑256 și metadatele aplicabile. Planul respinge obiectele nerecunoscute, uploadurile deschise, bucketurile publice și catalogul incompatibil.
4. [Arhiva](../tools/recovery-engine/archive.cjs) folosește 7‑Zip 25.01 cu AES‑256 și headere criptate. [Formularul Windows](../tools/recovery-engine/custody.ps1) confirmă valoarea fictivă în două câmpuri mascate și transmite UTF‑8 prin stdin. Parola nu apare în argumente, manifest, loguri sau recipise. Arhiva este listată și testată, iar extragerea citește numai intrări literale permise către stdout. Căile absolute, traversarea, linkurile, directoarele și membrii dubli sunt respinși.
5. Copia separată de laborator trebuie să aibă altă identitate de fișier și aceeași dimensiune și SHA‑256. După recipisa copiei, restore poate continua cu arhiva separată și lanțul de recipise. Fișierele originale și baza de aplicație sursă pot lipsi la acest pas. Verificarea autorității de captură din PostgreSQL-ul administrativ local rămâne obligatorie. Pentru `protected`, writer guard-ul simulat rămâne obligatoriu la reluare.
6. Restore folosește o bază nouă în laborator, `pg_restore --single-transaction --exit-on-error`, grants verificate și un bucket privat nou. Citește înapoi catalogul, rândurile și hashurile per set, secvențele, permisiunile și relațiile. Recitește toți octeții fiecărui obiect și metadatele, verifică numele exacte și refuzul accesului anonim. O restaurare parțială nu poate finaliza proba.

Manifestul, exporturile și recipisele 2.1 persistă în `../release-recovery-phase2-lab/phase21-private/operations/<id>/`, în afara Git. Directorul `operations/` folosit de Phase 2 și toate dovezile sale rămân istorice. Pentru remediere se utilizează ID-uri noi. O etapă înregistrează o intenție exclusivă și o recipisă cu digest, legată de operațiune și de etapa anterioară. La reluare, motorul recitește artefactele și efectele înainte de a raporta PASS. O intenție fără recipisă pentru sigilare, copiere sau restaurare permite numai verificarea efectului existent. Captura întreruptă înaintea recipisei și un lock rămas după terminarea bruscă a procesului cer verificare manuală, iar motorul întoarce `UNKNOWN`. Pentru o probă nouă folosește un ID nou și păstrează operațiunea cu stare incertă. `BLOCKED` oprește o precondiție neîndeplinită sau o neconcordanță dovedită. Recipisele stau în afara jurnalului SQLite real.

## Rulare și verificare locală

Rulează din rădăcina worktree-ului Phase 2, cu dependențele fixate deja instalate și Docker Desktop configurat cu Linux Engine. Comenzile pornesc numai imagini din cache. [Lab.cjs](../tools/recovery-engine/lab.cjs) conține imaginile acceptate și hashurile fișierelor runtime. Prima pregătire are nevoie de copia locală existentă în `codec-runtime/` ori de containerul donator al laboratorului sintetic anterior, `bh-photo22-source-clientv23prep20261201`. O stație fără imaginile și runtime-ul fixate se oprește înainte de probă.

```powershell
Push-Location packages/contracts
node ../../apps/api/node_modules/typescript/bin/tsc -p tsconfig.json
Pop-Location

Push-Location apps/api
node node_modules/@nestjs/cli/bin/nest.js build
Pop-Location

node tools/recovery-engine/cli.cjs profile development-test
node tools/recovery-engine/cli.cjs profile commercial
node tools/recovery-engine/cli.cjs profile client-production
node tools/recovery-engine/cli.cjs prepare

# O singură dată pentru fiecare fixture
node tools/recovery-engine/cli.cjs seed 22
node tools/recovery-engine/cli.cjs seed 23

# Un ID nou la prima rulare și același ID pentru reluare
powershell.exe -NoProfile -STA -File tools/recovery-engine/custody.ps1 `
  -Id lab_p21_v22 -Profile development-test -Version 22 -Purpose periodic
powershell.exe -NoProfile -STA -File tools/recovery-engine/custody.ps1 `
  -Id lab_p21_v23 -Profile commercial -Version 23 -Purpose protected

$env:RECOVERY_ENGINE_LAB_TESTS = '1'
node --test tools/recovery-engine/helpers/photo-storage.test.cjs tools/recovery-engine/recovery-engine.test.cjs
Remove-Item Env:\RECOVERY_ENGINE_LAB_TESTS
```

`prepare` reutilizează setul de containere verificat, pregătește tabelele de control numai în PostgreSQL-ul administrativ sintetic și refuză un set parțial. `seed` refuză baza deja pregătită. Alege doar o parolă fictivă pentru fiecare probă și folosește-o la reluarea aceleiași operațiuni. CLI-ul întoarce JSON și cod de proces 0 (`PASS`), 1 (`BLOCKED`) sau 2 (`UNKNOWN`). Probele păstrează artefactele sintetice și intențiile pentru review. Fiecare restore folosește o destinație nouă în același set de containere.

### Dovadă Phase 1.1 pentru un manifest v2

Salvează un manifest **sintetic** compatibil cu profilul protejat. Exemplul din testele Phase 2 pornește de la forma fixture-ului Phase 1.1 `release-b-commercial.json`, folosește baseline LEGACY v23 și referința recovery `lab-v23-restore`. Calculează digestul din manifestul exact și pornește operațiunea protejată cu el.

```powershell
$manifestPath = 'C:\path\to\synthetic-manifest-v2.json'
$OutputEncoding = New-Object Text.UTF8Encoding($false)
$parsed = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 |
    node tools/recovery-engine/cli.cjs release-digest | ConvertFrom-Json
$digest = $parsed.checks[0].proof.releaseDigest

powershell.exe -NoProfile -STA -File tools/recovery-engine/custody.ps1 `
  -Id lab_p21_manifest -Profile commercial -Version 23 -Purpose protected -ReleaseManifestDigest $digest

$report = powershell.exe -NoProfile -STA -File tools/recovery-engine/custody.ps1 `
  -Id lab_p21_manifest -Profile commercial -Version 23 -Purpose protected -ReleaseManifestDigest $digest `
  -Action evidence -ManifestPath $manifestPath | ConvertFrom-Json
$report.evidenceImport
```

Artefactul `phase1-import.json` din directorul operațiunii conține plicul complet `{registry, manifest, evidence}`. Când `evidenceImport.status` este `READY`, trimite octeții fișierului ca atare pe stdin către CLI-ul Phase 1.1 cu `--v2`. Pentru `BLOCKED` și `LAB_PHASE1_IMPORT_TOO_LARGE`, recovery-ul local își păstrează rezultatul, comanda `evidence` întoarce codul 1, iar fișierul complet rămâne disponibil pentru review. Dovada este compatibilă Phase 1.1 și este legată prin hash de manifest, profil, schema sursă, inventarul exact, copia și recipisa restore. Câmpul `environment: LABORATORY` identifică explicit execuția sintetică. `targetProfileId` descrie profilul ales. Evaluatorul Phase 1.1 acceptă structura și identitatea, raportează recovery real `UNKNOWN` și păstrează `authorizedToDeploy: false`, `execution: NOT_EXECUTED` și `liveEligibility: NOT_EVALUATED`. Contractul existent pentru dovezi istorice ori găzduite rămâne compatibil. Backupul periodic nu poate emite dovadă de checkpoint protejat.

## Proveniență și reutilizare

- `tools/recovery-v23/` la `6ae21fb154db5c7036dc28fcc461cc0152683ed1` în linia `codex/release-b-internal-communication-voice`. `checkpoint.cjs`, `catalog.cjs`, `archive-tables.cjs`, `verify-rows.cjs`, `database-access.cjs`, `photo-storage.cjs`, `s3.cjs`, `structure.sql` și testele Storage sunt sursa [helperelor](../tools/recovery-engine/helpers). Comparatorul de catalog și verificarea hashurilor au fost păstrate. Adaptorul Storage a fost limitat la laborator, iar snapshotul selectează profilul v22/v23. Validatoarele sunt compilate din bloburile exacte `schema-contract.ts`, `schema-v21.ts`, `schema-v22.ts`, `schema-v23.ts` și `v22-permissions.ts`, la același SHA și fără fetch Git.
- Modelul v22 din `C:\Dev\barrels-hub\local-recovery\data\COMMERCIAL-PHOTO-20261129T163337Z\documentatie`, branch `codex/commercial-v22-photo-activation` la `85527e54d41c160734f2d816077d581ed3e68822`, implementare `f13bb0bad0f7f88c4300a9c764330849fc5e4e8e`. Diferența observată a fost 24 de tabele publice cu RLS pentru v22, față de 28 pentru v23. Testele pentru fotografia legacy au fost preluate din suita v23.
- `tools/release-b-lab/` la `6ae21fb154db5c7036dc28fcc461cc0152683ed1` și scripturile locale ale repetiției Client Release B au furnizat modelul de separare al containerelor, inițializarea fixture și catalogul sintetic Storage. `rehearse-v22-v23.cjs` avea SHA‑256 `512d4b7a6b744253e719fcd6ac1eab9b838ef97215b4f36fd2ad26c82b5fc5fa`, iar `seed-v22.cjs` avea `b6120e1b2c255ef2fe88cab61b0000d1114d72c0c07b4bd0365ef0b0d368dc1c`. Locația locală este `C:\Users\barte\.codex\visualizations\2026\11\30\01a22e8a-2149-7960-9e49-92b5217bf82e\client-release-b-v23-ops`.
- Scripturile locale din tabel au fost inspectate și comparate prin SHA‑256 înainte de reutilizarea codului sau procedurii. Repo-ul păstrează adaptările sanitizate.

| Locație locală | Fișier | SHA‑256 |
| --- | --- | --- |
| Client Release B, `C:\Dev\barrels-hub\local-recovery\data\CLIENT-V23-RELEASE-20261201T102915Z` | `local-pg.cjs` | `11a9f5e81989714d19316e9fd0ee2f53947dc018e9f9775a3357d7838a55b008` |
| Client Release B | `s3-worker.cjs` | `edb535b6c47bc60342d80c59d1be8a9e8b4fc26d2ff84a6bf0670f74182847ee` |
| Client Release B | `restore-before.cjs` | `cf56b2aaea5332df0611955ee71f1aae6ead5c5b6c15da4a95aec7860446822e` |
| Client Release B | `custodian.ps1` | `f79a60cfd21ce27b6b3e76f2131160855ed317d9b82e9390cd7b4d17abf85715` |
| Client Release B | `archive.cjs` | `f03dba81ce8f0ccb94eced83a42d41d7b4f242c755a44f03bed0b5d10d0c4e02` |
| Commercial Release B, `C:\Users\barte\.codex\visualizations\2026\11\30\01a22e8a-2149-7960-9e49-92b5217bf82e\commercial-release-b-v23-ops` | `archive-transfer.cjs` | `2b18b6e9f077834a53dc7a73d440f40ddf964cd5a020708c32804c5c9b3155d5` |

## Rezultate și limite

| Probă sintetică | Seturi PostgreSQL | Tabele aplicație | Secvențe | Chei externe | Obiecte private |
| --- | ---: | ---: | ---: | ---: | --- |
| LEGACY v22 periodic | 33 | 24 | 3 | 51 | 0, bucket legitim gol |
| LEGACY v23 protejat simulat | 37 | 28 | 3 | 59 | 5 hashuri verificate, 1.059 octeți în total |

Ambele restore-uri au verificat 18 roluri, patru apartenențe, un proprietar de extensie și zece categorii structurale. Proba v23 a citit înapoi un mesaj legat de fotografia originală cu miniatură și staging și de un PDF, plus un marker de zero octeți. Probele adverse verifică schema, destinația, bucketul, lipsa unui obiect, hashul, arhiva, copia, custodia, restaurarea parțială, permisiunile și fereastra de upload. Probele acoperă întreruperea după captură, după verificarea arhivei cu și fără recipisă și înainte de restore. Arhiva deja verificată și recipisele complete sunt reutilizate. O pierdere a writer guard-ului protejat este blocantă.

Limita sintetică verificată rămâne 48 MiB. Datele intermediare și arhivele fictive rămân în directorul privat al laboratorului. Copia de laborator este pe sistemul local și nu dovedește o descărcare independentă Drive. Separarea fizică a custodiei, repetiția cu date reprezentative la scară, runtime-ul portabil pentru stații de review fără cache și orice efecte găzduite au nevoie de validare separată. Această etapă nu are cost găzduit. Fixture-urile și imaginile reutilizate sunt suficiente pentru primul ciclu local, fără dependențe noi.

Rollback local prin revert al commitului Phase 2.1 pe branch-ul dedicat. Recipisele, datele sintetice și autoritatea creată în laborator se păstrează pentru investigație. O destinație parțială păstrează ID-ul rezervat. Revizuire suplimentară înaintea oricărei alte utilizări a codului anterior.

## Remedieri după review-ul independent

| Observație | Cauză și remediere | Probă de regresie |
| --- | --- | --- |
| HIGH 1 · inventar Storage | Manifestul arhivei putea declara un inventar redus, chiar cu digesturi recalculate. `pg-storage.cjs` derivă planul din catalogul PostgreSQL la captură, îl recalculează din catalogul capturat și autentificat înainte de scrierea destinației, apoi îl recalculează din PostgreSQL restaurat. Compară fiecare obiect arhivat, fișierul său și readback-ul MinIO cu inventarul complet. `trust.cjs` înregistrează digesturile originale separat, în PostgreSQL administrativ. `engine.cjs` oprește reluarea fără această dovadă. | Arhivă declarată goală cu referințe în DB, eliminarea markerului cu digesturi refăcute, bucket gol legitim, zero octeți și hash diferit. |
| HIGH 2 · writer guard | Verificarea punctuală a epoch-ului permitea revenirea la o valoare veche. `trust.cjs` rotește revizia și invalidează tranzacțional capturile protejate la modificarea sau ștergerea guard-ului. Lipsa monitorului verificabil invalidează capturile protejate afectate. Pentru o captură nouă se cere un epoch nou după pierdere, un ID nou și fereastra verificată. | Pierdere observată și între două verificări, reactivare cu același epoch, reluare într-un proces Node nou, captură nouă sub epoch nou. |
| HIGH 3 · Docker și PostgreSQL | Numele volumului și setările implicite libpq erau insuficiente. `lab.cjs` validează driverul local fără opțiuni, sursele distincte, etichetele, atașarea exclusivă și mount-ul efectiv din `/proc/self/mountinfo`. Reconfirmă containerul, rețeaua și identitatea clusterului. Comenzile libpq pornesc cu `env -i`, socket Unix, port și bază explicite. Clientul Node fixează și setările care puteau cădea pe valori PG din mediu. | Identitate sau sursă de volum incompatibilă, remapare și montare partajată, plus PostgreSQL funcțional cu variabile de conexiune deliberate greșite în fixture. |
| HIGH 4 · căi | Verificarea directorului final rata un junction din lanțul de părinți. `local-files.cjs` inspectează toate componentele, leagă căile de rădăcină și compară identitățile directorului și fișierului la utilizare. `lab.cjs` limitează 7‑Zip la operațiunile, argumentele și fișierele permise din directorul privat. Extragerea rămâne exclusiv în flux, cu nume exacte. | Junction Windows cu subdirector real, înlocuire de director între verificări, traversare, intrări speciale și linkuri în arhivă. |
| MEDIUM 1 · plaintext | Biții POSIX nu furnizau dovadă DACL pe Windows. `windows-path.cjs` creează numai rădăcina nouă cu DACL protejată pentru utilizatorul curent, SYSTEM și Administrators și verifică ACL-urile efective înainte de captură și utilizare. Pe Linux se verifică proprietarul și accesul exclusiv. | Un director sintetic cu o regulă suplimentară de citire este respins. Directorul istoric rămâne păstrat. |
| MEDIUM 2 · plic Phase 1 | Un plic valid structural putea depăși limita. `engine.cjs` măsoară octeții UTF‑8 ai plicului complet, inclusiv newline-ul, folosind limita exportată din `apps/api/src/update-manager/cli.ts`. Păstrează fișierul integral în caz de depășire și raportează separat rezultatul importului. | Un plic valid cu 4.500 de seturi per inventar rămâne integral pe disc și este respins atât la exportul pentru import, cât și de CLI-ul Phase 1.1. |

Autoritatea se află în clusterul-sursă de laborator, deasupra fișierelor declarative și în afara arhivei. Accesul administrativ local la Windows și Docker și integritatea PostgreSQL-ului administrativ sunt limitele acestei dovezi. O amprentă lipsă sau o resursă înlocuită blochează operațiunea. O repornire PostgreSQL sau Docker invalidează identitatea sesiunii laboratorului și cere o nouă operațiune. Repornirea procesului Node poate relua aceeași operațiune cât timp autoritatea și protecția continuă sunt verificabile. Recipisele Phase 2 rămân documente istorice fără autoritate nouă. Checkpointurile protejate invalidate rămân utile pentru istoric și sunt scoase din eligibilitatea pentru migrare. Procedura folosește numai writer guard-ul simulat.

Verificările de identitate reduc riscul dintre verificare și acces, dar hostul și daemonul Docker rămân de încredere. Executabilul extern folosește căi prin nume în bind mount, deci un operator cu drept de modificare în director sau cu control administrativ asupra daemonului rămâne în modelul de încredere. Sunt acceptate numai configurațiile sintetice Docker cunoscute și verificate, inclusiv montarea locală din Docker Desktop Linux Engine.

### Dimensiune și memorie

Plafonul pentru payload este de 48 MiB înainte de 7‑Zip, cumulat pentru manifestul de checkpoint, dumpul PostgreSQL în format custom și obiectele brute. Înainte de captură Storage se verifică dimensiunea planului împreună cu dumpul. Se verifică din nou octeții scriși și apoi lungimile listate de codec. O depășire oprește captura fără recipisă completă și fără dreptul de reluare al fișierelor parțiale. Plafonul arhivei și al ieșirii subprocessului este 64 MiB. Codec-ul are timeout 60 s, workerul Storage 65 s, iar limitele de transfer și de serializare pot opri mai devreme o probă, inclusiv la expansiunea base64.

Raportul `footprint` include octeții payloadului înainte de 7‑Zip, octeții dumpului, dimensiunea textului de date SQL generat de pg_restore, obiectele și manifestul. `hostPeakRssKiB` măsoară maximul procesului Node gazdă de la pornire. PostgreSQL, codec-ul și workerul din Docker au procese separate. Implementarea folosește buffere complete pentru dump și SQL, obiectele și JSON-ul base64 ale workerului, arhiva criptată citită/copiată și membrii decriptați. Modelul poate reține simultan mai multe copii, inclusiv în etapa de restore.

Măsurători din rularea sintetică 2.1, în octeți.

| Profil | Payload înainte de 7‑Zip | Dump PostgreSQL | Date SQL din dump | Obiecte Storage |
| --- | ---: | ---: | ---: | ---: |
| LEGACY v22 | 152.453 | 124.208 | 10.725 | 0 |
| LEGACY v23 | 184.556 | 146.385 | 13.972 | 1.059 |

Proba v22 separată a măsurat 88.332 KiB RSS maxim pentru procesul Node de pe gazdă. Rularea integrată a măsurat 105.680 KiB RSS până la încheierea probelor pozitive. Plicul v23 pentru import a avut 13.380 de octeți. Proba de depășire a păstrat 1.631.994 de octeți integral, peste plafonul de 1.048.576.

Pentru scalabilitate, după măsurarea la volum reprezentativ, păstrează aceleași gate-uri și înlocuiește bufferele complete cu fișiere temporare private și fluxuri limitate, cu SHA‑256 incremental și verificarea readback-ului. Separarea custodiei și validarea Drive rămân etape distincte.
