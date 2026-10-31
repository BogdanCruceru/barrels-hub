import type { SchemaExecutor } from "./schema-contract";
import { verifySchemaMigrationV19 } from "./schema-v19";

export const V20_TABLES = ["task_justification_review_events"] as const;
export const SCHEMA_MIGRATION_V20_SQL = `
  CREATE TABLE public.task_justification_review_events (
    id uuid PRIMARY KEY,
    request_id uuid NOT NULL REFERENCES public.task_justification_requests(id) ON DELETE RESTRICT,
    actor_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    kind text NOT NULL CHECK (kind IN ('ANALYZED','CLARIFICATION_REQUESTED','CLARIFICATION_RESPONDED')),
    message text NULL,
    predecessor_id uuid NULL,
    ordinal bigint NOT NULL CHECK (ordinal>0),
    fingerprint text NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE(request_id,id),
    UNIQUE(request_id,ordinal),
    FOREIGN KEY(request_id,predecessor_id) REFERENCES public.task_justification_review_events(request_id,id) ON DELETE RESTRICT,
    CHECK ((ordinal=1 AND predecessor_id IS NULL) OR (ordinal>1 AND predecessor_id IS NOT NULL)),
    CHECK ((kind='ANALYZED' AND message IS NULL) OR
      (kind IN ('CLARIFICATION_REQUESTED','CLARIFICATION_RESPONDED') AND message IS NOT NULL AND length(btrim(message)) BETWEEN 1 AND 2000))
  );
  CREATE FUNCTION public.task_justification_review_guard_v20() RETURNS trigger
  LANGUAGE plpgsql SET search_path=pg_catalog,public AS $body$
  DECLARE
    task_id uuid;
    task_cycle uuid;
    request_cycle uuid;
    request_state text;
    recipient uuid;
    tail public.task_justification_review_events%ROWTYPE;
  BEGIN
    IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'justification review history is append only'; END IF;
    SELECT c.task_id INTO STRICT task_id FROM public.task_justification_requests r
      JOIN public.task_assignment_cycles c ON c.id=r.assignment_cycle_id WHERE r.id=NEW.request_id;
    SELECT t.current_assignment_cycle_id INTO STRICT task_cycle FROM public.tasks t WHERE t.id=task_id FOR UPDATE;
    SELECT r.assignment_cycle_id,r.state,r.recipient_user_id INTO STRICT request_cycle,request_state,recipient
      FROM public.task_justification_requests r WHERE r.id=NEW.request_id AND r.kind='UNACKNOWLEDGED_ASSIGNMENT' FOR UPDATE;
    IF request_state<>'COMPLETED' OR task_cycle IS DISTINCT FROM request_cycle THEN
      RAISE EXCEPTION 'justification review context is no longer current';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.task_assignment_cycles c WHERE c.id=request_cycle AND c.ended_at IS NULL)
      OR NOT EXISTS (SELECT 1 FROM public.task_justification_requests r JOIN public.audit_events a ON a.id=r.response_reference
        WHERE r.id=NEW.request_id AND a.actor_id=recipient AND a.resource_id=r.id AND a.resource_type='TASK_JUSTIFICATION'
          AND a.action='TASK_UNACKNOWLEDGED_JUSTIFICATION_SUBMITTED' AND a.metadata->>'assignmentCycleId'=request_cycle::text
          AND jsonb_typeof(a.metadata->'reason')='string' AND length(btrim(a.metadata->>'reason'))>0) THEN
      RAISE EXCEPTION 'justification initial response or cycle integrity mismatch';
    END IF;
    SELECT * INTO tail FROM public.task_justification_review_events WHERE request_id=NEW.request_id ORDER BY ordinal DESC LIMIT 1;
    IF NEW.ordinal<>COALESCE(tail.ordinal,0)+1 OR NEW.predecessor_id IS DISTINCT FROM tail.id THEN
      RAISE EXCEPTION 'justification review predecessor mismatch';
    END IF;
    IF NEW.kind='CLARIFICATION_RESPONDED' THEN
      IF tail.kind IS DISTINCT FROM 'CLARIFICATION_REQUESTED' OR NEW.actor_id<>recipient THEN
        RAISE EXCEPTION 'justification clarification response mismatch';
      END IF;
    ELSIF NEW.kind NOT IN ('ANALYZED','CLARIFICATION_REQUESTED') OR tail.kind='CLARIFICATION_REQUESTED'
      OR (NEW.kind='ANALYZED' AND tail.kind='ANALYZED') THEN
      RAISE EXCEPTION 'justification review transition mismatch';
    END IF;
    RETURN NEW;
  END;
  $body$;
  CREATE TRIGGER task_justification_review_guard_v20 BEFORE INSERT OR UPDATE OR DELETE
    ON public.task_justification_review_events FOR EACH ROW EXECUTE FUNCTION public.task_justification_review_guard_v20();
`;
export const SCHEMA_V20_SECURITY_SQL = `
  ALTER TABLE public.task_justification_review_events ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON public.task_justification_review_events FROM PUBLIC;
  REVOKE ALL ON FUNCTION public.task_justification_review_guard_v20() FROM PUBLIC;
  DO $body$ DECLARE role_name text; BEGIN
    FOR role_name IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
      EXECUTE format('REVOKE ALL ON public.task_justification_review_events FROM %I',role_name);
      EXECUTE format('REVOKE ALL ON FUNCTION public.task_justification_review_guard_v20() FROM %I',role_name);
    END LOOP;
  END $body$;
`;

export async function verifySchemaMigrationV20(db: SchemaExecutor, postgres: boolean): Promise<void> {
  const fail = (): never => { throw new Error("Schema migration v20 invariant verification failed."); };
  const table = (await db.query<{relrowsecurity:boolean}>(`SELECT c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname='task_justification_review_events' AND c.relkind='r'`)).rows;
  if (table.length!==1 || (postgres && !table[0]!.relrowsecurity)) fail();
  if ((await db.query(`SELECT 1 FROM pg_class c WHERE c.oid='public.task_justification_review_events'::regclass
    AND c.relowner<>(SELECT relowner FROM pg_class WHERE oid='public.task_justification_requests'::regclass)`)).rows.length) fail();
  if ((await db.query(`SELECT 1 FROM pg_policy WHERE polrelid='public.task_justification_review_events'::regclass`)).rows.length) fail();
  const columns = (await db.query<{column_name:string;data_type:string;is_nullable:string}>(`SELECT column_name,data_type,is_nullable FROM information_schema.columns
    WHERE table_schema='public' AND table_name='task_justification_review_events' ORDER BY ordinal_position`)).rows;
  const expected = [ ['id','uuid','NO'],['request_id','uuid','NO'],['actor_id','uuid','NO'],['kind','text','NO'],['message','text','YES'],
    ['predecessor_id','uuid','YES'],['ordinal','bigint','NO'],['fingerprint','text','NO'],['created_at','timestamp with time zone','NO'] ];
  if (JSON.stringify(columns.map(c=>[c.column_name,c.data_type,c.is_nullable]))!==JSON.stringify(expected)) fail();
  const constraints = (await db.query<{definition:string}>(`SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint
    WHERE conrelid='public.task_justification_review_events'::regclass AND convalidated AND contype IN ('p','u','f')`)).rows.map(c=>c.definition).sort();
  const expectedConstraints = [ 'PRIMARY KEY (id)', 'UNIQUE (request_id, id)', 'UNIQUE (request_id, ordinal)',
    'FOREIGN KEY (request_id) REFERENCES task_justification_requests(id) ON DELETE RESTRICT',
    'FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE RESTRICT',
    'FOREIGN KEY (request_id, predecessor_id) REFERENCES task_justification_review_events(request_id, id) ON DELETE RESTRICT' ].sort();
  if (JSON.stringify(constraints)!==JSON.stringify(expectedConstraints)) fail();
  if ((await db.query(`SELECT 1 FROM pg_constraint WHERE conrelid='public.task_justification_review_events'::regclass AND contype='c' AND convalidated`)).rows.length!==5) fail();
  const routine=(await db.query<{prosrc:string;prosecdef:boolean}>(`SELECT p.prosrc,p.prosecdef FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname='task_justification_review_guard_v20' AND p.pronargs=0`)).rows;
  if (routine.length!==1 || routine[0]!.prosecdef || routine[0]!.prosrc.trim()!==SCHEMA_MIGRATION_V20_SQL.split('$body$')[1]!.trim()) fail();
  if ((await db.query(`SELECT 1 FROM pg_trigger WHERE tgrelid='public.task_justification_review_events'::regclass
    AND tgname='task_justification_review_guard_v20' AND tgenabled='O' AND tgtype=31 AND NOT tgisinternal`)).rows.length!==1) fail();
  if (postgres && (await db.query(`SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl,acldefault('r',c.relowner))) a WHERE n.nspname='public'
    AND c.relname='task_justification_review_events' AND (a.grantee=0 OR pg_get_userbyid(a.grantee) IN ('anon','authenticated','service_role'))`)).rows.length) fail();
  if (postgres && (await db.query(`SELECT 1 FROM pg_attribute c CROSS JOIN LATERAL aclexplode(c.attacl) a
    WHERE c.attrelid='public.task_justification_review_events'::regclass AND NOT c.attisdropped
      AND (a.grantee=0 OR pg_get_userbyid(a.grantee) IN ('anon','authenticated','service_role'))`)).rows.length) fail();
  if (postgres && (await db.query(`SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a WHERE n.nspname='public'
    AND p.proname='task_justification_review_guard_v20' AND (a.grantee=0 OR pg_get_userbyid(a.grantee) IN ('anon','authenticated','service_role'))`)).rows.length) fail();
}

/** Caller supplies one transaction and the existing initialization/migration lock. */
export async function applySchemaMigrationV20(db: SchemaExecutor, postgres: boolean): Promise<void> {
  const versions=(await db.query<{version:number}>("SELECT version FROM public.schema_migrations ORDER BY version")).rows.map(r=>r.version);
  const valid=(n:number)=>JSON.stringify(versions)===JSON.stringify([17,...Array.from({length:n-17},(_,i)=>18+i)]) ||
    (versions.length===n && versions.every((v,i)=>v===i+1));
  if (!valid(19) && !valid(20)) throw new Error("Schema migration v20 ledger invariant verification failed.");
  await verifySchemaMigrationV19(db,postgres);
  if (!valid(20)) {
    await db.exec(SCHEMA_MIGRATION_V20_SQL);
    if (postgres) await db.exec(SCHEMA_V20_SECURITY_SQL);
    await verifySchemaMigrationV20(db,postgres);
    await db.exec("INSERT INTO public.schema_migrations(version) VALUES(20)");
  } else await verifySchemaMigrationV20(db,postgres);
}
