-- Production spray_records has no application_rate/rate_unit (those columns
-- exist only in the reconstructed baseline, which was never applied to prod).
-- Recreate api_v1_list_resource without them so GET /api/v1/sprays no longer 500s.

CREATE OR REPLACE FUNCTION public.api_v1_list_resource(
  p_farm_id uuid,
  p_resource text,
  p_season integer DEFAULT NULL,
  p_limit integer DEFAULT 100,
  p_cursor text DEFAULT NULL,
  p_updated_since timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_limit integer := api_keys_private._clamp_limit(p_limit);
  v_cursor text := nullif(btrim(coalesce(p_cursor, '')), '');
  v_cursor_id uuid;
  v_cursor_type text;
  v_cursor_key text;
  v_items jsonb;
  v_union boolean;
BEGIN
  SET LOCAL TRANSACTION READ ONLY;

  -- Only these tables have an updated_at the server maintains on every edit.
  -- Elsewhere the only timestamp is when the record was made, so a filter would
  -- silently skip edited records. Refuse instead.
  IF p_updated_since IS NOT NULL
     AND p_resource NOT IN ('equipment', 'maintenance', 'cattle', 'county-assignments') THEN
    RAISE EXCEPTION 'updated_since is not supported for this resource' USING ERRCODE = '0A000';
  END IF;

  v_union := p_resource IN ('maintenance', 'cattle', 'rainfall', 'recipes', 'fsa-tracts');

  IF v_cursor IS NOT NULL AND NOT v_union THEN
    BEGIN
      v_cursor_id := v_cursor::uuid;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION 'Invalid cursor' USING ERRCODE = '22023';
    END;
  ELSIF v_cursor IS NOT NULL AND v_union THEN
    v_cursor_type := split_part(v_cursor, '|', 1);
    v_cursor_key := substr(v_cursor, char_length(v_cursor_type) + 2);
    IF v_cursor_type IS NULL OR btrim(v_cursor_type) = '' OR v_cursor_key IS NULL OR btrim(v_cursor_key) = '' THEN
      RAISE EXCEPTION 'Invalid cursor' USING ERRCODE = '22023';
    END IF;
    IF p_resource <> 'rainfall' THEN
      BEGIN
        v_cursor_id := v_cursor_key::uuid;
      EXCEPTION WHEN invalid_text_representation THEN
        RAISE EXCEPTION 'Invalid cursor' USING ERRCODE = '22023';
      END;
    END IF;
  END IF;

  IF p_resource = 'plantings' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.id), '[]'::jsonb)
      INTO v_items
    FROM (
      SELECT
        x.id, x.farm_id, x.field_id, x.field_name, x.seed_variety, x.acreage, x.crop,
        x.season_year, x.timestamp, x.memo, x.crop_status, x.planting_pattern, x.crop_sequence,
        x.fsa_farm_number, x.fsa_tract_number, x.fsa_field_number, x.intended_use, x.plant_date,
        x.producer_share, x.irrigation_practice, x.fsa_status_code
      FROM public.plant_records x
      WHERE x.farm_id = p_farm_id
        AND x.deleted_at IS NULL
        AND (p_season IS NULL OR x.season_year = p_season)
        AND (v_cursor_id IS NULL OR x.id > v_cursor_id)
      ORDER BY x.id
      LIMIT v_limit + 1
    ) r;

  ELSIF p_resource = 'harvests' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.id), '[]'::jsonb)
      INTO v_items
    FROM (
      SELECT
        x.id, x.farm_id, x.field_id, x.field_name, x.destination, x.bin_id, x.bushels,
        x.moisture_percent, x.landlord_split_percent, x.season_year, x.timestamp,
        x.scale_ticket_number, x.landlord_name, x.crop, x.fsa_farm_number, x.fsa_tract_number,
        x.harvest_date
      FROM public.harvest_records x
      WHERE x.farm_id = p_farm_id
        AND x.deleted_at IS NULL
        AND (p_season IS NULL OR x.season_year = p_season)
        AND (v_cursor_id IS NULL OR x.id > v_cursor_id)
      ORDER BY x.id
      LIMIT v_limit + 1
    ) r;

  ELSIF p_resource = 'sprays' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.id), '[]'::jsonb)
      INTO v_items
    FROM (
      SELECT
        x.id, x.farm_id, x.field_id, x.field_name, x.products, x.wind_speed, x.temperature,
        x.spray_date, x.start_time, x.end_time, x.applicator_name, x.license_number,
        x.epa_reg_number, x.treated_area_size,
        x.treated_area_unit, x.total_amount_applied, x.season_year, x.timestamp,
        x.crop_or_site_treated, x.application_method, x.rei, x.notes, x.compliance_profile,
        x.equipment_id, x.site_address, x.target_pest, x.wind_direction, x.relative_humidity,
        x.involved_technicians, x.mixture_rate, x.total_mixture_volume, x.is_premixed,
        x.non_compliant, x.nozzle_type, x.nozzle_size, x.pressure_psi, x.boom_height,
        x.actual_speed, x.wind_speed_end, x.wind_direction_end, x.temp_end,
        x.sensitive_area_check, x.sensitive_area_notes, x.water_rate, x.water_rate_unit, x.pic
      FROM public.spray_records x
      WHERE x.farm_id = p_farm_id
        AND x.deleted_at IS NULL
        AND (p_season IS NULL OR x.season_year = p_season)
        AND (v_cursor_id IS NULL OR x.id > v_cursor_id)
      ORDER BY x.id
      LIMIT v_limit + 1
    ) r;

  ELSIF p_resource = 'custom-sprays' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.id), '[]'::jsonb)
      INTO v_items
    FROM (
      SELECT
        x.id, x.farm_id, x.field_id, x.field_name, x.date, x.application_time, x.applicator,
        x.recipe, x.wind_speed, x.wind_direction, x.temperature, x.notes, x.season_year,
        x.timestamp
      FROM public.custom_spray_records x
      WHERE x.farm_id = p_farm_id
        AND x.deleted_at IS NULL
        AND (p_season IS NULL OR x.season_year = p_season)
        AND (v_cursor_id IS NULL OR x.id > v_cursor_id)
      ORDER BY x.id
      LIMIT v_limit + 1
    ) r;

  ELSIF p_resource = 'fertilizer' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.id), '[]'::jsonb)
      INTO v_items
    FROM (
      SELECT
        x.id, x.farm_id, x.field_id, x.field_name, x.date, x.acres, x.fertilizer_formula,
        x.season_year, x.created_at, x.updated_at
      FROM public.fertilizer_applications x
      WHERE x.farm_id = p_farm_id
        AND x.deleted_at IS NULL
        AND (p_season IS NULL OR x.season_year = p_season)
        AND (v_cursor_id IS NULL OR x.id > v_cursor_id)
      ORDER BY x.id
      LIMIT v_limit + 1
    ) r;

  ELSIF p_resource = 'tillage' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.id), '[]'::jsonb)
      INTO v_items
    FROM (
      SELECT
        x.id, x.farm_id, x.field_id, x.field_name, x.date, x.implement_type, x.notes,
        x.season_year, x.timestamp
      FROM public.tillage_records x
      WHERE x.farm_id = p_farm_id
        AND x.deleted_at IS NULL
        AND (p_season IS NULL OR x.season_year = p_season)
        AND (v_cursor_id IS NULL OR x.id > v_cursor_id)
      ORDER BY x.id
      LIMIT v_limit + 1
    ) r;

  ELSIF p_resource = 'hay' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.id), '[]'::jsonb)
      INTO v_items
    FROM (
      SELECT
        x.id, x.farm_id, x.field_id, x.field_name, x.date, x.bale_count, x.cutting_number,
        x.bale_type, x.temperature, x.conditions, x.season_year, x.timestamp
      FROM public.hay_harvest_records x
      WHERE x.farm_id = p_farm_id
        AND x.deleted_at IS NULL
        AND (p_season IS NULL OR x.season_year = p_season)
        AND (v_cursor_id IS NULL OR x.id > v_cursor_id)
      ORDER BY x.id
      LIMIT v_limit + 1
    ) r;

  ELSIF p_resource = 'grain-movements' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.id), '[]'::jsonb)
      INTO v_items
    FROM (
      SELECT
        x.id, x.farm_id, x.bin_id, x.bin_name, x.type, x.bushels, x.moisture_percent,
        x.source_field_name, x.destination, x.price, x.season_year, x.timestamp,
        x.harvest_record_id, x.version
      FROM public.grain_movements x
      WHERE x.farm_id = p_farm_id
        AND x.deleted_at IS NULL
        AND (p_season IS NULL OR x.season_year = p_season)
        AND (v_cursor_id IS NULL OR x.id > v_cursor_id)
      ORDER BY x.id
      LIMIT v_limit + 1
    ) r;

  ELSIF p_resource = 'bins' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.id), '[]'::jsonb)
      INTO v_items
    FROM (
      SELECT x.id, x.farm_id, x.name, x.capacity
      FROM public.bins x
      WHERE x.farm_id = p_farm_id
        AND x.deleted_at IS NULL
        AND (v_cursor_id IS NULL OR x.id > v_cursor_id)
      ORDER BY x.id
      LIMIT v_limit + 1
    ) r;

  ELSIF p_resource = 'equipment' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.id), '[]'::jsonb)
      INTO v_items
    FROM (
      SELECT
        x.id, x.farm_id, x.kind, x.year, x.make, x.model, x.serial_number, x.meter_unit,
        x.current_reading, x.reading_updated_at, x.status, x.notes, x.created_at, x.updated_at
      FROM public.equipment x
      WHERE x.farm_id = p_farm_id
        AND x.deleted_at IS NULL
        AND (p_updated_since IS NULL OR x.updated_at >= p_updated_since)
        AND (v_cursor_id IS NULL OR x.id > v_cursor_id)
      ORDER BY x.id
      LIMIT v_limit + 1
    ) r;

  ELSIF p_resource = 'maintenance' THEN
    SELECT coalesce(jsonb_agg(q.payload ORDER BY q.record_type, q.id), '[]'::jsonb)
      INTO v_items
    FROM (
      SELECT u.record_type, u.id, u.payload
      FROM (
        SELECT
          'schedule'::text AS record_type,
          s.id,
          jsonb_build_object(
            'record_type', 'schedule',
            'id', s.id,
            'farm_id', s.farm_id,
            'equipment_id', s.equipment_id,
            'task_name', s.task_name,
            'interval_value', s.interval_value,
            'interval_days', s.interval_days,
            'last_done_reading', s.last_done_reading,
            'last_done_at', s.last_done_at,
            'created_at', s.created_at,
            'updated_at', s.updated_at
          ) AS payload
        FROM public.maintenance_schedules s
        WHERE s.farm_id = p_farm_id
          AND s.deleted_at IS NULL
          AND (p_updated_since IS NULL OR s.updated_at >= p_updated_since)
        UNION ALL
        SELECT
          'log'::text,
          l.id,
          jsonb_build_object(
            'record_type', 'log',
            'id', l.id,
            'farm_id', l.farm_id,
            'equipment_id', l.equipment_id,
            'schedule_id', l.schedule_id,
            'kind', l.kind,
            'performed_on', l.performed_on,
            'reading_at_service', l.reading_at_service,
            'description', l.description,
            'performed_by', l.performed_by,
            'vendor', l.vendor,
            'cost_parts', l.cost_parts,
            'cost_labor', l.cost_labor,
            'created_at', l.created_at,
            'updated_at', l.updated_at
          )
        FROM public.maintenance_logs l
        WHERE l.farm_id = p_farm_id
          AND l.deleted_at IS NULL
          AND (p_updated_since IS NULL OR l.updated_at >= p_updated_since)
      ) u
      WHERE v_cursor_type IS NULL
        OR (u.record_type, u.id) > (v_cursor_type, v_cursor_id)
      ORDER BY u.record_type, u.id
      LIMIT v_limit + 1
    ) q;

  ELSIF p_resource = 'cattle' THEN
    SELECT coalesce(jsonb_agg(q.payload ORDER BY q.record_type, q.id), '[]'::jsonb)
      INTO v_items
    FROM (
      SELECT u.record_type, u.id, u.payload
      FROM (
        SELECT
          'group'::text AS record_type,
          g.id,
          jsonb_build_object(
            'record_type', 'group',
            'id', g.id,
            'farm_id', g.farm_id,
            'name', g.name,
            'class', g.class,
            'head_count', g.head_count,
            'cows', g.cows,
            'heifers', g.heifers,
            'bulls', g.bulls,
            'calves', g.calves,
            'steers', g.steers,
            'stockers', g.stockers,
            'current_field_id', g.current_field_id,
            'current_since', g.current_since,
            'notes', g.notes,
            'created_at', g.created_at,
            'updated_at', g.updated_at
          ) AS payload
        FROM public.cattle_groups g
        WHERE g.farm_id = p_farm_id
          AND g.deleted_at IS NULL
          AND (p_updated_since IS NULL OR g.updated_at >= p_updated_since)
        UNION ALL
        SELECT
          'move'::text,
          m.id,
          jsonb_build_object(
            'record_type', 'move',
            'id', m.id,
            'farm_id', m.farm_id,
            'group_id', m.group_id,
            'field_id', m.field_id,
            'moved_on', m.moved_on,
            'head_count', m.head_count,
            'notes', m.notes,
            'created_at', m.created_at,
            'updated_at', m.updated_at
          )
        FROM public.cattle_moves m
        WHERE m.farm_id = p_farm_id
          AND m.deleted_at IS NULL
          AND (p_updated_since IS NULL OR m.updated_at >= p_updated_since)
        UNION ALL
        SELECT
          'event'::text,
          e.id,
          jsonb_build_object(
            'record_type', 'event',
            'id', e.id,
            'farm_id', e.farm_id,
            'group_id', e.group_id,
            'event_type', e.event_type,
            'event_date', e.event_date,
            'head_delta', e.head_delta,
            'reason', e.reason,
            'transfer_id', e.transfer_id,
            'cattle_class', e.cattle_class,
            'to_class', e.to_class,
            'class_head', e.class_head,
            'calf_sex', e.calf_sex,
            'bred_count', e.bred_count,
            'open_count', e.open_count,
            'not_checked_count', e.not_checked_count,
            'exposed_count', e.exposed_count,
            'head_weaned', e.head_weaned,
            'avg_weight', e.avg_weight,
            'notes', e.notes,
            'created_at', e.created_at,
            'updated_at', e.updated_at
          )
        FROM public.cattle_events e
        WHERE e.farm_id = p_farm_id
          AND e.deleted_at IS NULL
          AND (p_updated_since IS NULL OR e.updated_at >= p_updated_since)
        UNION ALL
        SELECT
          'treatment'::text,
          t.id,
          jsonb_build_object(
            'record_type', 'treatment',
            'id', t.id,
            'farm_id', t.farm_id,
            'group_id', t.group_id,
            'treated_on', t.treated_on,
            'product', t.product,
            'kind', t.kind,
            'cattle_class', t.cattle_class,
            'head_treated', t.head_treated,
            'dose', t.dose,
            'dose_unit', t.dose_unit,
            'dose_basis', t.dose_basis,
            'route', t.route,
            'withdrawal_days', t.withdrawal_days,
            'withdrawal_until', t.withdrawal_until,
            'lot_number', t.lot_number,
            'given_by', t.given_by,
            'notes', t.notes,
            'created_at', t.created_at,
            'updated_at', t.updated_at
          )
        FROM public.cattle_treatments t
        WHERE t.farm_id = p_farm_id
          AND t.deleted_at IS NULL
          AND (p_updated_since IS NULL OR t.updated_at >= p_updated_since)
      ) u
      WHERE v_cursor_type IS NULL
        OR (u.record_type, u.id) > (v_cursor_type, v_cursor_id)
      ORDER BY u.record_type, u.id
      LIMIT v_limit + 1
    ) q;

  ELSIF p_resource = 'rainfall' THEN
    SELECT coalesce(jsonb_agg(q.payload ORDER BY q.record_type, q.id), '[]'::jsonb)
      INTO v_items
    FROM (
      SELECT u.record_type, u.id, u.payload
      FROM (
        SELECT
          'slot'::text AS record_type,
          (s.farm_id::text || ':' || s.slot::text) AS id,
          jsonb_build_object(
            'record_type', 'slot',
            'id', s.farm_id::text || ':' || s.slot::text,
            'farm_id', s.farm_id,
            'slot', s.slot,
            'field_id', s.field_id,
            'assigned_at', s.assigned_at
          ) AS payload
        FROM public.farm_rainfall_slots s
        WHERE s.farm_id = p_farm_id
        UNION ALL
        SELECT
          'farm_daily'::text,
          d.date_local::text,
          jsonb_build_object(
            'record_type', 'farm_daily',
            'id', d.date_local::text,
            'farm_id', d.farm_id,
            'date_local', d.date_local,
            'avg_rainfall_in', d.avg_rainfall_in,
            'max_rainfall_in', d.max_rainfall_in,
            'min_rainfall_in', d.min_rainfall_in,
            'max_hourly_in', d.max_hourly_in,
            'fields_count', d.fields_count,
            'last_updated_at', d.last_updated_at
          )
        FROM public.farm_rainfall_daily d
        WHERE d.farm_id = p_farm_id
        UNION ALL
        SELECT
          'field_daily'::text,
          (fd.field_id::text || '/' || fd.rain_date::text),
          jsonb_build_object(
            'record_type', 'field_daily',
            'id', fd.field_id::text || '/' || fd.rain_date::text,
            'field_id', fd.field_id,
            'rain_date', fd.rain_date,
            'rainfall_in', fd.rainfall_in,
            'source', fd.source,
            'finalized', fd.finalized,
            'created_at', fd.created_at
          )
        FROM public.field_rainfall_daily fd
        INNER JOIN public.fields f
          ON f.id = fd.field_id
         AND f.farm_id = p_farm_id
         AND f.deleted_at IS NULL
      ) u
      WHERE v_cursor_type IS NULL
        OR (u.record_type, u.id) > (v_cursor_type, v_cursor_key)
      ORDER BY u.record_type, u.id
      LIMIT v_limit + 1
    ) q;

  ELSIF p_resource = 'recipes' THEN
    SELECT coalesce(jsonb_agg(q.payload ORDER BY q.record_type, q.id), '[]'::jsonb)
      INTO v_items
    FROM (
      SELECT u.record_type, u.id, u.payload
      FROM (
        SELECT
          'spray'::text AS record_type,
          s.id,
          jsonb_build_object(
            'record_type', 'spray',
            'id', s.id,
            'farm_id', s.farm_id,
            'name', s.name,
            'products', s.products,
            'applicator_name', s.applicator_name,
            'license_number', s.license_number,
            'target_pest', s.target_pest,
            'epa_reg_number', s.epa_reg_number,
            'crop_or_site_treated', s.crop_or_site_treated
          ) AS payload
        FROM public.spray_recipes s
        WHERE s.farm_id = p_farm_id
          AND s.deleted_at IS NULL
        UNION ALL
        SELECT
          'fertilizer'::text,
          fr.id,
          jsonb_build_object(
            'record_type', 'fertilizer',
            'id', fr.id,
            'farm_id', fr.farm_id,
            'name', fr.name,
            'npk_ratio', fr.npk_ratio,
            'created_at', fr.created_at
          )
        FROM public.fertilizer_recipes fr
        WHERE fr.farm_id = p_farm_id
          AND fr.deleted_at IS NULL
      ) u
      WHERE v_cursor_type IS NULL
        OR (u.record_type, u.id) > (v_cursor_type, v_cursor_id)
      ORDER BY u.record_type, u.id
      LIMIT v_limit + 1
    ) q;

  ELSIF p_resource = 'seeds' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.id), '[]'::jsonb)
      INTO v_items
    FROM (
      SELECT x.id, x.farm_id, x.name, x.crop, x.variety, x.supplier, x.lot_number, x.year, x.notes
      FROM public.saved_seeds x
      WHERE x.farm_id = p_farm_id
        AND x.deleted_at IS NULL
        AND (v_cursor_id IS NULL OR x.id > v_cursor_id)
      ORDER BY x.id
      LIMIT v_limit + 1
    ) r;

  ELSIF p_resource = 'fsa-tracts' THEN
    SELECT coalesce(jsonb_agg(q.payload ORDER BY q.record_type, q.id), '[]'::jsonb)
      INTO v_items
    FROM (
      SELECT u.record_type, u.id, u.payload
      FROM (
        SELECT
          'tract'::text AS record_type,
          t.id,
          jsonb_build_object(
            'record_type', 'tract',
            'id', t.id,
            'farm_id', t.farm_id,
            'tract_key', t.tract_key,
            'filename', t.filename,
            'feature_count', t.feature_count,
            'geojson', t.geojson,
            'imported_at', t.imported_at
          ) AS payload
        FROM public.fsa_tract_imports t
        WHERE t.farm_id = p_farm_id
          AND t.deleted_at IS NULL
        UNION ALL
        SELECT
          'clu_assignment'::text,
          a.id,
          jsonb_build_object(
            'record_type', 'clu_assignment',
            'id', a.id,
            'farm_id', a.farm_id,
            'field_id', a.field_id,
            'tract_key', a.tract_key,
            'clu_number', a.clu_number,
            'acres', a.acres,
            'land_use', a.land_use,
            'assigned_at', a.assigned_at
          )
        FROM public.field_clu_assignments a
        WHERE a.farm_id = p_farm_id
          AND a.deleted_at IS NULL
      ) u
      WHERE v_cursor_type IS NULL
        OR (u.record_type, u.id) > (v_cursor_type, v_cursor_id)
      ORDER BY u.record_type, u.id
      LIMIT v_limit + 1
    ) q;

  ELSIF p_resource = 'work-requests' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.id), '[]'::jsonb)
      INTO v_items
    FROM (
      -- The customer_* contact columns are left out on purpose (owner decision).
      SELECT
        x.id, x.farm_id, x.request_number, x.status, x.created_at, x.updated_at,
        x.provider_name, x.provider_email, x.work_type, x.requested_completion_date,
        x.crop, x.crop_year, x.current_crop_stage, x.previous_crop, x.next_planned_crop,
        x.notes, x.products, x.fields, x.timestamp
      FROM public.work_requests x
      WHERE x.farm_id = p_farm_id
        AND x.deleted_at IS NULL
        AND (v_cursor_id IS NULL OR x.id > v_cursor_id)
      ORDER BY x.id
      LIMIT v_limit + 1
    ) r;

  ELSIF p_resource = 'county-assignments' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.id), '[]'::jsonb)
      INTO v_items
    FROM (
      SELECT
        x.id, x.farm_id, x.subject_type, x.subject_key, x.field_id, x.tract_key, x.clu_number,
        x.county_fips, x.county_name, x.state_abbr, x.mapped_acres, x.proportion, x.manual_acres,
        x.method, x.review_status, x.review_reason, x.geometry_hash, x.dataset_source,
        x.dataset_version, x.calculated_at, x.created_at, x.updated_at
      FROM public.county_assignments x
      WHERE x.farm_id = p_farm_id
        AND x.deleted_at IS NULL
        AND (p_updated_since IS NULL OR x.updated_at >= p_updated_since)
        AND (v_cursor_id IS NULL OR x.id > v_cursor_id)
      ORDER BY x.id
      LIMIT v_limit + 1
    ) r;

  ELSE
    RAISE EXCEPTION 'Unknown resource' USING ERRCODE = '22023';
  END IF;

  RETURN api_keys_private._json_page(v_items, v_limit);
END;
$$;

REVOKE ALL ON FUNCTION public.api_v1_list_resource(uuid, text, integer, integer, text, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.api_v1_list_resource(uuid, text, integer, integer, text, timestamptz)
  TO service_role;
