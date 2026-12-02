# Release & Recovery Optimization · Phase 1.1

Fluxul local de pregătire și raportare extinde manifestul v2 și CLI-ul offline existente de la Phase 1 bd878789755e9e634b86d769c8415547b8d1c12c. Politicile de eligibilitate și executorul live se aplică separat, prin procedura canonică. [Distribuția Update Manager](https://github.com/BogdanCruceru/barrels-hub/blob/ca764dd80bc48d2efedbd8fde5af89eaaeea49b4/docs/RELEASE-ROLLBACK.md#update-manager-standard-distribution-workflow)

## Verificare locală

Rulează din rădăcina worktree-ului Phase 1 cu dependențele corespunzătoare lockfile-ului. Exemplul folosește PowerShell 7 și un checkout al repository-ului original care conține obiectele și referințele istorice.

```powershell
node apps/api/node_modules/typescript/bin/tsc -p packages/contracts/tsconfig.json
if ($LASTEXITCODE -ne 0) { throw 'Build contracts failed' }
Push-Location apps/api
try {
  node node_modules/@nestjs/cli/bin/nest.js build
  if ($LASTEXITCODE -ne 0) { throw 'Build API failed' }
} finally {
  Pop-Location
}

$cli = 'apps/api/dist/update-manager/cli.js'
$fixtures = 'apps/api/src/update-manager/fixtures/release-phase1'
foreach ($name in 'compact-chat-devtest', 'release-b-commercial') {
  Get-Content -Raw -Encoding utf8 "$fixtures/$name.json" |
    node $cli --historical-replay --markdown
  $LASTEXITCODE
}
Get-Content -Raw -Encoding utf8 "$fixtures/compact-chat-devtest.json" | node $cli --v2
$LASTEXITCODE
```

| Replay documentar | Manifest și dovezi | Raport generat |
| --- | --- | --- |
| Compact Mobile Chat · Development/Test | [WEB_ONLY](../apps/api/src/update-manager/fixtures/release-phase1/compact-chat-devtest.json) | [Raport Compact Chat](release-recovery-phase1/compact-chat-devtest.md) |
| Release B · Commercial | [LEGACY v22 → v23](../apps/api/src/update-manager/fixtures/release-phase1/release-b-commercial.json) | [Raport Release B](release-recovery-phase1/release-b-commercial.md) |

În Compact Chat, `0` la downtime provine din eșantioanele documentate pe Web și proxied readiness. Acceptarea 18/18 acoperă cele 9 verificări pe fiecare platformă pentru Compact Chat. În Commercial, cele 26/26 verificări fizice acoperă Informări și Compact Chat & PWA. Durata recovery măsoară de la cutoff-ul protejat până la confirmarea restore-ului. Ambele fixture-uri rămân cele din Phase 1. Rapoartele returnează `1` fiindcă dovezile disponibile au limite ori nu acoperă toate verificările v2. [Dovezi Compact Chat](https://github.com/BogdanCruceru/barrels-hub/blob/ca764dd80bc48d2efedbd8fde5af89eaaeea49b4/docs/PROJECT-CURRENT-STATE.md#compact-mobile-chat-on-1-december-2026) · [Dovezi Commercial](https://github.com/BogdanCruceru/barrels-hub/blob/ca764dd80bc48d2efedbd8fde5af89eaaeea49b4/docs/COMMERCIAL-RELEASE-B-v23.md)

## Moduri și contractul CLI

CLI citește un plic UTF-8 de maximum 1 MiB. v1 păstrează plicul, stdout JSON, codurile existente și traseul fără acces Git. Un manifest v2 bine format identifică automat versiunea. Folosește `--v2` pentru a selecta explicit contractul v2 inclusiv la stdin invalid. Flagul `--markdown` solicită prezentarea Markdown și selectează v2. În lipsa lui, ieșirea v2 este JSON. `--historical-replay` selectează istoricul și implicit v2. Argumentele acceptate sunt doar aceste flaguri.

| Cod v2 | `result` | Semnificație |
| ---: | --- | --- |
| 0 | CHECKS_PASSED | Verificările offline aplicabile au trecut. Un diff doar de documentație cu ref local verificat poate ajunge aici. |
| 1 | CHECKS_UNMET | Raport produs, cu cel puțin o verificare obligatorie BLOCKED sau UNKNOWN. |
| 2 | INPUT_INVALID | Intrare, plic, argumente sau format v2 nevalid. |
| 3 | INTERNAL_ERROR | Eroare internă ori de citire a fluxului. Situațiile anticipate de indisponibilitate Git sunt UNKNOWN. |

Toate ieșirile v2 păstrează `authorizedToDeploy: false`, `execution: NOT_EXECUTED` și `liveEligibility: NOT_EVALUATED`. Erorile v2 păstrează formatul JSON sau Markdown solicitat. În pregătirea curentă, execuția lipsește în mod normal, iar lipsa unei recipise post-deployment este distinctă de un plan de probe insuficient.

- **CURRENT_RELEASE_PREPARATION** este implicit. Git poate confirma commituri, arbori și ref-uri remote-tracking deja prezente local. Dovada operațională primită doar prin stdin rămâne `DECLARED`, chiar dacă digestul corespunde. Observația infrastructurii cere o fereastră explicită de până la 15 minute, iar compatibilitatea de până la 72 de ore. Regula depinde de tipul dovezii, inclusiv pentru intrări etichetate `DOCUMENTED_HISTORY`. Colectorii autentificați existenți rămân în fluxul operatorului, cu accesul autorizat necesar.
- **HISTORICAL_REPLAY** afișează ca `VERIFIED_HISTORICAL` numai recipisele care corespund exact proiecției originale, instanței și candidatului din commitul Phase 1 și documentelor canonice fixate la ca764dd80bc48d2efedbd8fde5af89eaaeea49b4. O recipisă schimbată nu poate moșteni statutul original. Sursele istorice noi, fără o ancoră locală revizuită, rămân `DECLARED`. Marcajul verifică proveniența documentară. Dovada unei recuperări complete, a configurației efective ori a unei observații curente se verifică separat.

## Pregătirea unui candidat viitor

1. Alege intrarea instanței din registrul aprobat și completează manifestul v2. Acesta include repository, ref, SHA sursă, baseline, candidați API și Web, schema și originea, profilurile, rollback-ul și probele. Dacă API și Web au SHA-uri candidate diferite, declară ref-ul distinct prin `serviceRefs.API` sau `serviceRefs.WEB`. Fiecare candidat schimbat trebuie să corespundă exact ref-ului `origin` observat local. Disponibilitatea obiectului singur și validarea sintaxei ref-ului sunt insuficiente. Registry-ul leagă și proiectul Supabase, iar o observație completă verifică proiectele PostgreSQL și Storage, TLS `verify-full` și vizibilitatea privată. [Registrul instanțelor](https://github.com/BogdanCruceru/barrels-hub/blob/ca764dd80bc48d2efedbd8fde5af89eaaeea49b4/docs/INSTANCE-REGISTRY.md#accepted-v21-installations-on-20-november-2026)
2. CLI colectează inventarul complet pentru fiecare pereche exactă API și Web. Git este lansat fără shell, fetch, diff extern sau textconv, din checkoutul determinat de locația modulului. Intrarea poate conține o proiecție, care trebuie să coincidă în totalitate cu inventarul local. Schimbările includ `A`, `M`, `D`, `T` și `R`, cu `previousPath` și `path` la redenumire. Prima evaluare cu `evidence: null` returnează digestul manifestului și clasificarea independentă dacă obiectele și ref-urile sunt disponibile.
3. Adaugă recipisele din sursele originale ale aceleiași operațiuni. Fiecare recipisă repetă ținta, SHA-ul sursă și digestul manifestului. Recipisa `changes` include și digestul datelor proiecției. Digestul SHA-256 al unui obiect se calculează peste JSON compact cu cheile sortate și ordinea listelor păstrată. Digestul unei recipise exclude câmpul său `digest`. Același helper este disponibil în build ca `releaseDigest` din `apps/api/dist/update-manager/release-manifest.js`.
4. Revizuiește stările și golurile împreună cu sursele originale. Pentru rollback după COMMIT, descrie schema compatibilă cu candidatul. Condițiile de revenire dinainte de COMMIT se documentează separat în planul operațiunii. [Politica de recovery și rollback](https://github.com/BogdanCruceru/barrels-hub/blob/ca764dd80bc48d2efedbd8fde5af89eaaeea49b4/docs/RELEASE-ROLLBACK.md)

## Clasificare și verificarea probelor

| Clasificare dedusă | Profil offline de compatibilitate | Profil de recovery |
| --- | --- | --- |
| DOCUMENTATION_ONLY | DOCS_REVIEW_V1 | NONE |
| WEB_ONLY | WEB_REVIEW_V1 | WEB_IMAGE_V1 |
| API_ONLY | API_REVIEW_V1 | CODE_ROLLBACK_V1 |
| API_AND_WEB | API_WEB_REVIEW_V1 | CODE_ROLLBACK_V1 |
| PROTECTED_MIGRATION_OR_DATA_CHANGE | PROTECTED_REVIEW_V1 | PROTECTED_CHECKPOINT_V1 |
| UNKNOWN | UNSPECIFIED | UNSPECIFIED |

Codul executabil Update Manager intră în scopul API și semnalează `UPDATER_EXECUTION`. Fixtures, testele și documentația au tratament separat. Contractele comune, dependențele, lockfile-ul, intrările de build, configurația, autentificarea, autorizarea, workerii, Storage, PWA și routing adaugă probe relevante. Inițializarea bazei de date, schema, migratorii și DDL din diff semnalează risc de schemă. Riscul cere `MIGRATION_REHEARSAL` și `SCHEMA_LEDGER` inclusiv cu `migration: null`. În lipsa justificării verificate pentru o declarație fără migrare, `migration_scope` rămâne `UNKNOWN`. Heuristica de diff solicită review pentru efecte care nu pot fi dovedite static.

- **Recovery.** Recipisa detaliată include `inventory.checkpoint`, `inventory.independentCopy` și `inventory.restore`. Verificarea compară proiectul, identitatea checkpointului și a copiei folosite, SHA-256, inventarele sursă și restaurat la nivel de element, hashurile și dimensiunea obiectelor, izolarea și rezultatul restore. Un inventar gol este acceptabil doar când lista verificată a checkpointului este goală. Recipisele istorice care publică numai numerele elementelor pot afișa rezultatul documentat. Verificarea completă a inventarului rămâne `UNKNOWN`.
- **Deployment și migrare.** Observația de infrastructură include `configurationDigest` și `dataLocation`. Recipisa structurată de deployment include `services.API` și `services.WEB` cu ținta, service ID, deployment ID, baseline și SHA candidat, digestul configurației și digestul observației aplicabile. Pentru migrare se verifică schema observată, ledgerul consecutiv și ordinea între baseline, COMMIT și deployment. Un deployment declarat reușit cu migrare obligatorie `NOT_EXECUTED` este blocat.
- **Probe post-release.** Verificarea folosește cerințele deduse din diff și profil împreună cu probele declarate. Un plan gol ori incomplet nu poate satisface cerințe existente. Marcajele de proveniență și integritate rămân separate de acoperire, eligibilitatea live și autorizare. Evaluatorul offline nu deschide PostgreSQL, Storage, credențiale, SQLite sau serviciile găzduite.

## Regresii Phase 1.1

Rulează din `apps/api`.

```powershell
node node_modules/vitest/vitest.mjs run src/update-manager/release-evidence.spec.ts src/update-manager/release-git-evidence.spec.ts src/update-manager/validator.spec.ts src/update-manager/cli.spec.ts src/update-manager/historical-git-report.spec.ts src/update-manager/release-plan.spec.ts src/update-manager/local-status-reader.spec.ts --no-file-parallelism
```

Regresiile acoperă inventarul Commercial trunchiat la 1/105, clase declarate greșit, rename și DDL, proveniența pentru ambele SHA-uri, transferul recipiselor și expirarea, inventarul checkpoint și restore, inversarea serviciilor, COMMIT/ledger și probele goale, proiectul Supabase și codurile CLI v1/v2.
