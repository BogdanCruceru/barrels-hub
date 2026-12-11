-- Development/Test only. Apply with psql against the verified primary, with AI OFF.
-- Required variables: target_db, instance_binding, migration_role, runtime_role,
-- staff_user, manager_user, staff_guide, staff_operational, manager_guide,
-- manager_operational (approved catalog versions), baseline_month, baseline_nanos.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '4s';
SET LOCAL statement_timeout = '25s';
SELECT set_config('ai_help.normal_database', :'target_db', true),
       set_config('ai_help.normal_binding', :'instance_binding', true),
       set_config('ai_help.normal_owner', :'migration_role', true),
       set_config('ai_help.normal_runtime', :'runtime_role', true);

DO $guard$
BEGIN
  IF current_database() <> current_setting('ai_help.normal_database') OR pg_is_in_recovery()
     OR NOT pg_has_role(current_user, to_regrole(current_setting('ai_help.normal_owner')), 'SET')
     OR (SELECT version FROM ai_help.schema_revision) <> 1
     OR NOT EXISTS (SELECT 1 FROM ai_help.control WHERE singleton AND NOT enabled
       AND instance_binding = current_setting('ai_help.normal_binding')
       AND runtime_role = current_setting('ai_help.normal_runtime')::name)
     OR EXISTS (SELECT 1 FROM ai_help.phase3_attempts WHERE state <> 'settled')
     OR EXISTS (SELECT 1 FROM ai_help.attempts WHERE state <> 'settled')
  THEN RAISE EXCEPTION 'Verified Development/Test AI OFF and reconciled ledger required';
  END IF;
END
$guard$;

SET LOCAL ROLE :"migration_role";
LOCK TABLE ai_help.control IN ACCESS EXCLUSIVE MODE;

-- Check the switch again after acquiring the lock. The old runtime stays OFF through deployment.
DO $switch$
BEGIN
  IF (SELECT enabled FROM ai_help.control WHERE singleton)
     OR EXISTS (SELECT 1 FROM ai_help.phase3_attempts WHERE state <> 'settled')
  THEN RAISE EXCEPTION 'AI generation or a reservation became active';
  END IF;
END
$switch$;

ALTER TABLE ai_help.control
  ADD COLUMN normal_user_ids uuid[] NOT NULL DEFAULT '{}' CHECK (
    cardinality(normal_user_ids) = 0 OR (
      array_ndims(normal_user_ids) = 1 AND array_lower(normal_user_ids, 1) = 1
      AND cardinality(normal_user_ids) = 2 AND normal_user_ids[1] IS NOT NULL AND normal_user_ids[2] IS NOT NULL
      AND normal_user_ids[1] <> normal_user_ids[2]
    )
  ),
  ADD COLUMN normal_context_versions jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(normal_context_versions) = 'object'),
  ADD COLUMN normal_baseline_month date CHECK (EXTRACT(DAY FROM normal_baseline_month) = 1),
  ADD COLUMN normal_baseline_nanos bigint NOT NULL DEFAULT 0 CHECK (
    normal_baseline_nanos BETWEEN 0 AND 20000000000 AND (normal_baseline_month IS NOT NULL OR normal_baseline_nanos = 0)
  );

ALTER TABLE ai_help.phase3_attempts
  ADD COLUMN budget_scope text NOT NULL DEFAULT 'qualification' CHECK (budget_scope IN ('qualification', 'normal'));

UPDATE ai_help.control SET normal_user_ids = ARRAY[:'staff_user'::uuid, :'manager_user'::uuid],
  normal_context_versions = jsonb_build_object(
    :'staff_user'::uuid::text, jsonb_build_array(:'staff_guide'::text, :'staff_operational'::text),
    :'manager_user'::uuid::text, jsonb_build_array(:'manager_guide'::text, :'manager_operational'::text)
  ),
  normal_baseline_month = :'baseline_month'::date, normal_baseline_nanos = :'baseline_nanos'::bigint
WHERE singleton;

-- The runtime can reserve only in the normal-use scope after this migration.
-- Old binaries cannot enter that scope. The operator keeps its existing OFF switch.
CREATE POLICY ai_help_normal_reservation ON ai_help.phase3_attempts
  AS RESTRICTIVE FOR INSERT TO :"runtime_role"
  WITH CHECK (budget_scope = 'normal' AND EXISTS (
    SELECT 1 FROM ai_help.control c WHERE c.singleton AND c.enabled AND phase3_attempts.user_id = ANY(c.normal_user_ids)
  ));
GRANT INSERT (budget_scope) ON ai_help.phase3_attempts TO :"runtime_role";
COMMIT;
