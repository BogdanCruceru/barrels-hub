import type { SchemaExecutor } from "./schema-contract";

export const V21_TABLES = ["task_conversation_messages"] as const;

const migration = `
  CREATE TABLE public.task_conversation_messages (
    id uuid PRIMARY KEY,
    task_id uuid NOT NULL REFERENCES public.tasks(id) ON DELETE RESTRICT,
    author_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    client_message_id uuid NOT NULL,
    body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 2000),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (task_id, author_id, client_message_id)
  );
  CREATE INDEX task_conversation_messages_history_idx
    ON public.task_conversation_messages (task_id, created_at DESC, id DESC);
`;

const security = `
  ALTER TABLE public.task_conversation_messages ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON public.task_conversation_messages FROM PUBLIC;
  DO $body$ DECLARE role_name text; BEGIN
    FOR role_name IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
      EXECUTE format('REVOKE ALL ON public.task_conversation_messages FROM %I',role_name);
    END LOOP;
  END $body$;
`;

export async function verifySchemaMigrationV21(db: SchemaExecutor, postgres: boolean): Promise<void> {
  const fail = (): never => { throw new Error("Schema migration v21 invariant verification failed."); };
  const table = (await db.query<{ relrowsecurity: boolean; same_owner: boolean }>(`
    SELECT c.relrowsecurity, c.relowner=t.relowner AS same_owner
    FROM pg_class c CROSS JOIN pg_class t
    WHERE c.oid=to_regclass('public.task_conversation_messages') AND c.relkind='r'
      AND t.oid='public.tasks'::regclass`)).rows[0];
  if (!table?.same_owner || (postgres && !table.relrowsecurity)) fail();

  const columns = (await db.query<{ signature: string }>(`
    SELECT column_name||':'||data_type||':'||is_nullable AS signature
    FROM information_schema.columns
    WHERE table_schema='public' AND table_name='task_conversation_messages'
    ORDER BY ordinal_position`)).rows.map(row => row.signature);
  if (columns.join(",") !== "id:uuid:NO,task_id:uuid:NO,author_id:uuid:NO,client_message_id:uuid:NO,body:text:NO,created_at:timestamp with time zone:NO") fail();

  const constraints = (await db.query<{ definition: string }>(`
    SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint
    WHERE conrelid='public.task_conversation_messages'::regclass
      AND convalidated AND contype IN ('p','u','f')
    ORDER BY definition`)).rows.map(row => row.definition);
  const expected = [
    "FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE RESTRICT",
    "FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE RESTRICT",
    "PRIMARY KEY (id)",
    "UNIQUE (task_id, author_id, client_message_id)",
  ];
  if (constraints.sort().join("|") !== expected.join("|")) fail();
  const hasBodyCheck = (await db.query(`
    SELECT 1 FROM pg_constraint WHERE conrelid='public.task_conversation_messages'::regclass
      AND contype='c' AND convalidated
      AND pg_get_constraintdef(oid) LIKE '%char_length(btrim(body))%'
  `)).rows.length === 1;
  if (!hasBodyCheck) fail();

  if (postgres && (await db.query(`
    SELECT 1 FROM pg_class c
    CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('r',c.relowner))) acl
    WHERE c.oid='public.task_conversation_messages'::regclass AND acl.grantee<>c.relowner
    UNION ALL
    SELECT 1 FROM pg_attribute a CROSS JOIN LATERAL aclexplode(a.attacl) acl
    WHERE a.attrelid='public.task_conversation_messages'::regclass AND NOT a.attisdropped
    UNION ALL
    SELECT 1 FROM pg_policy WHERE polrelid='public.task_conversation_messages'::regclass
  `)).rows.length) fail();
}

/** Apply inside the existing schema transaction and initialization lock. */
export async function applySchemaMigrationV21(db: SchemaExecutor, postgres: boolean): Promise<void> {
  const versions = (await db.query<{ version: number }>(
    "SELECT version FROM public.schema_migrations ORDER BY version",
  )).rows.map(row => row.version);
  const first = versions[0];
  const current = versions.at(-1);
  if ((first !== 1 && first !== 17) || (current !== 20 && current !== 21) ||
      versions.some((version, index) => version !== first + index)) {
    throw new Error("Schema migration v21 ledger invariant verification failed.");
  }
  if (current === 20) {
    await db.exec(migration);
    if (postgres) await db.exec(security);
  }
  await verifySchemaMigrationV21(db, postgres);
  if (current === 20) await db.exec("INSERT INTO public.schema_migrations(version) VALUES(21)");
}
