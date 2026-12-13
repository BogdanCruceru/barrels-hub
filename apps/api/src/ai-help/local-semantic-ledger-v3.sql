BEGIN;
SET LOCAL lock_timeout = '2s';

-- Local qualification only. Existing ledgers and legacy step limits remain usable.
DO $scope$
BEGIN
  IF current_database() <> 'barrels_ai_help_devtest'
      OR current_setting('bh103.disposable_cluster', true) IS DISTINCT FROM 'on'
      OR current_setting('bh103.ai_help_v3_synthetic', true) IS DISTINCT FROM 'on'
      OR EXISTS (SELECT FROM ai_help.control WHERE singleton AND enabled)
      OR EXISTS (SELECT FROM ai_help.phase3_attempts WHERE state <> 'settled') THEN
    RAISE EXCEPTION 'Semantic journal extension requires the stopped, reconciled, disposable AI lab';
  END IF;
END
$scope$;

ALTER TABLE ai_help.phase3_attempts
  DROP CONSTRAINT phase3_attempts_steps_check,
  ADD CONSTRAINT ai_help_phase3_semantic_steps CHECK (
    jsonb_typeof(steps) = 'array' AND jsonb_array_length(steps) <=
      CASE WHEN steps -> 0 ->> 'step' = 'semantic_count_1' THEN 6 ELSE 4 END
  );
COMMIT;
