# Slice 2 v17 compatibility investigation — 2026-09-10

**Isolated fix; NOT promoted or deployed. Slice 2 Development/Test acceptance remains outstanding.** Source: `fix/report-track-v17-supabase-compat`, based on recovered shared source `02f4e19b0fbee2f196a86907ff9ae4897c042ab7`. The application/test/helper content from failed implementation `5da1919fb19c75ddb5f6e6377bcb3e4e7b07e02d` was reconstructed without removing the [failure/rollback history](INSTANCE-REGISTRY.md#developmenttest-slice-2-runtime-failure-and-rollback) or [pre-v17 recovery checkpoint](BACKUP-RESTORE.md#pre-v17-developmenttest-recovery-checkpoint).

## Recovery evidence and live inspection boundary

The Product Owner independently verified Development/Test recovery after the rollback: API SUCCESS; Web SUCCESS with the rollback Web push skipped; schema v16; one v16 row, zero v17 rows and 16 total ledger rows. Representative data remained intact: 9 users, 4 Locations, 45 Requests, 34 Tasks, and active TS1. Recovery was accepted without reported data loss. These are Product Owner observations, not a new full live-data comparison by this investigation.

Two authorized read-only catalog queries on Development/Test confirmed PostgreSQL **17.6**, `postgres` as the catalog session/current role and ledger owner, a non-superuser `postgres` role with BYPASSRLS, `public` in the search path, and absent `public.schema_initialization`. They inspected role/default-ACL metadata only; no business rows or credentials were retrieved. No live DDL, initialization, migration, restore, configuration change or Client Production access occurred.

The relevant live `postgres` defaults were:

- Global function defaults: owner EXECUTE, with PUBLIC EXECUTE already revoked.
- Public-schema table defaults: owner privileges plus eight `service_role` privileges: DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE and UPDATE.
- Public-schema function defaults: owner and `service_role` EXECUTE.
- Public-schema sequence defaults also granted `service_role` SELECT, UPDATE and USAGE; v17 creates no sequence, so these were not the failing predicate.

These defaults are added when new objects are created. Revoking PUBLIC privileges does not revoke a named role's independent grant. PostgreSQL documents the combination of global and per-schema defaults in [ALTER DEFAULT PRIVILEGES](https://www.postgresql.org/docs/17/sql-alterdefaultprivileges.html); Supabase documents existing-project automatic grants in [Securing your API](https://supabase.com/docs/guides/api/securing-your-api#default-privileges-for-new-tables-and-functions). This fix does not change those defaults.

## Exact failure and reproduction

The original v17 security SQL revoked access from PUBLIC, `anon` and `authenticated`, but omitted `service_role`. The actual created objects therefore violated the intended **owner-only metadata privileges**. This was a real privilege mismatch, not equivalent catalog text being rejected.

The exact original `applyV17()` and verifier were executed in a disposable PostgreSQL **17.6** transaction with the observed table/function defaults and a non-superuser, BYPASSRLS `postgres` owner. The result reproduced `InitializationError: initialization_metadata_schema_invalid`. Comparing every contract component found exactly two mismatches:

1. **`schema.grants`**: eight extra `service_role` rows for `public.schema_initialization`. The query in [readSchemaContract](../apps/api/src/database/schema-contract.ts) expands `COALESCE(c.relacl, acldefault('r', c.relowner))` using `aclexplode`, selects `c.relname='schema_initialization'` within `public`, normalizes only the owner name, and compares grantee, privilege type and grant option to the frozen owner-only rows.
2. **`functions.nonowner_privileges`**: actual `true`, expected `false`. For the public protection function, the predicate is:

   ```sql
   EXISTS (
     SELECT 1
     FROM aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) a
     WHERE a.grantee <> p.proowner
   )
   ```

Three permanent regression cases isolate table grants, function grants and both together. All three failed on the unchanged implementation with the reported stack through `verifyMetadataSchema`, `classifySchema`, `applyV17`, `runSchemaMigrationV17`, the transaction and initialization lock. The direct reproduction transaction was rolled back on its disposable target.

## Complete metadata-verifier condition map

There is one throw site for `initialization_metadata_schema_invalid`: whole-contract inequality in [verifyMetadataSchema](../apps/api/src/database/database-initialization.ts). `classifySchema()` invokes it whenever the metadata relation exists; `applyV17()` invokes classification after creating metadata and inserting the receipt/ledger row, inside its caller's transaction. Other provenance/ledger failures have different error codes.

The complete comparison uses [initialization-v17.contracts.json](../apps/api/src/database/initialization-v17.contracts.json), with separate PostgreSQL/PGlite expectations. Every section below remains checked:

| Diagnostic invariant | Exact catalog inputs / predicate |
|---|---|
| `schema.tables` | `pg_class` / `pg_namespace`: public target name, relation kind/persistence, RLS and forced-RLS flags |
| `schema.columns` | `pg_attribute`, `pg_attrdef`: positive non-dropped attribute number, name/order, `format_type`, NOT NULL, identity/generated flags, `pg_get_expr` default and column ACL |
| `schema.constraints` | `pg_constraint`: target relation, `contype<>'n'`, name/type, validation/deferral flags and `pg_get_constraintdef` |
| `schema.indexes` | `pg_index` / `pg_class`: target relation, name, valid/ready/unique/primary flags and `pg_get_indexdef` |
| `schema.policies` | `pg_policy`: target relation, permissiveness, command, role OIDs, USING and WITH CHECK expressions; expected empty |
| `schema.triggers` | `pg_trigger`: target relation, `NOT tgisinternal`, name, enabled state and `pg_get_triggerdef`; both immutable protection triggers required |
| `schema.rules` | `pg_rewrite`: target relation, rule name and `pg_get_ruledef`; expected empty |
| `schema.grants` | Exploded effective relation ACL, normalized owner, grantee, privilege and grant option; owner-only expected |
| `schema.sequences` | Existing query requires `'schema_migrations'=ANY($1)` and the two code-sequence names; metadata-only verification passes only `schema_initialization`, so expected empty |
| `schema.defaultPrivileges` | Existing `pg_default_acl` query also requires `'schema_migrations'=ANY($1)`; expected empty for metadata-only verification. Applied grants are checked on the new objects instead |
| `functions.count` | Exactly one `pg_proc` row in `public` named `schema_initialization_immutable`; extra overloads or missing function fail |
| `functions.<field>` | Exact `proname`, `prosecdef`, `provolatile`, `proconfig::text`, `prosrc`, return regtype, argument count, and non-owner ACL predicate above |
| `contract.shape` | Fallback for any remaining whole-contract mismatch; no unknown fields are silently ignored |

The metadata verifier uses `pg_catalog`, not `information_schema` visibility. It normalizes the table ACL owner and evaluates function ACLs relative to `proowner`; it does not hard-code an owner name. It does not independently pin owner identity or every `pg_proc` attribute. Trigger/function definitions and other catalog strings remain strict comparisons; none were relaxed to address this privilege defect. Clean-baseline structural/security/default-privilege verification is unchanged and remains a separate boundary.

## Fix and security boundary

The v17 security step now also revokes `service_role` privileges on **only** the newly created `public.schema_initialization` table and `public.schema_initialization_immutable()` function. This establishes the already-required owner-only contract before commit. It does not change provider/global defaults, role memberships, existing application objects, sequences or business data. V17 stays additive; v1–v16 declarations and migration methods remain unchanged, and no ledger rows are fabricated.

The frozen baseline, checksum and metadata contracts are unchanged. Existing metadata with reintroduced grants still fails verification; startup does not silently repair it. An unreviewed grantee still fails and rolls back v17 atomically. SECURITY DEFINER changes, altered function bodies, missing/disabled protections, forged provenance and invalid history remain failures.

`InitializationError.code` remains stable. Its message and `invariants` property now include only source-defined section/field identifiers, such as `schema.grants` or `functions.nonowner_privileges`. No observed role names, SQL bodies, connection values, receipts or business data are included in the diagnostic. Tests use a synthetic body sentinel to verify that it is not logged.

## Why the earlier tests missed it

The original disposable tests created `anon` and `authenticated`, but did not install the managed public-schema defaults for `service_role`. Their new metadata objects already matched the owner-only snapshot after the narrower revokes. Testing on PostgreSQL 17.11 with those clean defaults could not expose this missing revoke. The regression varies the actual default grants and exercises the normal v16-to-v17 startup path on PostgreSQL 17.6; it does not mock the catalog or weaken expectations.

## Validation and promotion boundary

Focused initialization validation: **78 passed, 0 failed, 0 skipped**, covering PostgreSQL 17.6 and PGlite. This includes the three previously failing default-grant cases, clean initialization, legacy upgrade/restart, attachment capability, malformed provenance/history and the additional tamper/ACL diagnostics. API typecheck, contracts build and API build passed. Both full API runs passed with PostgreSQL groups enabled on fresh PostgreSQL 17.6 main and separate role-bootstrap clusters, using a non-superuser, BYPASSRLS `postgres` role and no live credentials:

| Check | Result |
|---|---|
| Full API Run 1 | 99 files; 2,487 passed, 0 failed, 2 expected HEIC skips; 395.22 s; exit 0 |
| Full API Run 2 | 99 files; 2,487 passed, 0 failed, 2 expected HEIC skips; 399.33 s; exit 0 |
| Restore-helper safety tests / syntax | 47 passed, 0 failed; syntax PASS |
| Historical source comparison | All 38 declarations and 43 previous non-startup/shutdown methods unchanged from `789fabf` |

The 12 added cases account for the increase from 2,475 tests. An early typecheck found that TypeScript required a non-null assertion for the fixed one-element function contract; it was corrected, typecheck/build passed, and identical emitted JavaScript was verified. All owned reproduction/full-run containers and synthetic test databases were removed. No retained backup archive, manifest or ACL was accessed or modified.

Rollback compatibility: the exact DatabaseService from `789fabf59f9effbd819123a09e398779e5d4e51f` initialized a disposable v16 database with representative synthetic organization, users, Requests, Tasks, linked approvals, audit/outbox and sequence use. The fixed startup upgraded it under the observed service-role defaults. All 16 application-data-table fingerprints and original 1–16 ledger rows/timestamps were retained. Starting the exact previous DatabaseService again left all 18 table counts/fingerprints, ledger, metadata contract, constraints, RLS/ACLs, defaults and sequences unchanged. This tested database startup compatibility, not the full previous HTTP application or workers; no live backup was restored.

**Decision A — no additional managed Supabase target is required to prove this specific LEGACY upgrade fix.** The relevant live preconditions were read-only verified, the original failure was reproduced with the same PostgreSQL 17.6 engine and managed-role characteristics, and the corrected code satisfies the unchanged complete metadata contract there. A future Development/Test retry still requires Product Owner approval, a fresh pre-flight/recovery checkpoint and independent runtime verification. This decision does not certify pristine CLEAN provisioning on a managed provider: provider-prepopulated schemas remain outside the approved fresh-target contract and require a separate provisioning review. No Supabase project/branch or paid resource was created.

## File scope relative to recovered source

The 26 application/test/helper files reconstruct the approved Slice 2 implementation. Only `database-initialization.ts` and `database-initialization.spec.ts` differ from that implementation. Eight documentation files explain the isolated fix and preserve the recovery boundary. No configuration, lockfile, infrastructure file or backup artifact is changed.

```text
README.md
apps/api/src/attachments/attachments-v9.postgres.spec.ts
apps/api/src/attachments/attachments.repository.ts
apps/api/src/auth/identity.service.ts
apps/api/src/database/clean-baseline-v16.json
apps/api/src/database/clean-target.ts
apps/api/src/database/database-clean-start.spec.ts
apps/api/src/database/database-initialization.spec.ts
apps/api/src/database/database-initialization.ts
apps/api/src/database/database-v10.spec.ts
apps/api/src/database/database-v11.spec.ts
apps/api/src/database/database-v12.spec.ts
apps/api/src/database/database-v13.spec.ts
apps/api/src/database/database-v14.spec.ts
apps/api/src/database/database-v16.spec.ts
apps/api/src/database/database-v3.spec.ts
apps/api/src/database/database-v7-security.spec.ts
apps/api/src/database/database-v8.spec.ts
apps/api/src/database/database-v9.spec.ts
apps/api/src/database/database.service.spec.ts
apps/api/src/database/database.service.ts
apps/api/src/database/initialization-v17.contracts.json
apps/api/src/database/initialize-clean.ts
apps/api/src/database/schema-contract.ts
apps/api/test/historical-v16-database.ts
apps/api/test/management-scopes.fixture.ts
docs/AI-PROJECT-CONTEXT.md
docs/ARCHITECTURE.md
docs/INSTANCE-REGISTRY.md
docs/MVP-TEST-GATE.md
docs/RELEASE-ROLLBACK.md
docs/REPORT-TRACK-COMMERCIAL-CLEAN.md
docs/SLICE-2-V17-COMPATIBILITY.md
scripts/disposable-restore-drill.cjs
```
