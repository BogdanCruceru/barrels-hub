-- Apply after hosted-schema-v1.sql on the verified Commercial primary, while AI is OFF.
-- Required variables: target_db, migration_role, runtime_role. Use the same roles as the initial install.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '4s';
SET LOCAL statement_timeout = '25s';
SELECT set_config('ai_help.commercial_database', :'target_db', true),
       set_config('ai_help.commercial_runtime', :'runtime_role', true);

DO $baseline$
BEGIN
  IF current_database() <> current_setting('ai_help.commercial_database') OR pg_is_in_recovery()
     OR (SELECT origin FROM public.schema_initialization) IS DISTINCT FROM 'LEGACY'
     OR (SELECT array_agg(version ORDER BY version) FROM public.schema_migrations)
         IS DISTINCT FROM ARRAY(SELECT generate_series(1,24))
  THEN RAISE EXCEPTION 'Verified Commercial LEGACY v24 primary required';
  END IF;
END
$baseline$;

SET LOCAL ROLE :"migration_role";
LOCK TABLE ai_help.control IN ACCESS EXCLUSIVE MODE;

DO $guard$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM ai_help.schema_revision WHERE version = 1)
     OR current_setting('ai_help.commercial_runtime') <> 'ai_help_runtime'
     OR NOT EXISTS (SELECT 1 FROM ai_help.control WHERE singleton AND NOT enabled
       AND instance_binding = 'commercial-iejwixsxkesqyfrwscdr'
       AND runtime_role = current_setting('ai_help.commercial_runtime')::name)
     OR EXISTS (SELECT 1 FROM ai_help.phase3_attempts)
     OR EXISTS (SELECT 1 FROM ai_help.attempts)
     OR EXISTS (SELECT 1 FROM ai_help.reconciliation)
  THEN RAISE EXCEPTION 'Commercial installation requires AI OFF and an unused ledger';
  END IF;
END
$guard$;

ALTER TABLE ai_help.control
  ADD COLUMN normal_all_active boolean NOT NULL DEFAULT true,
  ADD COLUMN normal_baseline_month date CHECK (EXTRACT(DAY FROM normal_baseline_month) = 1),
  ADD COLUMN normal_baseline_nanos bigint NOT NULL DEFAULT 0 CHECK (
    normal_baseline_nanos BETWEEN 0 AND 20000000000 AND (normal_baseline_month IS NOT NULL OR normal_baseline_nanos = 0)
  );

ALTER TABLE ai_help.phase3_attempts
  ADD COLUMN budget_scope text NOT NULL DEFAULT 'qualification' CHECK (budget_scope IN ('qualification', 'normal'));

-- The authenticated API owns this connection and checks the active principal again at dispatch.
CREATE POLICY ai_help_normal_reservation ON ai_help.phase3_attempts
  AS RESTRICTIVE FOR INSERT TO :"runtime_role"
  WITH CHECK (budget_scope = 'normal' AND EXISTS (
    SELECT 1 FROM ai_help.control c WHERE c.singleton AND c.enabled AND c.normal_all_active
  ));
GRANT INSERT (budget_scope) ON ai_help.phase3_attempts TO :"runtime_role";
COMMIT;
