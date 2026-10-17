import type { SchemaExecutor } from "./schema-contract";

export const V19_TABLES = ["task_assignment_cycles", "task_justification_requests", "task_reassignment_operations"] as const;
export const SCHEMA_MIGRATION_V19_SQL = `
  ALTER TABLE public.tasks ADD COLUMN current_assignment_cycle_id uuid NULL;
  CREATE TABLE public.task_assignment_cycles (
    id uuid PRIMARY KEY,
    task_id uuid NOT NULL REFERENCES public.tasks(id) DEFERRABLE INITIALLY DEFERRED,
    assignee_id uuid NOT NULL,
    assigning_actor_id uuid NULL REFERENCES public.users(id),
    provenance text NOT NULL CHECK (provenance IN ('NATIVE','OBSERVED_LEGACY')),
    assigned_at timestamptz NULL,
    observed_at timestamptz NOT NULL,
    ended_at timestamptz NULL,
    deadline_revision bigint NOT NULL DEFAULT 0 CHECK (deadline_revision >= 0),
    updated_at timestamptz NOT NULL,
    UNIQUE (task_id, id),
    UNIQUE (id, assignee_id),
    CHECK ((provenance='NATIVE' AND assigned_at IS NOT NULL) OR
      (provenance='OBSERVED_LEGACY' AND assigned_at IS NULL AND assigning_actor_id IS NULL)),
    CHECK (ended_at IS NULL OR ended_at >= observed_at)
  );
  CREATE UNIQUE INDEX task_assignment_cycles_current_unique ON public.task_assignment_cycles(task_id) WHERE ended_at IS NULL;
  ALTER TABLE public.tasks ADD CONSTRAINT tasks_current_cycle_same_task_fk
    FOREIGN KEY (id,current_assignment_cycle_id) REFERENCES public.task_assignment_cycles(task_id,id)
    DEFERRABLE INITIALLY DEFERRED;
  CREATE TABLE public.task_justification_requests (
    id uuid PRIMARY KEY,
    assignment_cycle_id uuid NOT NULL,
    recipient_user_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('UNACKNOWLEDGED_ASSIGNMENT','OVERDUE_BLOCKAGE')),
    deadline_revision bigint NULL CHECK (deadline_revision >= 0),
    deadline_snapshot timestamptz NULL,
    state text NOT NULL DEFAULT 'PENDING' CHECK (state IN ('PENDING','COMPLETED','INVALIDATED')),
    created_at timestamptz NOT NULL,
    respond_by timestamptz NULL,
    completed_at timestamptz NULL,
    invalidated_at timestamptz NULL,
    terminal_reason text NULL,
    response_reference uuid NULL,
    FOREIGN KEY (assignment_cycle_id,recipient_user_id) REFERENCES public.task_assignment_cycles(id,assignee_id),
    CHECK ((kind='OVERDUE_BLOCKAGE' AND deadline_revision IS NOT NULL AND deadline_snapshot IS NOT NULL)
      OR (kind='UNACKNOWLEDGED_ASSIGNMENT' AND deadline_revision IS NULL AND deadline_snapshot IS NULL)),
    CHECK ((state='PENDING' AND completed_at IS NULL AND invalidated_at IS NULL AND terminal_reason IS NULL AND response_reference IS NULL)
      OR (state='COMPLETED' AND completed_at IS NOT NULL AND invalidated_at IS NULL AND terminal_reason IS NOT NULL AND length(btrim(terminal_reason))>0)
      OR (state='INVALIDATED' AND invalidated_at IS NOT NULL AND completed_at IS NULL AND terminal_reason IS NOT NULL AND length(btrim(terminal_reason))>0))
  );
  CREATE UNIQUE INDEX task_justification_unack_unique ON public.task_justification_requests(assignment_cycle_id,kind)
    WHERE kind='UNACKNOWLEDGED_ASSIGNMENT';
  CREATE UNIQUE INDEX task_justification_overdue_unique ON public.task_justification_requests(assignment_cycle_id,kind,deadline_revision)
    WHERE kind='OVERDUE_BLOCKAGE';
  CREATE INDEX task_justification_pending_idx ON public.task_justification_requests(assignment_cycle_id) WHERE state='PENDING';
  CREATE TABLE public.task_reassignment_operations (
    id uuid PRIMARY KEY,
    task_id uuid NOT NULL REFERENCES public.tasks(id),
    actor_id uuid NOT NULL REFERENCES public.users(id),
    payload_fingerprint text NOT NULL CHECK (length(payload_fingerprint)=64),
    state text NOT NULL DEFAULT 'PENDING' CHECK (state IN ('PENDING','COMPLETED','ABORTED')),
    result jsonb NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    completed_at timestamptz NULL,
    aborted_at timestamptz NULL,
    CONSTRAINT task_reassignment_operation_terminal_shape CHECK ((state='PENDING' AND result IS NULL AND completed_at IS NULL AND aborted_at IS NULL)
      OR (state='COMPLETED' AND result IS NOT NULL AND completed_at IS NOT NULL AND aborted_at IS NULL)
      OR (state='ABORTED' AND result IS NULL AND completed_at IS NULL AND aborted_at IS NOT NULL))
  );

  -- A single database invariant covers every Task writer, including fulfillment,
  -- follow-up, resume, clarification and deadline-only writes. No rows are scanned
  -- at migration/startup. Existing Tasks are observed only when individually written.
  CREATE FUNCTION public.task_assignment_context_v19() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog, public AS $body$
  DECLARE
    cycle public.task_assignment_cycles%ROWTYPE;
    cycle_id uuid;
    stamp timestamptz := clock_timestamp();
    context_task text := current_setting('barrels.assignment_task',true);
    actor text := current_setting('barrels.assignment_actor',true);
    force_cycle boolean := false;
    initial_native boolean := false;
  BEGIN
    IF TG_OP='INSERT' THEN
      initial_native := context_task=NEW.id::text AND NULLIF(actor,'') IS NOT NULL;
    ELSE
      IF NEW.current_assignment_cycle_id IS DISTINCT FROM OLD.current_assignment_cycle_id THEN
        RAISE EXCEPTION 'assignment cycle pointer is server owned';
      END IF;
      force_cycle := (context_task=NEW.id::text AND current_setting('barrels.assignment_new_cycle',true)='on')
        OR NEW.assignee_id IS DISTINCT FROM OLD.assignee_id;
      IF OLD.current_assignment_cycle_id IS NOT NULL THEN
        SELECT * INTO STRICT cycle FROM public.task_assignment_cycles
          WHERE id=OLD.current_assignment_cycle_id AND task_id=OLD.id AND ended_at IS NULL FOR UPDATE;
        IF cycle.assignee_id<>OLD.assignee_id THEN RAISE EXCEPTION 'assignment context mismatch'; END IF;
        IF force_cycle THEN
          UPDATE public.task_assignment_cycles SET ended_at=stamp,updated_at=stamp WHERE id=cycle.id;
          UPDATE public.task_justification_requests SET state='INVALIDATED',invalidated_at=stamp,terminal_reason='REASSIGNED'
            WHERE assignment_cycle_id=cycle.id AND state='PENDING';
        ELSE
          IF NEW.due_at IS DISTINCT FROM OLD.due_at THEN
            UPDATE public.task_assignment_cycles SET deadline_revision=deadline_revision+1,updated_at=stamp WHERE id=cycle.id;
            UPDATE public.task_justification_requests SET state='INVALIDATED',invalidated_at=stamp,terminal_reason='DEADLINE_CHANGED'
              WHERE assignment_cycle_id=cycle.id AND kind='OVERDUE_BLOCKAGE' AND state='PENDING';
          END IF;
          RETURN NEW;
        END IF;
      END IF;
    END IF;
    cycle_id := gen_random_uuid();
    INSERT INTO public.task_assignment_cycles(id,task_id,assignee_id,assigning_actor_id,provenance,assigned_at,observed_at,updated_at,deadline_revision)
      VALUES(cycle_id,NEW.id,NEW.assignee_id,
        CASE WHEN context_task=NEW.id::text THEN NULLIF(actor,'')::uuid ELSE NULL END,
        CASE WHEN initial_native OR force_cycle THEN 'NATIVE' ELSE 'OBSERVED_LEGACY' END,
        CASE WHEN initial_native OR force_cycle THEN stamp ELSE NULL END,stamp,stamp,
        CASE WHEN TG_OP='UPDATE' AND NOT COALESCE(force_cycle,false) AND NEW.due_at IS DISTINCT FROM OLD.due_at THEN 1 ELSE 0 END);
    NEW.current_assignment_cycle_id := cycle_id;
    RETURN NEW;
  END;
  $body$;
  CREATE TRIGGER tasks_assignment_context_v19 BEFORE INSERT OR UPDATE ON public.tasks
    FOR EACH ROW EXECUTE FUNCTION public.task_assignment_context_v19();
`;

export const SCHEMA_V19_SECURITY_SQL = `
  REVOKE ALL ON FUNCTION public.task_assignment_context_v19() FROM PUBLIC;
  ALTER TABLE public.task_assignment_cycles ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.task_justification_requests ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.task_reassignment_operations ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON public.task_assignment_cycles,public.task_justification_requests,public.task_reassignment_operations FROM PUBLIC;
  DO $body$ DECLARE role_name text; BEGIN
    FOR role_name IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
      EXECUTE format('REVOKE ALL ON public.task_assignment_cycles,public.task_justification_requests,public.task_reassignment_operations FROM %I',role_name);
      EXECUTE format('REVOKE ALL ON FUNCTION public.task_assignment_context_v19() FROM %I',role_name);
    END LOOP;
  END $body$;
`;

export async function verifySchemaMigrationV19(db: SchemaExecutor, postgres: boolean): Promise<void> {
  const fail = () => { throw new Error("Schema migration v19 invariant verification failed."); };
  const tables = (await db.query<{relname:string;relrowsecurity:boolean}>(`SELECT c.relname,c.relrowsecurity FROM pg_class c
    JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relname=ANY($1::text[])`, [[...V19_TABLES]])).rows;
  if (tables.length!==3 || (postgres && tables.some(t=>!t.relrowsecurity))) fail();
  const pointer = (await db.query(`SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='tasks'
    AND column_name='current_assignment_cycle_id' AND data_type='uuid' AND is_nullable='YES'`)).rows;
  if (pointer.length!==1) fail();
  if ((await db.query(`SELECT 1 FROM information_schema.columns WHERE table_schema='public'
    AND table_name='task_reassignment_operations' AND
      ((column_name='state' AND data_type='text' AND is_nullable='NO' AND column_default LIKE '%PENDING%') OR
       (column_name='aborted_at' AND data_type='timestamp with time zone' AND is_nullable='YES'))`)).rows.length!==2) fail();
  const terminalShape=(await db.query<{definition:string}>(`SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint
    WHERE conrelid='public.task_reassignment_operations'::regclass AND conname='task_reassignment_operation_terminal_shape' AND convalidated`)).rows[0];
  if (!terminalShape || !['PENDING','COMPLETED','ABORTED','result','completed_at','aborted_at'].every(part=>terminalShape.definition.includes(part))) fail();
  const constraint = (await db.query<{definition:string}>(`SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint
    WHERE conrelid='public.tasks'::regclass AND conname='tasks_current_cycle_same_task_fk' AND convalidated AND condeferrable`)).rows[0];
  if (!constraint?.definition.includes("FOREIGN KEY (id, current_assignment_cycle_id) REFERENCES task_assignment_cycles(task_id, id)")) fail();
  const indexes = (await db.query(`SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid
    WHERE c.relname=ANY($1::text[]) AND i.indisunique AND i.indisvalid AND i.indisready`,
    [["task_assignment_cycles_current_unique","task_justification_unack_unique","task_justification_overdue_unique"]])).rows;
  if (indexes.length!==3) fail();
  if ((await db.query(`SELECT 1 FROM pg_trigger WHERE tgrelid='public.tasks'::regclass
    AND tgname='tasks_assignment_context_v19' AND tgenabled='O' AND tgtype=23 AND NOT tgisinternal`)).rows.length!==1) fail();
  const routine=(await db.query<{prosrc:string;prosecdef:boolean}>(`SELECT p.prosrc,p.prosecdef FROM pg_proc p
    JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='task_assignment_context_v19' AND p.pronargs=0`)).rows;
  if (routine.length!==1 || routine[0]!.prosecdef || routine[0]!.prosrc.trim()!==SCHEMA_MIGRATION_V19_SQL.split('$body$')[1]!.trim()) fail();
  if (postgres && (await db.query(`SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a
    WHERE n.nspname='public' AND p.proname='task_assignment_context_v19' AND
      (a.grantee=0 OR pg_get_userbyid(a.grantee) IN ('anon','authenticated','service_role'))`)).rows.length) fail();
  if (postgres && (await db.query(`SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl,acldefault('r',c.relowner))) a
    WHERE n.nspname='public' AND c.relname=ANY($1::text[]) AND
      (a.grantee=0 OR pg_get_userbyid(a.grantee) IN ('anon','authenticated','service_role'))`, [[...V19_TABLES]])).rows.length) fail();
}

export async function applySchemaMigrationV19(db: SchemaExecutor, postgres: boolean): Promise<void> {
  const versions=(await db.query<{version:number}>("SELECT version FROM public.schema_migrations ORDER BY version")).rows.map(r=>r.version);
  const valid=(n:number)=>JSON.stringify(versions)===JSON.stringify([17,...Array.from({length:n-17},(_,i)=>18+i)]) ||
    (versions.length===n && versions.every((v,i)=>v===i+1));
  if (!valid(18) && !valid(19)) throw new Error("Schema migration v19 ledger invariant verification failed.");
  if (!valid(19)) {
    await db.exec(SCHEMA_MIGRATION_V19_SQL);
    if (postgres) await db.exec(SCHEMA_V19_SECURITY_SQL);
    await verifySchemaMigrationV19(db,postgres);
    await db.exec("INSERT INTO public.schema_migrations(version) VALUES (19)");
  } else await verifySchemaMigrationV19(db,postgres);
}
