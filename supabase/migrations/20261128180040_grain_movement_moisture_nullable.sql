-- Grain movement moisture may be blank (2026-11-28).
--
-- A sale's scale ticket does not always carry a moisture reading. The client
-- now sends NULL for a blank moisture instead of an invented 15%, so the
-- column must accept NULL. Existing rows are unchanged.

ALTER TABLE public.grain_movements ALTER COLUMN moisture_percent DROP NOT NULL;
