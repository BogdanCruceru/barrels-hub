# Raport de release offline

Mod `HISTORICAL_REPLAY` · verificări `UNKNOWN` · rezultat `CHECKS_UNMET`
Execuție `NOT_EXECUTED` · authorizedToDeploy false · eligibilitate live NOT_EVALUATED

Raportul separă integritatea, proveniența și rezultatul istoric. Dovezile declarate rămân neconfirmate.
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

| Comparație Git | Baseline SHA | SHA candidat | Căi |
| --- | --- | --- | ---: |
| WEB | `66f6f45fb6240288b1c43e4f8a1d76a9a0a8d023` | `6ae21fb154db5c7036dc28fcc461cc0152683ed1` | 10 |

## Dovezi consemnate

| Etapă | Validare | Proveniență | Rezultat istoric verificat | Durată sau detaliu | Recipisă |
| --- | --- | --- | --- | --- | --- |
| Inventar Git al modificărilor | PASS | VERIFIED_GIT_INVENTORY | — | — | `compact-chat-devtest-changes` |
| Compatibilitate | PASS | VERIFIED_HISTORICAL | PASS | — | `compact-chat-devtest-compatibility` |
| Observație infrastructură | PASS | VERIFIED_HISTORICAL | PASS | — | `compact-chat-devtest-infrastructure` |
| Autorizare consemnată | PASS | VERIFIED_HISTORICAL | PASS | — | `compact-chat-devtest-authorization` |
| Pregătire online | UNKNOWN | UNVERIFIED | — | — | — |
| Downtime observat | PASS | VERIFIED_HISTORICAL | PASS | 0 min 0 s | `compact-chat-devtest-downtime` |
| Recovery | PASS | VERIFIED_HISTORICAL | NOT_EXECUTED | — | `compact-chat-devtest-recovery` |
| Migrare | PASS | VERIFIED_HISTORICAL | NOT_EXECUTED | — | `compact-chat-devtest-migration` |
| Deployment | PASS | VERIFIED_HISTORICAL | PASS | — | `compact-chat-devtest-deployment` |
| Verificarea rezultatului | PASS | VERIFIED_HISTORICAL | PASS | — | `compact-chat-devtest-verification` |
| Acceptare fizică | PASS | VERIFIED_HISTORICAL | PASS | 18/18 | `compact-chat-devtest-physicalacceptance` |

## Verificări

- Acoperire necesară API_CONTRACT, PWA, WEB_BUILD
- Probe post-release necesare PROXIED_READY, PWA, WEB_ASSETS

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
- **PASS** · `compatibility_coverage` · Source-bound compatibility evidence needs independent provenance.
- **UNKNOWN** · `infrastructure_observation` · Check exact target, PostgreSQL and private Storage project, configuration and observed deployment state.
- **NOT_EXECUTED** · `migration_consistency` · Check required migration, committed schema, consecutive ledger and deployment chronology together.
- **UNKNOWN** · `deployment_receipt` · Bind each deployment to its target, role, service ID, baseline, candidate, configuration and applicable observation.
- **PASS** · `post_check_plan` · The plan must include the post-release checks inferred from the changes and profile.
- **PASS** · `post_check_coverage` · Verify against the inferred checks and the declared plan without inferring results from an empty plan.
- **NOT_EXECUTED** · `provider_authenticity` · Live provider observation and eligibility are outside this offline evaluation.
- **BLOCKED** · `execution_authorization` · No deployment authority can be granted by this offline flow.
