import { readSchemaContractDigest, type SchemaExecutor } from "./schema-contract";
import { verifySchemaMigrationV22 } from "./schema-v22";
import { verifyV22RoleBoundary } from "./v22-permissions";

export const communicationTables = [
  "communications",
  "communication_participants",
  "communication_messages",
  "communication_media",
] as const;

export function withoutV23UserTrigger(contract: Record<string, Record<string, unknown>[]>) {
  return {
    ...contract,
    triggers: contract.triggers!.filter(
      (row) => !(row.table_name === "users" && row.tgname === "communication_account_state"),
    ),
  };
}

const contentGuard = `
BEGIN
  IF NEW.kind <> 'ADDED' AND NEW.body IS NULL AND NOT EXISTS (
    SELECT FROM public.communication_media WHERE message_id=NEW.id AND status='READY'
  ) THEN RAISE EXCEPTION 'message content required' USING ERRCODE='23514'; END IF;
  RETURN NULL;
END `;
const accountGuard = `
BEGIN
  UPDATE public.communication_participants p SET push_after_seq=c.last_seq FROM public.communications c
    WHERE p.user_id=NEW.id AND c.id=p.conversation_id;
  RETURN NULL;
END `;
const mediaGuard = `
BEGIN
  IF TG_OP<>'INSERT' AND OLD.message_id IS NOT NULL THEN
    IF TG_OP='DELETE' OR (to_jsonb(NEW)-'staging_clean') IS DISTINCT FROM (to_jsonb(OLD)-'staging_clean') THEN
      RAISE EXCEPTION 'published media immutable' USING ERRCODE='23514';
    END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  IF NEW.message_id IS NOT NULL AND (TG_OP='INSERT' OR OLD.message_id IS NULL) THEN
    PERFORM FROM public.communication_messages WHERE id=NEW.message_id AND kind<>'ADDED' FOR UPDATE;
    IF NOT FOUND OR (SELECT count(*) FROM public.communication_media WHERE message_id=NEW.message_id)>=10 THEN
      RAISE EXCEPTION 'invalid media association' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END `;

const migration = `
CREATE TABLE public.communications (
  id uuid PRIMARY KEY, creator_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  subject text CHECK (char_length(btrim(subject)) BETWEEN 1 AND 180),
  last_seq integer NOT NULL DEFAULT 0 CHECK(last_seq >= 0),
  created_at timestamptz NOT NULL DEFAULT now(), activity_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((subject IS NULL) = (last_seq=0))
);
CREATE INDEX communications_activity_idx ON communications(activity_at DESC,id DESC);
CREATE INDEX communications_draft_idx ON communications(creator_id,created_at) WHERE subject IS NULL;
CREATE TABLE public.communication_participants (
  conversation_id uuid NOT NULL REFERENCES communications(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  joined_at timestamptz NOT NULL DEFAULT now(), muted boolean NOT NULL DEFAULT false,
  push_after_seq integer NOT NULL DEFAULT 0 CHECK(push_after_seq>=0),
  archived boolean NOT NULL DEFAULT false, last_read_seq integer NOT NULL DEFAULT 0 CHECK(last_read_seq>=0),
  PRIMARY KEY(conversation_id,user_id)
);
CREATE INDEX communication_participants_user_idx ON communication_participants(user_id,archived,conversation_id);
CREATE TABLE public.communication_messages (
  id uuid PRIMARY KEY, conversation_id uuid NOT NULL REFERENCES communications(id) ON DELETE RESTRICT,
  seq integer NOT NULL CHECK(seq>0), author_id uuid NOT NULL,
  operation_id uuid NOT NULL, operation_hash text NOT NULL CHECK(length(operation_hash)=64),
  kind text NOT NULL CHECK(kind IN ('FIRST','REPLY','ADDED')), body text CHECK(char_length(btrim(body)) BETWEEN 1 AND 2000),
  added_users uuid[] NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(conversation_id,author_id) REFERENCES communication_participants(conversation_id,user_id) ON DELETE RESTRICT,
  UNIQUE(conversation_id,seq), UNIQUE(conversation_id,author_id,operation_id),
  UNIQUE(conversation_id,id,author_id),
  CHECK((kind='ADDED') = (cardinality(added_users)>0)), CHECK(kind<>'ADDED' OR body IS NULL)
);
CREATE TABLE public.communication_media (
  id uuid PRIMARY KEY, conversation_id uuid NOT NULL REFERENCES communications(id) ON DELETE RESTRICT,
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT, message_id uuid,
  kind text NOT NULL CHECK(kind IN ('PHOTO','PDF')), filename text NOT NULL CHECK(length(filename) BETWEEN 1 AND 150),
  declared_bytes integer NOT NULL CHECK(declared_bytes BETWEEN 1 AND 10485760),
  status text NOT NULL DEFAULT 'RESERVED' CHECK(status IN ('RESERVED','READY','CANCELLED','CLEANED')),
  bytes integer CHECK(bytes BETWEEN 1 AND 10485760), mime text, sha256 text CHECK(length(sha256)=64),
  created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL DEFAULT (now()+interval '24 hours'),
  last_put_at timestamptz NOT NULL DEFAULT clock_timestamp(), staging_clean boolean NOT NULL DEFAULT false,
  FOREIGN KEY(conversation_id,message_id,owner_id) REFERENCES communication_messages(conversation_id,id,author_id) ON DELETE RESTRICT,
  CHECK(message_id IS NULL OR status='READY'),
  CHECK(status<>'READY' OR (bytes IS NOT NULL AND sha256 IS NOT NULL AND mime IS NOT NULL
    AND ((kind='PHOTO' AND mime IN ('image/jpeg','image/png')) OR (kind='PDF' AND mime='application/pdf'))))
);
CREATE INDEX communication_media_archive_idx ON communication_media(conversation_id,kind,created_at DESC,id DESC) WHERE message_id IS NOT NULL;
CREATE INDEX communication_media_message_idx ON communication_media(message_id) WHERE message_id IS NOT NULL;
CREATE INDEX communication_media_owner_idx ON communication_media(owner_id,created_at) WHERE message_id IS NULL;
CREATE INDEX communication_media_cleanup_idx ON communication_media(expires_at) WHERE status<>'CLEANED';
CREATE FUNCTION public.require_communication_content() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $guard$${contentGuard}$guard$;
CREATE CONSTRAINT TRIGGER communication_message_content AFTER INSERT OR UPDATE ON communication_messages
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.require_communication_content();
CREATE FUNCTION public.reset_communication_push() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $guard$${accountGuard}$guard$;
CREATE FUNCTION public.guard_general_media() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $guard$${mediaGuard}$guard$;
CREATE TRIGGER communication_media_link BEFORE INSERT OR UPDATE OR DELETE ON public.communication_media FOR EACH ROW EXECUTE FUNCTION public.guard_general_media();
CREATE TRIGGER communication_account_state AFTER UPDATE OF active ON users FOR EACH ROW
WHEN (OLD.active IS DISTINCT FROM NEW.active) EXECUTE FUNCTION public.reset_communication_push();
REVOKE ALL ON FUNCTION public.require_communication_content(), public.reset_communication_push(),public.guard_general_media() FROM PUBLIC;
`;

export async function verifySchemaMigrationV23(db: SchemaExecutor, postgres: boolean) {
  const result = await db.query(
    `SELECT c.relname, c.relrowsecurity AS secure,
    c.relowner=(SELECT relowner FROM pg_class WHERE oid='public.tasks'::regclass) AS owned,
    NOT EXISTS (SELECT FROM pg_policy p WHERE p.polrelid=c.oid) AS private,
    NOT EXISTS (SELECT FROM aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a WHERE a.grantee<>c.relowner) AS restricted,
    NOT EXISTS (SELECT FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attacl IS NOT NULL) AS columns_private
    FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relname=ANY($1::text[]) AND c.relkind='r'`,
    [communicationTables],
  );
  if (
    result.rows.length !== communicationTables.length ||
    result.rows.some(
      (row) =>
        !row.owned ||
        !row.private ||
        !row.restricted ||
        !row.columns_private ||
        (postgres && !row.secure),
    )
  )
    throw new Error("Communication table security invalid");
  const funcs = await db.query(
    `SELECT p.proname,p.prosrc FROM pg_proc p WHERE p.pronamespace='public'::regnamespace
    AND p.proname=ANY($1::text[]) AND p.pronargs=0 AND p.prorettype='trigger'::regtype AND NOT p.prosecdef
    AND p.proowner=(SELECT relowner FROM pg_class WHERE oid='public.tasks'::regclass)
    AND p.proconfig=ARRAY['search_path=pg_catalog'] AND NOT EXISTS(SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee<>p.proowner)`,
    [["require_communication_content", "reset_communication_push", "guard_general_media"]],
  );
  const bodies = new Map([
    ["require_communication_content", contentGuard],
    ["reset_communication_push", accountGuard],
    ["guard_general_media", mediaGuard],
  ]);
  if (funcs.rows.length !== 3 || funcs.rows.some((row) => bodies.get(row.proname) !== row.prosrc))
    throw new Error("Communication trigger function invalid");
  const account = (
    await db.query(`SELECT pg_get_triggerdef(oid) AS definition,tgenabled FROM pg_trigger
    WHERE tgrelid='public.users'::regclass AND tgname='communication_account_state'`)
  ).rows[0];
  if (
    account?.tgenabled !== "O" ||
    account.definition !==
      "CREATE TRIGGER communication_account_state AFTER UPDATE OF active ON public.users FOR EACH ROW WHEN ((old.active IS DISTINCT FROM new.active)) EXECUTE FUNCTION reset_communication_push()"
  )
    throw new Error("Communication account trigger invalid");
  const hash = await readSchemaContractDigest(db, communicationTables);
  // Columns, checks, FKs, indexes, RLS, triggers and grants must match the tested catalog.
  if (hash !== "e3c43a0d38c2f2e08cc0a782ce5431300d5b814cb80147024b627bf0b5475d67")
    throw new Error("Communication schema fingerprint invalid");
  if (postgres) await verifyV22RoleBoundary(db);
}

export async function applySchemaMigrationV23(db: SchemaExecutor, postgres: boolean) {
  const versions = (
    await db.query<{ version: number }>(
      "SELECT version FROM public.schema_migrations ORDER BY version",
    )
  ).rows.map((row) => row.version);
  const base = versions[0];
  if (
    (base !== 1 && base !== 17) ||
    ![22, 23].includes(versions.at(-1) ?? 0) ||
    versions.some((v, i) => v !== base + i)
  )
    throw new Error("Invalid ledger before v23");
  await verifySchemaMigrationV22(db, postgres);
  if (versions.at(-1) === 22) {
    await db.exec(migration);
    for (const name of communicationTables) {
      await db.exec(
        `ALTER TABLE public.${name} ENABLE ROW LEVEL SECURITY; REVOKE ALL ON public.${name} FROM PUBLIC`,
      );
    }
    const roles = await db.query(
      "SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')",
    );
    for (const { rolname } of roles.rows) {
      for (const name of communicationTables)
        await db.exec(`REVOKE ALL ON public.${name} FROM ${rolname}`);
      await db.exec(
        `REVOKE ALL ON FUNCTION public.require_communication_content(),public.reset_communication_push(),public.guard_general_media() FROM ${rolname}`,
      );
    }
    await verifySchemaMigrationV23(db, postgres);
    await db.exec("INSERT INTO public.schema_migrations(version) VALUES(23)");
  } else await verifySchemaMigrationV23(db, postgres);
}
