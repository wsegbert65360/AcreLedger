-- get_field_rainfall_daily: raise PT402 instead of P0402.
--
-- Latest definition before this file: 20261113120000. No later migration
-- replaces this function. Auth, the stored-slot check, the free-plan check,
-- the message, the return shape, volatility, SECURITY DEFINER, and search_path
-- are unchanged.
--
-- PostgREST maps SQLSTATE P0* (other than P0001) to HTTP 500, so P0402 reached
-- the app as a server error. Raising PT402 makes PostgREST respond with HTTP
-- 402. See PostgREST "RAISE errors with HTTP Status Codes"
-- (docs/references/errors.rst): a PTxyz SQLSTATE is returned as HTTP xyz, and
-- the JSON body still carries that code.
--
-- CREATE OR REPLACE keeps the existing grants. The REVOKE/GRANT below restates
-- the same privileges as 20261113120000.

CREATE OR REPLACE FUNCTION public.get_field_rainfall_daily(p_field_id uuid, p_start date, p_end date)
RETURNS TABLE (rain_date date, rainfall_in numeric, finalized boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_farm uuid;
BEGIN
  SELECT f.farm_id INTO v_farm
  FROM public.fields f
  JOIN public.profiles p ON p.farm_id = f.farm_id AND p.id = auth.uid()
  WHERE f.id = p_field_id;
  IF v_farm IS NULL THEN RETURN; END IF;

  -- The stored slot decides, with or without coordinates. A slot field with no
  -- lat/lng simply has no new rainfall until they return.
  IF public.entitlements_mode() = 'enforce'
     AND (SELECT e.plan FROM public._farm_entitlement(v_farm) e) = 'free'
     AND NOT EXISTS (
       SELECT 1
       FROM public.farm_rainfall_slots s
       JOIN public.fields f ON f.id = s.field_id AND f.farm_id = s.farm_id
       WHERE s.farm_id = v_farm
         AND s.field_id = p_field_id
         AND f.deleted_at IS NULL
     ) THEN
    RAISE EXCEPTION 'premium_required:rainfall' USING ERRCODE = 'PT402';
  END IF;

  RETURN QUERY
  SELECT d.rain_date, d.rainfall_in, d.finalized
  FROM public.field_rainfall_daily d
  WHERE d.field_id = p_field_id AND d.rain_date BETWEEN p_start AND p_end
  ORDER BY d.rain_date
  LIMIT 1100;
END;
$$;
REVOKE ALL ON FUNCTION public.get_field_rainfall_daily(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_field_rainfall_daily(uuid, date, date) TO authenticated, service_role;
