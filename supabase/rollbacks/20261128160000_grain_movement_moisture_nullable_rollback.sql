-- Rollback for 20261128160000_grain_movement_moisture_nullable.sql.
-- Rows saved with a blank moisture would block SET NOT NULL, so they get the
-- old 15% default first (data change for those rows only).
BEGIN;

UPDATE public.grain_movements SET moisture_percent = 15.0 WHERE moisture_percent IS NULL;
ALTER TABLE public.grain_movements ALTER COLUMN moisture_percent SET NOT NULL;

COMMIT;
