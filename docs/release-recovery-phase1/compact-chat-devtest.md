# Raport de release offline

Execuție BLOCKED · authorizedToDeploy false

PASS la verificarea locală atestă numai consistența datelor primite. Rezultatele consemnate provin din recipise cu proveniență declarată.
Verificarea autentificată curentă și execuția au statutul NOT_EXECUTED în acest flux.

## Identitate

- Release `compact-chat-devtest` · instanță `development-test`
- Sursă `BogdanCruceru/barrels-hub` · `refs/heads/codex/devtest-compact-chat-6ae21fb` · `6ae21fb154db5c7036dc28fcc461cc0152683ed1`
- Digest manifest SHA-256 `8ab1a7d246734fc5bfa56d1fd1be96089a4a86f93d1bb4c6834a6869399777f9`
- Clasă dedusă `WEB_ONLY` · declarată `WEB_ONLY`
- Profiluri `WEB_REVIEW_V1` · `WEB_IMAGE_V1`
- Efecte semnalate PWA

| Reper | API SHA | Web SHA | Schemă |
| --- | --- | --- | --- |
| Baseline | `66f6f45fb6240288b1c43e4f8a1d76a9a0a8d023` | `66f6f45fb6240288b1c43e4f8a1d76a9a0a8d023` | LEGACY v23 |
| Candidat | `66f6f45fb6240288b1c43e4f8a1d76a9a0a8d023` | `6ae21fb154db5c7036dc28fcc461cc0152683ed1` | LEGACY v23 |
| Rollback descris | `66f6f45fb6240288b1c43e4f8a1d76a9a0a8d023` | `66f6f45fb6240288b1c43e4f8a1d76a9a0a8d023` | LEGACY v23 |

## Dovezi consemnate

| Etapă | Validare locală | Rezultat consemnat | Durată sau detaliu | Recipisă |
| --- | --- | --- | --- | --- |
| Inventar Git al modificărilor | PASS | PASS | — | `compact-chat-devtest-changes` |
| Compatibilitate | PASS | PASS | — | `compact-chat-devtest-compatibility` |
| Observație infrastructură | PASS | PASS | — | `compact-chat-devtest-infrastructure` |
| Autorizare consemnată | PASS | PASS | — | `compact-chat-devtest-authorization` |
| Pregătire online | UNKNOWN | — | — | — |
| Downtime observat | PASS | PASS | 0 min 0 s | `compact-chat-devtest-downtime` |
| Recovery | PASS | NOT_EXECUTED | — | `compact-chat-devtest-recovery` |
| Migrare | PASS | NOT_EXECUTED | — | `compact-chat-devtest-migration` |
| Deployment | PASS | PASS | — | `compact-chat-devtest-deployment` |
| Verificarea rezultatului | PASS | PASS | — | `compact-chat-devtest-verification` |
| Acceptare fizică | PASS | PASS | 18/18 | `compact-chat-devtest-physicalacceptance` |

## Verificări

- Acoperire necesară API_CONTRACT, PWA, WEB_BUILD
- Probe post-release necesare PROXIED_READY, PWA, WEB_ASSETS

- **PASS** · `target` · Target must match the built-in project, environment and service bindings.
- **PASS** · `schema` · Schema must stay unchanged or advance through the declared consecutive migrations within the same origin.
- **PASS** · `evidence_binding` · Evidence must match the manifest digest, source, target, schema and both baseline/candidate service SHAs.
- **PASS** · `classification` · Recorded diff and reviewed effects must agree with the declared class, changed services and migration scope.
- **PASS** · `compatibility_profile` · The selected offline compatibility profile must cover the inferred release class.
- **PASS** · `recovery_profile` · The selected recovery profile must cover the inferred release class.
- **PASS** · `rollback_schema` · The rollback declaration must cover the committed candidate schema where applicable.
- **PASS** · `compatibility_coverage` · The reported compatibility profile must cover all required effects.
- **UNKNOWN** · `infrastructure_observation` · The baseline observation must bind the exact target and identify a known unstaged configuration.
- **PASS** · `deployment_receipt` · Reported deployment IDs must distinguish changed and unchanged services.
- **PASS** · `post_check_plan` · The manifest must plan the post-release checks required by the inferred effects.
- **PASS** · `post_check_coverage` · Reported verification must cover the manifest's post-release plan.
- **NOT_EXECUTED** · `provider_authenticity` · Offline input, hashes and historical references establish no authenticated current provider observation.
- **BLOCKED** · `execution_authorization` · Deployment authority cannot be granted by this offline flow.
