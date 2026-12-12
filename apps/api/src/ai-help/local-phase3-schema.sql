-- Local laboratory only. Existing attempts and control rows remain authoritative history.
BEGIN;
DO $guard$
BEGIN
  IF current_database() <> 'barrels_ai_help_devtest'
     OR current_setting('bh103.disposable_cluster', true) IS DISTINCT FROM 'on'
     OR EXISTS (SELECT 1 FROM ai_help.control WHERE enabled)
     OR EXISTS (SELECT 1 FROM ai_help.attempts WHERE state <> 'settled') THEN
    RAISE EXCEPTION 'Phase 3 journal requires the isolated laboratory, with dispatch off and a settled journal';
  END IF;
END
$guard$;
CREATE TABLE IF NOT EXISTS ai_help.phase3_attempts (
  LIKE ai_help.attempts INCLUDING DEFAULTS INCLUDING CONSTRAINTS INCLUDING INDEXES,
  steps jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(steps) = 'array' AND jsonb_array_length(steps) <= 4)
);
REVOKE ALL ON ai_help.phase3_attempts FROM PUBLIC;
COMMIT;
