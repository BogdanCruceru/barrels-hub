-- Additive extension ai-help-quality-v11, independent of financial schema revision 1.
-- Required psql variables: target_db, instance_binding, migration_role, runtime_role, operator_role.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '4s';
SET LOCAL statement_timeout = '25s';
SELECT set_config('ai_help.quality_database', :'target_db', true),
       set_config('ai_help.quality_binding', :'instance_binding', true),
       set_config('ai_help.quality_migration', :'migration_role', true),
       set_config('ai_help.quality_runtime', :'runtime_role', true),
       set_config('ai_help.quality_operator', :'operator_role', true);

DO $guard$
DECLARE
  migration oid := to_regrole(current_setting('ai_help.quality_migration'));
  runtime oid := to_regrole(current_setting('ai_help.quality_runtime'));
  operator oid := to_regrole(current_setting('ai_help.quality_operator'));
BEGIN
  IF current_database() <> current_setting('ai_help.quality_database')
    OR to_regclass('ai_help.quality_turns') IS NOT NULL
    OR to_regprocedure('ai_help.quality_rollup(date,text)') IS NOT NULL
    OR (SELECT version FROM ai_help.schema_revision) IS DISTINCT FROM 1
    OR (SELECT origin FROM public.schema_initialization) IS DISTINCT FROM 'LEGACY'
    OR (SELECT array_agg(version ORDER BY version) FROM public.schema_migrations)
       IS DISTINCT FROM ARRAY(SELECT generate_series(1,24))
    OR (SELECT instance_binding FROM ai_help.control WHERE singleton)
       IS DISTINCT FROM current_setting('ai_help.quality_binding')
    OR (SELECT runtime_role FROM ai_help.control WHERE singleton)
       IS DISTINCT FROM current_setting('ai_help.quality_runtime')::name THEN
    RAISE EXCEPTION 'AI quality migration target mismatch';
  END IF;
  IF migration IS NULL OR runtime IS NULL OR operator IS NULL OR runtime = operator
    OR migration IN (runtime,operator) OR NOT pg_has_role(current_user,migration,'SET')
    OR (SELECT nspowner FROM pg_namespace WHERE nspname='ai_help') IS DISTINCT FROM migration
    OR pg_has_role(runtime,migration,'MEMBER') OR pg_has_role(operator,migration,'MEMBER')
    OR pg_has_role(operator,runtime,'MEMBER') OR pg_has_role(runtime,operator,'MEMBER')
    OR EXISTS (SELECT FROM pg_roles WHERE oid IN (migration,runtime,operator)
      AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))
    OR EXISTS (SELECT FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role','pg_read_all_data','pg_write_all_data')
      AND (pg_has_role(oid,runtime,'MEMBER') OR pg_has_role(oid,migration,'MEMBER')
        OR pg_has_role(runtime,oid,'MEMBER') OR pg_has_role(operator,oid,'MEMBER'))) THEN
    RAISE EXCEPTION 'AI quality migration role mismatch';
  END IF;
END
$guard$;

SET LOCAL ROLE :"migration_role";

CREATE TABLE ai_help.quality_turns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_tag text NOT NULL CHECK (actor_tag ~ '^[a-f0-9]{64}$'),
  turn_tag text NOT NULL UNIQUE CHECK (turn_tag ~ '^[a-f0-9]{64}$'),
  identity_epoch text NOT NULL CHECK (identity_epoch ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  category text NOT NULL CHECK (category IN ('app','tasks','attention','requests','reports','other')),
  outcome text NOT NULL CHECK (outcome IN ('complete','clarify','incomplete','error','limited')),
  output_route text NOT NULL CHECK (output_route IN ('local','gpt','none')),
  duration_ms integer NOT NULL CHECK (duration_ms BETWEEN 0 AND 900000),
  feedback_offered boolean NOT NULL,
  vote text CHECK (vote IN ('positive','negative')),
  reason text CHECK (reason IN ('incorrect','incomplete','misunderstood','unnecessary_clarification','slow','other')),
  vote_revision integer NOT NULL DEFAULT 0 CHECK (vote_revision BETWEEN 0 AND 2147483646),
  CHECK (reason IS NULL OR vote IS NOT DISTINCT FROM 'negative'),
  CHECK (feedback_offered OR (vote IS NULL AND vote_revision = 0))
);
COMMENT ON TABLE ai_help.quality_turns IS 'ai-help-quality-v11';
CREATE INDEX quality_turns_created ON ai_help.quality_turns(created_at);
ALTER TABLE ai_help.quality_turns ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ai_help.quality_turns FROM PUBLIC;

CREATE POLICY quality_own_read ON ai_help.quality_turns FOR SELECT TO :"runtime_role"
  USING (actor_tag = current_setting('ai_help.quality_actor', true));
CREATE POLICY quality_own_insert ON ai_help.quality_turns FOR INSERT TO :"runtime_role"
  WITH CHECK (actor_tag = current_setting('ai_help.quality_actor', true)
    AND vote IS NULL AND reason IS NULL AND vote_revision = 0);
CREATE POLICY quality_own_vote ON ai_help.quality_turns FOR UPDATE TO :"runtime_role"
  USING (actor_tag = current_setting('ai_help.quality_actor', true) AND feedback_offered)
  WITH CHECK (actor_tag = current_setting('ai_help.quality_actor', true) AND feedback_offered);

-- The trusted API applies disclosure rules to these daily counts. No actor, row, question or response is returned here.
CREATE FUNCTION ai_help.quality_rollup(cutoff date, epoch text)
RETURNS TABLE (age_days integer, dimension text, item text, total bigint, actors integer, largest bigint)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, ai_help
AS $rollup$
  WITH by_actor AS (
    SELECT cutoff - (q.created_at AT TIME ZONE 'UTC')::date AS age_days,
      signal.dimension, signal.item, count(*) AS total
    FROM ai_help.quality_turns q
    CROSS JOIN LATERAL (VALUES
      ('requests','all'),
      ('category',q.category),
      ('outcome',q.outcome),
      ('route',q.output_route),
      ('feedback',CASE WHEN q.feedback_offered THEN coalesce(q.vote,'unrated') ELSE 'unoffered' END),
      ('reason',CASE WHEN q.vote='negative' THEN coalesce(q.reason,'unspecified') END),
      ('latency',CASE WHEN duration_ms <= 250 THEN 'fast' WHEN duration_ms <= 1000 THEN 'one'
        WHEN duration_ms <= 5000 THEN 'five' WHEN duration_ms <= 15000 THEN 'fifteen' ELSE 'slow' END)
    ) AS signal(dimension,item)
    WHERE q.identity_epoch = epoch AND q.created_at >= ((cutoff - 30)::timestamp AT TIME ZONE 'UTC')
      AND q.created_at < (cutoff::timestamp AT TIME ZONE 'UTC') AND signal.item IS NOT NULL
    GROUP BY 1, signal.dimension, signal.item, q.actor_tag
  )
  SELECT age_days, dimension, item, sum(total)::bigint, count(*)::integer, max(total)
  FROM by_actor GROUP BY age_days, dimension, item
$rollup$;

REVOKE ALL ON FUNCTION ai_help.quality_rollup(date,text) FROM PUBLIC;

DO $acl$
BEGIN
  IF EXISTS (SELECT FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) g
      WHERE c.oid='ai_help.quality_turns'::regclass AND g.grantee <> c.relowner)
    OR EXISTS (SELECT FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) g
      WHERE p.oid='ai_help.quality_rollup(date,text)'::regprocedure AND g.grantee <> p.proowner)
    OR EXISTS (SELECT FROM pg_roles r
      WHERE r.rolname IN ('anon','authenticated','service_role')
      AND (has_table_privilege(r.oid,'ai_help.quality_turns','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
        OR has_any_column_privilege(r.oid,'ai_help.quality_turns','SELECT,INSERT,UPDATE,REFERENCES')
        OR has_function_privilege(r.oid,'ai_help.quality_rollup(date,text)','EXECUTE'))) THEN
    RAISE EXCEPTION 'Unexpected AI quality grants';
  END IF;
END
$acl$;

GRANT SELECT (id, actor_tag, turn_tag, created_at, feedback_offered, vote, reason, vote_revision)
  ON ai_help.quality_turns TO :"runtime_role";
GRANT INSERT (actor_tag, turn_tag, identity_epoch, category, outcome, output_route, duration_ms, feedback_offered)
  ON ai_help.quality_turns TO :"runtime_role";
GRANT UPDATE (vote, reason, vote_revision) ON ai_help.quality_turns TO :"runtime_role";
GRANT EXECUTE ON FUNCTION ai_help.quality_rollup(date,text) TO :"runtime_role";
COMMIT;
