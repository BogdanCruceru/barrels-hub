import type { SchemaExecutor } from "./schema-contract";

export const POSTGRES_SCHEMA_V18_LOCK_SQL =
  "SELECT pg_advisory_xact_lock(hashtext('barrels-hub-schema-v18'))";

export const SCHEMA_MIGRATION_V18_SQL = `
  ALTER TABLE public.tasks ADD COLUMN predecessor_task_id uuid NULL;

  ALTER TABLE public.tasks
    ADD CONSTRAINT tasks_v18_id_source_request_unique UNIQUE (id, source_request_id);
  ALTER TABLE public.tasks
    ADD CONSTRAINT tasks_v18_predecessor_id_unique UNIQUE (predecessor_task_id, id);
  ALTER TABLE public.tasks
    ADD CONSTRAINT tasks_v18_predecessor_source_fk
      FOREIGN KEY (predecessor_task_id, source_request_id)
      REFERENCES public.tasks (id, source_request_id) ON DELETE RESTRICT;
  ALTER TABLE public.tasks
    ADD CONSTRAINT tasks_v18_predecessor_not_self_check
      CHECK (predecessor_task_id IS NULL OR predecessor_task_id <> id);

  CREATE UNIQUE INDEX tasks_v18_one_direct_child_unique
    ON public.tasks (predecessor_task_id)
    WHERE predecessor_task_id IS NOT NULL;

  CREATE TABLE public.task_operational_events (
    id uuid NOT NULL PRIMARY KEY,
    task_id uuid NOT NULL,
    event_type text NOT NULL,
    actor_id uuid NOT NULL,
    instruction_text text NOT NULL,
    follow_up_task_id uuid NULL,
    idempotency_key text NULL,
    payload_fingerprint text NULL,
    created_at timestamptz NOT NULL,
    CONSTRAINT task_operational_events_task_fk
      FOREIGN KEY (task_id) REFERENCES public.tasks(id) ON DELETE RESTRICT,
    CONSTRAINT task_operational_events_actor_fk
      FOREIGN KEY (actor_id) REFERENCES public.users(id) ON DELETE RESTRICT,
    CONSTRAINT task_operational_events_follow_up_direct_child_fk
      FOREIGN KEY (task_id, follow_up_task_id)
      REFERENCES public.tasks(predecessor_task_id, id) ON DELETE RESTRICT,
    CONSTRAINT task_operational_events_type_check
      CHECK (event_type IN ('BLOCKED_CLARIFICATION', 'RESOLUTION_CORRECTION', 'FOLLOW_UP_CREATED')),
    CONSTRAINT task_operational_events_instruction_not_blank_check
      CHECK (length(btrim(instruction_text)) > 0),
    CONSTRAINT task_operational_events_follow_up_shape_check
      CHECK ((event_type = 'FOLLOW_UP_CREATED') = (follow_up_task_id IS NOT NULL)),
    CONSTRAINT task_operational_events_idempotency_shape_check
      CHECK ((idempotency_key IS NULL) = (payload_fingerprint IS NULL)),
    CONSTRAINT task_operational_events_idempotency_not_blank_check
      CHECK (idempotency_key IS NULL OR length(btrim(idempotency_key)) > 0),
    CONSTRAINT task_operational_events_fingerprint_not_blank_check
      CHECK (payload_fingerprint IS NULL OR length(btrim(payload_fingerprint)) > 0)
  );

  CREATE INDEX task_operational_events_task_created_idx
    ON public.task_operational_events (task_id, created_at, id);
  CREATE UNIQUE INDEX task_operational_events_idempotency_unique
    ON public.task_operational_events (actor_id, task_id, event_type, idempotency_key)
    WHERE idempotency_key IS NOT NULL;
`;

export const POSTGRES_SCHEMA_V18_SECURITY_SQL = `
  ALTER TABLE public.task_operational_events ENABLE ROW LEVEL SECURITY;
  REVOKE ALL PRIVILEGES ON TABLE public.task_operational_events FROM PUBLIC;

  DO $$
  DECLARE
    client_role text;
  BEGIN
    FOR client_role IN
      SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated')
    LOOP
      EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.task_operational_events FROM %I', client_role);
    END LOOP;
  END
  $$;
`;

type Row = Record<string, unknown>;

function normalized(value: string | null | undefined): string {
  return (value ?? "")
    .toLowerCase()
    .replace(/public\./g, "")
    .replace(/::(?:text|uuid|boolean)\b/g, "")
    .replace(/["\s()]+/g, "");
}

const taskConstraints = [
  ["tasks_v18_id_source_request_unique", "UNIQUE (id, source_request_id)"],
  ["tasks_v18_predecessor_id_unique", "UNIQUE (predecessor_task_id, id)"],
  ["tasks_v18_predecessor_source_fk", "FOREIGN KEY (predecessor_task_id, source_request_id) REFERENCES tasks (id, source_request_id) ON DELETE RESTRICT"],
  ["tasks_v18_predecessor_not_self_check", "CHECK (predecessor_task_id IS NULL OR predecessor_task_id <> id)"],
] as const;

const eventConstraints = [
  ["task_operational_events_task_fk", "FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE RESTRICT"],
  ["task_operational_events_actor_fk", "FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE RESTRICT"],
  ["task_operational_events_follow_up_direct_child_fk", "FOREIGN KEY (task_id, follow_up_task_id) REFERENCES tasks(predecessor_task_id, id) ON DELETE RESTRICT"],
  ["task_operational_events_type_check", "CHECK ((event_type = ANY (ARRAY['BLOCKED_CLARIFICATION', 'RESOLUTION_CORRECTION', 'FOLLOW_UP_CREATED'])))"],
  ["task_operational_events_instruction_not_blank_check", "CHECK (length(btrim(instruction_text)) > 0)"],
  ["task_operational_events_follow_up_shape_check", "CHECK ((event_type = 'FOLLOW_UP_CREATED') = (follow_up_task_id IS NOT NULL))"],
  ["task_operational_events_idempotency_shape_check", "CHECK ((idempotency_key IS NULL) = (payload_fingerprint IS NULL))"],
  ["task_operational_events_idempotency_not_blank_check", "CHECK (idempotency_key IS NULL OR length(btrim(idempotency_key)) > 0)"],
  ["task_operational_events_fingerprint_not_blank_check", "CHECK (payload_fingerprint IS NULL OR length(btrim(payload_fingerprint)) > 0)"],
] as const;

export async function verifySchemaMigrationV18(db: SchemaExecutor, postgres: boolean): Promise<void> {
  const fail = () => { throw new Error("Schema migration v18 invariant verification failed."); };
  const columnRows = await db.query<Row>(`SELECT table_name,column_name,data_type,is_nullable,column_default
    FROM information_schema.columns WHERE table_schema='public'
      AND (table_name='tasks' AND column_name='predecessor_task_id' OR table_name='task_operational_events')`);
  const expectedColumns: Array<[string, string, string, string]> = [
    ["tasks", "predecessor_task_id", "uuid", "YES"],
    ["task_operational_events", "id", "uuid", "NO"],
    ["task_operational_events", "task_id", "uuid", "NO"],
    ["task_operational_events", "event_type", "text", "NO"],
    ["task_operational_events", "actor_id", "uuid", "NO"],
    ["task_operational_events", "instruction_text", "text", "NO"],
    ["task_operational_events", "follow_up_task_id", "uuid", "YES"],
    ["task_operational_events", "idempotency_key", "text", "YES"],
    ["task_operational_events", "payload_fingerprint", "text", "YES"],
    ["task_operational_events", "created_at", "timestamp with time zone", "NO"],
  ];
  for (const [table, column, type, nullable] of expectedColumns) {
    const row = columnRows.rows.find((candidate) =>
      candidate.table_name === table && candidate.column_name === column);
    if (!row || row.data_type !== type || row.is_nullable !== nullable || row.column_default !== null) fail();
  }

  const constraints = await db.query<Row>(`SELECT c.relname AS table_name,k.conname,k.convalidated,
      pg_get_constraintdef(k.oid) AS definition FROM pg_constraint k
    JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname IN ('tasks','task_operational_events')`);
  for (const [name, definition] of taskConstraints) {
    const row = constraints.rows.find((candidate) => candidate.table_name === "tasks" && candidate.conname === name);
    if (!row || row.convalidated !== true || normalized(String(row.definition)) !== normalized(definition))
      throw new Error(`Schema migration v18 invariant verification failed: ${name}`);
  }
  for (const [name, definition] of eventConstraints) {
    const row = constraints.rows.find((candidate) => candidate.table_name === "task_operational_events" && candidate.conname === name);
    if (!row || row.convalidated !== true || normalized(String(row.definition)) !== normalized(definition))
      throw new Error(`Schema migration v18 invariant verification failed: ${name}`);
  }

  const indexes = await db.query<Row>(`SELECT i.relname AS name,t.relname AS table_name,x.indisunique,x.indisvalid,x.indisready,
      pg_get_indexdef(x.indexrelid) AS definition FROM pg_index x
    JOIN pg_class i ON i.oid=x.indexrelid JOIN pg_class t ON t.oid=x.indrelid
    JOIN pg_namespace n ON n.oid=t.relnamespace
    WHERE n.nspname='public' AND t.relname IN ('tasks','task_operational_events')`);
  const expectedIndexes = [
    ["tasks", "tasks_v18_one_direct_child_unique", true, "CREATE UNIQUE INDEX tasks_v18_one_direct_child_unique ON tasks USING btree (predecessor_task_id) WHERE (predecessor_task_id IS NOT NULL)"],
    ["task_operational_events", "task_operational_events_task_created_idx", false, "CREATE INDEX task_operational_events_task_created_idx ON task_operational_events USING btree (task_id, created_at, id)"],
    ["task_operational_events", "task_operational_events_idempotency_unique", true, "CREATE UNIQUE INDEX task_operational_events_idempotency_unique ON task_operational_events USING btree (actor_id, task_id, event_type, idempotency_key) WHERE (idempotency_key IS NOT NULL)"],
  ] as const;
  for (const [table, name, unique, definition] of expectedIndexes) {
    const row = indexes.rows.find((candidate) => candidate.table_name === table && candidate.name === name);
    if (!row || row.indisunique !== unique || row.indisvalid !== true || row.indisready !== true ||
        normalized(String(row.definition)) !== normalized(definition)) fail();
  }

  if (postgres) {
    const security = await db.query<Row>(`SELECT c.relrowsecurity,
      NOT EXISTS (SELECT 1 FROM pg_catalog.aclexplode(COALESCE(c.relacl,pg_catalog.acldefault('r',c.relowner))) access
        WHERE access.grantee=0 OR pg_catalog.pg_get_userbyid(access.grantee) IN ('anon','authenticated')) AS restricted
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname='task_operational_events'`);
    if (security.rows.length !== 1 || security.rows[0]?.relrowsecurity !== true || security.rows[0]?.restricted !== true) fail();
  }
}

export async function applySchemaMigrationV18(db: SchemaExecutor, postgres: boolean): Promise<void> {
  const versions = (await db.query<{ version: number }>(
    "SELECT version FROM public.schema_migrations ORDER BY version",
  )).rows.map((row) => row.version);
  const legacyV17 = versions.length === 17 && versions.every((version, index) => version === index + 1);
  const cleanV17 = JSON.stringify(versions) === "[17]";
  const legacyV18 = [18,19].includes(versions.length) && versions.every((version, index) => version === index + 1);
  const cleanV18 = ["[17,18]", "[17,18,19]"].includes(JSON.stringify(versions));
  if (!legacyV17 && !cleanV17 && !legacyV18 && !cleanV18)
    throw new Error("Schema migration v18 ledger invariant verification failed.");
  if (!legacyV18 && !cleanV18) {
    await db.exec(SCHEMA_MIGRATION_V18_SQL);
    if (postgres) await db.exec(POSTGRES_SCHEMA_V18_SECURITY_SQL);
    await verifySchemaMigrationV18(db, postgres);
    await db.exec("INSERT INTO public.schema_migrations(version) VALUES (18)");
    return;
  }
  await verifySchemaMigrationV18(db, postgres);
}
