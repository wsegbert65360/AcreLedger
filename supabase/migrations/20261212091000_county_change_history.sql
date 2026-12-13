BEGIN;
-- Server-owned journal. Corrections and retirements must remain visible after
-- the live assignment is replaced. Existing rows supply a baseline only.
CREATE TABLE public.county_assignment_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  assignment_id uuid NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  action text NOT NULL CHECK (action IN ('Baseline','Added','Changed','Removed','Restored')),
  subject text NOT NULL,
  county text NOT NULL,
  details text NOT NULL,
  deleted_at timestamptz
);
CREATE INDEX county_history_period ON public.county_assignment_history(farm_id, recorded_at, id);
ALTER TABLE public.county_assignment_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.county_assignment_history FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.county_assignment_history TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.county_assignment_history TO service_role;
CREATE POLICY county_history_read ON public.county_assignment_history FOR SELECT TO authenticated
  USING (deleted_at IS NULL AND farm_id = (SELECT farm_id FROM public.profiles WHERE id = auth.uid()));
CREATE POLICY "Restrict updates on deleted rows" ON public.county_assignment_history
  AS RESTRICTIVE FOR UPDATE USING (deleted_at IS NULL) WITH CHECK (true);

CREATE FUNCTION public._record_county_change(r public.county_assignments, kind text, at_time timestamptz)
RETURNS void LANGUAGE sql SET search_path = '' AS $$
  INSERT INTO public.county_assignment_history(farm_id, assignment_id, recorded_at, action, subject, county, details)
  SELECT r.farm_id, r.id, at_time, kind,
    CASE WHEN r.subject_type = 'field' THEN COALESCE(
      (SELECT name FROM public.fields WHERE id = r.field_id AND farm_id = r.farm_id), r.subject_key)
      ELSE 'CLU ' || r.subject_key END,
    COALESCE(r.county_name || ', ' || r.state_abbr, r.county_fips, 'Unknown county'),
    concat_ws(' · ', r.method, r.manual_acres || ' assigned ac', r.mapped_acres || ' mapped ac',
      round(r.proportion * 100, 2) || '%', r.review_status)
$$;
REVOKE ALL ON FUNCTION public._record_county_change(public.county_assignments,text,timestamptz) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public._journal_county_assignment()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND
    (to_jsonb(OLD) - ARRAY['updated_at','calculated_at']) = (to_jsonb(NEW) - ARRAY['updated_at','calculated_at']) THEN
    RETURN NEW;
  END IF;
  PERFORM public._record_county_change(NEW, CASE
    WHEN NEW.deleted_at IS NOT NULL THEN 'Removed'
    WHEN TG_OP = 'INSERT' THEN 'Added'
    WHEN OLD.deleted_at IS NOT NULL THEN 'Restored'
    ELSE 'Changed' END, now());
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public._journal_county_assignment() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER county_assignment_journal AFTER INSERT OR UPDATE ON public.county_assignments
FOR EACH ROW EXECUTE FUNCTION public._journal_county_assignment();

SELECT public._record_county_change(c, 'Baseline', c.calculated_at)
FROM public.county_assignments c WHERE c.deleted_at IS NULL;
COMMIT;
