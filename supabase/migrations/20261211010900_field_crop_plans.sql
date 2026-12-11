ALTER TABLE public.fields
  ADD COLUMN planned_crops jsonb NOT NULL DEFAULT '{}',
  ADD CONSTRAINT fields_planned_crops_object CHECK (jsonb_typeof(planned_crops) = 'object');

COMMENT ON COLUMN public.fields.planned_crops IS
  'Planned crop names keyed by season year. Actual planting remains in plant_records.';

CREATE FUNCTION public.save_field_crop_plan(
  p_farm_id uuid,
  p_season_year integer,
  p_changes jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_change record;
  v_year text := p_season_year::text;
  v_crop text;
  v_plans jsonb;
  v_result jsonb := '{}';
BEGIN
  IF p_farm_id IS NULL OR p_season_year IS NULL
    OR p_season_year NOT BETWEEN 2000 AND EXTRACT(YEAR FROM CURRENT_DATE)::int + 1
    OR jsonb_typeof(p_changes) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Invalid crop plan' USING ERRCODE = '22023';
  END IF;

  -- Use the same row order for overlapping bulk saves.
  FOR v_change IN SELECT key, value FROM jsonb_each(p_changes) ORDER BY key LOOP
    IF jsonb_typeof(v_change.value->'crop') NOT IN ('string', 'null')
      OR NOT (v_change.value ? 'crop')
      OR jsonb_typeof(v_change.value->'previous_crop') NOT IN ('string', 'null')
      OR NOT (v_change.value ? 'previous_crop') THEN
      RAISE EXCEPTION 'Invalid crop change' USING ERRCODE = '22023';
    END IF;

    v_crop := v_change.value->>'crop';
    IF v_crop IS NOT NULL AND (char_length(v_crop) NOT BETWEEN 1 AND 100 OR btrim(v_crop) <> v_crop) THEN
      RAISE EXCEPTION 'Invalid planned crop' USING ERRCODE = '22023';
    END IF;

    SELECT planned_crops INTO v_plans
    FROM public.fields
    WHERE id = v_change.key::uuid AND farm_id = p_farm_id AND deleted_at IS NULL
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Crop plan field is unavailable' USING ERRCODE = '42501';
    END IF;

    -- A retry after a dropped response can return the already-saved value.
    IF v_plans->>v_year IS DISTINCT FROM v_crop THEN
      IF v_plans->>v_year IS DISTINCT FROM v_change.value->>'previous_crop' THEN
        RAISE EXCEPTION 'Crop plan changed since it was loaded' USING ERRCODE = '40001';
      END IF;

      UPDATE public.fields
      SET planned_crops = CASE
        WHEN v_crop IS NULL THEN v_plans - v_year
        ELSE jsonb_set(v_plans, ARRAY[v_year], to_jsonb(v_crop))
      END
      WHERE id = v_change.key::uuid AND farm_id = p_farm_id AND deleted_at IS NULL
      RETURNING planned_crops INTO STRICT v_plans;
    END IF;

    v_result := v_result || jsonb_build_object(v_change.key, v_plans);
  END LOOP;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.save_field_crop_plan(uuid, integer, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_field_crop_plan(uuid, integer, jsonb) TO authenticated;
