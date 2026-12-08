import { createHash, randomUUID } from "node:crypto";
import baseline from "./clean-baseline-v16.json";
import metadataContracts from "./initialization-v17.contracts.json";
import { readSchemaContract, type SchemaExecutor } from "./schema-contract";
import { verifyManagedApplication, verifyManagedDefaults, verifyManagedFootprint, type ManagedCleanProfile } from "./managed-clean-profile";
import { verifySchemaMigrationV18 } from "./schema-v18";
import { verifySchemaMigrationV19, V19_TABLES } from "./schema-v19";
import { verifySchemaMigrationV20, V20_TABLES } from "./schema-v20";
import { verifySchemaMigrationV21, V21_TABLES } from "./schema-v21";

import { verifySchemaMigrationV22, withoutV22AttachmentDelta } from "./schema-v22";

import { communicationTables, verifySchemaMigrationV23, withoutV23UserTrigger } from "./schema-v23";

import { LEGACY_ATTACHMENT_SCHEMA_VERSION, verifySchemaMigrationV24 } from "./schema-v24";

export const CURRENT_SCHEMA_VERSION = 23;
export const CLEAN_BASELINE_ID = "report-track-clean-v16-v1";
export const CLEAN_BASELINE_CHECKSUM =
  "60650e7aa4a8ed09711bdf16cad960cd6b622f2b15a783f3d7235fcdf7ba522c";
export const INITIALIZATION_LOCK = "SELECT pg_catalog.pg_advisory_lock(103, 1700)";
export const INITIALIZATION_UNLOCK = "SELECT pg_catalog.pg_advisory_unlock(103, 1700)";
export const CLEAN_BASELINE_APPLICATION_TABLES = Object.freeze([
  "attachments",
  "audit_events",
  "auth_refresh_tokens",
  "auth_session_families",
  "divisions",
  "location_divisions",
  "locations",
  "manager_notifications",
  "outbox_events",
  "push_deliveries",
  "push_subscriptions",
  "schema_migrations",
  "tasks",
  "user_location_divisions",
  "user_management_scopes",
  "users",
  "work_requests",
]);
export const APPLICATION_TABLES = Object.freeze([
  ...CLEAN_BASELINE_APPLICATION_TABLES,
  "task_operational_events",
  ...V19_TABLES,
  ...V20_TABLES,
  ...V21_TABLES,
  ...communicationTables,
]);
const CLEAN_BASELINE_UNCHANGED_TABLES = Object.freeze(
  CLEAN_BASELINE_APPLICATION_TABLES.filter((table) => table !== "tasks"),
);
export type PersistentEngine = "postgres" | "pglite";
export type InitializationOrigin = "LEGACY" | "CLEAN_BASELINE";
export interface InitializationReceipt {
  singleton: boolean;
  origin: InitializationOrigin;
  baseline_id: string | null;
  baseline_checksum: string | null;
  baseline_version: number | null;
  initialization_id: string;
  initialized_at: unknown;
}
export interface SchemaState {
  origin: InitializationOrigin;
  version: number;
  receipt?: InitializationReceipt;
}
export class InitializationError extends Error {
  constructor(readonly code: string, readonly invariants: readonly string[] = []) {
    super(invariants.length ? `${code}: ${invariants.join(", ")}` : code);
    this.name = "InitializationError";
  }
}
export function initializationFailure(code: string, invariants: readonly string[] = []): never {
  throw new InitializationError(code, invariants);
}

export function verifyBaselineArtifact(): void {
  if (
    baseline.id !== CLEAN_BASELINE_ID ||
    baseline.coverage !== 16 ||
    createHash("sha256").update(JSON.stringify(baseline)).digest("hex") !== CLEAN_BASELINE_CHECKSUM
  ) {
    initializationFailure("clean_baseline_artifact_mismatch");
  }
}

/** Shared catalog contract with PGlite's historical RLS/default-privilege differences explicit. */
export function cleanBaselineContract(engine: PersistentEngine) {
  return engine === "pglite"
    ? { ...baseline.contract, ...baseline.pgliteOverrides }
    : baseline.contract;
}

export const SCHEMA_MIGRATION_V17_SQL = `
  CREATE TABLE public.schema_initialization (
    singleton boolean NOT NULL DEFAULT true PRIMARY KEY,
    origin text NOT NULL,
    baseline_id text NULL,
    baseline_checksum text NULL,
    baseline_version integer NULL,
    initialization_id uuid NOT NULL,
    initialized_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT schema_initialization_singleton CHECK (singleton),
    CONSTRAINT schema_initialization_origin CHECK (origin IN ('LEGACY','CLEAN_BASELINE')),
    CONSTRAINT schema_initialization_baseline CHECK (
      (origin='LEGACY' AND baseline_id IS NULL AND baseline_checksum IS NULL AND baseline_version IS NULL)
      OR (origin='CLEAN_BASELINE' AND baseline_id IS NOT NULL AND baseline_checksum IS NOT NULL
        AND baseline_version IS NOT NULL AND baseline_id='${CLEAN_BASELINE_ID}'
        AND baseline_checksum='${CLEAN_BASELINE_CHECKSUM}' AND baseline_version=16)
    )
  );
  CREATE FUNCTION public.schema_initialization_immutable() RETURNS trigger
    LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'initialization_provenance_immutable'; END $$;
  CREATE TRIGGER schema_initialization_immutable_rows
    BEFORE UPDATE OR DELETE ON public.schema_initialization
    FOR EACH ROW EXECUTE FUNCTION public.schema_initialization_immutable();
  CREATE TRIGGER schema_initialization_immutable_truncate
    BEFORE TRUNCATE ON public.schema_initialization
    FOR EACH STATEMENT EXECUTE FUNCTION public.schema_initialization_immutable();
`;
export const POSTGRES_SCHEMA_V17_SECURITY_SQL = `
  ALTER TABLE public.schema_initialization ENABLE ROW LEVEL SECURITY;
  REVOKE ALL PRIVILEGES ON TABLE public.schema_initialization FROM PUBLIC;
  REVOKE ALL PRIVILEGES ON FUNCTION public.schema_initialization_immutable() FROM PUBLIC;
  DO $$ DECLARE r text; BEGIN
    -- Managed public-schema defaults can also grant service_role access to new objects.
    -- Revoke only on this migration's two new objects; never change provider defaults.
    FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
      EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.schema_initialization FROM %I',r);
      EXECUTE format('REVOKE ALL PRIVILEGES ON FUNCTION public.schema_initialization_immutable() FROM %I',r);
    END LOOP;
  END $$;
`;

export async function publicObjects(db: SchemaExecutor): Promise<{ name: string; kind: string }[]> {
  return (
    await db.query<{ name: string; kind: string }>(`SELECT c.relname AS name,c.relkind::pg_catalog.text AS kind
    FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' ORDER BY c.relname`)
  ).rows;
}

/** A dedicated pristine database is supported; unknown platform schemas are never silently adopted. */
export async function assertFreshTarget(db: SchemaExecutor, profile?: ManagedCleanProfile): Promise<void> {
  if (profile) {
    await verifyManagedFootprint(db);
    await verifyManagedDefaults(db, true);
  }
  const objects = await publicObjects(db);
  const extra = await db.query<{ count: number }>(`SELECT (
    ${profile ? '0' : `(SELECT pg_catalog.count(*) FROM pg_catalog.pg_namespace WHERE nspname NOT IN ('public','information_schema') AND nspname NOT LIKE 'pg_%')`} +
    (SELECT pg_catalog.count(*) FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public') +
    (SELECT pg_catalog.count(*) FROM pg_catalog.pg_type t JOIN pg_catalog.pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public')
  )::pg_catalog.int4 AS count`);
  if (objects.length || extra.rows[0]?.count !== 0)
    initializationFailure("clean_target_not_pristine");
}

async function ledger(db: SchemaExecutor): Promise<number[]> {
  const shape = await db.query<{
    name: string;
    type: string;
    nullable: boolean;
  }>(`SELECT a.attname AS name,
    pg_catalog.format_type(a.atttypid,a.atttypmod) AS type,NOT a.attnotnull AS nullable
    FROM pg_catalog.pg_attribute a WHERE a.attrelid='public.schema_migrations'::pg_catalog.regclass AND a.attnum>0 AND NOT a.attisdropped
    ORDER BY a.attnum`);
  if (
    JSON.stringify(shape.rows) !==
    JSON.stringify([
      { name: "version", type: "integer", nullable: false },
      { name: "applied_at", type: "timestamp with time zone", nullable: false },
    ])
  )
    initializationFailure("initialization_ledger_shape_invalid");
  const result = await db.query<{ version: number }>(
    "SELECT version FROM public.schema_migrations ORDER BY version",
  );
  const versions = result.rows.map((row) => row.version);
  if (
    versions.some(
      (v, i) =>
        !Number.isInteger(v) ||
        v < 1 ||
        v > LEGACY_ATTACHMENT_SCHEMA_VERSION ||
        (i > 0 && versions[i - 1] === v),
    )
  ) {
    initializationFailure("initialization_ledger_invalid");
  }
  return versions;
}

export async function readMetadataContract(db: SchemaExecutor) {
  const schema = await readSchemaContract(db, ["schema_initialization"]);
  const functions = (
    await db.query(`SELECT p.proname,p.prosecdef,p.provolatile,p.proconfig::pg_catalog.text,
    p.prosrc,p.prorettype::pg_catalog.regtype::pg_catalog.text AS returns,p.pronargs,
    EXISTS (SELECT 1 FROM pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
      WHERE a.grantee<>p.proowner) AS nonowner_privileges
    FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname='schema_initialization_immutable' ORDER BY p.oid`)
  ).rows;
  return { schema, functions };
}

export async function verifyMetadataSchema(
  db: SchemaExecutor,
  engine: PersistentEngine,
): Promise<void> {
  const actual = await readMetadataContract(db);
  const expected = metadataContracts[engine];
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    // Only source-defined invariant names leave this boundary, never observed catalog values.
    const invariants: string[] = [];
    for (const [section, rows] of Object.entries(expected.schema)) {
      if (JSON.stringify(actual.schema[section]) !== JSON.stringify(rows)) {
        invariants.push(`schema.${section}`);
      }
    }
    if (actual.functions.length !== expected.functions.length) invariants.push("functions.count");
    for (const [field, value] of Object.entries(expected.functions[0]!)) {
      if (actual.functions.some((row) => JSON.stringify(row[field]) !== JSON.stringify(value))) {
        invariants.push(`functions.${field}`);
      }
    }
    initializationFailure("initialization_metadata_schema_invalid", invariants.length ? invariants : ["contract.shape"]);
  }
}

export async function verifyCleanSchema(
  db: SchemaExecutor,
  engine: PersistentEngine,
  profile?: ManagedCleanProfile,
  includesV18 = false,
  includesV19 = false,
  includesV20 = false,
  includesV21 = false,
  includesV22 = false,
  includesV23 = false,
): Promise<void> {
  verifyBaselineArtifact();
  if (profile) await verifyManagedApplication(db);
  const baselineTables = includesV18 ? CLEAN_BASELINE_UNCHANGED_TABLES : CLEAN_BASELINE_APPLICATION_TABLES;
  const expectedBaselineContract = includesV18
    ? Object.fromEntries(Object.entries(cleanBaselineContract(engine)).map(([key, rows]) => [
      key,
      (rows as Array<{ table_name?: string; name?: string }>).filter((row) =>
        row.table_name !== "tasks" && row.name !== "tasks"),
    ]))
    : cleanBaselineContract(engine);
  const liveBaseline = await readSchemaContract(db, baselineTables, !!profile);
  if (
    JSON.stringify(includesV22 ? withoutV22AttachmentDelta(includesV23 ? withoutV23UserTrigger(liveBaseline) : liveBaseline) : liveBaseline) !==
    JSON.stringify(expectedBaselineContract)
  ) {
    initializationFailure("clean_baseline_schema_mismatch");
  }
  if (includesV18) await verifySchemaMigrationV18(db, engine === "postgres");
  if (includesV19) await verifySchemaMigrationV19(db, engine === "postgres");
  if (includesV20) await verifySchemaMigrationV20(db, engine === "postgres");
  if (includesV22) await verifySchemaMigrationV22(db, engine === "postgres");
  else if (includesV21) await verifySchemaMigrationV21(db, engine === "postgres");
  // No shadow application objects, foreign tables, views or extra public routines are accepted.
  const expectedNames = new Set<string>([
    ...APPLICATION_TABLES,
    "schema_initialization",
    "work_request_code_seq",
    "task_code_seq",
  ]);
  const objects = await publicObjects(db);
  if (includesV23) await verifySchemaMigrationV23(db, engine === "postgres");
  else if (objects.some(o => (communicationTables as readonly string[]).includes(o.name))) initializationFailure("clean_baseline_unexpected_object");
  if (!includesV20 && objects.some(o => (V20_TABLES as readonly string[]).includes(o.name))) initializationFailure("clean_baseline_unexpected_object");
  if (!includesV21 && objects.some(o => (V21_TABLES as readonly string[]).includes(o.name))) initializationFailure("clean_baseline_unexpected_object");
  if (objects.some((o) => !["i", "I"].includes(o.kind) && !expectedNames.has(o.name))) {
    initializationFailure("clean_baseline_unexpected_object");
  }
  const routines = await db.query<{ count: number }>(`SELECT pg_catalog.count(*)::pg_catalog.int4 AS count FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'`);
  if (routines.rows[0]?.count !== (includesV23 ? 8 : includesV22 ? 5 : includesV20 ? 3 : includesV19 ? 2 : 1)) initializationFailure("clean_baseline_unexpected_routine");
}

export async function classifySchema(
  db: SchemaExecutor,
  engine: PersistentEngine,
  profile?: ManagedCleanProfile,
): Promise<SchemaState> {
  if (profile) {
    if (engine !== "postgres") initializationFailure("managed_profile_invalid");
    await verifyManagedFootprint(db);
  }
  const objects = await publicObjects(db);
  const receiptObject = objects.find((o) => o.name === "schema_initialization");
  const ledgerObject = objects.find((o) => o.name === "schema_migrations");
  if (receiptObject) {
    if (receiptObject.kind !== "r" || ledgerObject?.kind !== "r")
      initializationFailure("initialization_metadata_invalid");
    if (profile) await verifyManagedApplication(db);
    await verifyMetadataSchema(db, engine);
    const receipts = (
      await db.query<InitializationReceipt>("SELECT * FROM public.schema_initialization")
    ).rows;
    if (receipts.length !== 1 || receipts[0]?.singleton !== true)
      initializationFailure("initialization_receipt_invalid");
    const receipt = receipts[0];
    const versions = await ledger(db);
    if (receipt.origin === "LEGACY") {
      if (profile) initializationFailure("managed_clean_receipt_required");
      if (
        receipt.baseline_id !== null ||
        receipt.baseline_checksum !== null ||
        receipt.baseline_version !== null ||
        !(
          versions.length >= 17 && versions.every((v, i) => v === i + 1)
        )
      )
        initializationFailure("initialization_legacy_history_invalid");
      if (versions.length >= 18) await verifySchemaMigrationV18(db, engine === "postgres");
      if (versions.length >= 19) await verifySchemaMigrationV19(db, engine === "postgres");
      if (versions.length >= 20) await verifySchemaMigrationV20(db, engine === "postgres");
      if (versions.length >= 23) await verifySchemaMigrationV23(db, engine === "postgres");
      if (versions.length === LEGACY_ATTACHMENT_SCHEMA_VERSION) await verifySchemaMigrationV24(db);
      if (versions.length >= 22) await verifySchemaMigrationV22(db, engine === "postgres");
      else if (versions.length === 21) await verifySchemaMigrationV21(db, engine === "postgres");
    } else if (receipt.origin === "CLEAN_BASELINE") {
      if (
        receipt.baseline_id !== CLEAN_BASELINE_ID ||
        receipt.baseline_checksum !== CLEAN_BASELINE_CHECKSUM ||
        receipt.baseline_version !== 16 ||
        !versions.length || versions.some((v, i) => v > CURRENT_SCHEMA_VERSION || v !== i + 17)
      )
        initializationFailure("initialization_clean_history_invalid");
      if (!profile) {
        const extra = await db.query(`SELECT 1 FROM pg_catalog.pg_namespace
          WHERE nspname NOT IN ('public','information_schema') AND nspname NOT LIKE 'pg_%'`);
        if (extra.rows.length) initializationFailure("clean_provider_profile_required_or_unexpected_schema");
      }
      await verifyCleanSchema(db, engine, profile, versions.length >= 2, versions.length >= 3, versions.length >= 4, versions.length >= 5, versions.length >= 6, versions.length >= 7);
    } else initializationFailure("initialization_origin_unknown");
    return { origin: receipt.origin, version: versions[versions.length - 1]!, receipt };
  }
  if (profile) initializationFailure("managed_clean_receipt_required");
  if (!ledgerObject) {
    // Includes orphaned metadata routines/types; never infer freshness from an absent ledger alone.
    await assertFreshTarget(db);
    return { origin: "LEGACY", version: 0 };
  }
  if (ledgerObject.kind !== "r") initializationFailure("initialization_ledger_invalid");
  const versions = await ledger(db);
  if (!versions.length || versions.length > 16 || versions.some((v, i) => v !== i + 1)) {
    initializationFailure("initialization_unmarked_history_invalid");
  }
  const orphanMetadata = await db.query<{ exists: boolean }>(`SELECT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='schema_initialization_immutable') AS exists`);
  if (orphanMetadata.rows[0]?.exists) initializationFailure("initialization_metadata_missing");
  return { origin: "LEGACY", version: versions.length };
}

export async function applyV17(
  db: SchemaExecutor,
  engine: PersistentEngine,
  origin: InitializationOrigin,
  initializationId: string = randomUUID(),
  profile?: ManagedCleanProfile,
): Promise<void> {
  if ((await publicObjects(db)).some((o) => o.name === "schema_initialization")) {
    const state = await classifySchema(db, engine, profile);
    if (state.origin !== origin) initializationFailure("initialization_origin_conflict");
    return;
  }
  const versions = await ledger(db);
  if (
    origin === "LEGACY"
      ? versions.length !== 16 || versions.some((v, i) => v !== i + 1)
      : versions.length !== 0
  ) {
    initializationFailure("initialization_v17_predecessor_invalid");
  }
  await db.exec(SCHEMA_MIGRATION_V17_SQL);
  if (engine === "postgres") await db.exec(POSTGRES_SCHEMA_V17_SECURITY_SQL);
  await db.query(
    `INSERT INTO public.schema_initialization
    (origin,baseline_id,baseline_checksum,baseline_version,initialization_id) VALUES ($1,$2,$3,$4,$5)`,
    [
      origin,
      origin === "CLEAN_BASELINE" ? CLEAN_BASELINE_ID : null,
      origin === "CLEAN_BASELINE" ? CLEAN_BASELINE_CHECKSUM : null,
      origin === "CLEAN_BASELINE" ? 16 : null,
      initializationId,
    ],
  );
  await db.exec("INSERT INTO public.schema_migrations(version) VALUES (17)");
  await classifySchema(db, engine, profile);
}

export async function createCleanBaseline(
  db: SchemaExecutor,
  engine: PersistentEngine,
): Promise<void> {
  verifyBaselineArtifact();
  await db.exec(baseline.sql);
  if (engine === "postgres") await db.exec(baseline.postgresSecurity);
}

export async function assertZeroOperationalRows(db: SchemaExecutor): Promise<void> {
  for (const table of APPLICATION_TABLES.filter((t) => t !== "schema_migrations")) {
    const result = await db.query<{ count: number }>(
      `SELECT pg_catalog.count(*)::pg_catalog.int4 AS count FROM public.${table}`,
    );
    if (result.rows[0]?.count !== 0) initializationFailure("clean_initialization_nonzero_rows");
  }
  for (const sequence of ["work_request_code_seq", "task_code_seq"]) {
    const result = await db.query<{ is_called: boolean }>(
      `SELECT is_called FROM public.${sequence}`,
    );
    if (result.rows[0]?.is_called !== false)
      initializationFailure("clean_initialization_sequence_used");
  }
}
