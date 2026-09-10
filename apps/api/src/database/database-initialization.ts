import { createHash, randomUUID } from "node:crypto";
import baseline from "./clean-baseline-v16.json";
import metadataContracts from "./initialization-v17.contracts.json";
import { readSchemaContract, type SchemaExecutor } from "./schema-contract";

export const CURRENT_SCHEMA_VERSION = 17;
export const CLEAN_BASELINE_ID = "report-track-clean-v16-v1";
export const CLEAN_BASELINE_CHECKSUM =
  "60650e7aa4a8ed09711bdf16cad960cd6b622f2b15a783f3d7235fcdf7ba522c";
export const INITIALIZATION_LOCK = "SELECT pg_advisory_lock(103, 1700)";
export const INITIALIZATION_UNLOCK = "SELECT pg_advisory_unlock(103, 1700)";
export const APPLICATION_TABLES = Object.freeze([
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
    await db.query<{ name: string; kind: string }>(`SELECT c.relname AS name,c.relkind::text AS kind
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' ORDER BY c.relname`)
  ).rows;
}

/** A dedicated pristine database is supported; unknown platform schemas are never silently adopted. */
export async function assertFreshTarget(db: SchemaExecutor): Promise<void> {
  const objects = await publicObjects(db);
  const extra = await db.query<{ count: number }>(`SELECT (
    (SELECT count(*) FROM pg_namespace WHERE nspname NOT IN ('public','information_schema') AND nspname NOT LIKE 'pg_%') +
    (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public') +
    (SELECT count(*) FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public')
  )::int AS count`);
  if (objects.length || extra.rows[0]?.count !== 0)
    initializationFailure("clean_target_not_pristine");
}

async function ledger(db: SchemaExecutor): Promise<number[]> {
  const shape = await db.query<{
    name: string;
    type: string;
    nullable: boolean;
  }>(`SELECT a.attname AS name,
    format_type(a.atttypid,a.atttypmod) AS type,NOT a.attnotnull AS nullable
    FROM pg_attribute a WHERE a.attrelid='public.schema_migrations'::regclass AND a.attnum>0 AND NOT a.attisdropped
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
        v > CURRENT_SCHEMA_VERSION ||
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
    await db.query(`SELECT p.proname,p.prosecdef,p.provolatile,p.proconfig::text,
    p.prosrc,p.prorettype::regtype::text AS returns,p.pronargs,
    EXISTS (SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a
      WHERE a.grantee<>p.proowner) AS nonowner_privileges
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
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
): Promise<void> {
  verifyBaselineArtifact();
  if (
    JSON.stringify(await readSchemaContract(db, APPLICATION_TABLES)) !==
    JSON.stringify(cleanBaselineContract(engine))
  ) {
    initializationFailure("clean_baseline_schema_mismatch");
  }
  // No shadow application objects, foreign tables, views or extra public routines are accepted.
  const expectedNames = new Set<string>([
    ...APPLICATION_TABLES,
    "schema_initialization",
    "work_request_code_seq",
    "task_code_seq",
  ]);
  const objects = await publicObjects(db);
  if (objects.some((o) => !["i", "I"].includes(o.kind) && !expectedNames.has(o.name))) {
    initializationFailure("clean_baseline_unexpected_object");
  }
  const routines = await db.query<{ count: number }>(`SELECT count(*)::int AS count FROM pg_proc p
    JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'`);
  if (routines.rows[0]?.count !== 1) initializationFailure("clean_baseline_unexpected_routine");
}

export async function classifySchema(
  db: SchemaExecutor,
  engine: PersistentEngine,
): Promise<SchemaState> {
  const objects = await publicObjects(db);
  const receiptObject = objects.find((o) => o.name === "schema_initialization");
  const ledgerObject = objects.find((o) => o.name === "schema_migrations");
  if (receiptObject) {
    if (receiptObject.kind !== "r" || ledgerObject?.kind !== "r")
      initializationFailure("initialization_metadata_invalid");
    await verifyMetadataSchema(db, engine);
    const receipts = (
      await db.query<InitializationReceipt>("SELECT * FROM public.schema_initialization")
    ).rows;
    if (receipts.length !== 1 || receipts[0]?.singleton !== true)
      initializationFailure("initialization_receipt_invalid");
    const receipt = receipts[0];
    const versions = await ledger(db);
    if (receipt.origin === "LEGACY") {
      if (
        receipt.baseline_id !== null ||
        receipt.baseline_checksum !== null ||
        receipt.baseline_version !== null ||
        versions.length !== 17 ||
        versions.some((v, i) => v !== i + 1)
      )
        initializationFailure("initialization_legacy_history_invalid");
    } else if (receipt.origin === "CLEAN_BASELINE") {
      if (
        receipt.baseline_id !== CLEAN_BASELINE_ID ||
        receipt.baseline_checksum !== CLEAN_BASELINE_CHECKSUM ||
        receipt.baseline_version !== 16 ||
        JSON.stringify(versions) !== "[17]"
      )
        initializationFailure("initialization_clean_history_invalid");
      await verifyCleanSchema(db, engine);
    } else initializationFailure("initialization_origin_unknown");
    return { origin: receipt.origin, version: 17, receipt };
  }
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
  const orphanMetadata = await db.query<{ exists: boolean }>(`SELECT EXISTS(SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='schema_initialization_immutable') AS exists`);
  if (orphanMetadata.rows[0]?.exists) initializationFailure("initialization_metadata_missing");
  return { origin: "LEGACY", version: versions.length };
}

export async function applyV17(
  db: SchemaExecutor,
  engine: PersistentEngine,
  origin: InitializationOrigin,
  initializationId: string = randomUUID(),
): Promise<void> {
  if ((await publicObjects(db)).some((o) => o.name === "schema_initialization")) {
    const state = await classifySchema(db, engine);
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
  await classifySchema(db, engine);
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
      `SELECT count(*)::int AS count FROM public.${table}`,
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
