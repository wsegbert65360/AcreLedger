-- Read-only farm API keys (v1).
--
-- Private hashed keys, owner-only management RPCs, a service-role auth +
-- rate-limit RPC, and service-role read-only data RPCs. Soft-revoke only.
-- No pgcrypto: key material uses pg_catalog.sha256 so this applies on both
-- Supabase Postgres and disposable PGlite.

CREATE SCHEMA IF NOT EXISTS api_keys_private;
REVOKE ALL ON SCHEMA api_keys_private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA api_keys_private TO service_role;

COMMENT ON SCHEMA api_keys_private IS
  'Hashed read-only API keys, rate-limit buckets, and request metadata. Not in the customer backup.';

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS api_keys_private.farm_api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES public.farms(id),
  owner_user_id uuid NOT NULL,
  key_hash text NOT NULL UNIQUE,
  key_prefix text NOT NULL,
  label text NOT NULL DEFAULT 'Read-Only API Key'
    CHECK (char_length(btrim(label)) BETWEEN 1 AND 100),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);

COMMENT ON TABLE api_keys_private.farm_api_keys IS
  'One active hashed read-only API key per farm. Soft-revoke only; never hard-delete.';
COMMENT ON COLUMN api_keys_private.farm_api_keys.key_hash IS
  'SHA-256 hex digest of the full key (al_ro_ + base64url token). The full key is never stored.';
COMMENT ON COLUMN api_keys_private.farm_api_keys.key_prefix IS
  'First 14 characters of the full key (al_ro_XXXXXXXX).';
COMMENT ON COLUMN api_keys_private.farm_api_keys.revoked_at IS
  'Soft-revoke timestamp. NULL means the key is active.';

CREATE UNIQUE INDEX IF NOT EXISTS farm_api_keys_one_active_per_farm
  ON api_keys_private.farm_api_keys (farm_id)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS farm_api_keys_farm_created_idx
  ON api_keys_private.farm_api_keys (farm_id, created_at DESC);

ALTER TABLE api_keys_private.farm_api_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE api_keys_private.farm_api_keys FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS api_keys_private.rate_limits (
  key_id uuid NOT NULL REFERENCES api_keys_private.farm_api_keys(id),
  bucket_type text NOT NULL CHECK (bucket_type IN ('minute', 'day')),
  bucket_start timestamptz NOT NULL,
  request_count integer NOT NULL CHECK (request_count >= 0),
  PRIMARY KEY (key_id, bucket_type, bucket_start)
);

ALTER TABLE api_keys_private.rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE api_keys_private.rate_limits FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS api_keys_private.request_log (
  id bigserial PRIMARY KEY,
  key_id uuid REFERENCES api_keys_private.farm_api_keys(id),
  farm_id uuid NOT NULL,
  endpoint text NOT NULL,
  status_code integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE api_keys_private.request_log IS
  'API request metadata only. No payload bodies and no raw keys. 30-day retention.';

CREATE INDEX IF NOT EXISTS request_log_created_at_idx
  ON api_keys_private.request_log (created_at);

CREATE INDEX IF NOT EXISTS request_log_farm_created_idx
  ON api_keys_private.request_log (farm_id, created_at DESC);

ALTER TABLE api_keys_private.request_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE api_keys_private.request_log FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE api_keys_private.request_log_id_seq FROM PUBLIC, anon, authenticated;

REVOKE MAINTAIN ON TABLE api_keys_private.farm_api_keys FROM PUBLIC, anon, authenticated;
REVOKE MAINTAIN ON TABLE api_keys_private.rate_limits FROM PUBLIC, anon, authenticated;
REVOKE MAINTAIN ON TABLE api_keys_private.request_log FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Retention
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION api_keys_private.prune_old_request_logs()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  DELETE FROM api_keys_private.request_log
  WHERE created_at < pg_catalog.now() - interval '30 days';
  DELETE FROM api_keys_private.rate_limits
  WHERE bucket_start < pg_catalog.now() - interval '2 days';
END;
$$;

REVOKE ALL ON FUNCTION api_keys_private.prune_old_request_logs() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION api_keys_private._log_request(
  p_key_id uuid,
  p_farm_id uuid,
  p_endpoint text,
  p_status integer
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO api_keys_private.request_log (key_id, farm_id, endpoint, status_code)
  VALUES (p_key_id, p_farm_id, coalesce(p_endpoint, ''), p_status);
  PERFORM api_keys_private.prune_old_request_logs();
END;
$$;

REVOKE ALL ON FUNCTION api_keys_private._log_request(uuid, uuid, text, integer)
  FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Key generation (no pgcrypto)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION api_keys_private._generate_api_key()
RETURNS TABLE (full_key text, key_hash text, key_prefix text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_bytes bytea;
  v_token text;
  v_full text;
BEGIN
  v_bytes := pg_catalog.sha256(
    (pg_catalog.gen_random_uuid()::text
      || pg_catalog.gen_random_uuid()::text
      || pg_catalog.gen_random_uuid()::text)::bytea
  );
  v_token := pg_catalog.rtrim(
    pg_catalog.translate(pg_catalog.encode(v_bytes, 'base64'), '+/', '-_'),
    '='
  );
  v_full := 'al_ro_' || v_token;
  full_key := v_full;
  key_hash := pg_catalog.encode(
    pg_catalog.sha256(pg_catalog.convert_to(v_full, 'UTF8')),
    'hex'
  );
  key_prefix := pg_catalog.left(v_full, 14);
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION api_keys_private._generate_api_key() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Owner / Pro gate for management RPCs
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION api_keys_private._require_owner(p_require_pro boolean)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_farm_id uuid;
  v_plan text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'owner_required' USING ERRCODE = '42501';
  END IF;

  SELECT p.farm_id
    INTO v_farm_id
  FROM public.profiles p
  WHERE p.id = auth.uid()
    AND p.farm_role = 'owner';

  IF v_farm_id IS NULL THEN
    RAISE EXCEPTION 'owner_required' USING ERRCODE = '42501';
  END IF;

  IF p_require_pro THEN
    SELECT e.plan INTO v_plan FROM public._farm_entitlement(v_farm_id) e;
    IF coalesce(v_plan, 'free') NOT IN ('paid', 'complimentary') THEN
      RAISE EXCEPTION 'owner_required' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN v_farm_id;
END;
$$;

REVOKE ALL ON FUNCTION api_keys_private._require_owner(boolean) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION api_keys_private._clamp_limit(p_limit integer)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT GREATEST(1, LEAST(COALESCE(p_limit, 100), 500));
$$;

REVOKE ALL ON FUNCTION api_keys_private._clamp_limit(integer) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION api_keys_private._json_page(p_items jsonb, p_limit integer)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v_items jsonb := coalesce(p_items, '[]'::jsonb);
  v_len integer := jsonb_array_length(v_items);
  v_data jsonb;
  v_last jsonb;
  v_cursor text;
BEGIN
  IF v_len > p_limit THEN
    SELECT coalesce(jsonb_agg(elem ORDER BY ord), '[]'::jsonb)
      INTO v_data
    FROM jsonb_array_elements(v_items) WITH ORDINALITY AS t(elem, ord)
    WHERE ord <= p_limit;
    v_last := v_items -> (p_limit - 1);
    IF v_last ? 'record_type' THEN
      v_cursor := (v_last ->> 'record_type') || '|' || (v_last ->> 'id');
    ELSE
      v_cursor := v_last ->> 'id';
    END IF;
  ELSE
    v_data := v_items;
    v_cursor := NULL;
  END IF;

  RETURN jsonb_build_object(
    'data', v_data,
    'next_cursor', v_cursor,
    'limit', p_limit
  );
END;
$$;

REVOKE ALL ON FUNCTION api_keys_private._json_page(jsonb, integer) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION api_keys_private._label(p_label text, p_fallback text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v_label text := coalesce(nullif(btrim(coalesce(p_label, '')), ''), p_fallback, 'Read-Only API Key');
BEGIN
  IF char_length(v_label) < 1 OR char_length(v_label) > 100 THEN
    RAISE EXCEPTION 'label must be between 1 and 100 characters' USING ERRCODE = '22023';
  END IF;
  RETURN v_label;
END;
$$;

REVOKE ALL ON FUNCTION api_keys_private._label(text, text) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Owner-only management RPCs
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_farm_api_key()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_farm_id uuid;
  v_is_pro boolean;
  v_active jsonb;
BEGIN
  v_farm_id := api_keys_private._require_owner(false);

  v_is_pro := coalesce(
    (SELECT e.plan FROM public._farm_entitlement(v_farm_id) e),
    'free'
  ) IN ('paid', 'complimentary');

  SELECT jsonb_build_object(
           'id', k.id,
           'key_prefix', k.key_prefix,
           'label', k.label,
           'created_at', k.created_at,
           'last_used_at', k.last_used_at
         )
    INTO v_active
  FROM api_keys_private.farm_api_keys k
  WHERE k.farm_id = v_farm_id
    AND k.revoked_at IS NULL;

  RETURN jsonb_build_object(
    'is_pro', v_is_pro,
    'active_key', v_active
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_farm_api_key() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_farm_api_key() TO authenticated;

CREATE OR REPLACE FUNCTION public.create_farm_api_key(
  p_label text DEFAULT 'Read-Only API Key'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_farm_id uuid;
  v_gen record;
  v_id uuid;
  v_label text;
  v_created timestamptz;
BEGIN
  v_farm_id := api_keys_private._require_owner(true);
  v_label := api_keys_private._label(p_label, 'Read-Only API Key');

  IF EXISTS (
    SELECT 1
    FROM api_keys_private.farm_api_keys k
    WHERE k.farm_id = v_farm_id
      AND k.revoked_at IS NULL
  ) THEN
    RAISE EXCEPTION 'An active API key already exists for this farm'
      USING ERRCODE = '23505';
  END IF;

  SELECT g.full_key, g.key_hash, g.key_prefix
    INTO v_gen
  FROM api_keys_private._generate_api_key() g;

  INSERT INTO api_keys_private.farm_api_keys (
    farm_id, owner_user_id, key_hash, key_prefix, label
  )
  VALUES (v_farm_id, auth.uid(), v_gen.key_hash, v_gen.key_prefix, v_label)
  RETURNING id, created_at INTO v_id, v_created;

  RETURN jsonb_build_object(
    'id', v_id,
    'key', v_gen.full_key,
    'key_prefix', v_gen.key_prefix,
    'label', v_label,
    'created_at', v_created,
    'last_used_at', NULL
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_farm_api_key(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_farm_api_key(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.regenerate_farm_api_key(
  p_label text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_farm_id uuid;
  v_old_label text;
  v_label text;
  v_gen record;
  v_id uuid;
  v_created timestamptz;
BEGIN
  v_farm_id := api_keys_private._require_owner(true);

  SELECT k.label
    INTO v_old_label
  FROM api_keys_private.farm_api_keys k
  WHERE k.farm_id = v_farm_id
    AND k.revoked_at IS NULL
  FOR UPDATE;

  UPDATE api_keys_private.farm_api_keys
  SET revoked_at = pg_catalog.now()
  WHERE farm_id = v_farm_id
    AND revoked_at IS NULL;

  v_label := api_keys_private._label(p_label, v_old_label);

  SELECT g.full_key, g.key_hash, g.key_prefix
    INTO v_gen
  FROM api_keys_private._generate_api_key() g;

  INSERT INTO api_keys_private.farm_api_keys (
    farm_id, owner_user_id, key_hash, key_prefix, label
  )
  VALUES (v_farm_id, auth.uid(), v_gen.key_hash, v_gen.key_prefix, v_label)
  RETURNING id, created_at INTO v_id, v_created;

  RETURN jsonb_build_object(
    'id', v_id,
    'key', v_gen.full_key,
    'key_prefix', v_gen.key_prefix,
    'label', v_label,
    'created_at', v_created,
    'last_used_at', NULL
  );
END;
$$;

REVOKE ALL ON FUNCTION public.regenerate_farm_api_key(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.regenerate_farm_api_key(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.revoke_farm_api_key()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_farm_id uuid;
  v_revoked_count integer;
BEGIN
  v_farm_id := api_keys_private._require_owner(false);

  UPDATE api_keys_private.farm_api_keys
  SET revoked_at = pg_catalog.now()
  WHERE farm_id = v_farm_id
    AND revoked_at IS NULL;
  GET DIAGNOSTICS v_revoked_count = ROW_COUNT;

  RETURN jsonb_build_object('revoked', v_revoked_count > 0);
END;
$$;

REVOKE ALL ON FUNCTION public.revoke_farm_api_key() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_farm_api_key() TO authenticated;

-- ---------------------------------------------------------------------------
-- Auth + rate-limit + logging (service_role only)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.api_v1_authenticate_and_rate_limit(
  p_key_hash text,
  p_endpoint text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c_minute_limit constant integer := 60;
  c_day_limit constant integer := 2000;
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_minute_start timestamptz;
  v_day_start timestamptz;
  v_key_id uuid;
  v_farm_id uuid;
  v_owner uuid;
  v_owner_role text;
  v_owner_farm uuid;
  v_plan text;
  v_minute_count integer;
  v_day_count integer;
  v_retry integer;
  v_endpoint text := coalesce(p_endpoint, '');
BEGIN
  v_minute_start := date_trunc('minute', v_now AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
  v_day_start := date_trunc('day', v_now AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';

  SELECT k.id, k.farm_id, k.owner_user_id
    INTO v_key_id, v_farm_id, v_owner
  FROM api_keys_private.farm_api_keys k
  WHERE k.key_hash = p_key_hash
    AND k.revoked_at IS NULL
  FOR UPDATE;

  IF v_key_id IS NULL THEN
    RETURN jsonb_build_object(
      'ok', false,
      'status', 401,
      'error', 'Invalid or revoked API key'
    );
  END IF;

  SELECT p.farm_role, p.farm_id
    INTO v_owner_role, v_owner_farm
  FROM public.profiles p
  WHERE p.id = v_owner;

  IF v_owner_role IS DISTINCT FROM 'owner' OR v_owner_farm IS DISTINCT FROM v_farm_id THEN
    PERFORM api_keys_private._log_request(v_key_id, v_farm_id, v_endpoint, 403);
    RETURN jsonb_build_object(
      'ok', false,
      'status', 403,
      'error', 'API key owner is no longer the farm owner'
    );
  END IF;

  SELECT e.plan INTO v_plan FROM public._farm_entitlement(v_farm_id) e;
  IF coalesce(v_plan, 'free') NOT IN ('paid', 'complimentary') THEN
    PERFORM api_keys_private._log_request(v_key_id, v_farm_id, v_endpoint, 403);
    RETURN jsonb_build_object(
      'ok', false,
      'status', 403,
      'error', 'Read-only API access requires an active Pro plan'
    );
  END IF;

  INSERT INTO api_keys_private.rate_limits (key_id, bucket_type, bucket_start, request_count)
  VALUES (v_key_id, 'day', v_day_start, 0)
  ON CONFLICT (key_id, bucket_type, bucket_start) DO NOTHING;

  INSERT INTO api_keys_private.rate_limits (key_id, bucket_type, bucket_start, request_count)
  VALUES (v_key_id, 'minute', v_minute_start, 0)
  ON CONFLICT (key_id, bucket_type, bucket_start) DO NOTHING;

  SELECT r.request_count
    INTO v_day_count
  FROM api_keys_private.rate_limits r
  WHERE r.key_id = v_key_id
    AND r.bucket_type = 'day'
    AND r.bucket_start = v_day_start
  FOR UPDATE;

  SELECT r.request_count
    INTO v_minute_count
  FROM api_keys_private.rate_limits r
  WHERE r.key_id = v_key_id
    AND r.bucket_type = 'minute'
    AND r.bucket_start = v_minute_start
  FOR UPDATE;

  IF v_minute_count >= c_minute_limit THEN
    v_retry := GREATEST(
      1,
      CEIL(EXTRACT(EPOCH FROM (v_minute_start + interval '1 minute' - v_now)))::integer
    );
    PERFORM api_keys_private._log_request(v_key_id, v_farm_id, v_endpoint, 429);
    RETURN jsonb_build_object(
      'ok', false,
      'status', 429,
      'error', 'Rate limit exceeded',
      'retry_after', v_retry
    );
  END IF;

  IF v_day_count >= c_day_limit THEN
    v_retry := GREATEST(
      1,
      CEIL(EXTRACT(EPOCH FROM (v_day_start + interval '1 day' - v_now)))::integer
    );
    PERFORM api_keys_private._log_request(v_key_id, v_farm_id, v_endpoint, 429);
    RETURN jsonb_build_object(
      'ok', false,
      'status', 429,
      'error', 'Rate limit exceeded',
      'retry_after', v_retry
    );
  END IF;

  UPDATE api_keys_private.rate_limits
  SET request_count = request_count + 1
  WHERE key_id = v_key_id
    AND bucket_type = 'day'
    AND bucket_start = v_day_start
  RETURNING request_count INTO v_day_count;

  UPDATE api_keys_private.rate_limits
  SET request_count = request_count + 1
  WHERE key_id = v_key_id
    AND bucket_type = 'minute'
    AND bucket_start = v_minute_start
  RETURNING request_count INTO v_minute_count;

  UPDATE api_keys_private.farm_api_keys
  SET last_used_at = v_now
  WHERE id = v_key_id;

  PERFORM api_keys_private._log_request(v_key_id, v_farm_id, v_endpoint, 200);

  RETURN jsonb_build_object(
    'ok', true,
    'farm_id', v_farm_id,
    'key_id', v_key_id,
    'remaining_minute', c_minute_limit - v_minute_count,
    'remaining_day', c_day_limit - v_day_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.api_v1_authenticate_and_rate_limit(text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.api_v1_authenticate_and_rate_limit(text, text)
  TO service_role;

-- ---------------------------------------------------------------------------
-- Read-only data RPCs (service_role only)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.api_v1_get_farm(p_farm_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_farm jsonb;
BEGIN
  SET LOCAL TRANSACTION READ ONLY;

  SELECT jsonb_build_object(
           'id', f.id,
           'name', f.name,
           'runs_cattle', f.runs_cattle,
           'fsa_operator_name', f.fsa_operator_name,
           'member_count', (
             SELECT count(*)::integer
             FROM public.profiles p
             WHERE p.farm_id = f.id
           ),
           'roles', (
             SELECT coalesce(jsonb_object_agg(r.farm_role, r.n), '{}'::jsonb)
             FROM (
               SELECT p.farm_role, count(*)::integer AS n
               FROM public.profiles p
               WHERE p.farm_id = f.id
               GROUP BY p.farm_role
             ) r
           )
         )
    INTO v_farm
  FROM public.farms f
  WHERE f.id = p_farm_id;

  RETURN v_farm;
END;
$$;

REVOKE ALL ON FUNCTION public.api_v1_get_farm(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.api_v1_get_farm(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.api_v1_get_summary(
  p_farm_id uuid,
  p_season integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  SET LOCAL TRANSACTION READ ONLY;

  RETURN jsonb_build_object(
    'farm_id', p_farm_id,
    'season', p_season,
    'fields', jsonb_build_object(
      'count', (SELECT count(*)::integer FROM public.fields x WHERE x.farm_id = p_farm_id AND x.deleted_at IS NULL),
      'total_acres', (SELECT coalesce(sum(x.acreage), 0) FROM public.fields x WHERE x.farm_id = p_farm_id AND x.deleted_at IS NULL)
    ),
    'plantings', jsonb_build_object(
      'count', (SELECT count(*)::integer FROM public.plant_records x WHERE x.farm_id = p_farm_id AND x.deleted_at IS NULL AND (p_season IS NULL OR x.season_year = p_season)),
      'planted_acres', (SELECT coalesce(sum(x.acreage), 0) FROM public.plant_records x WHERE x.farm_id = p_farm_id AND x.deleted_at IS NULL AND (p_season IS NULL OR x.season_year = p_season))
    ),
    'harvests', jsonb_build_object(
      'count', (SELECT count(*)::integer FROM public.harvest_records x WHERE x.farm_id = p_farm_id AND x.deleted_at IS NULL AND (p_season IS NULL OR x.season_year = p_season)),
      'total_bushels', (SELECT coalesce(sum(x.bushels), 0) FROM public.harvest_records x WHERE x.farm_id = p_farm_id AND x.deleted_at IS NULL AND (p_season IS NULL OR x.season_year = p_season))
    ),
    'sprays', jsonb_build_object(
      'count', (SELECT count(*)::integer FROM public.spray_records x WHERE x.farm_id = p_farm_id AND x.deleted_at IS NULL AND (p_season IS NULL OR x.season_year = p_season))
    ),
    'custom_sprays', jsonb_build_object(
      'count', (SELECT count(*)::integer FROM public.custom_spray_records x WHERE x.farm_id = p_farm_id AND x.deleted_at IS NULL AND (p_season IS NULL OR x.season_year = p_season))
    ),
    'fertilizer', jsonb_build_object(
      'count', (SELECT count(*)::integer FROM public.fertilizer_applications x WHERE x.farm_id = p_farm_id AND x.deleted_at IS NULL AND (p_season IS NULL OR x.season_year = p_season))
    ),
    'tillage', jsonb_build_object(
      'count', (SELECT count(*)::integer FROM public.tillage_records x WHERE x.farm_id = p_farm_id AND x.deleted_at IS NULL AND (p_season IS NULL OR x.season_year = p_season))
    ),
    'hay', jsonb_build_object(
      'count', (SELECT count(*)::integer FROM public.hay_harvest_records x WHERE x.farm_id = p_farm_id AND x.deleted_at IS NULL AND (p_season IS NULL OR x.season_year = p_season)),
      'bales', (SELECT coalesce(sum(x.bale_count), 0) FROM public.hay_harvest_records x WHERE x.farm_id = p_farm_id AND x.deleted_at IS NULL AND (p_season IS NULL OR x.season_year = p_season))
    ),
    'grain_movements', jsonb_build_object(
      'count', (SELECT count(*)::integer FROM public.grain_movements x WHERE x.farm_id = p_farm_id AND x.deleted_at IS NULL AND (p_season IS NULL OR x.season_year = p_season))
    ),
    'bins', jsonb_build_object(
      'count', (SELECT count(*)::integer FROM public.bins x WHERE x.farm_id = p_farm_id AND x.deleted_at IS NULL),
      'capacity', (SELECT coalesce(sum(x.capacity), 0) FROM public.bins x WHERE x.farm_id = p_farm_id AND x.deleted_at IS NULL)
    ),
    'equipment', jsonb_build_object(
      'count', (SELECT count(*)::integer FROM public.equipment x WHERE x.farm_id = p_farm_id AND x.deleted_at IS NULL)
    ),
    'cattle_groups', jsonb_build_object(
      'count', (SELECT count(*)::integer FROM public.cattle_groups x WHERE x.farm_id = p_farm_id AND x.deleted_at IS NULL),
      'total_head', (SELECT coalesce(sum(x.head_count), 0) FROM public.cattle_groups x WHERE x.farm_id = p_farm_id AND x.deleted_at IS NULL)
    ),
    'work_requests', jsonb_build_object(
      'count', (SELECT count(*)::integer FROM public.work_requests x WHERE x.farm_id = p_farm_id AND x.deleted_at IS NULL)
    ),
    'rainfall_slots', jsonb_build_object(
      'count', (SELECT count(*)::integer FROM public.farm_rainfall_slots x WHERE x.farm_id = p_farm_id)
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.api_v1_get_summary(uuid, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.api_v1_get_summary(uuid, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.api_v1_get_fields(
  p_farm_id uuid,
  p_include_geometry boolean DEFAULT false,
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
  v_items jsonb;
BEGIN
  SET LOCAL TRANSACTION READ ONLY;

  IF v_cursor IS NOT NULL THEN
    BEGIN
      v_cursor_id := v_cursor::uuid;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION 'Invalid cursor' USING ERRCODE = '22023';
    END;
  END IF;

  IF coalesce(p_include_geometry, false) THEN
    SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.id), '[]'::jsonb)
      INTO v_items
    FROM (
      SELECT
        f.id,
        f.farm_id,
        f.name,
        f.acreage,
        f.operational_acreage,
        f.lat,
        f.lng,
        f.fsa_farm_number,
        f.fsa_tract_number,
        f.fsa_field_number,
        f.pic,
        f.producer_share,
        f.landlord_name,
        f.irrigation_practice,
        f.intended_use,
        f.clu_numbers,
        f.notes,
        f.planned_crops,
        f.created_at,
        f.boundary
      FROM public.fields f
      WHERE f.farm_id = p_farm_id
        AND f.deleted_at IS NULL
        AND (p_updated_since IS NULL OR f.created_at >= p_updated_since)
        AND (v_cursor_id IS NULL OR f.id > v_cursor_id)
      ORDER BY f.id
      LIMIT v_limit + 1
    ) r;
  ELSE
    SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.id), '[]'::jsonb)
      INTO v_items
    FROM (
      SELECT
        f.id,
        f.farm_id,
        f.name,
        f.acreage,
        f.operational_acreage,
        f.lat,
        f.lng,
        f.fsa_farm_number,
        f.fsa_tract_number,
        f.fsa_field_number,
        f.pic,
        f.producer_share,
        f.landlord_name,
        f.irrigation_practice,
        f.intended_use,
        f.clu_numbers,
        f.notes,
        f.planned_crops,
        f.created_at
      FROM public.fields f
      WHERE f.farm_id = p_farm_id
        AND f.deleted_at IS NULL
        AND (p_updated_since IS NULL OR f.created_at >= p_updated_since)
        AND (v_cursor_id IS NULL OR f.id > v_cursor_id)
      ORDER BY f.id
      LIMIT v_limit + 1
    ) r;
  END IF;

  RETURN api_keys_private._json_page(v_items, v_limit);
END;
$$;

REVOKE ALL ON FUNCTION public.api_v1_get_fields(uuid, boolean, integer, text, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.api_v1_get_fields(uuid, boolean, integer, text, timestamptz)
  TO service_role;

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
        AND (p_updated_since IS NULL OR x.timestamp >= p_updated_since)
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
        AND (p_updated_since IS NULL OR x.timestamp >= p_updated_since)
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
        x.epa_reg_number, x.application_rate, x.rate_unit, x.treated_area_size,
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
        AND (p_updated_since IS NULL OR x.timestamp >= p_updated_since)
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
        AND (p_updated_since IS NULL OR x.timestamp >= p_updated_since)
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
        AND (p_updated_since IS NULL OR x.updated_at >= p_updated_since)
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
        AND (p_updated_since IS NULL OR x.timestamp >= p_updated_since)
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
        AND (p_updated_since IS NULL OR x.timestamp >= p_updated_since)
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
        AND (p_updated_since IS NULL OR x.timestamp >= p_updated_since)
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
          AND (p_updated_since IS NULL OR s.assigned_at >= p_updated_since)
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
          AND (p_updated_since IS NULL OR d.last_updated_at >= p_updated_since)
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
        WHERE (p_updated_since IS NULL OR fd.created_at >= p_updated_since)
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
          AND (p_updated_since IS NULL OR fr.created_at >= p_updated_since)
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
          AND (p_updated_since IS NULL OR t.imported_at >= p_updated_since)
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
          AND (p_updated_since IS NULL OR a.assigned_at >= p_updated_since)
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
      SELECT
        x.id, x.farm_id, x.request_number, x.status, x.created_at, x.updated_at,
        x.customer_name, x.customer_phone, x.customer_billing_address,
        x.provider_name, x.provider_email, x.work_type, x.requested_completion_date,
        x.crop, x.crop_year, x.current_crop_stage, x.previous_crop, x.next_planned_crop,
        x.notes, x.products, x.fields, x.timestamp
      FROM public.work_requests x
      WHERE x.farm_id = p_farm_id
        AND x.deleted_at IS NULL
        AND (p_updated_since IS NULL OR x.updated_at >= p_updated_since)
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
