BEGIN;
-- Crop snapshots must never replace ongoing operations, even for older clients
-- whose files contain equipment, herd and county rows.
CREATE OR REPLACE FUNCTION public._pre_season_snapshot_tables()
RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT ARRAY[
    'fields','bins','plant_records','spray_records','harvest_records','hay_harvest_records',
    'custom_spray_records','fertilizer_applications','tillage_records','grain_movements',
    'saved_seeds','fertilizer_recipes','spray_recipes','work_requests',
    'fsa_tract_imports','field_clu_assignments'
  ]::text[]
$$;

CREATE FUNCTION public._crop_snapshot(p jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT p - ARRAY['equipment','maintenance_logs','maintenance_schedules','cattle_groups',
    'cattle_events','cattle_moves','cattle_treatments','county_assignments']::text[]
$$;
REVOKE ALL ON FUNCTION public._crop_snapshot(jsonb) FROM PUBLIC, anon, authenticated;

-- Preserve the existing role, plan, conflict and season checks in both RPCs.
DO $migration$
DECLARE
  original text;
  patched text;
BEGIN
  original := pg_get_functiondef('public._pre_season_payload_for_undo(jsonb,uuid)'::regprocedure);
  patched := replace(original, 'v_payload jsonb := p_payload;', 'v_payload jsonb := public._crop_snapshot(p_payload);');
  IF patched = original THEN RAISE EXCEPTION 'Unexpected undo body'; END IF;
  EXECUTE patched;

  original := pg_get_functiondef('public.restore_farm_backup(jsonb,integer)'::regprocedure);
  patched := replace(original, 'PERFORM set_config(''acreledger.cattle_rpc'', ''on'', true);',
    $patch$PERFORM set_config('acreledger.cattle_rpc', 'on', true);
  IF p_payload->>'_pre_season_reset' = 'true' THEN
    p_payload := public._crop_snapshot(p_payload);
    v_groups := NULL;
    v_counties := NULL;
    SELECT jsonb_set(p_payload, '{_rollback_tables}', coalesce(jsonb_agg(DISTINCT t), '[]'::jsonb))
    INTO p_payload
    FROM jsonb_array_elements_text(p_payload->'_rollback_tables') AS names(t)
    WHERE t = ANY(public._pre_season_snapshot_tables()) AND jsonb_typeof(p_payload->t) = 'array';
  END IF;$patch$);
  IF patched = original THEN RAISE EXCEPTION 'Unexpected restore body'; END IF;
  EXECUTE patched;
END
$migration$;
COMMIT;
