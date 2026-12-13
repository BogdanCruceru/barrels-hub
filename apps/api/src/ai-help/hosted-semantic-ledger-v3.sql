-- Apply with psql on the verified Development/Test or Commercial primary with AI OFF and writers drained.
-- Required variables: target_db, instance_binding, migration_role, runtime_role.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '4s';
SET LOCAL statement_timeout = '25s';

SELECT set_config('ai_help.semantic_database', :'target_db', true),
       set_config('ai_help.semantic_binding', :'instance_binding', true),
       set_config('ai_help.semantic_owner', :'migration_role', true),
       set_config('ai_help.semantic_runtime', :'runtime_role', true);

DO $target$
DECLARE
  owner_role oid := to_regrole(current_setting('ai_help.semantic_owner'));
  runtime oid := to_regrole(current_setting('ai_help.semantic_runtime'));
BEGIN
  IF current_database() <> 'postgres'
     OR current_setting('ai_help.semantic_database') <> current_database()
     OR current_setting('ai_help.semantic_binding') NOT IN ('devtest-ogjorcenpvkrknjvarve', 'commercial-iejwixsxkesqyfrwscdr')
     OR pg_is_in_recovery()
     OR owner_role IS NULL OR runtime IS NULL OR runtime = owner_role
     OR NOT pg_has_role(current_user, owner_role, 'SET')
     OR (SELECT nspowner FROM pg_namespace WHERE nspname = 'ai_help') IS DISTINCT FROM owner_role
     OR (SELECT relowner FROM pg_class WHERE oid = 'ai_help.phase3_attempts'::regclass
         AND relrowsecurity) IS DISTINCT FROM owner_role
     OR (SELECT array_agg(version ORDER BY version) FROM public.schema_migrations)
        IS DISTINCT FROM ARRAY(SELECT generate_series(1,24))
     OR (SELECT origin FROM public.schema_initialization) IS DISTINCT FROM 'LEGACY'
  THEN RAISE EXCEPTION 'Verified target LEGACY v24 and restricted AI journal required';
  END IF;
END
$target$;

SET LOCAL ROLE :"migration_role";
LOCK TABLE ai_help.control IN ACCESS EXCLUSIVE MODE;

DO $stopped$
BEGIN
  IF (SELECT version FROM ai_help.schema_revision) IS DISTINCT FROM 1
     OR NOT EXISTS (SELECT FROM ai_help.control WHERE singleton AND NOT enabled AND normal_all_active
       AND instance_binding = current_setting('ai_help.semantic_binding')
       AND runtime_role = current_setting('ai_help.semantic_runtime')::name)
     OR EXISTS (SELECT FROM ai_help.phase3_attempts WHERE state <> 'settled')
     OR EXISTS (SELECT FROM ai_help.attempts WHERE state <> 'settled')
  THEN RAISE EXCEPTION 'Stopped and reconciled target AI journal required';
  END IF;
END
$stopped$;

-- The four-step limit still applies to every v2.2 journal. Existing rows,
-- privileges, reconciliation and the shared financial control are preserved.
ALTER TABLE ai_help.phase3_attempts
  DROP CONSTRAINT phase3_attempts_steps_check,
  ADD CONSTRAINT ai_help_phase3_semantic_steps CHECK (
    jsonb_typeof(steps) = 'array' AND jsonb_array_length(steps) <=
      CASE WHEN steps -> 0 ->> 'step' = 'semantic_count_1' THEN 6 ELSE 4 END
  );
COMMIT;
