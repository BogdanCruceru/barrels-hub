import { createHash, randomUUID } from "node:crypto";
import { ConfigService } from "@nestjs/config";
import { Pool } from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PostgresTestHarness } from "../../test/postgres-test-harness";
import { FirstAdministratorService } from "../auth/first-administrator.service";
import { DatabaseService } from "./database.service";
import {
  APPLICATION_TABLES,
  assertZeroOperationalRows,
  readMetadataContract,
} from "./database-initialization";
import { validateBinding, type CleanTargetBinding } from "./clean-target";
import { validateBootstrapBinding } from "./first-administrator-guard";
import {
  parseProviderProfile,
  verifyManagedApplication,
  verifyManagedDefaults,
  verifyManagedFootprint,
  verifyManagedRole,
} from "./managed-clean-profile";
import type { SchemaExecutor } from "./schema-contract";
import { readSchemaContract } from "./schema-contract";
import metadata from "./initialization-v17.contracts.json";

const source = process.env.BH103_MANAGED_CLEAN_POSTGRES_URL;
const harness = new PostgresTestHarness({
  allowRemote: false,
  prefixRoot: "bh103_managed",
  sourceConnectionString: source,
});
const quote = (value: string) => '"' + value.replaceAll('"', '""') + '"';
const internal = (db: DatabaseService) =>
  db as unknown as {
    initializationPhase(phase: string): Promise<void>;
    bootstrapPhase(phase: string): Promise<void>;
  };
const asExecutor = (pool: Pool): SchemaExecutor => ({
  query: (sql, values) => pool.query(sql, values ? [...values] : undefined),
  exec: async (sql) => {
    await pool.query(sql);
  },
});

/** Deliberately synthetic candidate. Requires a separate owned local superuser test cluster. */
async function fixture(managed = true) {
  await harness.ensureDisposableClusterRoles();
  const root = new Pool({ connectionString: source });
  const evidence = (
    await root.query(`SELECT current_setting('bh103.disposable_cluster',true) AS marker,
    current_setting('server_version_num')::int / 10000 AS major,rolsuper FROM pg_roles WHERE rolname=current_user`)
  ).rows[0];
  if (evidence?.marker !== "on" || evidence.major !== 17 || !evidence.rolsuper) {
    await root.end();
    throw new Error("managed_test_owned_pg17_superuser_required");
  }
  const fixturePassword = randomUUID();
  const role = "bh_app_" + randomUUID().replaceAll("-", "");
  const created = await harness.createDatabase("bh103_managed_policy");
  const admin = new Pool({ connectionString: created.connectionString });
  const handles: DatabaseService[] = [];
  const roleCleanup: string[] = [];
  const extraRoles: string[] = [];
  const close = async () => {
    await admin.end();
    await harness.closeAndDrop(created, handles);
    for (const sql of roleCleanup.reverse()) await root.query(sql);
    for (const name of extraRoles.reverse()) await root.query(`DROP ROLE ${quote(name)}`);
    await root.query(`DROP ROLE ${quote(role)}`);
    await root.end();
  };
  try {
    await root.query(
      `CREATE ROLE ${quote(role)} LOGIN PASSWORD '${fixturePassword}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT`,
    );
    // Fixed provider identities live only in this disposable cluster; never altered after creation.
    for (const name of [
      "supabase_admin",
      "supabase_auth_admin",
      "supabase_storage_admin",
      "authenticator",
      "service_role",
    ])
      if (!(await root.query("SELECT 1 FROM pg_roles WHERE rolname=$1", [name])).rows.length)
        await root.query(`CREATE ROLE ${quote(name)} NOLOGIN`);
    await admin.query(`GRANT USAGE,CREATE ON SCHEMA public TO ${quote(role)}`);
    if (managed)
      await admin.query(`
      CREATE SCHEMA auth AUTHORIZATION supabase_auth_admin;
      CREATE SCHEMA storage AUTHORIZATION supabase_storage_admin;
      CREATE SCHEMA extensions AUTHORIZATION postgres;
      CREATE SCHEMA graphql AUTHORIZATION supabase_admin;
      CREATE SCHEMA graphql_public AUTHORIZATION supabase_admin;
      CREATE SCHEMA realtime AUTHORIZATION supabase_admin;
      CREATE SCHEMA vault AUTHORIZATION supabase_admin;
      CREATE TABLE auth.synthetic_provider_object (id integer PRIMARY KEY);
      ALTER TABLE auth.synthetic_provider_object OWNER TO supabase_auth_admin;
      CREATE FUNCTION storage.synthetic_provider_function() RETURNS integer LANGUAGE sql AS 'SELECT 1';
      ALTER FUNCTION storage.synthetic_provider_function() OWNER TO supabase_storage_admin;
      ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO service_role;
      ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO anon,authenticated,service_role;
      ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO service_role;
      ALTER DEFAULT PRIVILEGES FOR ROLE postgres GRANT SELECT ON TABLES TO anon;
      ALTER DEFAULT PRIVILEGES FOR ROLE supabase_auth_admin IN SCHEMA auth GRANT SELECT ON TABLES TO authenticated;
    `);
    const url = new URL(created.connectionString);
    url.username = role;
    url.password = fixturePassword;
    const settings = {
      DATA_STORE: "postgres",
      DATABASE_URL: url.toString(),
      DEMO_USERS_ENABLED: "false",
      ...(managed ? { DATABASE_PROVIDER_PROFILE: "supabase-clean-v1" } : {}),
    };
    const make = (extra: Record<string, unknown> = {}) => {
      const db = new DatabaseService(new ConfigService({ ...settings, ...extra }));
      handles.push(db);
      return db;
    };
    const identity = (
      await admin.query("SELECT host(inet_server_addr()) AS address,inet_server_port() AS port")
    ).rows[0];
    const binding: CleanTargetBinding = {
      engine: "postgres",
      user: role,
      database: created.databaseName,
      serverAddress: identity.address,
      serverPort: identity.port,
      initializationId: randomUUID(),
      exclusiveProvisioning: true,
      ...(managed ? { providerProfile: "supabase-clean-v1" as const } : {}),
    };
    const app = new Pool({ connectionString: url.toString() });
    const db = make();
    return {
      admin,
      app,
      db,
      role,
      binding,
      make,
      config: new ConfigService(settings),
      roleChange: async (sql: string, undo: string) => {
        await admin.query(sql);
        roleCleanup.push(undo);
      },
      extraRole: async (login = false) => {
        const name = "bh_other_" + randomUUID().replaceAll("-", "");
        await admin.query(`CREATE ROLE ${quote(name)} ${login ? "LOGIN" : "NOLOGIN"}`);
        extraRoles.push(name);
        return name;
      },
      cleanup: async () => {
        await app.end();
        await close();
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}
type Fixture = Awaited<ReturnType<typeof fixture>>;
async function providerSnapshot(f: Fixture) {
  const queries = [
    `SELECT oid,rolname,rolsuper,rolinherit,rolcreaterole,rolcreatedb,rolcanlogin,
      rolreplication,rolconnlimit,rolvaliduntil,rolbypassrls,rolconfig
      FROM pg_catalog.pg_roles ORDER BY oid`,
    `SELECT to_jsonb(n) AS row FROM pg_namespace n WHERE nspname NOT LIKE 'pg_%' ORDER BY oid`,
    `SELECT to_jsonb(c) AS row FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname IN ('auth','storage','extensions','graphql','graphql_public','realtime','vault') ORDER BY c.oid`,
    `SELECT to_jsonb(p) AS row FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname IN ('auth','storage','extensions','graphql','graphql_public','realtime','vault') ORDER BY p.oid`,
    `SELECT to_jsonb(t) AS row FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace
      WHERE n.nspname IN ('auth','storage','extensions','graphql','graphql_public','realtime','vault') ORDER BY t.oid`,
    `SELECT to_jsonb(d) AS row FROM pg_default_acl d WHERE defaclrole<>(SELECT oid FROM pg_roles WHERE rolname=$1) ORDER BY oid`,
    `SELECT to_jsonb(m) AS row FROM pg_auth_members m ORDER BY oid`,
    `SELECT to_jsonb(e) AS row FROM pg_extension e ORDER BY oid`,
    `SELECT to_jsonb(e) AS row FROM pg_event_trigger e ORDER BY oid`,
  ];
  const values = [];
  for (const sql of queries)
    values.push((await f.admin.query(sql, sql.includes("$1") ? [f.role] : undefined)).rows);
  return createHash("sha256").update(JSON.stringify(values)).digest("hex");
}
async function publicCount(f: Fixture) {
  return (
    await f.admin.query(
      `SELECT count(*)::int AS n FROM pg_class WHERE relnamespace='public'::regnamespace`,
    )
  ).rows[0].n;
}
const account = () => ({
  displayName: "Synthetic Administrator",
  employeeCode: "SYNTHETIC.ADMIN",
  secret: Array.from({ length: 4 }, (_, i) => String(i + 3)).join(""),
});

describe("explicit provider selector", () => {
  it.each([
    null,
    "",
    "SUPABASE-CLEAN-V1",
    " supabase-clean-v1",
    "supabase-clean-v1 ",
    "other",
    true,
    {},
  ])("rejects malformed selector %j without normalization", (value) => {
    expect(() => parseProviderProfile(value)).toThrow("managed_profile_invalid");
  });
  it("preserves absent profile and accepts only the literal managed selector", () => {
    expect(parseProviderProfile(undefined)).toBeUndefined();
    expect(parseProviderProfile("supabase-clean-v1")).toBe("supabase-clean-v1");
  });
  it("rejects explicit undefined binding profile and PGlite managed binding", () => {
    const binding = {
      engine: "pglite",
      directory: "C:\\synthetic",
      initializationId: randomUUID(),
      exclusiveProvisioning: true,
      providerProfile: undefined,
    };
    expect(() => validateBinding(binding as unknown as CleanTargetBinding, "pglite")).toThrow(
      "managed_profile_invalid",
    );
    expect(() =>
      validateBootstrapBinding({ ...binding, providerProfile: "supabase-clean-v1" }, "pglite"),
    ).toThrow("first_admin_binding_invalid");
  });
});

describe.skipIf(!harness.target.allowed)(
  "candidate managed CLEAN PostgreSQL 17 (not real Supabase certification)",
  () => {
    let f: Fixture;
    afterEach(async () => {
      vi.restoreAllMocks();
      await f?.cleanup();
    }, 60_000);
    const start = async (managed = true) => {
      f = await fixture(managed);
      return f;
    };

    it("6A.4 original F1: provider overload cannot hide database CREATE", async () => {
      const f = await start();
      await f.admin.query(`GRANT USAGE ON SCHEMA extensions TO PUBLIC;
        CREATE FUNCTION extensions.has_database_privilege(name,name,text) RETURNS boolean
        LANGUAGE sql IMMUTABLE AS $$ SELECT $3 = 'CONNECT' $$;
        GRANT CREATE ON DATABASE ${quote(f.binding.engine === "postgres" ? f.binding.database : "")} TO ${quote(f.role)};
        ALTER ROLE ${quote(f.role)} SET search_path=pg_catalog,public,extensions`);
      const privileges = (await f.app.query(`SELECT
        pg_catalog.has_database_privilege(current_user,current_database(),'CREATE') AS canonical,
        has_database_privilege(current_user,current_database(),'CREATE') AS shadowed`)).rows[0];
      expect(privileges).toEqual({ canonical: true, shadowed: false });
      const before = await providerSnapshot(f);
      await expect(f.db.initializeClean(f.binding)).rejects.toMatchObject({ code: "managed_application_role_unsafe" });
      expect(await publicCount(f)).toBe(0);
      expect(await providerSnapshot(f)).toBe(before);
    });

    it("6A.4 original F2: service_role implicit data privileges fail before DDL", async () => {
      const f = await start();
      await f.roleChange(
        "GRANT pg_read_all_data,pg_write_all_data,pg_maintain TO service_role",
        "REVOKE pg_read_all_data,pg_write_all_data,pg_maintain FROM service_role",
      );
      const before = await providerSnapshot(f);
      await expect(f.db.initializeClean(f.binding)).rejects.toMatchObject({ code: "managed_untrusted_role_path_unsafe" });
      expect(await publicCount(f)).toBe(0);
      expect(await providerSnapshot(f)).toBe(before);
    });

    it.each([
      "pg_read_all_data", "pg_write_all_data", "pg_maintain",
      "pg_read_server_files", "pg_write_server_files", "pg_execute_server_program",
    ])("6A.4B F2 pre-DDL: service_role capability %s is refused without repair", async (role) => {
      const f = await start();
      await f.roleChange(`GRANT ${quote(role)} TO service_role`, `REVOKE ${quote(role)} FROM service_role`);
      const before = await providerSnapshot(f);
      await expect(f.db.initializeClean(f.binding)).rejects.toMatchObject({ code: "managed_untrusted_role_path_unsafe" });
      expect(await publicCount(f)).toBe(0);
      expect(await providerSnapshot(f)).toBe(before);
    });

    it.each([
      ["service_role", "INHERIT TRUE, SET FALSE, ADMIN FALSE"],
      ["authenticated", "INHERIT FALSE, SET TRUE, ADMIN FALSE"],
      ["service_role", "INHERIT FALSE, SET FALSE, ADMIN TRUE"],
      ["authenticated", "INHERIT FALSE, SET FALSE, ADMIN FALSE"],
    ])("6A.4B F2 pre-DDL: transitive %s path with %s is refused", async (client, options) => {
      const f = await start();
      const middle = await f.extraRole();
      const upper = await f.extraRole();
      await f.admin.query(`GRANT pg_read_all_data TO ${quote(upper)} WITH ${options};
        GRANT ${quote(upper)} TO ${quote(middle)} WITH ${options};
        GRANT ${quote(middle)} TO ${quote(client)} WITH ${options}`);
      const before = await providerSnapshot(f);
      await expect(f.db.initializeClean(f.binding)).rejects.toMatchObject({ code: "managed_untrusted_role_path_unsafe" });
      expect(await publicCount(f)).toBe(0);
      expect(await providerSnapshot(f)).toBe(before);
    });

    it("6A.4B F2 pre-DDL: application owner chain remains refused", async () => {
      const f = await start();
      const middle = await f.extraRole();
      await f.admin.query(`GRANT ${quote(f.role)} TO ${quote(middle)} WITH INHERIT FALSE, SET TRUE;
        GRANT ${quote(middle)} TO authenticated WITH INHERIT FALSE, SET TRUE`);
      const before = await providerSnapshot(f);
      await expect(f.db.initializeClean(f.binding)).rejects.toMatchObject({ code: "managed_application_membership_invalid" });
      expect(await publicCount(f)).toBe(0);
      expect(await providerSnapshot(f)).toBe(before);
    });

    it.each([
      ["pg_read_all_data", "SELECT"], ["pg_write_all_data", "UPDATE"], ["pg_maintain", "MAINTAIN"],
    ])("6A.4B F2 drift: %s is refused by objects, startup, repeat and bootstrap", async (role, privilege) => {
      const f = await start();
      await f.db.initializeClean(f.binding);
      await f.roleChange(`GRANT ${quote(role)} TO service_role`, `REVOKE ${quote(role)} FROM service_role`);
      const before = await providerSnapshot(f);
      for (const table of ["users", "schema_initialization", "schema_migrations"])
        expect((await f.app.query(`SELECT pg_catalog.has_table_privilege('service_role',$1,$2) AS allowed`, [`public.${table}`, privilege])).rows[0].allowed).toBe(true);
      expect((await f.app.query(`SELECT 1 FROM pg_catalog.pg_class c CROSS JOIN LATERAL pg_catalog.aclexplode(c.relacl) a
        WHERE c.relnamespace='public'::pg_catalog.regnamespace AND a.grantee<>c.relowner`)).rows).toEqual([]);
      // Invoke the object phase independently: this proves canonical detection without the graph gate.
      await expect(verifyManagedApplication(asExecutor(f.app))).rejects.toMatchObject({ code: "managed_effective_table_privilege_unsafe" });
      await expect(f.make().onModuleInit()).rejects.toMatchObject({ code: "managed_untrusted_role_path_unsafe" });
      await expect(f.make().initializeClean(f.binding)).rejects.toMatchObject({ code: "managed_untrusted_role_path_unsafe" });
      await expect(new FirstAdministratorService(f.make(), f.config).bootstrap(f.binding, account())).rejects.toMatchObject({ code: "first_admin_precondition_failed" });
      expect((await f.app.query("SELECT (SELECT count(*) FROM users)::int AS users,(SELECT count(*) FROM audit_events)::int AS audit")).rows[0]).toEqual({ users: 0, audit: 0 });
      expect(await providerSnapshot(f)).toBe(before);
    });

    it.each([true, false])("6A.4B F2 unknown LOGIN=%s: indirect effective table access is never ignored", async (login) => {
      const f = await start();
      await f.db.initializeClean(f.binding);
      const unknown = await f.extraRole(login);
      const group = await f.extraRole();
      await f.admin.query(`GRANT pg_read_all_data TO ${quote(group)};
        GRANT ${quote(group)} TO ${quote(unknown)} WITH INHERIT TRUE, SET FALSE`);
      const before = await providerSnapshot(f);
      expect((await f.app.query("SELECT pg_catalog.has_table_privilege($1,'public.users','SELECT') AS allowed", [unknown])).rows[0].allowed).toBe(true);
      expect((await f.app.query("SELECT pg_catalog.has_any_column_privilege($1,'public.users','SELECT') AS allowed", [unknown])).rows[0].allowed).toBe(true);
      await expect(verifyManagedApplication(asExecutor(f.app))).rejects.toMatchObject({ code: "managed_effective_table_privilege_unsafe" });
      await expect(f.make().onModuleInit()).rejects.toMatchObject({ code: "managed_untrusted_role_path_unsafe" });
      expect(await providerSnapshot(f)).toBe(before);
    });

    it.each(["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER", "MAINTAIN"])(
      "6A.4B F2 table/metadata privilege %s: unknown explicit access fails", async (privilege) => {
        const f = await start();
        await f.db.initializeClean(f.binding);
        const unknown = await f.extraRole();
        await f.admin.query(`GRANT ${privilege} ON public.users,public.schema_initialization,public.schema_migrations TO ${quote(unknown)}`);
        const before = await providerSnapshot(f);
        for (const table of ["users", "schema_initialization", "schema_migrations"])
          expect((await f.app.query("SELECT pg_catalog.has_table_privilege($1,$2,$3) AS allowed", [unknown, `public.${table}`, privilege])).rows[0].allowed).toBe(true);
        await expect(f.make().onModuleInit()).rejects.toMatchObject({ code: "managed_application_acl_mismatch" });
        expect(await providerSnapshot(f)).toBe(before);
      },
    );

    it.each(["SELECT", "INSERT", "UPDATE", "REFERENCES"])("6A.4B F2 column %s via unknown group fails", async (privilege) => {
      const f = await start();
      await f.db.initializeClean(f.binding);
      const group = await f.extraRole();
      const unknown = await f.extraRole(true);
      await f.admin.query(`GRANT ${privilege}(id) ON public.users TO ${quote(group)};
        GRANT ${quote(group)} TO ${quote(unknown)}`);
      const before = await providerSnapshot(f);
      expect((await f.app.query("SELECT pg_catalog.has_table_privilege($1,'public.users',$2) AS table_access,pg_catalog.has_any_column_privilege($1,'public.users',$2) AS column_access", [unknown, privilege])).rows[0]).toEqual({ table_access: false, column_access: true });
      await expect(verifyManagedApplication(asExecutor(f.app))).rejects.toMatchObject({ code: "managed_application_acl_mismatch" });
      expect(await providerSnapshot(f)).toBe(before);
    });

    it.each(["USAGE", "SELECT", "UPDATE"])("6A.4B F2 sequence %s via unknown group fails", async (privilege) => {
      const f = await start();
      await f.db.initializeClean(f.binding);
      const group = await f.extraRole();
      const unknown = await f.extraRole(true);
      await f.admin.query(`GRANT ${privilege} ON SEQUENCE public.task_code_seq TO ${quote(group)};
        GRANT ${quote(group)} TO ${quote(unknown)}`);
      const before = await providerSnapshot(f);
      expect((await f.app.query("SELECT pg_catalog.has_sequence_privilege($1,'public.task_code_seq',$2) AS allowed", [unknown, privilege])).rows[0].allowed).toBe(true);
      await expect(verifyManagedApplication(asExecutor(f.app))).rejects.toMatchObject({ code: "managed_application_acl_mismatch" });
      expect(await providerSnapshot(f)).toBe(before);
    });

    it.each([["pg_read_all_data", "SELECT"], ["pg_write_all_data", "UPDATE"]])(
      "6A.4B F2 sequence-only object phase detects implicit %s access", async (role, privilege) => {
        const f = await start();
        await f.app.query("ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC; CREATE SEQUENCE public.synthetic_sequence");
        const unknown = await f.extraRole();
        await f.admin.query(`GRANT ${quote(role)} TO ${quote(unknown)}`);
        const before = await providerSnapshot(f);
        expect((await f.app.query("SELECT pg_catalog.has_sequence_privilege($1,'public.synthetic_sequence',$2) AS allowed", [unknown, privilege])).rows[0].allowed).toBe(true);
        await expect(verifyManagedApplication(asExecutor(f.app))).rejects.toMatchObject({ code: "managed_effective_sequence_privilege_unsafe" });
        expect(await providerSnapshot(f)).toBe(before);
      },
    );

    it.each(["PUBLIC", "service_role", "pg_monitor"])("6A.4B F2 function EXECUTE for %s fails", async (grantee) => {
      const f = await start();
      await f.db.initializeClean(f.binding);
      await f.admin.query(`GRANT EXECUTE ON FUNCTION public.schema_initialization_immutable() TO ${grantee === "PUBLIC" ? "PUBLIC" : quote(grantee)}`);
      const before = await providerSnapshot(f);
      await expect(verifyManagedApplication(asExecutor(f.app))).rejects.toMatchObject({ code: "managed_application_acl_mismatch" });
      expect(await providerSnapshot(f)).toBe(before);
    });

    it("6A.4B F2 function-only phase detects implicit unknown administrator access", async () => {
      const f = await start();
      await f.app.query("ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC; CREATE FUNCTION public.synthetic_function() RETURNS integer LANGUAGE sql AS 'SELECT 1'");
      const unknown = await f.extraRole();
      await f.admin.query(`ALTER ROLE ${quote(unknown)} SUPERUSER`);
      const before = await providerSnapshot(f);
      await expect(verifyManagedApplication(asExecutor(f.app))).rejects.toMatchObject({ code: "managed_effective_function_privilege_unsafe" });
      expect(await providerSnapshot(f)).toBe(before);
    });

    it.each(["PUBLIC", "service_role", "unknown", "group"])("6A.4B F2 pre-DDL public CREATE for %s fails", async (kind) => {
      const f = await start();
      const grantee = kind === "unknown" || kind === "group" ? await f.extraRole(kind === "unknown") : kind;
      await f.admin.query(`GRANT CREATE ON SCHEMA public TO ${grantee === "PUBLIC" ? "PUBLIC" : quote(grantee)}`);
      if (kind === "group") await f.admin.query(`GRANT ${quote(grantee)} TO authenticated WITH INHERIT FALSE, SET TRUE`);
      const before = await providerSnapshot(f);
      await expect(f.db.initializeClean(f.binding)).rejects.toMatchObject({ code: "managed_schema_acl_mismatch" });
      expect(await publicCount(f)).toBe(0);
      expect(await providerSnapshot(f)).toBe(before);
    });

    it("6A.4B F2 safe: approved admins, engine capabilities and monitoring do not cause false rejection", async () => {
      const f = await start();
      const monitor = await f.extraRole(true);
      await f.extraRole();
      await f.admin.query(`GRANT pg_monitor TO ${quote(monitor)}`);
      await f.roleChange("ALTER ROLE supabase_admin SUPERUSER", "ALTER ROLE supabase_admin NOSUPERUSER");
      await f.roleChange("GRANT pg_read_all_data,pg_write_all_data,pg_maintain TO supabase_admin", "REVOKE pg_read_all_data,pg_write_all_data,pg_maintain FROM supabase_admin");
      const before = await providerSnapshot(f);
      expect(await f.db.initializeClean(f.binding)).toEqual({ status: "INITIALIZED" });
      await verifyManagedApplication(asExecutor(f.app));
      await f.make().onModuleInit();
      expect(await f.make().initializeClean(f.binding)).toEqual({ status: "ALREADY_INITIALIZED" });
      for (const admin of ["postgres", "supabase_admin"])
        expect((await f.app.query("SELECT pg_catalog.has_table_privilege($1,'public.users','SELECT,UPDATE,MAINTAIN') AS allowed", [admin])).rows[0].allowed).toBe(true);
      await new FirstAdministratorService(f.make(), f.config).bootstrap(f.binding, account());
      expect((await f.app.query("SELECT (SELECT count(*) FROM users)::int AS users,(SELECT count(*) FROM audit_events)::int AS audit")).rows[0]).toEqual({ users: 1, audit: 1 });
      expect(await providerSnapshot(f)).toBe(before);
    });

    it.each(["SUPERUSER", "CREATEROLE", "REPLICATION"])("6A.4B F2 pre-DDL unknown NOLOGIN %s is refused", async (attribute) => {
      const f = await start();
      const unknown = await f.extraRole();
      await f.admin.query(`ALTER ROLE ${quote(unknown)} ${attribute}`);
      const before = await providerSnapshot(f);
      await expect(f.db.initializeClean(f.binding)).rejects.toMatchObject({ code: "managed_untrusted_role_path_unsafe" });
      expect(await publicCount(f)).toBe(0);
      expect(await providerSnapshot(f)).toBe(before);
    });

    it.each(["pg_database_owner", "pg_read_all_data", "pg_write_all_data", "pg_maintain"])(
      "6A.4B F2 engine identity: PostgreSQL protects %s attributes", async (role) => {
        const f = await start();
        const before = await providerSnapshot(f);
        await expect(f.admin.query(`ALTER ROLE ${quote(role)} LOGIN`)).rejects.toMatchObject({ code: "42939" });
        await verifyManagedFootprint(asExecutor(f.app));
        expect(await providerSnapshot(f)).toBe(before);
      },
    );

    it("6A.4B F2 engine capability accounting never permits explicit non-owner ACLs", async () => {
      const f = await start();
      await f.db.initializeClean(f.binding);
      await f.admin.query("GRANT SELECT ON public.users TO pg_read_all_data");
      await expect(f.make().onModuleInit()).rejects.toMatchObject({ code: "managed_application_acl_mismatch" });
    });

    it("6A.4B F1: effective-access helper lookalikes cannot affect canonical checks", async () => {
      const f = await start();
      for (const helper of ["has_table_privilege", "has_any_column_privilege", "has_sequence_privilege", "has_function_privilege"])
        await f.admin.query(`CREATE FUNCTION extensions.${helper}(oid,oid,text) RETURNS boolean
          LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic_lookalike_called'; END $$`);
      await f.admin.query(`CREATE FUNCTION extensions.unnest(text[]) RETURNS SETOF text
        LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic_lookalike_called'; END $$;
        GRANT USAGE ON SCHEMA extensions TO PUBLIC;
        ALTER ROLE ${quote(f.role)} SET search_path=pg_catalog,public,extensions`);
      expect(await f.db.initializeClean(f.binding)).toEqual({ status: "INITIALIZED" });
      await f.roleChange("GRANT pg_read_all_data TO service_role", "REVOKE pg_read_all_data FROM service_role");
      const before = await providerSnapshot(f);
      await expect(verifyManagedApplication(asExecutor(f.app))).rejects.toMatchObject({ code: "managed_effective_table_privilege_unsafe" });
      expect(await providerSnapshot(f)).toBe(before);
    });

    it("6A.4A F1: public lookalike cannot affect database privilege rejection", async () => {
      const f = await start();
      await f.admin.query(`CREATE FUNCTION public.has_database_privilege(name,name,text) RETURNS boolean
        LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic_lookalike_called'; END $$;
        GRANT CREATE ON DATABASE ${quote(f.binding.engine === "postgres" ? f.binding.database : "")} TO ${quote(f.role)};
        ALTER ROLE ${quote(f.role)} SET search_path=pg_catalog,public`);
      await expect(f.db.initializeClean(f.binding)).rejects.toMatchObject({ code: "managed_application_role_unsafe" });
      expect(await publicCount(f)).toBe(0);
    });

    it.each([
      ["public", "USAGE"], ["public", "CREATE"],
      ["extensions", "USAGE"], ["extensions", "CREATE"],
    ])("6A.4A F1: %s lookalike cannot supply missing schema %s", async (namespace, privilege) => {
      const f = await start();
      await f.admin.query(`GRANT USAGE ON SCHEMA extensions TO PUBLIC;
        CREATE FUNCTION ${quote(namespace)}.has_schema_privilege(name,name,text) RETURNS boolean
        LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic_lookalike_called'; END $$;
        REVOKE ${privilege} ON SCHEMA public FROM ${quote(f.role)};
        ${privilege === "USAGE" ? "REVOKE USAGE ON SCHEMA public FROM PUBLIC;" : ""}
        ALTER ROLE ${quote(f.role)} SET search_path=pg_catalog,public,extensions`);
      expect((await f.app.query("SELECT pg_catalog.has_schema_privilege(current_user,'public',$1) AS allowed", [privilege])).rows[0].allowed).toBe(false);
      await expect(verifyManagedRole(asExecutor(f.app))).rejects.toMatchObject({ code: "managed_application_role_unsafe" });
      // The initializer's earlier canonical receipt lookup itself needs public USAGE.
      await expect(f.db.initializeClean(f.binding)).rejects.toMatchObject({
        code: privilege === "USAGE" ? "42501" : "managed_application_role_unsafe",
      });
      expect(await publicCount(f)).toBe(0);
    });

    it.each(["public", "extensions"])("6A.4A F1: %s array helper cannot hide unsafe creator defaults", async (namespace) => {
      const f = await start();
      await f.admin.query(`GRANT USAGE ON SCHEMA extensions TO PUBLIC;
        CREATE FUNCTION ${quote(namespace)}.unnest(pg_catalog."char"[]) RETURNS SETOF pg_catalog."char"
        LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic_lookalike_called'; END $$;
        ALTER ROLE ${quote(f.role)} SET search_path=pg_catalog,public,extensions`);
      await f.app.query("ALTER DEFAULT PRIVILEGES GRANT SELECT ON TABLES TO anon");
      await expect(f.db.initializeClean(f.binding)).rejects.toMatchObject({ code: "managed_default_privileges_invalid" });
      expect(await publicCount(f)).toBe(0);
    });

    it.each(["public", "extensions"])("6A.4A F1: %s catalog helper lookalikes never execute", async (namespace) => {
      const f = await start();
      // All helper signatures are fixed synthetic source, never operator input.
      const helpers = [
        ["current_setting(text)", "text"],
        ["pg_get_userbyid(oid)", "name"],
        ["acldefault(pg_catalog.\"char\",oid)", "aclitem[]"],
        ["aclexplode(aclitem[])", "TABLE(grantor oid,grantee oid,privilege_type text,is_grantable boolean)"],
        ["format_type(oid,integer)", "text"],
        ["pg_get_expr(pg_node_tree,oid)", "text"],
        ["pg_get_constraintdef(oid)", "text"],
        ["pg_get_indexdef(oid)", "text"],
        ["pg_get_triggerdef(oid)", "text"],
        ["pg_get_ruledef(oid)", "text"],
        ["format(text,text)", "text"],
      ];
      for (const [signature, returns] of helpers)
        await f.admin.query(`CREATE FUNCTION ${quote(namespace)}.${signature} RETURNS ${returns}
          LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic_lookalike_called'; END $$`);
      await f.admin.query(`GRANT USAGE ON SCHEMA extensions TO PUBLIC;
        ALTER ROLE ${quote(f.role)} SET search_path=pg_catalog,public,extensions`);
      const before = await providerSnapshot(f);
      if (namespace === "public") {
        await expect(f.db.initializeClean(f.binding)).rejects.toMatchObject({ code: "clean_target_not_pristine" });
      } else {
        expect(await f.db.initializeClean(f.binding)).toEqual({ status: "INITIALIZED" });
        await f.make().onModuleInit();
        expect(await f.make().initializeClean(f.binding)).toEqual({ status: "ALREADY_INITIALIZED" });
      }
      expect(await providerSnapshot(f)).toBe(before);
    });

    it("A: standalone dedicated LOGIN initialization and restart remain supported", async () => {
      const f = await start(false);
      await f.db.initializeClean(f.binding);
      await f.make().onModuleInit();
      expect((await f.db.schemaState()).origin).toBe("CLEAN_BASELINE");
    });
    it("B,H,I,J,K,L,M,N,Q,R,S,AL: owner-only initialization, exact repeat, startup and unchanged provider state", async () => {
      const f = await start();
      const before = await providerSnapshot(f);
      expect(await f.db.initializeClean(f.binding)).toEqual({ status: "INITIALIZED" });
      expect(await providerSnapshot(f)).toBe(before);
      await verifyManagedApplication(asExecutor(f.app));
      expect(await readMetadataContract(asExecutor(f.app))).toEqual(metadata.postgres);
      await assertZeroOperationalRows(asExecutor(f.app));
      expect((await f.app.query("SELECT version FROM schema_migrations")).rows).toEqual([
        { version: 17 }, { version: 18 }, { version: 19 }, { version: 20 }, { version: 21 }, { version: 22 }, { version: 23 },
      ]);
      expect(await f.make().initializeClean(f.binding)).toEqual({ status: "ALREADY_INITIALIZED" });
      await expect(
        f.make().initializeClean({ ...f.binding, initializationId: randomUUID() }),
      ).rejects.toMatchObject({ code: "clean_initialization_identity_conflict" });
      for (const sql of [
        "DELETE FROM schema_initialization",
        "UPDATE schema_initialization SET singleton=true",
        "TRUNCATE schema_initialization",
      ])
        await expect(f.app.query(sql)).rejects.toThrow("initialization_provenance_immutable");
      await f.app.query(
        `GRANT ALL ON SEQUENCE task_code_seq,work_request_code_seq TO ${quote(f.role)}`,
      );
      await f.make().onModuleInit();
      expect(await providerSnapshot(f)).toBe(before);
    });
    it.each([
      [
        "C",
        "CREATE SCHEMA unknown_application",
        "managed_unexpected_schema_fingerprint_review_required",
      ],
      ["D", "ALTER SCHEMA auth OWNER TO postgres", "managed_schema_owner_mismatch"],
      ["schema ACL", "GRANT CREATE ON SCHEMA auth TO anon", "managed_schema_acl_mismatch"],
      [
        "provider owner",
        "ALTER TABLE auth.synthetic_provider_object OWNER TO anon",
        "managed_provider_object_owner_mismatch",
      ],
      [
        "provider ACL",
        "GRANT SELECT ON auth.synthetic_provider_object TO APP_ROLE",
        "managed_provider_object_acl_mismatch",
      ],
      [
        "provider column ACL",
        "GRANT SELECT(id) ON auth.synthetic_provider_object TO APP_ROLE",
        "managed_provider_object_acl_mismatch",
      ],
      [
        "provider PUBLIC data",
        "GRANT SELECT ON auth.synthetic_provider_object TO PUBLIC",
        "managed_provider_object_acl_mismatch",
      ],
      [
        "provider definer",
        "ALTER FUNCTION storage.synthetic_provider_function() SECURITY DEFINER",
        "managed_provider_definer_fingerprint_review_required",
      ],
      [
        "provider default drift",
        "ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA storage GRANT SELECT ON TABLES TO APP_ROLE",
        "managed_provider_defaults_fingerprint_review_required",
      ],
      [
        "database CREATE",
        "GRANT CREATE ON DATABASE CURRENT_DATABASE TO APP_ROLE",
        "managed_application_role_unsafe",
      ],
      ["E", "CREATE TABLE public.unknown_application(id int)", "clean_target_not_pristine"],
      [
        "F",
        "CREATE FUNCTION public.unknown_application() RETURNS int LANGUAGE sql AS 'SELECT 1'",
        "clean_target_not_pristine",
      ],
      [
        "public type",
        "CREATE TYPE public.unknown_application AS ENUM ('x')",
        "clean_target_not_pristine",
      ],
      ["G", "CREATE TABLE public.schema_migrations(version int)", "clean_target_not_pristine"],
      [
        "AM",
        "CREATE FUNCTION auth.synthetic_event() RETURNS event_trigger LANGUAGE plpgsql AS 'BEGIN END'; CREATE EVENT TRIGGER synthetic_event ON ddl_command_end EXECUTE FUNCTION auth.synthetic_event()",
        "managed_event_trigger_fingerprint_review_required",
      ],
      [
        "extension",
        "CREATE EXTENSION hstore WITH SCHEMA extensions",
        "managed_extension_fingerprint_review_required",
      ],
    ])("%s: rejects unapproved footprint before application DDL", async (_, sql, code) => {
      const f = await start();
      await f.admin.query(
        sql
          .replaceAll("APP_ROLE", quote(f.role))
          .replaceAll(
            "CURRENT_DATABASE",
            quote(f.binding.engine === "postgres" ? f.binding.database : ""),
          ),
      );
      const objects = await publicCount(f);
      const before = await providerSnapshot(f);
      await expect(f.db.initializeClean(f.binding)).rejects.toMatchObject({ code });
      expect(await publicCount(f)).toBe(objects);
      expect(await providerSnapshot(f)).toBe(before);
    });
    it.each(["SUPERUSER", "CREATEDB", "CREATEROLE", "BYPASSRLS", "REPLICATION", "NOLOGIN"])(
      "AA-AE: rejects unsafe app attribute %s",
      async (attribute) => {
        const f = await start();
        if (attribute === "NOLOGIN") await f.app.query("SELECT 1"); // existing authenticated session still must be rejected
        await f.admin.query(`ALTER ROLE ${quote(f.role)} ${attribute}`);
        if (attribute === "NOLOGIN") {
          await expect(verifyManagedRole(asExecutor(f.app))).rejects.toMatchObject({
            code: "managed_application_role_unsafe",
          });
        } else
          await expect(f.db.initializeClean(f.binding)).rejects.toMatchObject({
            code: "managed_application_role_unsafe",
          });
        expect(await publicCount(f)).toBe(0);
      },
    );
    it.each([
      "GRANT anon TO APP_ROLE WITH INHERIT FALSE, SET FALSE, ADMIN FALSE",
      "GRANT APP_ROLE TO anon WITH INHERIT TRUE, SET FALSE, ADMIN FALSE",
      "GRANT APP_ROLE TO anon WITH INHERIT FALSE, SET TRUE, ADMIN FALSE",
      "GRANT APP_ROLE TO anon WITH INHERIT FALSE, SET FALSE, ADMIN TRUE",
    ])("AF/AG: rejects PG17 membership edge %s", async (sql) => {
      const f = await start();
      await f.admin.query(sql.replaceAll("APP_ROLE", quote(f.role)));
      await expect(f.db.initializeClean(f.binding)).rejects.toMatchObject({
        code: "managed_application_membership_invalid",
      });
      expect(await publicCount(f)).toBe(0);
    });
    it.each([
      ["", "SELECT ON TABLES TO anon"],
      ["IN SCHEMA public", "SELECT ON TABLES TO authenticated WITH GRANT OPTION"],
      ["", "USAGE ON SEQUENCES TO service_role"],
      ["IN SCHEMA public", "ALL ON SEQUENCES TO anon"],
      ["", "EXECUTE ON FUNCTIONS TO service_role"],
      ["IN SCHEMA public", "EXECUTE ON FUNCTIONS TO PUBLIC"],
    ])("AH-AK: rejects unsafe creator defaults %s %s", async (scope, grants) => {
      const f = await start();
      await f.app.query(`ALTER DEFAULT PRIVILEGES ${scope} GRANT ${grants}`);
      const before = await providerSnapshot(f);
      await expect(f.db.initializeClean(f.binding)).rejects.toMatchObject({
        code: "managed_default_privileges_invalid",
      });
      expect(await publicCount(f)).toBe(0);
      expect(await providerSnapshot(f)).toBe(before);
    });
    it("AK: per-schema REVOKE cannot cancel a global unsafe default", async () => {
      const f = await start();
      await f.app.query(`ALTER DEFAULT PRIVILEGES GRANT SELECT ON TABLES TO anon;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE SELECT ON TABLES FROM anon`);
      await expect(verifyManagedDefaults(asExecutor(f.app), true)).rejects.toMatchObject({
        code: "managed_default_privileges_invalid",
      });
    });
    it.each(["after-baseline", "after-v17", "after-v18", "before-commit"])(
      "O/P: %s failure rolls back all app objects/defaults",
      async (phase) => {
        const f = await start();
        const before = await providerSnapshot(f);
        vi.spyOn(internal(f.db), "initializationPhase").mockImplementation(async (p) => {
          if (p === phase) throw new Error("synthetic_fault");
        });
        await expect(f.db.initializeClean(f.binding)).rejects.toThrow("synthetic_fault");
        expect(await publicCount(f)).toBe(0);
        expect(await providerSnapshot(f)).toBe(before);
        expect(
          (
            await f.app.query(
              "SELECT 1 FROM pg_default_acl WHERE defaclrole=(SELECT oid FROM pg_roles WHERE rolname=current_user)",
            )
          ).rows,
        ).toEqual([]);
      },
    );
    it("R: uncertain acknowledgement preserves exact verified repeat", async () => {
      const f = await start();
      vi.spyOn(internal(f.db), "initializationPhase").mockImplementation(async (p) => {
        if (p === "after-commit") throw new Error("synthetic_ack_loss");
      });
      await expect(f.db.initializeClean(f.binding)).rejects.toMatchObject({
        code: "clean_initialization_commit_outcome_unknown",
      });
      expect(await f.make().initializeClean(f.binding)).toEqual({ status: "ALREADY_INITIALIZED" });
    });
    it("T/U: missing or wrong runtime profile never adopts a managed target", async () => {
      const f = await start();
      await f.db.initializeClean(f.binding);
      await expect(
        f.make({ DATABASE_PROVIDER_PROFILE: undefined }).onModuleInit(),
      ).rejects.toMatchObject({ code: "clean_provider_profile_required_or_unexpected_schema" });
      await expect(
        f.make({ DATABASE_PROVIDER_PROFILE: "other" }).onModuleInit(),
      ).rejects.toMatchObject({ code: "managed_profile_invalid" });
      await expect(
        f.make({ DATABASE_PROVIDER_PROFILE: undefined }).initializeClean(f.binding),
      ).rejects.toMatchObject({ code: "managed_profile_binding_mismatch" });
    });
    it("V: standalone with managed selector is refused", async () => {
      const f = await start(false);
      await f.db.initializeClean(f.binding);
      await expect(
        f.make({ DATABASE_PROVIDER_PROFILE: "supabase-clean-v1" }).onModuleInit(),
      ).rejects.toMatchObject({ code: "managed_footprint_mismatch" });
    });
    it("explicit optional schema variants pass; required schema absence fails", async () => {
      const f = await start();
      await f.admin.query("DROP SCHEMA graphql,graphql_public,realtime,vault");
      await f.db.initializeClean(f.binding);
      await f.make().onModuleInit();
      await f.admin.query("DROP SCHEMA extensions");
      await expect(f.make().onModuleInit()).rejects.toMatchObject({
        code: "managed_footprint_mismatch",
      });
    });
    it("W/X: absent selector preserves LEGACY restart, provider state and application defaults/ACLs", async () => {
      const f = await start(false);
      await f.make({ API_SCHEMA_POLICY: "apply" }).onModuleInit();
      await f.admin.query(`CREATE SCHEMA auth AUTHORIZATION supabase_auth_admin;
      CREATE SCHEMA storage AUTHORIZATION supabase_storage_admin; CREATE SCHEMA extensions AUTHORIZATION postgres;
      ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO service_role`);
      const before = await providerSnapshot(f);
      const app = await readSchemaContract(asExecutor(f.app), APPLICATION_TABLES);
      const ledger = (await f.app.query("SELECT * FROM schema_migrations ORDER BY version")).rows;
      const restarted = f.make();
      await restarted.onModuleInit();
      expect(await restarted.schemaState()).toMatchObject({ origin: "LEGACY", version: 23 });
      expect(await providerSnapshot(f)).toBe(before);
      expect(await readSchemaContract(asExecutor(f.app), APPLICATION_TABLES)).toEqual(app);
      expect((await f.app.query("SELECT * FROM schema_migrations ORDER BY version")).rows).toEqual(
        ledger,
      );
    });
    it("future app-created table/sequence/function defaults remain owner-only", async () => {
      const f = await start();
      await f.db.initializeClean(f.binding);
      const client = await f.app.connect();
      try {
        await client.query("BEGIN");
        await client.query(`CREATE TABLE future_table(id int); CREATE SEQUENCE future_sequence;
        CREATE FUNCTION future_function() RETURNS int LANGUAGE sql AS 'SELECT 1'`);
        const grants = (
          await client.query(`SELECT 1 FROM (
        SELECT relowner AS owner,relacl AS acl FROM pg_class WHERE relname IN ('future_table','future_sequence')
        UNION ALL SELECT proowner,proacl FROM pg_proc WHERE proname='future_function'
      ) o CROSS JOIN LATERAL aclexplode(o.acl) a WHERE a.grantee<>o.owner`)
        ).rows;
        expect(grants).toEqual([]);
      } finally {
        await client.query("ROLLBACK");
        client.release();
      }
    });
    it("never executes public shadow functions before the managed search-path check", async () => {
      const f = await start();
      await f.app.query(`CREATE FUNCTION public.host(inet) RETURNS text LANGUAGE plpgsql AS
        $$ BEGIN RAISE EXCEPTION 'synthetic_shadow_executed'; END $$;
        CREATE FUNCTION public.to_regclass(text) RETURNS regclass LANGUAGE plpgsql AS
        $$ BEGIN RAISE EXCEPTION 'synthetic_shadow_executed'; END $$`);
      await f.admin.query(`ALTER ROLE ${quote(f.role)} SET search_path=public,pg_catalog`);
      await expect(f.db.initializeClean(f.binding)).rejects.toMatchObject({
        code: "managed_session_search_path_unsafe",
      });
      expect(await publicCount(f)).toBe(0);
    });
    it("rejects an explicit unsafe catalog search path before catalog trust", async () => {
      const f = await start();
      const client = await f.app.connect();
      try {
        await client.query("SET search_path=public,pg_catalog");
        const db: SchemaExecutor = {
          query: (sql, values) => client.query(sql, values ? [...values] : undefined),
          exec: async () => {},
        };
        await expect(verifyManagedFootprint(db)).rejects.toMatchObject({
          code: "managed_session_search_path_unsafe",
        });
      } finally {
        client.release(true);
      }
    });
    it.each([
      ["table owner", "ALTER TABLE users OWNER TO postgres", "managed_application_owner_mismatch"],
      [
        "sequence owner",
        "ALTER SEQUENCE task_code_seq OWNER TO postgres",
        "managed_application_owner_mismatch",
      ],
      [
        "function owner",
        "ALTER FUNCTION schema_initialization_immutable() OWNER TO postgres",
        "managed_application_owner_mismatch",
      ],
      [
        "metadata owner",
        "ALTER TABLE schema_initialization OWNER TO postgres",
        "managed_application_owner_mismatch",
      ],
      ["table ACL", "GRANT SELECT ON users TO service_role", "managed_application_acl_mismatch"],
      ["column ACL", "GRANT SELECT(id) ON users TO anon", "managed_application_acl_mismatch"],
      [
        "sequence ACL",
        "GRANT USAGE ON SEQUENCE task_code_seq TO authenticated",
        "managed_application_acl_mismatch",
      ],
      [
        "sequence missing owner privilege",
        "REVOKE ALL ON SEQUENCE task_code_seq FROM APP_ROLE",
        "managed_application_acl_mismatch",
      ],
      [
        "function ACL",
        "GRANT EXECUTE ON FUNCTION schema_initialization_immutable() TO PUBLIC",
        "managed_application_acl_mismatch",
      ],
      [
        "AN",
        "CREATE SCHEMA unexpected_later",
        "managed_unexpected_schema_fingerprint_review_required",
      ],
      ["provider drift", "ALTER SCHEMA storage OWNER TO postgres", "managed_schema_owner_mismatch"],
      [
        "future defaults",
        "ALTER DEFAULT PRIVILEGES FOR ROLE APP_ROLE IN SCHEMA public GRANT SELECT ON TABLES TO anon",
        "managed_default_privileges_invalid",
      ],
    ])("startup revalidates %s", async (_, sql, code) => {
      const f = await start();
      await f.db.initializeClean(f.binding);
      await f.admin.query(sql.replaceAll("APP_ROLE", quote(f.role)));
      await expect(f.make().onModuleInit()).rejects.toMatchObject({ code });
    });
    it("Y: managed bootstrap creates exactly one Executive and audit, with zero organization/access", async () => {
      const f = await start();
      await f.db.initializeClean(f.binding);
      const before = await providerSnapshot(f);
      const service = new FirstAdministratorService(f.make(), f.config);
      await service.bootstrap(f.binding, account());
      expect((await f.app.query("SELECT roles,location_ids FROM users")).rows).toEqual([
        { roles: ["EXECUTIVE_MANAGER"], location_ids: [] },
      ]);
      for (const table of APPLICATION_TABLES.filter((t) => t !== "schema_migrations"))
        expect(
          (await f.app.query(`SELECT count(*)::int AS n FROM ${quote(table)}`)).rows[0].n,
        ).toBe(["users", "audit_events"].includes(table) ? 1 : 0);
      await expect(service.bootstrap(f.binding, account())).rejects.toMatchObject({
        code: "first_admin_precondition_failed",
      });
      await f.make().onModuleInit();
      expect(await providerSnapshot(f)).toBe(before);
    });
    it("Z: bootstrap failure after user insertion rolls back user and audit", async () => {
      const f = await start();
      await f.db.initializeClean(f.binding);
      const service = new FirstAdministratorService(f.make(), f.config);
      vi.spyOn(
        service as unknown as { phase(p: string): Promise<void> },
        "phase",
      ).mockImplementation(async (p) => {
        if (p === "after-user") throw new Error("synthetic_fault");
      });
      await expect(service.bootstrap(f.binding, account())).rejects.toMatchObject({
        code: "first_admin_failed",
      });
      await assertZeroOperationalRows(asExecutor(f.app));
    });
  },
);
