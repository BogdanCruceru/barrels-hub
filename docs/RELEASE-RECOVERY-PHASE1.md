# Release & Recovery Optimization · Phase 1

Fluxul local de pregătire și raportare extinde validatorul și CLI-ul offline Update Manager de la baza Desktop c7457dfa306d333f10793fc34141981e499a1292. Versiunea 1 păstrează formatul, comenzile și rezultatele existente. Versiunea 2 se evaluează prin CLI-ul offline. Politicile de eligibilitate și execuția se aplică separat, prin procedura canonică. [Distribuția Update Manager](https://github.com/BogdanCruceru/barrels-hub/blob/ca764dd80bc48d2efedbd8fde5af89eaaeea49b4/docs/RELEASE-ROLLBACK.md#update-manager-standard-distribution-workflow)

## Verificare locală

Rulează din rădăcina worktree-ului Phase 1, cu dependențele corespunzătoare lockfile-ului. Exemplul folosește PowerShell 7.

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
Get-Content -Raw -Encoding utf8 "$fixtures/compact-chat-devtest.json" | node $cli --markdown
$LASTEXITCODE
Get-Content -Raw -Encoding utf8 "$fixtures/release-b-commercial.json" | node $cli --markdown
$LASTEXITCODE
```

Pentru JSON, omite opțiunea `--markdown`. CLI-ul citește exact un plic UTF-8 de maximum 1 MiB prin stdin. Ieșirea `1` este așteptată pentru o evaluare offline v2, inclusiv pentru replay-urile valide. Ieșirea `2` indică intrare invalidă sau o eroare de procesare. Execuția are mereu `authorizedToDeploy: false`.

| Replay documentar | Manifest și dovezi sanitizate | Raport generat |
| --- | --- | --- |
| Compact Mobile Chat · Development/Test | [WEB_ONLY](../apps/api/src/update-manager/fixtures/release-phase1/compact-chat-devtest.json) | [Raport Compact Chat](release-recovery-phase1/compact-chat-devtest.md) |
| Release B · Commercial | [LEGACY v22 → v23](../apps/api/src/update-manager/fixtures/release-phase1/release-b-commercial.json) | [Raport Release B](release-recovery-phase1/release-b-commercial.md) |

Pentru Compact Chat, `0` la downtime provine din eșantioanele documentate pe Web și proxied readiness. Acceptarea 18/18 acoperă cele 9 verificări pe fiecare platformă pentru Compact Chat. În replay-ul Commercial, cele 26/26 verificări fizice acoperă Informări și Compact Chat & PWA. Cele 10 verificări ale Release A sunt în afara acestui total. Durata recovery măsoară de la cutoff-ul protejat până la confirmarea restore-ului. Rândurile fără durată au valoarea `null`. [Dovezi Compact Chat](https://github.com/BogdanCruceru/barrels-hub/blob/ca764dd80bc48d2efedbd8fde5af89eaaeea49b4/docs/PROJECT-CURRENT-STATE.md#compact-mobile-chat-on-1-december-2026) · [Dovezi Commercial](https://github.com/BogdanCruceru/barrels-hub/blob/ca764dd80bc48d2efedbd8fde5af89eaaeea49b4/docs/COMMERCIAL-RELEASE-B-v23.md)

## Pregătirea unui candidat viitor

1. Copiază structura plicului într-un fișier local. Alege intrarea instanței din registrul aprobat și completează manifestul v2. Leagă repository-ul și ref-ul de SHA-ul sursă complet, apoi declară baseline-ul, candidatul API și Web, schema și originea fiecăruia, pașii de migrare, profilurile, rollback-ul și probele. Folosește schema compatibilă după COMMIT pentru rollback. Dacă trebuie, condițiile de revenire dinainte de COMMIT se documentează separat în planul operațiunii. [Registrul instanțelor](https://github.com/BogdanCruceru/barrels-hub/blob/ca764dd80bc48d2efedbd8fde5af89eaaeea49b4/docs/INSTANCE-REGISTRY.md#distinct-target-bindings)
2. Colectează câte un inventar Git complet pentru fiecare pereche distinctă baseline → candidat dintre serviciile afectate. Pentru documentație, folosește baseline-ul sursă API sau Web și commitul documentar. Înregistrează statusul și calea fiecărui fișier, inclusiv eliminările. Comanda locală pentru inventar este `git diff --no-ext-diff --no-textconv --no-renames --name-status <baseline-sha> <candidate-sha> --`. Review-ul efectelor completează inventarul cu semnale care pot lipsi din numele fișierelor. Plicul transmite doar căi, categorii și recipise sanitizate.
3. Asociază fiecărei surse un identificator din `manifest.evidenceRefs`. Prima evaluare cu `evidence: null` returnează digestul manifestului și arată datele lipsă. Produce ulterior un pachet de dovezi cu `binding` copiat din identitatea manifestului și recipise din sursele originale ale acelei operațiuni. Fiecare recipisă repetă ținta, SHA-ul sursă și digestul manifestului. Pentru inventarul Git include SHA-ul sursă în proveniență și digestul canonic al `data`.
4. Generează raportul, apoi revizuiește stările și golurile împreună cu dovezile originale. Folosește fluxul standard de release numai după ce verificările și autorizarea aplicabile au fost obținute separat.

Digesturile SHA-256 se calculează peste JSON compact cu cheile obiectelor sortate și ordinea listelor păstrată. Pentru o recipisă, calculează digestul peste toate câmpurile sale înainte de adăugarea câmpului `digest`. Același helper poate fi folosit din build fără editări în Update Manager.

```powershell
Get-Content -Raw -Encoding utf8 '<payload-json>' |
  node -e "let input=''; process.stdin.setEncoding('utf8'); process.stdin.on('data', part => input += part); process.stdin.on('end', () => console.log(require('./apps/api/dist/update-manager/release-manifest.js').releaseDigest(JSON.parse(input))));"
```

Un digest confirmă integritatea proiecției primite. Autenticitatea sursei și a recipisei cere verificare cu sursa originală. `DOCUMENTED_HISTORY` păstrează rezultatul unei operațiuni datate. Pentru documentele istorice, `observedAt` identifică data documentării dacă observația exactă nu este disponibilă. `LOCAL_ARTIFACT` cere fereastră explicită de prospețime pentru compatibilitate și infrastructură. Limitele sunt 72 de ore și 15 minute. Marcajele de timp recente rămân declarații offline. Conținutul recipiselor istorice rămâne legat de candidatul și instanța sursă când se pregătește o promovare.

## Profiluri și rezultate

| Clasificare dedusă | Profil offline de compatibilitate | Profil de recovery |
| --- | --- | --- |
| DOCUMENTATION_ONLY | DOCS_REVIEW_V1 | NONE |
| WEB_ONLY | WEB_REVIEW_V1 | WEB_IMAGE_V1 |
| API_ONLY | API_REVIEW_V1 | CODE_ROLLBACK_V1 |
| API_AND_WEB | API_WEB_REVIEW_V1 | CODE_ROLLBACK_V1 |
| PROTECTED_MIGRATION_OR_DATA_CHANGE | PROTECTED_REVIEW_V1 | PROTECTED_CHECKPOINT_V1 |
| UNKNOWN | UNSPECIFIED | UNSPECIFIED |

Profilurile descriu verificările planificate. Compatibilitatea și probele cer acoperirea efectelor semnalate asupra configurației, autentificării, autorizării, workerilor, Storage, PWA și contractului API. Clasificarea folosește căile schimbate și efectele consemnate în review. Clasificarea completă a comportamentului cere review de sursă. Un inventar absent, incomplet sau cu tipuri și căi neclasificabile păstrează incertitudinea.

Raportul separă validarea locală de rezultatul importat. `PASS` la validare se referă la structură, integritate, legături sau acoperirea declarată. O etapă fără recipisă este `UNKNOWN`. `NOT_EXECUTED` în rezultatul consemnat cere o recipisă explicită. Pentru rulările Phase 1, verificarea autentificată curentă și execuția rămân neefectuate. SQLite, DPAPI, operatorul și furnizorii rămân în responsabilitatea fluxului de operare autorizat.

În replay-ul Commercial, documentația consemnează rezultatul istoric și acceptarea fizică. Proiecția importată acoperă doar o parte din profilul de compatibilitate v2 și din planul post-release. Raportul păstrează aceste diferențe și statutul `UNKNOWN` pentru starea staged și autorizarea fără recipisă în fixture. [Închiderea Commercial](https://github.com/BogdanCruceru/barrels-hub/blob/ca764dd80bc48d2efedbd8fde5af89eaaeea49b4/docs/COMMERCIAL-RELEASE-B-v23.md)
