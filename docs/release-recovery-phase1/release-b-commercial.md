# Raport de release offline

Mod `HISTORICAL_REPLAY` · verificări `BLOCKED` · rezultat `CHECKS_UNMET`
Execuție `NOT_EXECUTED` · authorizedToDeploy false · eligibilitate live NOT_EVALUATED

Raportul separă integritatea, proveniența și rezultatul istoric. Dovezile declarate rămân neconfirmate.
Verificarea autentificată curentă și execuția au statutul NOT_EXECUTED în acest flux.

## Identitate

- Release `release-b-commercial` · instanță `commercial`
- Sursă `BogdanCruceru/barrels-hub` · `refs/heads/codex/commercial-release-b-v23-20261201` · `785d3c958e4508307bda2c51384b5c5c7fee1361`
- Digest manifest SHA-256 `1daec0912fdc4ddb620bbcd5b0c9ec56ea8d080eb346462d0b822c66e306caf7`
- Clasă dedusă `PROTECTED_MIGRATION_OR_DATA_CHANGE` · declarată `PROTECTED_MIGRATION_OR_DATA_CHANGE`
- Profiluri `PROTECTED_REVIEW_V1` · `PROTECTED_CHECKPOINT_V1`
- Efecte semnalate API_CONTRACT, AUTHENTICATION, AUTHORIZATION, BUILD_INPUTS, CONFIGURATION, DATA_CHANGE, PWA, STORAGE, WORKERS

| Reper | API SHA | Web SHA | Schemă |
| --- | --- | --- | --- |
| Baseline | `e0043f14c74fee52c0c69ddc0ec856c1b4447601` | `c378f1c325088aebbd4d8bf90d7ba2c95c9ad579` | LEGACY v22 |
| Candidat | `785d3c958e4508307bda2c51384b5c5c7fee1361` | `785d3c958e4508307bda2c51384b5c5c7fee1361` | LEGACY v23 |
| Rollback descris | `785d3c958e4508307bda2c51384b5c5c7fee1361` | `c378f1c325088aebbd4d8bf90d7ba2c95c9ad579` | LEGACY v23 |

| Comparație Git | Baseline SHA | SHA candidat | Căi |
| --- | --- | --- | ---: |
| API | `e0043f14c74fee52c0c69ddc0ec856c1b4447601` | `785d3c958e4508307bda2c51384b5c5c7fee1361` | 110 |
| WEB | `c378f1c325088aebbd4d8bf90d7ba2c95c9ad579` | `785d3c958e4508307bda2c51384b5c5c7fee1361` | 105 |

## Dovezi consemnate

| Etapă | Validare | Proveniență | Rezultat istoric verificat | Durată sau detaliu | Recipisă |
| --- | --- | --- | --- | --- | --- |
| Inventar Git al modificărilor | PASS | VERIFIED_GIT_INVENTORY | — | — | `release-b-commercial-changes` |
| Compatibilitate | PASS | VERIFIED_HISTORICAL | PASS | — | `release-b-commercial-compatibility` |
| Observație infrastructură | PASS | VERIFIED_HISTORICAL | PASS | — | `release-b-commercial-infrastructure` |
| Autorizare consemnată | UNKNOWN | UNVERIFIED | — | — | — |
| Pregătire online | PASS | VERIFIED_HISTORICAL | PASS | — | `release-b-commercial-preparation` |
| Downtime observat | PASS | VERIFIED_HISTORICAL | PASS | 19 min 5.111 s | `release-b-commercial-downtime` |
| Recovery | PASS | VERIFIED_HISTORICAL | PASS | 64 seturi PostgreSQL, 4 obiecte private · 4 min 55.341 s | `release-b-commercial-recovery` |
| Migrare | PASS | VERIFIED_HISTORICAL | PASS | — | `release-b-commercial-migration` |
| Deployment | PASS | VERIFIED_HISTORICAL | PASS | — | `release-b-commercial-deployment` |
| Verificarea rezultatului | PASS | VERIFIED_HISTORICAL | PASS | — | `release-b-commercial-verification` |
| Acceptare fizică | PASS | VERIFIED_HISTORICAL | PASS | 26/26 | `release-b-commercial-physicalacceptance` |

## Verificări

- Acoperire necesară API_BUILD, API_CONTRACT, AUTHENTICATION, AUTHORIZATION, BUILD_INPUTS, CONFIGURATION, DATA_CHANGE, MIGRATION_REHEARSAL, PWA, SCHEMA_COMPATIBILITY, STORAGE, WEB_BUILD, WORKERS
- Probe post-release necesare API_CONTRACT, API_READY, AUTHENTICATION, AUTHORIZATION, BUILD_INPUTS, CONFIGURATION, DATA_CHANGE, PROXIED_READY, PWA, SCHEMA_LEDGER, STORAGE, WEB_ASSETS, WORKERS

- **PASS** · `target` · Registry must match the approved Railway services and Supabase project.
- **PASS** · `schema` · Declared schema must stay unchanged or advance through consecutive migrations within the same origin.
- **PASS** · `evidence_binding` · Transport integrity binds the bundle to the manifest, exact source, target, schema and service baselines.
- **PASS** · `source_inventory` · Complete local Git trees verified separately per service.
- **PASS** · `classification` · Independently observed Git changes, affected services and declared scope must agree.
- **NOT_EXECUTED** · `reviewed_effects` · No additional effect relies on a caller-only review assertion.
- **PASS** · `migration_scope` · Database initialization, schema, migrator or DDL changes require a rehearsal and ledger review even when no migration is declared.
- **PASS** · `compatibility_profile` · The offline compatibility profile must cover the inferred release class.
- **PASS** · `recovery_profile` · The recovery profile must cover the inferred release class.
- **PASS** · `rollback_schema` · The declared rollback must cover the committed candidate schema where applicable.
- **BLOCKED** · `compatibility_coverage` · Coverage missing for API_CONTRACT, AUTHENTICATION, BUILD_INPUTS, CONFIGURATION, DATA_CHANGE, MIGRATION_REHEARSAL, WORKERS.
- **UNKNOWN** · `infrastructure_observation` · Check exact target, PostgreSQL and private Storage project, configuration and observed deployment state.
- **UNKNOWN** · `recovery_coverage` · Full coverage requires matching checkpoint, independently downloaded archive and isolated restore inventories.
- **UNKNOWN** · `migration_consistency` · Check required migration, committed schema, consecutive ledger and deployment chronology together.
- **UNKNOWN** · `deployment_receipt` · Bind each deployment to its target, role, service ID, baseline, candidate, configuration and applicable observation.
- **BLOCKED** · `post_check_plan` · The plan must include the post-release checks inferred from the changes and profile.
- **BLOCKED** · `post_check_coverage` · Post-release evidence missing for AUTHENTICATION, BUILD_INPUTS.
- **NOT_EXECUTED** · `provider_authenticity` · Live provider observation and eligibility are outside this offline evaluation.
- **BLOCKED** · `execution_authorization` · No deployment authority can be granted by this offline flow.
