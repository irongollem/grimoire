-- A regular evening can be renamed on its own (the DM's ask, 9 Dec 2026: every
-- evening of a rhythm read "Session" with no way to call one "The Heist").
--
-- Where does this fact live today? A regular evening is computed from
-- `session_cadences` and never stored; what makes ONE evening differ from the
-- rhythm is a `session_proposals` row with `replaces_date` (moved, or
-- cancelled), one per evening (`session_proposals_one_deviation_per_evening`).
-- A renamed evening is the same kind of fact, a deviation of one evening, so
-- it is a row there too, with a new status: 'regular' says "this is still the
-- regular evening, on its own date; the row carries only its title". No new
-- table, no new column: `title` already exists on the row.
--
-- What it replaces: nothing; before this an evening could not be renamed.
--
-- The check pins the shape: a 'regular' row stands in for exactly its own
-- evening, so `replaces_date` is set and equals `proposed_date`. A move is a
-- 'proposed' or 'confirmed' row instead, and keeps its title the same way.

alter table public.session_proposals
  drop constraint session_proposals_status_check,
  add constraint session_proposals_status_check
    check (status = any (array['proposed'::text, 'confirmed'::text, 'cancelled'::text, 'regular'::text])),
  add constraint session_proposals_regular_is_its_own_evening
    check (status <> 'regular' or (replaces_date is not null and proposed_date = replaces_date));
