import { initializationFailure } from "./database-initialization";
import type { SchemaExecutor } from "./schema-contract";

export type ManagedCleanProfile = "supabase-clean-v1";

/** Explicit source policy, NOT provider detection or certification of a real project. */
export function parseProviderProfile(value: unknown): ManagedCleanProfile | undefined {
  if (value === undefined) return undefined;
  if (value !== "supabase-clean-v1") initializationFailure("managed_profile_invalid");
  return value;
}

// Candidate variants. A new provider footprint requires review, never automatic acceptance.
const schemas = {
  auth: { owner: "supabase_auth_admin", required: true },
  storage: { owner: "supabase_storage_admin", required: true },
  extensions: { owner: "postgres", required: true },
  graphql: { owner: "supabase_admin", required: false },
  graphql_public: { owner: "supabase_admin", required: false },
  realtime: { owner: "supabase_admin", required: false },
  vault: { owner: "supabase_admin", required: false },
} as const;
const providerRoles = [
  "postgres",
  "supabase_admin",
  "supabase_auth_admin",
  "supabase_storage_admin",
  "supabase_realtime_admin",
  "supabase_replication_admin",
  "supabase_read_only_user",
  "authenticator",
  "anon",
  "authenticated",
  "service_role",
  "pg_database_owner",
];
const administrators = ["postgres", "supabase_admin"];

// PG17 capabilities that cross the application's confidentiality/integrity boundary.
// Monitoring, signaling, checkpoints and reserved connections are not data grants.
const dangerousPredefinedRoles = [
  "pg_read_all_data",
  "pg_write_all_data",
  "pg_maintain",
  "pg_read_server_files",
  "pg_write_server_files",
  "pg_execute_server_program",
];

// Exact PG17 engine identities, not additional trusted provider administrators.
// Only their intrinsic privileges are accounted for below; explicit ACLs remain owner-only.
const engineCapabilities = {
  pg_database_owner: 6171,
  pg_read_all_data: 6181,
  pg_write_all_data: 6182,
  pg_maintain: 6337,
} as const;

async function verifyEngineCapabilities(db: SchemaExecutor): Promise<void> {
  const roles = (await db.query(
    `SELECT oid,rolname,rolcanlogin,rolsuper,rolcreatedb,rolcreaterole,rolreplication,
      rolbypassrls,rolinherit,rolconnlimit,rolvaliduntil,rolconfig
      FROM pg_catalog.pg_roles WHERE oid=ANY($1::pg_catalog.oid[])
        OR rolname=ANY($2::pg_catalog.text[]) ORDER BY oid`,
    [Object.values(engineCapabilities), Object.keys(engineCapabilities)],
  )).rows;
  if (roles.length !== Object.keys(engineCapabilities).length || roles.some((r) =>
    engineCapabilities[r.rolname as keyof typeof engineCapabilities] !== r.oid ||
    r.rolcanlogin || r.rolsuper || r.rolcreatedb || r.rolcreaterole || r.rolreplication ||
    r.rolbypassrls || !r.rolinherit || r.rolconnlimit !== -1 || r.rolvaliduntil !== null || r.rolconfig !== null
  )) initializationFailure("managed_engine_capability_identity_unsafe");
}

async function verifyManagedNamespaceAccess(db: SchemaExecutor): Promise<void> {
  const unsafe = await db.query(
    `SELECT 1 FROM pg_catalog.pg_roles r
      WHERE r.rolname<>current_user AND NOT (r.rolname=ANY($1::pg_catalog.text[]))
        AND r.oid<>$2::pg_catalog.oid
        AND pg_catalog.has_schema_privilege(r.oid,'public'::pg_catalog.regnamespace,'CREATE') LIMIT 1`,
    [administrators, engineCapabilities.pg_database_owner],
  );
  // pg_database_owner has only the already-verified database owner as an implicit
  // member. No other NOLOGIN role or pg_ name is excluded from this assertion.
  if (unsafe.rows.length) initializationFailure("managed_public_create_privilege_unsafe");
}

/** Canonical object checks include every role, not just ACL grantees or LOGIN roles. */
async function verifyManagedEffectiveAccess(db: SchemaExecutor): Promise<void> {
  await verifyEngineCapabilities(db);
  const result = (await db.query(
    `WITH roles AS (
      SELECT oid FROM pg_catalog.pg_roles WHERE rolname<>current_user
        AND NOT (rolname=ANY($1::pg_catalog.text[]))
    ), relations AS (
      SELECT oid,relkind FROM pg_catalog.pg_class
        WHERE relnamespace='public'::pg_catalog.regnamespace AND relkind IN ('r','p','v','m','f','S')
    ) SELECT
      EXISTS (SELECT 1 FROM roles r CROSS JOIN relations c
        CROSS JOIN pg_catalog.unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']::pg_catalog.text[]) p(privilege)
        WHERE c.relkind<>'S' AND pg_catalog.has_table_privilege(r.oid,c.oid,p.privilege)
        AND NOT ((r.oid=$2::pg_catalog.oid AND p.privilege='SELECT')
          OR (r.oid=$3::pg_catalog.oid AND p.privilege IN ('INSERT','UPDATE','DELETE'))
          OR (r.oid=$4::pg_catalog.oid AND p.privilege='MAINTAIN'))) AS table_access,
      EXISTS (SELECT 1 FROM roles r CROSS JOIN relations c
        CROSS JOIN pg_catalog.unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']::pg_catalog.text[]) p(privilege)
        WHERE c.relkind<>'S' AND pg_catalog.has_any_column_privilege(r.oid,c.oid,p.privilege)
        AND NOT ((r.oid=$2::pg_catalog.oid AND p.privilege='SELECT')
          OR (r.oid=$3::pg_catalog.oid AND p.privilege IN ('INSERT','UPDATE')))) AS column_access,
      EXISTS (SELECT 1 FROM roles r CROSS JOIN relations c
        CROSS JOIN pg_catalog.unnest(ARRAY['USAGE','SELECT','UPDATE']::pg_catalog.text[]) p(privilege)
        WHERE c.relkind='S' AND pg_catalog.has_sequence_privilege(r.oid,c.oid,p.privilege)
        AND NOT ((r.oid=$2::pg_catalog.oid AND p.privilege='SELECT')
          OR (r.oid=$3::pg_catalog.oid AND p.privilege='UPDATE'))) AS sequence_access,
      EXISTS (SELECT 1 FROM roles r CROSS JOIN pg_catalog.pg_proc p
        WHERE p.pronamespace='public'::pg_catalog.regnamespace
          AND pg_catalog.has_function_privilege(r.oid,p.oid,'EXECUTE')) AS function_access`,
    [administrators, engineCapabilities.pg_read_all_data, engineCapabilities.pg_write_all_data, engineCapabilities.pg_maintain],
  )).rows[0];
  if (!result) initializationFailure("managed_effective_privilege_check_failed");
  for (const kind of ["table", "column", "sequence", "function"])
    if (result[`${kind}_access`] !== false) initializationFailure(`managed_effective_${kind}_privilege_unsafe`);
}

/** Refuse unsafe topology; never repair provider roles or memberships. */
async function verifyManagedRoleGraph(db: SchemaExecutor): Promise<void> {
  // member -> roleid, never grantor. UNION deduplicates reachable pairs, including
  // convergent paths. Deliberately conservative for high-risk destinations: every
  // membership edge is traversed, including ADMIN-only and all-options-false edges.
  // Thus INHERIT/SET combinations and intermediate NOLOGIN groups cannot hide a path;
  // this does not claim that every traversed path supplies immediate inherited access.
  const unsafe = await db.query(
    `WITH RECURSIVE reach(member,roleid) AS (
      SELECT member,roleid FROM pg_catalog.pg_auth_members
      UNION
      SELECT r.member,m.roleid FROM reach r
        JOIN pg_catalog.pg_auth_members m ON m.member=r.roleid
    ) SELECT 1 FROM pg_catalog.pg_roles r
      WHERE r.rolname<>current_user AND NOT (r.rolname=ANY($1::pg_catalog.text[])) AND (
        r.rolsuper OR r.rolcreaterole OR r.rolreplication OR EXISTS (
          SELECT 1 FROM reach p JOIN pg_catalog.pg_roles target ON target.oid=p.roleid
          WHERE p.member=r.oid AND (target.rolname=current_user
            OR target.rolname=ANY($1::pg_catalog.text[])
            OR target.rolname=ANY($2::pg_catalog.text[])
            OR target.rolsuper OR target.rolcreaterole OR target.rolreplication)
        )
      ) LIMIT 1`,
    [administrators, dangerousPredefinedRoles],
  );
  if (unsafe.rows.length) initializationFailure("managed_untrusted_role_path_unsafe");
}

export async function verifyManagedRole(db: SchemaExecutor): Promise<void> {
  const roles = await db.query(`SELECT rolname,rolcanlogin,rolsuper,rolcreatedb,rolcreaterole,
    rolreplication,rolbypassrls,current_user=session_user AS direct_login,
    pg_catalog.has_database_privilege(current_user,pg_catalog.current_database(),'CONNECT') AS connect,
    pg_catalog.has_database_privilege(current_user,pg_catalog.current_database(),'CREATE') AS database_create,
    pg_catalog.has_schema_privilege(current_user,'public','USAGE') AS usage,
    pg_catalog.has_schema_privilege(current_user,'public','CREATE') AS create
    FROM pg_catalog.pg_roles WHERE rolname=current_user`);
  const r = roles.rows[0];
  if (
    !r ||
    !r.rolcanlogin ||
    !r.direct_login ||
    r.rolsuper ||
    r.rolcreatedb ||
    r.rolcreaterole ||
    r.rolreplication ||
    r.rolbypassrls ||
    r.database_create ||
    !r.connect ||
    !r.usage ||
    !r.create ||
    providerRoles.includes(r.rolname) ||
    /^(pg_|supabase_)/.test(r.rolname)
  ) {
    initializationFailure("managed_application_role_unsafe");
  }
  // PG17 options are per edge, not equivalent to the role's NOINHERIT attribute.
  // Even ADMIN-only incoming edges can delegate ownership access: reject all edges.
  const memberships = await db.query(`SELECT m.admin_option,m.inherit_option,m.set_option
    FROM pg_catalog.pg_auth_members m JOIN pg_catalog.pg_roles r ON r.oid=m.roleid OR r.oid=m.member
    WHERE r.rolname=current_user`);
  if (memberships.rows.length) initializationFailure("managed_application_membership_invalid");
}

/** Catalog boundary only. Never reads provider data or changes provider objects/defaults. */
export async function verifyManagedFootprint(db: SchemaExecutor): Promise<void> {
  // Reject a session explicitly configured to search user schemas ahead of pg_catalog.
  // Retain the reviewed session policy. Explicit qualification, not ordering, protects helper resolution.
  const first = (
    await db.query("SELECT (pg_catalog.current_schemas(true))[1]::pg_catalog.text AS first")
  ).rows[0]?.first;
  if (first !== "pg_catalog") initializationFailure("managed_session_search_path_unsafe");
  const server = (
    await db.query(`SELECT pg_catalog.current_setting('server_version_num')::pg_catalog.int4 / 10000 AS major,
    pg_catalog.pg_get_userbyid(datdba) AS owner FROM pg_catalog.pg_database WHERE datname=pg_catalog.current_database()`)
  ).rows[0];
  if (server?.major !== 17 || !administrators.includes(server.owner))
    initializationFailure("managed_footprint_mismatch");
  await verifyManagedRole(db);
  const actual = (
    await db.query(`SELECT nspname AS name,pg_catalog.pg_get_userbyid(nspowner) AS owner
    FROM pg_catalog.pg_namespace WHERE nspname NOT IN ('pg_catalog','information_schema','pg_toast')
    AND nspname !~ '^pg_(toast_)?temp_[0-9]+$' ORDER BY nspname`)
  ).rows;
  for (const row of actual) {
    if (row.name === "public") {
      if (!["pg_database_owner", ...administrators].includes(row.owner))
        initializationFailure("managed_schema_owner_mismatch");
    } else {
      const policy = schemas[row.name as keyof typeof schemas];
      if (!policy) initializationFailure("managed_unexpected_schema_fingerprint_review_required");
      if (row.owner !== policy.owner) initializationFailure("managed_schema_owner_mismatch");
    }
  }
  if (
    Object.entries(schemas).some(([name, p]) => p.required && !actual.some((r) => r.name === name))
  )
    initializationFailure("managed_footprint_mismatch");
  const schemaAcl = (
    await db.query(
      `SELECT n.nspname AS name,pg_catalog.pg_get_userbyid(n.nspowner) AS owner,
    CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(a.grantee) END AS grantee,
    a.privilege_type,a.is_grantable,a.grantee=(SELECT oid FROM pg_catalog.pg_roles WHERE rolname=current_user) AS app
    FROM pg_catalog.pg_namespace n CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(n.nspacl,pg_catalog.acldefault('n',n.nspowner))) a
    WHERE n.nspname=ANY($1::pg_catalog.text[])`,
      [["public", ...Object.keys(schemas)]],
    )
  ).rows;
  for (const a of schemaAcl) {
    const ownerOrAdmin = a.grantee === a.owner || administrators.includes(a.grantee);
    const applicationGrant = a.name === "public" && a.app && !a.is_grantable;
    const usage =
      a.privilege_type === "USAGE" &&
      !a.is_grantable &&
      (a.grantee === "PUBLIC" || providerRoles.includes(a.grantee));
    if (!ownerOrAdmin && !applicationGrant && !usage)
      initializationFailure("managed_schema_acl_mismatch");
  }
  // Required provider identities plus owners of enabled optional variants must exist.
  const identities = (
    await db.query(
      `SELECT rolname,rolsuper,rolcreatedb,rolcreaterole,rolreplication
    FROM pg_catalog.pg_roles WHERE rolname=ANY($1::pg_catalog.text[])`,
      [providerRoles],
    )
  ).rows;
  const required = [
    "postgres",
    "supabase_admin",
    "authenticator",
    "anon",
    "authenticated",
    "service_role",
    ...actual.filter((r) => r.name !== "public").map((r) => r.owner),
  ];
  if (
    required.some((name) => !identities.some((r) => r.rolname === name)) ||
    identities.some(
      (r) =>
        ["anon", "authenticated", "service_role", "authenticator"].includes(r.rolname) &&
        (r.rolsuper || r.rolcreatedb || r.rolcreaterole || r.rolreplication),
    )
  )
    initializationFailure("managed_provider_identity_mismatch");
  await verifyManagedRoleGraph(db);
  await verifyEngineCapabilities(db);
  await verifyManagedNamespaceAccess(db);
  const extensions = (
    await db.query(`SELECT e.extname,n.nspname,e.extversion,pg_catalog.pg_get_userbyid(e.extowner) AS owner
    FROM pg_catalog.pg_extension e JOIN pg_catalog.pg_namespace n ON n.oid=e.extnamespace ORDER BY e.extname`)
  ).rows;
  const allowedExtensions: Record<string, readonly [string, string]> = {
    plpgsql: ["pg_catalog", "1.0"],
    pgcrypto: ["extensions", "1.3"],
    "uuid-ossp": ["extensions", "1.1"],
    pg_stat_statements: ["extensions", "1.11"],
  };
  if (
    !extensions.some((e) => e.extname === "plpgsql") ||
    extensions.some((e) => {
      const expected = allowedExtensions[e.extname];
      return (
        !expected ||
        e.nspname !== expected[0] ||
        e.extversion !== expected[1] ||
        !administrators.includes(e.owner)
      );
    })
  )
    initializationFailure("managed_extension_fingerprint_review_required");
  if ((await db.query("SELECT 1 FROM pg_catalog.pg_event_trigger")).rows.length)
    initializationFailure("managed_event_trigger_fingerprint_review_required");
  // Inspect every relation, routine and type in approved provider namespaces. Names alone are insufficient.
  const objects = (
    await db.query(
      `SELECT n.nspname AS schema,pg_catalog.pg_get_userbyid(n.nspowner) AS schema_owner,
    pg_catalog.pg_get_userbyid(o.owner) AS owner FROM (
      SELECT relnamespace AS namespace,relowner AS owner FROM pg_catalog.pg_class
      UNION ALL SELECT pronamespace,proowner FROM pg_catalog.pg_proc
      UNION ALL SELECT typnamespace,typowner FROM pg_catalog.pg_type
    ) o JOIN pg_catalog.pg_namespace n ON n.oid=o.namespace WHERE n.nspname=ANY($1::pg_catalog.text[])`,
      [Object.keys(schemas)],
    )
  ).rows;
  if (objects.some((o) => o.owner !== o.schema_owner && !administrators.includes(o.owner)))
    initializationFailure("managed_provider_object_owner_mismatch");
  // Provider data API grants may exist, but no unknown principal may own/grant itself access through this boundary.
  const objectAcl = (
    await db.query(
      `SELECT pg_catalog.pg_get_userbyid(o.owner) AS owner,o.kind,
    CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(a.grantee) END AS grantee,a.is_grantable,a.privilege_type
    FROM (
      SELECT relnamespace AS namespace,relowner AS owner,relacl AS acl,'relation' AS kind FROM pg_catalog.pg_class
      UNION ALL SELECT pronamespace,proowner,proacl,'function' FROM pg_catalog.pg_proc
      UNION ALL SELECT typnamespace,typowner,typacl,'type' FROM pg_catalog.pg_type
      UNION ALL SELECT c.relnamespace,c.relowner,t.attacl,'column'
        FROM pg_catalog.pg_attribute t JOIN pg_catalog.pg_class c ON c.oid=t.attrelid
    ) o JOIN pg_catalog.pg_namespace n ON n.oid=o.namespace CROSS JOIN LATERAL pg_catalog.aclexplode(o.acl) a
    WHERE n.nspname=ANY($1::pg_catalog.text[])`,
      [Object.keys(schemas)],
    )
  ).rows;
  if (
    objectAcl.some(
      (a) =>
        a.grantee !== a.owner &&
        !administrators.includes(a.grantee) &&
        (a.is_grantable ||
          (a.grantee === "PUBLIC"
            ? !(
                (a.kind === "function" && a.privilege_type === "EXECUTE") ||
                (a.kind === "type" && a.privilege_type === "USAGE")
              )
            : !providerRoles.includes(a.grantee))),
    )
  )
    initializationFailure("managed_provider_object_acl_mismatch");
  if (
    (
      await db.query(
        `SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname=ANY($1::pg_catalog.text[]) AND p.prosecdef`,
        [Object.keys(schemas)],
      )
    ).rows.length
  )
    initializationFailure("managed_provider_definer_fingerprint_review_required");
  const defaults = (
    await db.query(`SELECT pg_catalog.pg_get_userbyid(d.defaclrole) AS owner,
    COALESCE(n.nspname,'') AS schema,d.defaclobjtype AS kind,
    CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(a.grantee) END AS grantee,
    a.privilege_type,a.is_grantable FROM pg_catalog.pg_default_acl d
    LEFT JOIN pg_catalog.pg_namespace n ON n.oid=d.defaclnamespace
    LEFT JOIN LATERAL pg_catalog.aclexplode(d.defaclacl) a ON true
    WHERE d.defaclrole<>(SELECT oid FROM pg_catalog.pg_roles WHERE rolname=current_user)`)
  ).rows;
  if (
    defaults.some(
      (d) =>
        !providerRoles.includes(d.owner) ||
        !["", "public", ...Object.keys(schemas)].includes(d.schema) ||
        !["r", "S", "f"].includes(d.kind) ||
        (d.grantee !== null &&
          d.grantee !== d.owner &&
          !administrators.includes(d.grantee) &&
          (d.is_grantable ||
            (d.grantee === "PUBLIC"
              ? d.kind !== "f" || d.privilege_type !== "EXECUTE"
              : !providerRoles.includes(d.grantee)))),
    )
  )
    initializationFailure("managed_provider_defaults_fingerprint_review_required");
}

/** Both scopes contribute: a namespace REVOKE cannot cancel a global grant. */
export async function verifyManagedDefaults(db: SchemaExecutor, fresh = false): Promise<void> {
  const unsafe = await db.query(
    `WITH owner AS (SELECT oid FROM pg_catalog.pg_roles WHERE rolname=current_user),
    kinds AS (SELECT pg_catalog.unnest(ARRAY['r','S','f']::pg_catalog."char"[]) AS kind),
    effective AS (
      SELECT k.kind,a.*,true AS global FROM owner o CROSS JOIN kinds k
      LEFT JOIN pg_catalog.pg_default_acl d ON d.defaclrole=o.oid AND d.defaclnamespace=0 AND d.defaclobjtype=k.kind
      CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(d.defaclacl,pg_catalog.acldefault(k.kind,o.oid))) a
      UNION ALL
      SELECT d.defaclobjtype,a.*,false FROM pg_catalog.pg_default_acl d JOIN owner o ON o.oid=d.defaclrole
      JOIN pg_catalog.pg_namespace n ON n.oid=d.defaclnamespace CROSS JOIN LATERAL pg_catalog.aclexplode(d.defaclacl) a
      WHERE n.nspname='public' AND d.defaclobjtype IN ('r','S','f')
    ) SELECT 1 FROM effective e,owner o WHERE e.grantee<>o.oid
      AND NOT ($1::pg_catalog.bool AND e.kind='f' AND e.global AND e.grantee=0 AND
        e.privilege_type='EXECUTE' AND NOT e.is_grantable AND NOT EXISTS (
          SELECT 1 FROM pg_catalog.pg_default_acl d WHERE d.defaclrole=o.oid AND d.defaclnamespace=0 AND d.defaclobjtype='f'))`,
    [fresh],
  );
  if (unsafe.rows.length) initializationFailure("managed_default_privileges_invalid");
}

export async function verifyManagedApplication(db: SchemaExecutor): Promise<void> {
  const owner = await db.query(`SELECT 1 FROM (
    SELECT relowner AS owner FROM pg_catalog.pg_class WHERE relnamespace='public'::pg_catalog.regnamespace
    UNION ALL SELECT proowner FROM pg_catalog.pg_proc WHERE pronamespace='public'::pg_catalog.regnamespace
    UNION ALL SELECT typowner FROM pg_catalog.pg_type WHERE typnamespace='public'::pg_catalog.regnamespace
  ) o WHERE owner<>(SELECT oid FROM pg_catalog.pg_roles WHERE rolname=current_user)`);
  if (owner.rows.length) initializationFailure("managed_application_owner_mismatch");
  const acl = await db.query(`SELECT 1 FROM (
    SELECT c.relowner AS owner,a.grantee FROM pg_catalog.pg_class c
      CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(c.relacl,pg_catalog.acldefault(CASE WHEN c.relkind='S' THEN 'S' ELSE 'r' END::pg_catalog."char",c.relowner))) a
      WHERE c.relnamespace='public'::pg_catalog.regnamespace AND c.relkind IN ('r','p','S','v','m','f')
    UNION ALL SELECT c.relowner,a.grantee FROM pg_catalog.pg_attribute t JOIN pg_catalog.pg_class c ON c.oid=t.attrelid
      CROSS JOIN LATERAL pg_catalog.aclexplode(t.attacl) a WHERE c.relnamespace='public'::pg_catalog.regnamespace
    UNION ALL SELECT p.proowner,a.grantee FROM pg_catalog.pg_proc p
      CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) a WHERE p.pronamespace='public'::pg_catalog.regnamespace
  ) a WHERE grantee<>owner`);
  if (acl.rows.length) initializationFailure("managed_application_acl_mismatch");
  // NULL ACL and explicit owner-only ACL are equal only with the same effective owner privileges.
  const missingOwnerPrivileges = await db.query(`SELECT 1 FROM (
    SELECT relowner AS owner,relacl AS acl,'S'::pg_catalog."char" AS kind FROM pg_catalog.pg_class
      WHERE relnamespace='public'::pg_catalog.regnamespace AND relkind='S'
    UNION ALL SELECT proowner,proacl,'f'::pg_catalog."char" FROM pg_catalog.pg_proc WHERE pronamespace='public'::pg_catalog.regnamespace
  ) o CROSS JOIN LATERAL pg_catalog.aclexplode(pg_catalog.acldefault(o.kind,o.owner)) expected
    WHERE expected.grantee=o.owner AND NOT EXISTS (
      SELECT 1 FROM pg_catalog.aclexplode(COALESCE(o.acl,pg_catalog.acldefault(o.kind,o.owner))) actual
      WHERE actual.grantee=o.owner AND actual.privilege_type=expected.privilege_type)`);
  if (missingOwnerPrivileges.rows.length) initializationFailure("managed_application_acl_mismatch");
  // Only the baseline's table row types (and their arrays) belong in public.
  const types = await db.query(`SELECT 1 FROM pg_catalog.pg_type t WHERE t.typnamespace='public'::pg_catalog.regnamespace
    AND NOT (t.typtype='c' AND t.typrelid IN (SELECT oid FROM pg_catalog.pg_class WHERE relkind='r'))
    AND NOT (t.typelem IN (SELECT oid FROM pg_catalog.pg_type WHERE typtype='c' AND typrelid IN
      (SELECT oid FROM pg_catalog.pg_class WHERE relkind='r')) AND t.typlen=-1 AND t.typcategory='A')`);
  if (types.rows.length) initializationFailure("managed_application_type_mismatch");
  await verifyManagedDefaults(db);
  await verifyManagedEffectiveAccess(db);
}
