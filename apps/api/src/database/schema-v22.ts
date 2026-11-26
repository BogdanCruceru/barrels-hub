import type { SchemaExecutor } from "./schema-contract";
import { verifySchemaMigrationV21 } from "./schema-v21";
import { inspectV21AttachmentAccess, verifyV22RoleBoundary } from "./v22-permissions";

const contentGuard = `BEGIN
  IF NEW.body IS NULL AND NOT EXISTS (SELECT 1 FROM public.attachments WHERE task_id=NEW.task_id
    AND conversation_message_id=NEW.id AND attachment_role='CONVERSATION' AND status='AVAILABLE') THEN
    RAISE EXCEPTION 'photo-only message requires a final attachment' USING ERRCODE='23514';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.author_id IS DISTINCT FROM OLD.author_id AND EXISTS (
    SELECT 1 FROM public.attachments WHERE task_id=NEW.task_id AND conversation_message_id=NEW.id
      AND uploaded_by_user_id<>NEW.author_id) THEN
    RAISE EXCEPTION 'invalid conversation message owner' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END`;
const linkGuard = `BEGIN
  IF TG_OP <> 'INSERT' AND OLD.conversation_message_id IS NOT NULL THEN
    RAISE EXCEPTION 'published conversation attachment is immutable' USING ERRCODE='23514';
  END IF;
  IF TG_OP <> 'DELETE' AND NEW.conversation_message_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.task_conversation_messages m WHERE m.task_id=NEW.task_id
      AND m.id=NEW.conversation_message_id AND m.author_id=NEW.uploaded_by_user_id) THEN
    RAISE EXCEPTION 'invalid conversation attachment owner' USING ERRCODE='23514';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END`;

const migration = `
  ALTER TABLE public.task_conversation_messages ALTER COLUMN body DROP NOT NULL,
    ADD CONSTRAINT conversation_task_message_unique UNIQUE(task_id,id);
  ALTER TABLE public.attachments ADD COLUMN conversation_message_id uuid,
    DROP CONSTRAINT attachments_role_check,
    ADD CONSTRAINT attachments_role_check CHECK (attachment_role IN ('REPORT','PROGRESS','RESOLUTION','CONVERSATION')),
    ADD CONSTRAINT attachments_conversation_check CHECK (
      (attachment_role <> 'CONVERSATION' AND conversation_message_id IS NULL) OR
      (attachment_role = 'CONVERSATION' AND task_id IS NOT NULL AND work_request_id IS NULL AND attachment_purpose IS NULL
        AND (conversation_message_id IS NULL OR status='AVAILABLE'))),
    ADD CONSTRAINT attachments_conversation_message_fk FOREIGN KEY (task_id,conversation_message_id)
      REFERENCES public.task_conversation_messages(task_id,id) ON DELETE RESTRICT;
  CREATE INDEX attachments_conversation_message_idx ON public.attachments(task_id,conversation_message_id)
    WHERE conversation_message_id IS NOT NULL;
  CREATE FUNCTION public.require_conversation_photo() RETURNS trigger LANGUAGE plpgsql
    SET search_path=pg_catalog AS $guard$${contentGuard}$guard$;
  CREATE FUNCTION public.guard_conversation_photo_link() RETURNS trigger LANGUAGE plpgsql
    SET search_path=pg_catalog AS $guard$${linkGuard}$guard$;
  REVOKE ALL ON FUNCTION public.require_conversation_photo(), public.guard_conversation_photo_link() FROM PUBLIC;
  CREATE CONSTRAINT TRIGGER conversation_message_content AFTER INSERT OR UPDATE ON public.task_conversation_messages
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.require_conversation_photo();
  CREATE TRIGGER conversation_photo_link BEFORE INSERT OR UPDATE OR DELETE ON public.attachments
    FOR EACH ROW EXECUTE FUNCTION public.guard_conversation_photo_link();
`;

// The CLEAN v16 contract keeps protecting every original attachment column, grant and policy.
export function withoutV22AttachmentDelta(contract: Record<string, Record<string, unknown>[]>) {
  const additions: Record<string, readonly string[]> = {
    columns: ["conversation_message_id"],
    constraints: ["attachments_conversation_check", "attachments_conversation_message_fk"],
    indexes: ["attachments_conversation_message_idx"],
    triggers: ["conversation_photo_link"],
  };
  return Object.fromEntries(Object.entries(contract).map(([kind, rows]) => [kind, rows
    .filter(row => row.table_name !== "attachments" || !additions[kind]?.includes(String(row.name ?? row.tgname)))
    .map(row => kind === "constraints" && row.table_name === "attachments" && row.name === "attachments_role_check"
      ? {...row, definition: String(row.definition).replace(", 'CONVERSATION'::text", "")} : row)]));
}

export async function verifySchemaMigrationV22(db: SchemaExecutor, postgres: boolean) {
  const fail = () => { throw new Error("Schema migration v22 invariant verification failed."); };
  const flags = (await db.query<{valid:boolean}>(`
    SELECT
      (SELECT array_agg(column_name||':'||data_type||':'||is_nullable ORDER BY ordinal_position)
       FROM information_schema.columns WHERE table_schema='public' AND table_name='task_conversation_messages')
        = ARRAY['id:uuid:NO','task_id:uuid:NO','author_id:uuid:NO','client_message_id:uuid:NO','body:text:YES','created_at:timestamp with time zone:NO']
      AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='attachments'
        AND column_name='conversation_message_id' AND data_type='uuid' AND is_nullable='YES')
      AND (SELECT array_agg(pg_get_constraintdef(oid) ORDER BY pg_get_constraintdef(oid)) FROM pg_constraint
        WHERE conrelid='public.task_conversation_messages'::regclass AND contype IN ('p','u','f') AND convalidated)
        = ARRAY['FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE RESTRICT','FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE RESTRICT',
          'PRIMARY KEY (id)','UNIQUE (task_id, author_id, client_message_id)','UNIQUE (task_id, id)']
      AND EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.task_conversation_messages'::regclass AND convalidated
        AND pg_get_constraintdef(oid) =$4)
      AND EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.attachments'::regclass AND convalidated
        AND pg_get_constraintdef(oid)='FOREIGN KEY (task_id, conversation_message_id) REFERENCES task_conversation_messages(task_id, id) ON DELETE RESTRICT')
      AND EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.attachments'::regclass AND conname='attachments_role_check'
        AND convalidated AND pg_get_constraintdef(oid) =$5)
      AND EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.attachments'::regclass AND conname='attachments_conversation_check'
        AND convalidated AND pg_get_constraintdef(oid) =$6)
      AND EXISTS (SELECT FROM pg_index WHERE indrelid='public.attachments'::regclass AND indexrelid=to_regclass('public.attachments_conversation_message_idx')
        AND indisvalid AND indisready AND pg_get_indexdef(indexrelid) LIKE '%(task_id, conversation_message_id) WHERE (conversation_message_id IS NOT NULL)')
      AND EXISTS (SELECT FROM pg_index WHERE indrelid='public.task_conversation_messages'::regclass AND indexrelid=to_regclass('public.task_conversation_messages_history_idx')
        AND indisvalid AND indisready AND pg_get_indexdef(indexrelid) LIKE '%(task_id, created_at DESC, id DESC)')
      AND (SELECT count(*) FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
        WHERE t.tgenabled='O' AND t.tgqual IS NULL AND p.proowner=(SELECT relowner FROM pg_class WHERE oid=t.tgrelid) AND NOT p.prosecdef AND p.proconfig=ARRAY['search_path=pg_catalog']
        AND ((t.tgrelid='public.task_conversation_messages'::regclass AND t.tgname='conversation_message_content'
          AND p.oid='public.require_conversation_photo()'::regprocedure AND t.tgtype=21 AND t.tgdeferrable AND t.tginitdeferred AND p.prosrc=$1)
        OR (t.tgrelid='public.attachments'::regclass AND t.tgname='conversation_photo_link' AND p.oid='public.guard_conversation_photo_link()'::regprocedure AND t.tgtype=31 AND p.prosrc=$2)))=2
      AND NOT EXISTS (SELECT FROM pg_class c WHERE c.oid IN ('public.task_conversation_messages'::regclass,'public.attachments'::regclass)
        AND (c.relowner<>(SELECT relowner FROM pg_class WHERE oid='public.tasks'::regclass) OR ($3 AND NOT c.relrowsecurity)))
      AS valid`, [contentGuard, linkGuard, postgres,
      "CHECK (((char_length(btrim(body)) >= 1) AND (char_length(btrim(body)) <= 2000)))",
      "CHECK ((attachment_role = ANY (ARRAY['REPORT'::text, 'PROGRESS'::text, 'RESOLUTION'::text, 'CONVERSATION'::text])))",
      "CHECK ((((attachment_role <> 'CONVERSATION'::text) AND (conversation_message_id IS NULL)) OR ((attachment_role = 'CONVERSATION'::text) AND (task_id IS NOT NULL) AND (work_request_id IS NULL) AND (attachment_purpose IS NULL) AND ((conversation_message_id IS NULL) OR (status = 'AVAILABLE'::text)))))"])).rows[0];
  if (!flags?.valid) fail();
  if (postgres) await verifyV22RoleBoundary(db);
  if (postgres && (await db.query(`SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl,acldefault('r',c.relowner))) a
    WHERE c.oid IN ('public.task_conversation_messages'::regclass,'public.attachments'::regclass) AND a.grantee<>c.relowner
    UNION ALL SELECT 1 FROM pg_attribute a CROSS JOIN LATERAL aclexplode(a.attacl) v
    WHERE a.attrelid IN ('public.task_conversation_messages'::regclass,'public.attachments'::regclass) AND NOT a.attisdropped
    UNION ALL SELECT 1 FROM pg_policy WHERE polrelid IN ('public.task_conversation_messages'::regclass,'public.attachments'::regclass)
    UNION ALL SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a
    WHERE p.oid IN ('public.require_conversation_photo()'::regprocedure,'public.guard_conversation_photo_link()'::regprocedure)
      AND a.grantee<>p.proowner`)).rows.length) fail();
}

export async function applySchemaMigrationV22(db: SchemaExecutor, postgres: boolean) {
  const versions=(await db.query<{version:number}>("SELECT version FROM public.schema_migrations ORDER BY version")).rows.map(row=>row.version);
  const first=versions[0], last=versions.at(-1);
  if ((first!==1 && first!==17) || (last!==21 && last!==22) || versions.some((v,i)=>v!==first+i)) {
    throw new Error("Schema migration v22 ledger invariant verification failed.");
  }
  if(last===21){
    await verifySchemaMigrationV21(db,postgres);
    await db.exec(migration);
    // ALTER TABLE already holds the lock until commit. Inspect and restrict the
    // legacy grant under that lock so a concurrent ACL change cannot slip in.
    if (postgres && await inspectV21AttachmentAccess(db, first === 1)) {
      await db.exec("REVOKE ALL PRIVILEGES ON TABLE public.attachments FROM service_role RESTRICT");
    }
    if(postgres) await db.exec(`DO $roles$ DECLARE r text; BEGIN
      FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.require_conversation_photo(), public.guard_conversation_photo_link() FROM %I',r);
      END LOOP; END $roles$`);
  }
  await verifySchemaMigrationV22(db,postgres);
  if(last===21) await db.exec("INSERT INTO public.schema_migrations(version) VALUES(22)");
}
