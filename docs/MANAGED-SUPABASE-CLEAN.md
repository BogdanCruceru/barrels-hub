# Managed Supabase CLEAN compatibility

**Slice 6A close-out, recorded 2026-09-10 — IMPLEMENTED / DEVELOPMENT/TEST LEGACY COMPATIBILITY AND HOSTED RUNTIME PASS / CANDIDATE MANAGED PROFILE.** Application `f4531224ce9e8fb4cfda5cebc94b0bb10086fb62`, developed on `feature/managed-supabase-clean` from shared source `e60607fb57958e12820be764a8e506b306e975d4`, was committed and promoted to `feature/task-deadline`. Disposable managed CLEAN security/regression testing is PASS. Real Supabase managed CLEAN certification is **NO**; the Report & Track Commercial Supabase project is **NOT YET CREATED / NOT YET INITIALIZED**. The real new-project read-only fingerprint remains mandatory before any CLEAN initialization.

Product Owner supplied independent evidence records Development/Test API deployment `13ef39b9-00d4-4afa-a89f-6be2bb2f76fe` **SUCCESS** at that application SHA: PostgreSQL connected, schema v17 ready and Nest successfully started. `DATABASE_PROVIDER_PROFILE` was **NOT SET**, exercising existing LEGACY startup without selecting `supabase-clean-v1`. Web skipped this commit and its existing deployment remained active/unchanged. Independent read-only checks confirmed LEGACY schema 17, 17 ledger rows, one v17 row, users 9, Locations 4, Requests 45, Tasks 34 and zero First Administrator bootstrap audits. No database regression, migration, bootstrap or representative data change was found. The [dated instance record](INSTANCE-REGISTRY.md#developmenttest-slice-6a-close-out) distinguishes this accepted application deployment from the later docs-only close-out SHA; runtime checks were not repeated during documentation work.

**Slice 6A.4A — F1 correction retained.** Verification helpers and catalog references explicitly resolve through `pg_catalog`, including privilege, ACL, ownership, default and schema-contract checks. The existing session policy is retained; search-path ordering alone is not the protection. After managed target freshness is verified, initialization restricts the transaction-local search path to `pg_catalog, public` for the unchanged frozen baseline/v17 SQL. Public and provider-namespace lookalike regressions pass on disposable PostgreSQL 17.11. No role or application authorization policy changes were included in that F1-only correction.

**Slice 6A.4B — F2 protection PASS; second security diff review completed with no required corrections.** Effective privilege and transitive membership checks supplement the retained explicit ACL and application-membership checks. Both original F1/F2 security regressions pass, as do the focused gates and two full API runs. The [current security model](#effective-privileges-and-role-topology) includes separately approved narrow engine capability accounting without expanding the trusted provider administrator list. These managed-path results come from disposable PostgreSQL; the separate hosted acceptance exercised LEGACY. The candidate remains **NOT REAL SUPABASE CERTIFIED**; real managed initialization still requires target-specific authorization.

The [policy](../apps/api/src/database/managed-clean-profile.ts) is one explicit source policy, `supabase-clean-v1`, not a generic provider framework. [Tests](../apps/api/src/database/managed-clean-profile.spec.ts) use synthetic provider identities, schemas and objects on disposable PostgreSQL 17.11. Provider object names in those fixtures are test data, not production allowlist entries. A real project can differ and may require a separately reviewed policy adjustment before any CLEAN write.

## Dedicated application principal

Use one dedicated PostgreSQL LOGIN principal for CLEAN initialization, First Administrator bootstrap, the normal API `DATABASE_URL`, and future application migrations. Its exact name is chosen during approved provisioning and bound by the existing target binding; there is no universal application username. Do not use provider `postgres` as this principal.

The policy requires:

- Direct login: `current_user = session_user`, matching the binding's `user` for initializer/bootstrap.
- LOGIN, without SUPERUSER, CREATEDB, CREATEROLE, REPLICATION or BYPASSRLS. No database CREATE privilege. The app does not own the database or provider schemas.
- CONNECT on the database and USAGE + CREATE on `public`, without schema grant options.
- No outgoing role memberships and no incoming memberships. PostgreSQL 17 ADMIN, INHERIT and SET options are inspected; even an incoming ADMIN-only edge is rejected because it can delegate ownership access. Role creation can establish membership edges automatically; the future role-provisioning review must account for them, not suppress this check.
- No provider/system identity: the named provider roles and `pg_` / `supabase_` prefixes are excluded. A permitted name alone never establishes safety.

Application ownership legitimately supplies owner access through the existing non-forced RLS contract; BYPASSRLS is neither required nor granted. No application table, column, sequence or function is granted to PUBLIC, anon, authenticated, service_role or another non-owner. This is PostgreSQL principal isolation, not application multi-tenancy or a change to Membership, Management Scope, Location access or backend authorization.

## Explicit selectors and binding

`DATABASE_PROVIDER_PROFILE` is **NON-SECRET**, API/one-shot-process configuration. Its only explicit value is the exact literal `supabase-clean-v1`. Missing preserves standalone/LEGACY selection; empty, whitespace-padded, differently cased, null or unknown explicit values fail. It does not select or derive a database URL, customer, Storage, brand, authorization or tenant.

For managed initializer/bootstrap, the existing non-secret PostgreSQL binding additionally requires:

```json
{ "providerProfile": "supabase-clean-v1" }
```

This fragment is not a complete binding. Preserve all [target identity and exclusivity fields](ARCHITECTURE.md#clean-initialization-entrypoint). Both the process selector and binding profile must agree. PGlite does not accept a provider profile. Credentials remain in separately approved protected configuration, never the binding, Git, logs or this document.

No auto-detection or adoption occurs. Managed CLEAN with a missing runtime selector fails on the non-public footprint; an unknown selector fails before connection. Standalone CLEAN with the managed selector fails the required footprint. Managed normal startup requires an existing valid CLEAN receipt and cannot invoke legacy initialization on a fresh target. LEGACY with the selector absent retains the existing path and receives no new ACL/default rewrite. Product Owner supplied Slice 6A runtime evidence confirms Development/Test LEGACY v17 with this selector absent and startup PASS; this documentation task did not inspect or change live settings.

## Candidate provider footprint

PostgreSQL major 17 is required. Database owner must be provider `postgres` or `supabase_admin`; `public` must belong to `pg_database_owner`, `postgres` or `supabase_admin`. The retained session policy requires `pg_catalog` first; security-sensitive lookup also uses explicit catalog qualification. Standard catalog/toast and engine temporary namespaces are distinguished from the following explicit user-schema policy:

| Schema | Required | Exact owner |
|---|---|---|
| auth | Yes | supabase_auth_admin |
| storage | Yes | supabase_storage_admin |
| extensions | Yes | postgres |
| graphql | Optional | supabase_admin |
| graphql_public | Optional | supabase_admin |
| realtime | Optional | supabase_admin |
| vault | Optional | supabase_admin |

These are candidate variants, not a claim that every Supabase project has this topology. Unknown schemas or a lookalike schema with a different owner fail deterministically. Schema CREATE/grant authority is limited to its owner/provider administrators and the application's non-grantable public privileges. PUBLIC and named provider roles may have non-grantable schema USAGE. Required owner and Data API/authenticator identities must exist; Data API/authenticator roles may not carry superuser, database/role creation or replication attributes.

Every relation, routine and type in the approved provider namespaces is inspected. Ownership must remain with the schema owner or provider administrators. Explicit relation/column/routine/type ACLs cannot admit unknown principals or the application role. PUBLIC is permitted only function EXECUTE or type USAGE, never provider relation/column access; non-owner/non-administrator grant options fail. Provider SECURITY DEFINER routines are outside this candidate and require fingerprint review. Provider internals remain trusted provider-owned code; this boundary is not an exact catalog-body attestation or a claim that a hostile provider administrator can be constrained.

Provider-owned default ACLs are separately inspected: only named provider creators, approved namespaces/global scope, table/sequence/function defaults and approved grantees are accepted. Data API grants can remain in provider defaults. Unknown default creators/grantees or unsupported boundaries fail; none are rewritten. Provider schema contents, defaults, extensions and role memberships are also compared before/after success and rollback in synthetic tests.

| Extension | Namespace | Accepted version | Presence |
|---|---|---|---|
| plpgsql | pg_catalog | 1.0 | Required |
| pgcrypto | extensions | 1.3 | Optional |
| uuid-ossp | extensions | 1.1 | Optional |
| pg_stat_statements | extensions | 1.11 | Optional |

Extensions must be provider-administrator-owned. Every other extension/version/namespace and **every DDL event trigger, including disabled triggers**, requires fingerprint review. In particular, additional real GraphQL/Vault extensions or provider SECURITY DEFINER routines are not silently approved by their schema names.

## Application namespace and security

Before initialization, `public` must contain no relations, sequences, functions, user-defined types, migration ledger or initialization receipt. No provider-created public-object exceptions are invented. An existing receipt is handled solely by exact verified repeat rules, never as permission to adopt an existing database.

Managed mode explicitly proves current-principal ownership of all public relations, routines and types, including metadata. It retains the existing structural baseline and immutable metadata contracts, explicit owner-only table/column/sequence/function ACL checks, RLS, receipt triggers and ledger checks, and adds the effective-access checks below. Extra public types/objects/routines fail. NULL sequence ACL means PostgreSQL's built-in owner privileges; it is equivalent to an explicit owner-only ACL only when the owner retains the same effective privileges.

Creation defaults are checked for the **application creator**, both globally and in `public`, for tables, sequences and functions, including grant options. A schema-level REVOKE cannot cancel a global grant. Role memberships cannot supply an alternate creation principal because all application membership edges are refused. Initial hardwired PUBLIC function EXECUTE is the sole pre-baseline exception; the unchanged baseline revokes it. Explicit unsafe defaults fail before DDL, and final future-object defaults must satisfy the owner-only contract. The schema contract still checks application defaults; unrelated provider defaults are not compared with the standalone snapshot.

## Effective privileges and role topology

**Slice 6A.4B — defensive verification, not provider repair.** The trusted provider administrator list remains exactly `postgres` and `supabase_admin`, subject to the candidate footprint checks. Only that explicit list and the dedicated application principal are exempt from client-isolation assertions. Existing explicit application ACLs still must be owner-only; administrative exemptions do not permit new non-owner object grants.

All other database roles are evaluated, including `anon`, `authenticated`, `service_role`, unknown LOGIN identities, unknown NOLOGIN groups and other `pg_` roles. No role is ignored because it lacks a direct ACL entry. Untrusted SUPERUSER, CREATEROLE or REPLICATION authority is refused. BYPASSRLS alone does not supply object privileges; the application's own BYPASSRLS prohibition remains unchanged.

Before application DDL, a recursive catalog query follows `pg_auth_members.member → roleid` through every level. `UNION` deduplicates reachable pairs; `grantor` is never a membership edge. The policy conservatively rejects any membership path to the application role, trusted administrators, unsafe administrative attributes or the following predefined capabilities. Every edge is traversed regardless of PostgreSQL 17 INHERIT, SET and ADMIN options, including ADMIN-only or all-options-false memberships. This is conservative membership rejection, not a claim that every path gives immediately inherited privileges. The existing stricter prohibition on all incoming and outgoing application-role edges is retained.

| Prohibited destination for untrusted membership | Confidentiality/integrity reason |
|---|---|
| `pg_read_all_data` | Implicit application relation/sequence reads, including metadata |
| `pg_write_all_data` | Implicit application relation writes and sequence updates |
| `pg_maintain` | Implicit maintenance authority over application relations |
| `pg_read_server_files` | Server-file reads bypass ordinary database object permissions |
| `pg_write_server_files` | Server-file writes bypass ordinary database object permissions |
| `pg_execute_server_program` | Server-program authority can bypass database object isolation |

Monitoring roles are not rejected merely for monitoring. Signaling, checkpoint, reserved-connection and subscription-creation roles are not added to this data-capability list; their holders remain subject to all effective-access, attribute and membership checks. See [PostgreSQL 17 predefined roles](https://www.postgresql.org/docs/17/predefined-roles.html) and [membership semantics](https://www.postgresql.org/docs/17/role-membership.html).

### Narrow engine capability accounting

The Product Owner separately approved accounting for four exact PostgreSQL 17 built-in identities. They are capability definitions, not additional trusted provider administrators. Their exact name/OID pairing, NOLOGIN status and expected non-administrative attributes are verified. There is no prefix-based or general NOLOGIN exemption.

| Engine identity | OID | Intrinsic privilege accounted for |
|---|---|---|
| `pg_read_all_data` | 6181 | Relation/column SELECT and sequence SELECT |
| `pg_write_all_data` | 6182 | Relation INSERT/UPDATE/DELETE, column INSERT/UPDATE and sequence UPDATE |
| `pg_maintain` | 6337 | Relation MAINTAIN |
| `pg_database_owner` | 6171 | public-schema CREATE on behalf of the already verified database owner |

Only these intrinsic privileges are accounted for. Every other effective object privilege on these roles is still checked; explicit non-owner application ACLs remain forbidden. Every untrusted membership path into the dangerous capability roles is refused. `pg_database_owner` has only the current database owner as its engine-defined implicit member; that owner must already be an approved provider administrator. The local engine also rejects ordinary attempts to enable LOGIN on these reserved roles. Identity/attribute drift is a refusal condition, never automatically repaired.

### Object checks and lifecycle enforcement

After baseline/v17 creation, canonical `pg_catalog` privilege helpers evaluate role and object OIDs across the entire application namespace, including `schema_migrations` and `schema_initialization`:

- Relations: SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER and MAINTAIN.
- Columns: SELECT, INSERT, UPDATE and REFERENCES, including privileges derived from tables; explicit column ACL checks are retained.
- Sequences: USAGE, SELECT and UPDATE.
- Application functions: EXECUTE.

PUBLIC grants are not accepted: explicit ACL checks remain in place, and effective checks include privileges available through PUBLIC. Effective untrusted CREATE on `public` is checked before initialization and during later footprint validation. The checks use canonical [PostgreSQL privilege inquiry semantics](https://www.postgresql.org/docs/17/functions-info.html#FUNCTIONS-INFO-ACCESS-TABLE); the F1 helper qualification and trusted transaction-local baseline execution context are retained.

Normal managed startup, repeat initialization and First Administrator bootstrap revalidate the role graph and effective object boundary. Unsafe privilege drift refuses the target; a matching receipt never overrides failed security validation. Rejected bootstrap leaves users and audit empty. Safe and rejected disposable fixtures compare provider role attributes, memberships, schemas, objects and defaults before/after verifier execution.

No provider role, membership, permission, schema or default is repaired by the verifier. These checks run at lifecycle validation boundaries; they do not replace exclusive provisioning or the future real-project fingerprint review. This remains a disposable-tested candidate, **NOT REAL SUPABASE CERTIFIED**.

## Atomic initialization, restart and bootstrap

Within the existing initialization advisory lock/transaction: verify target/profile/principal and pristine footprint; execute the frozen baseline; verify application ownership/security; execute existing v17; verify metadata, receipt, ledger and final application contract; verify zero operational state; commit. No hardening is deferred until after commit. Failure rolls back all application DDL/default changes; provider objects/defaults remain untouched.

The frozen baseline bytes, ID `report-track-clean-v16-v1`, coverage 16, numbered migrations and receipt schema are unchanged. Raw file SHA-256 before/after is `BA172BA796AADFC12CF1A86C0E0CA4A1404A8E193CD8C1655354DC307C7BF37B`. The existing parsed-artifact checksum remains `60650e7aa4a8ed09711bdf16cad960cd6b622f2b15a783f3d7235fcdf7ba522c`. The CLEAN ledger contains only executed v17. Provider identity is reviewed source policy plus explicit configuration and retained provisioning evidence, not a new receipt column.

Repeat initialization and ordinary managed startup revalidate the provider security boundary, principal, application ownership/ACLs, receipt and ledger. Newly added unknown schemas, privilege or owner drift fail. Repeat also requires the same initialization UUID, zero application data and unused code sequences; ordinary restart permits legitimate onboarding data. An uncertain commit acknowledgement requires exact-target read-only verification, never automatic reset/retry.

[First Administrator bootstrap](SLICE-3-FIRST-ADMINISTRATOR.md) adds only matching profile/role/footprint validation. Hidden real-TTY input, exactly four PIN digits, no PIN args/env/file, atomic one-user/one-audit creation, zero Location access/Memberships/Management Scopes and repeat refusal remain unchanged. No HTTP bootstrap is introduced.

## Future real-project read-only gate

This is a later, separately authorized workflow, not permission to create a project or run live SQL now:

1. After authorized creation of a **new isolated** Supabase project, inspect it read-only before application writes. Confirm logical instance/project/database identity and isolation from Development/Test and Client Production.
2. Record PostgreSQL version; database/project ownership; schemas, owners and schema ACLs; provider roles and membership options; default ACLs; extension names/versions/owners; public relations/routines/types; provider object ownership/ACL boundaries and SECURITY DEFINER routines; relevant event triggers. Inspect catalog metadata without passwords, hashes or connection secrets.
3. Compare the actual fingerprint with `supabase-clean-v1`. **Any mismatch: STOP for review.** Do not delete provider schemas/objects, rewrite provider defaults, install/disable extensions or event triggers, or relax checks as a provisioning workaround. A reviewed source/profile change and appropriate regression tests may be required.
4. Under separate approval, provision the dedicated application role and its protected connection configuration. Then repeat read-only validation as that exact direct-login role, including attributes, both directions/options of memberships, CONNECT/public privileges, its global/public defaults and provider boundary. Do not hardcode a customer role name.
5. Only after those gates, target-specific authorization, exclusivity and recovery planning may CLEAN initialization be considered. Preserve the binding, reviewed profile version/source, actual fingerprint and role identity as non-secret evidence. Runtime/CLI selectors must agree. Initialization and first-Administrator bootstrap remain separate operator actions.

## Recovery and release boundary

The dedicated runtime role may lack access to provider-owned backup contents. Plan backup scope/authority separately; do not elevate the runtime role to obtain a full managed-provider dump. Restore must preserve or deliberately map application ownership, defaults and the immutable receipt while leaving provider internals under provider ownership. A generic `--no-owner` restore or restoring everything as provider `postgres` is not evidence of managed CLEAN compatibility. Verify the actual restore principal and ownership/ACL/role/receipt contracts in an isolated restore test. Object Storage backup remains separate. See [backup/restore](BACKUP-RESTORE.md) and [release/rollback](RELEASE-ROLLBACK.md).

This source change performs no migration on existing LEGACY installations and does not select a customer deployment. Before any later push, inspect current target mappings/watch paths and obtain promotion authorization. Never roll a managed CLEAN target back to source that cannot understand its profile; missing profile support is a stop condition, not permission to remove provenance or run historical seeds. A code rollback is not a data rollback.

## Local evidence and review

See the [Slice 6A.4B gate](MVP-TEST-GATE.md#slice-6a4b-f2-effective-privilege-correction) for accepted focused/typecheck/build/full-run counts, test setup and corrected intermediate failures; earlier checkpoints remain preserved as history. The second security review passed, the exact reviewed commit was promoted, and [Development/Test LEGACY runtime acceptance passed](MVP-TEST-GATE.md#slice-6a-developmenttest-close-out). Real new-Supabase fingerprint validation, dedicated-role provisioning, managed backup/restore planning, Commercial CLEAN initialization and hosted Commercial runtime/visual acceptance remain pending. No Commercial cloud resource, live SQL, environment change or manual deployment was performed during this documentation close-out.
